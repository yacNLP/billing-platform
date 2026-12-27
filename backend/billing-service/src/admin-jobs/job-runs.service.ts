import { Injectable, NotFoundException } from '@nestjs/common';
import { JobRun, Prisma } from '@prisma/client';
import { Paginated } from '../common/dto/paginated.type';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { JobRunsQueryDto } from './dto/job-runs-query.dto';
import { JobRunnerService } from './job-runner.service';
import type { BillingJob, JobOptions } from './jobs';

/** Long enough for most companies, and shorter than any proxy timeout. */
const WAIT_MS = 10_000;

export type JobRunResponse = Omit<
  JobRun,
  'tenantId' | 'options' | 'leaseUntil' | 'attempts' | 'runAt'
>;

/** The journal of the jobs of the current company. */
@Injectable()
export class JobRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly runner: JobRunnerService,
  ) {}

  async run(
    job: BillingJob,
    options: JobOptions = {},
  ): Promise<JobRunResponse> {
    return toResponse(
      await this.runner.runForAdmin(
        this.tenantContext.getTenantId(),
        this.tenantContext.getActorUserId(),
        job,
        options,
        WAIT_MS,
      ),
    );
  }

  async findOne(id: number): Promise<JobRunResponse> {
    const run = await this.prisma.jobRun.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
    });

    if (!run) {
      throw new NotFoundException(`Job run with id=${id} not found`);
    }

    return toResponse(run);
  }

  async findAll({
    job,
    status,
    page = 1,
    pageSize = 20,
  }: JobRunsQueryDto): Promise<Paginated<JobRunResponse>> {
    const where: Prisma.JobRunWhereInput = {
      tenantId: this.tenantContext.getTenantId(),
      job,
      status,
    };
    const [total, runs] = await this.prisma.$transaction([
      this.prisma.jobRun.count({ where }),
      this.prisma.jobRun.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: runs.map(toResponse),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}

function toResponse(run: JobRun): JobRunResponse {
  return {
    id: run.id,
    job: run.job,
    trigger: run.trigger,
    status: run.status,
    requestedByUserId: run.requestedByUserId,
    scanned: run.scanned,
    updated: run.updated,
    skipped: run.skipped,
    failed: run.failed,
    error: run.error,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  };
}
