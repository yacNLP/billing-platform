import { execFileSync, spawnSync } from 'child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createE2eApp, type TestApp } from './e2e-app';

const MIGRATIONS = 'prisma/migrations';

/** The connection string of another database of the test server. */
export function databaseUrl(name: string): string {
  const url = new URL(process.env.DATABASE_URL ?? '');
  url.pathname = `/${name}`;
  return url.toString();
}

/** What psql accepts: `schema` is a parameter of Prisma only. */
function psqlUrl(name: string): string {
  const url = new URL(databaseUrl(name));
  url.search = '';
  return url.toString();
}

/** Runs SQL with psql, as a person does during a deploy. */
export function psql(name: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    'psql',
    [psqlUrl(name), '-X', '-v', 'ON_ERROR_STOP=1', ...args],
    { encoding: 'utf8' },
  );
  return { status, stdout, stderr };
}

/** The same, for what has to work. Gives the rows, without a header. */
export function sql(name: string, statement: string): string {
  const { status, stderr, stdout } = psql(name, '-Atqc', statement);

  if (status !== 0) {
    throw new Error(stderr);
  }

  return stdout.trim();
}

export function dropDatabase(name: string): void {
  sql('postgres', `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}

export function copyDatabase(from: string, to: string): void {
  dropDatabase(to);
  sql('postgres', `CREATE DATABASE "${to}" TEMPLATE "${from}"`);
}

/** Creates a database if needed, and brings it to the given migration. */
export function migrate(name: string, last?: string): void {
  const directory = mkdtempSync(join(tmpdir(), 'migrations-'));

  try {
    cpSync('prisma/schema.prisma', join(directory, 'schema.prisma'));

    for (const entry of readdirSync(MIGRATIONS)) {
      if (!last || entry === 'migration_lock.toml' || entry <= last) {
        cpSync(join(MIGRATIONS, entry), join(directory, 'migrations', entry), {
          recursive: true,
        });
      }
    }

    execFileSync(
      'npx',
      [
        'prisma',
        'migrate',
        'deploy',
        '--schema',
        join(directory, 'schema.prisma'),
      ],
      {
        env: { ...process.env, DATABASE_URL: databaseUrl(name) },
        stdio: 'pipe',
      },
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** Runs the application on a database of its own, migrated and empty. */
export async function withAppOn(
  name: string,
  use: (test: TestApp) => Promise<void>,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  migrate(name);
  process.env.DATABASE_URL = databaseUrl(name);

  try {
    const test = await createE2eApp();
    try {
      await use(test);
    } finally {
      await test.app.close();
    }
  } finally {
    process.env.DATABASE_URL = url;
  }
}
