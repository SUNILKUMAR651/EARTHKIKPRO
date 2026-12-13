import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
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

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      // Cloud SQL Developer edition scales to zero and closes idle sockets;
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
