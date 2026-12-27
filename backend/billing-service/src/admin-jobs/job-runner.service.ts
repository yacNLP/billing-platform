import {
  HttpException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ContextIdFactory, ModuleRef } from '@nestjs/core';
import { JobRun, Prisma } from '@prisma/client';
import { errorMessage } from '../common/error.util';
import { SYSTEM_ACTOR } from '../common/tenant/tenant.context';
import { reportError } from '../monitoring/error-reporting';
import { PrismaService } from '../prisma.service';
import { BillingJobsService } from './billing-jobs.service';
import { JobFailureNotifier } from './job-failure-notifier.service';
import type { BillingJob, JobOptions } from './jobs';

const SECOND_MS = 1000;
/** Renewed while the job runs, so only a stopped process loses it. */
const LEASE_MS = 120 * SECOND_MS;
const MAX_CONCURRENT_RUNS = 3;
/** Minutes before a scheduled job that failed as a whole is tried again. */
const RETRY_DELAYS = [5, 30];
/** Of the runs interrupted by a stop of their process. */
const MAX_ATTEMPTS = 5;
const SHUTDOWN_GRACE_MS = 8 * SECOND_MS;

type Outcome = { error?: Error };

/**
 * Runs the jobs that are queued in the database, whoever queued them and
 * whatever happens to the request that did. A run belongs to one process at a
 * time, and is taken over when that process stops. The jobs can therefore start
 * again from the middle: each one is idempotent.
 */
@Injectable()
export class JobRunnerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(JobRunnerService.name);
  private readonly running = new Set<Promise<void>>();
  private readonly waiting = new Map<number, (outcome: Outcome) => void>();
  private takeOver?: NodeJS.Timeout;
  private isStopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly moduleRef: ModuleRef,
    private readonly notifier: JobFailureNotifier,
  ) {}

  onApplicationBootstrap(): void {
    this.wake();
    // The leases of the previous process end a little later.
    this.takeOver = setTimeout(() => this.wake(), LEASE_MS + 5 * SECOND_MS);
    this.takeOver.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    clearTimeout(this.takeOver);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      this.idle(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, SHUTDOWN_GRACE_MS);
      }),
    ]);
    clearTimeout(timer);
  }

  /**
   * Queues a job for an admin, and waits a little for its end. Afterwards the
   * run goes on alone, and the caller reads its state.
   */
  async runForAdmin(
    tenantId: number,
    requestedByUserId: number,
    job: BillingJob,
    options: JobOptions,
    waitMs: number,
  ): Promise<JobRun> {
    const { id } = await this.prisma.jobRun.create({
      data: { tenantId, requestedByUserId, job, trigger: 'MANUAL', options },
      select: { id: true },
    });
    let timer: NodeJS.Timeout | undefined;
    const outcome = await new Promise<Outcome>((resolve) => {
      this.waiting.set(id, resolve);
      timer = setTimeout(() => resolve({}), waitMs);
      this.wake();
    });
    clearTimeout(timer);
    this.waiting.delete(id);

    if (outcome.error) {
      throw outcome.error;
    }

    return this.prisma.jobRun.findUniqueOrThrow({ where: { id } });
  }

  /** Resolves once this process has no more run in progress. */
  async idle(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.all(this.running);
    }
  }

  /** Starts what is queued, up to the number of runs of this process. */
  wake(): void {
    if (this.isStopping || this.running.size >= MAX_CONCURRENT_RUNS) {
      return;
    }

    const work = this.runNext();
    this.running.add(work);
    void work.finally(() => this.running.delete(work));
  }

  private async runNext(): Promise<void> {
    try {
      let run = await this.claim();

      while (run) {
        // Another company may be waiting too.
        this.wake();
        await this.execute(run);
        run = this.isStopping ? null : await this.claim();
      }
    } catch (error: unknown) {
      reportError(error, { operation: 'job queue' });
      this.logger.error(`job queue failed: ${errorMessage(error)}`);
    }
  }

  /** The next run that no other process has. Those asked by a person first. */
  private async claim(): Promise<JobRun | null> {
    for (;;) {
      const now = new Date();

      try {
        const next = await this.prisma.$queryRaw<{ id: number }[]>`
          UPDATE "JobRun" SET
            "status" = 'RUNNING',
            "attempts" = "attempts" + 1,
            "startedAt" = COALESCE("startedAt", ${now}),
            "leaseUntil" = ${new Date(now.getTime() + LEASE_MS)}
          WHERE "id" = (
            SELECT r."id" FROM "JobRun" r
            WHERE (
              (r."status" = 'QUEUED' AND r."runAt" <= ${now})
              OR (r."status" = 'RUNNING' AND r."leaseUntil" < ${now})
            )
            AND NOT EXISTS (
              SELECT 1 FROM "JobRun" other
              WHERE other."tenantId" = r."tenantId"
                AND other."status" = 'RUNNING' AND other."id" <> r."id"
            )
            ORDER BY r."trigger" = 'MANUAL' DESC, r."runAt", r."id"
            LIMIT 1
            FOR UPDATE SKIP LOCKED
          )
          RETURNING "id"`;

        return next.length === 0
          ? null
          : await this.prisma.jobRun.findUniqueOrThrow({
              where: { id: next[0].id },
            });
      } catch (error: unknown) {
        // Another process started a run of the same company just before.
        if (!isUniqueViolation(error)) {
          throw error;
        }
      }
    }
  }

  private async execute(run: JobRun): Promise<void> {
    if (run.attempts > MAX_ATTEMPTS) {
      await this.finish(run, { error: 'Interrupted too many times' });
      return;
    }

    const heartbeat = setInterval(() => {
      this.prisma.jobRun
        .updateMany({
          where: { id: run.id, status: 'RUNNING', attempts: run.attempts },
          data: { leaseUntil: new Date(Date.now() + LEASE_MS) },
        })
        .catch((error: unknown) =>
          this.logger.warn(`job lease: ${errorMessage(error)}`),
        );
    }, LEASE_MS / 4);

    try {
      const billingJobs = await this.resolveFor(run);
      const summary = await billingJobs.run(
        run.job as BillingJob,
        run.trigger === 'MANUAL' ? 'manual' : 'schedule',
        (run.options ?? {}) as JobOptions,
      );
      await this.finish(run, summary);
      this.waiting.get(run.id)?.({});
    } catch (error: unknown) {
      await this.fail(run, error);
      this.waiting.get(run.id)?.({
        error: error instanceof Error ? error : new Error(String(error)),
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  /**
   * The billing services are request-scoped and read their tenant from the
   * request, so each run gets its own context and its own instances.
   */
  private async resolveFor(run: JobRun): Promise<BillingJobsService> {
    const contextId = ContextIdFactory.create();
    this.moduleRef.registerRequestByContextId(
      {
        tenantId: run.tenantId,
        ...(run.requestedByUserId === null
          ? { actor: SYSTEM_ACTOR }
          : { user: { id: run.requestedByUserId, tenantId: run.tenantId } }),
      },
      contextId,
    );

    return this.moduleRef.resolve(BillingJobsService, contextId);
  }

  private async fail(run: JobRun, error: unknown): Promise<void> {
    // A refusal, such as a dry run that is out of date.
    const isRefusal = error instanceof HttpException && error.getStatus() < 500;

    if (!isRefusal) {
      reportError(error, { operation: run.job, tenantId: run.tenantId });
      this.logger.error(
        `job ${run.job} failed tenantId=${run.tenantId}: ${errorMessage(error)}`,
      );
    }

    const delay =
      run.trigger === 'SCHEDULE'
        ? RETRY_DELAYS.at(run.attempts - 1)
        : undefined;

    if (delay !== undefined) {
      await this.prisma.jobRun.updateMany({
        where: { id: run.id, attempts: run.attempts },
        data: {
          status: 'QUEUED',
          leaseUntil: null,
          runAt: new Date(Date.now() + delay * 60 * SECOND_MS),
        },
      });
      return;
    }

    await this.finish(run, {
      // The message of another error can quote names or emails.
      error: isRefusal ? error.message : 'Unexpected error',
    });
  }

  private async finish(
    run: JobRun,
    result: Partial<
      Pick<JobRun, 'scanned' | 'updated' | 'skipped' | 'failed' | 'error'>
    >,
  ): Promise<void> {
    const hasFailed = Boolean(result.error) || Boolean(result.failed);
    // Nothing is written when another process took the run over.
    const { count } = await this.prisma.jobRun.updateMany({
      where: { id: run.id, attempts: run.attempts },
      data: {
        ...result,
        error: result.error?.slice(0, 500),
        status: hasFailed ? 'FAILED' : 'SUCCEEDED',
        leaseUntil: null,
        finishedAt: new Date(),
      },
    });

    if (hasFailed && count > 0 && run.trigger === 'SCHEDULE') {
      await this.notifier.notify(run.tenantId);
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2002' || error.meta?.code === '23505')
  );
}
