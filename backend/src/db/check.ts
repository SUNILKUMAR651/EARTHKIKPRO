import '../lib/loadEnv.ts';
import { pool, REQUIRED_SCHEMA_TABLES, verifyDatabaseSchema } from './index.ts';

async function main() {
  try {
    const status = await verifyDatabaseSchema();
    console.log(`PostgreSQL connection: OK`);
    console.log(`Existing public tables (${status.existingTables.length}): ${status.existingTables.join(', ')}`);

    if (status.missingTables.length > 0) {
      console.error(
        `Missing required tables (${status.missingTables.length}/${REQUIRED_SCHEMA_TABLES.length}): ${status.missingTables.join(', ')}`,
      );
      console.error('Run "npm run db:migrate" to apply safe database migrations.');
      process.exitCode = 1;
      return;
    }

    const [orgCount, profileCount, batchCount] = await Promise.all([
      pool.query<{ count: string }>('SELECT count(*)::text AS count FROM organizations'),
      pool.query<{ count: string }>('SELECT count(*)::text AS count FROM profiles'),
      pool.query<{ count: string }>('SELECT count(*)::text AS count FROM batches'),
    ]);

    console.log(
      `Schema verification: OK (all ${REQUIRED_SCHEMA_TABLES.length} tables present · organizations=${orgCount.rows[0]?.count ?? 0}, profiles=${profileCount.rows[0]?.count ?? 0}, batches=${batchCount.rows[0]?.count ?? 0})`,
    );
  } catch (err) {
    console.error('Database check failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main();
