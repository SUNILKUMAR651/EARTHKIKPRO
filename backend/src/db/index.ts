import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_IDLE_CODES = new Set([
  '57P01', // admin_shutdown (e.g. Cloud SQL scale-to-zero)
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
]);

export const REQUIRED_SCHEMA_TABLES = [
  'organizations',
  'profiles',
  'invitations',
  'password_resets',
  'user_limits',
  'api_providers',
  'ai_models',
  'prompt_templates',
  'prompt_versions',
  'uploaded_documents',
  'batches',
  'questions',
  'question_revisions',
  'processing_jobs',
  'processing_attempts',
  'usage_records',
  'export_templates',
  'export_jobs',
  'notifications',
  'audit_logs',
  'studio_custom_categories',
  'studio_exam_templates',
  'question_papers',
  'paper_questions',
  'online_tests',
  'test_attempts',
] as const;

function isExpectedIdleDisconnect(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    TRANSIENT_IDLE_CODES.has(code) ||
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('terminating connection') ||
    msg.includes('server closed the connection unexpectedly')
  );
}

export function isDatabaseSchemaMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return code === '42P01' || (msg.includes('relation') && msg.includes('does not exist'));
}

export function isDatabaseConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === '28P01' ||
    code === '3D000' ||
    msg.includes('econnrefused') ||
    msg.includes('password authentication failed') ||
    (msg.includes('database') && msg.includes('does not exist'))
  );
}

export function buildPoolConfig(options: { preferAdmin?: boolean } = {}): PoolConfig {
  const databaseUrl =
    (options.preferAdmin ? process.env['MIGRATION_DATABASE_URL']?.trim() : undefined) ||
    process.env['DATABASE_URL']?.trim();
  const sslEnv = process.env['DATABASE_SSL']?.trim().toLowerCase();

  let ssl: PoolConfig['ssl'] = undefined;
  if (sslEnv === 'true' || (databaseUrl && /(?:sslmode=require|ssl=true)/i.test(databaseUrl))) {
    ssl = { rejectUnauthorized: process.env['DATABASE_SSL_REJECT_UNAUTHORIZED'] === 'true' };
  } else if (sslEnv === 'false') {
    ssl = false;
  }

  const baseConfig: PoolConfig = {
    max: Number(process.env['PG_POOL_MAX'] || 10),
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 20000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
    allowExitOnIdle: true,
    ...(ssl !== undefined ? { ssl } : {}),
  };

  if (databaseUrl) {
    return {
      ...baseConfig,
      connectionString: databaseUrl,
    };
  }

  const portRaw = process.env['SQL_PORT'] || process.env['PGPORT'];
  const user = options.preferAdmin
    ? process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'] || process.env['PGUSER']
    : process.env['SQL_USER'] || process.env['PGUSER'];
  const password = options.preferAdmin
    ? process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'] || process.env['PGPASSWORD']
    : process.env['SQL_PASSWORD'] || process.env['PGPASSWORD'];

  return {
    ...baseConfig,
    host: process.env['SQL_HOST'] || process.env['PGHOST'] || '127.0.0.1',
    port: portRaw ? Number(portRaw) : 5432,
    user,
    password,
    database: process.env['SQL_DB_NAME'] || process.env['PGDATABASE'],
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      // Cloud SQL / managed PostgreSQL may close idle sockets;
      // pg.Pool automatically evicts the closed client and reconnects on next query.
      if (isExpectedIdleDisconnect(err)) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`PostgreSQL pool client recycled after error: ${message}`);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

export async function verifyDatabaseSchema(): Promise<{
  connected: boolean;
  missingTables: string[];
  existingTables: string[];
}> {
  await pool.query('SELECT 1');
  const res = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  const existingSet = new Set(res.rows.map((r) => r.table_name));
  const missingTables = REQUIRED_SCHEMA_TABLES.filter((t) => !existingSet.has(t));
  return {
    connected: true,
    missingTables,
    existingTables: Array.from(existingSet).sort(),
  };
}
