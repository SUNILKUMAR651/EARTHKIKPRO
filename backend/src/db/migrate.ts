import '../lib/loadEnv.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { buildPoolConfig, REQUIRED_SCHEMA_TABLES } from './index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_FOLDER = path.resolve(__dirname, '../../drizzle');
const MIGRATIONS_SCHEMA = 'public';
const MIGRATIONS_TABLE = '__drizzle_migrations';

function makeStatementIdempotent(stmt: string): string {
  const trimmed = stmt.trim();
  if (!trimmed) return '';

  if (/^CREATE TABLE\s+"/i.test(trimmed)) {
    return trimmed.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ');
  }
  if (/^CREATE UNIQUE INDEX\s+"/i.test(trimmed)) {
    return trimmed.replace(/^CREATE UNIQUE INDEX\s+/i, 'CREATE UNIQUE INDEX IF NOT EXISTS ');
  }
  if (/^CREATE INDEX\s+"/i.test(trimmed)) {
    return trimmed.replace(/^CREATE INDEX\s+/i, 'CREATE INDEX IF NOT EXISTS ');
  }
  if (/^ALTER TABLE\s+.+\s+ADD CONSTRAINT\s+/i.test(trimmed)) {
    const escaped = trimmed.replace(/\$/g, '$$');
    return `DO $$ BEGIN\n${escaped};\nEXCEPTION\n  WHEN duplicate_object THEN NULL;\nEND $$;`;
  }
  return trimmed;
}

async function inspectSchemaWithPool(migrationPool: Pool) {
  const res = await migrationPool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  const existingSet = new Set(res.rows.map((r) => r.table_name));
  const missingTables = REQUIRED_SCHEMA_TABLES.filter((t) => !existingSet.has(t));
  return {
    missingTables,
    existingAppTables: REQUIRED_SCHEMA_TABLES.filter((t) => existingSet.has(t)),
  };
}

async function ensureMigrationsTrackingTable(
  queryable: { query: Pool['query'] },
): Promise<number> {
  await queryable.query(`
    CREATE TABLE IF NOT EXISTS "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);
  const countRes = await queryable.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
  );
  return Number(countRes.rows[0]?.count ?? 0);
}

async function main() {
  const migrationPool = new Pool(buildPoolConfig({ preferAdmin: true }));
  const migrationDb = drizzle(migrationPool, { schema });

  try {
    await migrationPool.query('SELECT 1');
    const schemaBefore = await inspectSchemaWithPool(migrationPool);
    const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });

    const migTableRes = await migrationPool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = $1 AND table_name = $2
       ) AS exists`,
      [MIGRATIONS_SCHEMA, MIGRATIONS_TABLE],
    );
    const hasMigrationsTable = Boolean(migTableRes.rows[0]?.exists);

    let appliedCount = 0;
    if (hasMigrationsTable) {
      const countRes = await migrationPool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
      );
      appliedCount = Number(countRes.rows[0]?.count ?? 0);
    }

    const migrateOpts = {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    };

    // Case 1: Clean database (no required tables yet) -> run standard Drizzle migrator
    if (schemaBefore.existingAppTables.length === 0) {
      console.log('Fresh database detected. Applying Drizzle migrations...');
      await migrate(migrationDb, migrateOpts);
    } else if (appliedCount === 0 && schemaBefore.missingTables.length === 0 && migrations.length > 0) {
      // Case 2: All schema tables already exist (e.g. previously created by drizzle-kit push or managed Cloud SQL).
      // Record initial baseline non-destructively, then apply any subsequent migrations.
      console.log('Existing complete schema detected without migration history. Recording baseline non-destructively...');
      try {
        await ensureMigrationsTrackingTable(migrationPool);
        const baseline = migrations[0];
        await migrationPool.query(
          `INSERT INTO "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (hash, created_at) VALUES ($1, $2)`,
          [baseline.hash, baseline.folderMillis],
        );
        await migrate(migrationDb, migrateOpts);
      } catch (err) {
        const pgCode = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (pgCode === '42501' && migrations.length === 1) {
          console.log(
            `All ${REQUIRED_SCHEMA_TABLES.length} schema tables are already present; current DB role lacks DDL privilege to create "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (run with DB owner / SQL_ADMIN_USER to record migration history).`,
          );
        } else {
          throw err;
        }
      }
    } else if (appliedCount === 0 && schemaBefore.missingTables.length > 0 && migrations.length > 0) {
      // Case 3: Partial schema (some tables exist, some missing like organizations/batches).
      // Apply initial migration statements idempotently without touching existing data, then track baseline.
      console.log(
        `Partial schema detected (missing: ${schemaBefore.missingTables.join(', ')}). Applying missing tables/indexes safely...`,
      );
      const client = await migrationPool.connect();
      try {
        await client.query('BEGIN');
        await ensureMigrationsTrackingTable(client);
        const initial = migrations[0];
        for (const rawStmt of initial.sql) {
          const safeStmt = makeStatementIdempotent(rawStmt);
          if (safeStmt) {
            await client.query(safeStmt);
          }
        }
        await client.query(
          `INSERT INTO "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (hash, created_at) VALUES ($1, $2)`,
          [initial.hash, initial.folderMillis],
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      await migrate(migrationDb, migrateOpts);
    } else {
      // Case 4: Standard incremental Drizzle migration run
      console.log('Applying pending Drizzle migrations...');
      await migrate(migrationDb, migrateOpts);
    }

    const schemaAfter = await inspectSchemaWithPool(migrationPool);
    if (schemaAfter.missingTables.length > 0) {
      throw new Error(`Migration completed but tables are still missing: ${schemaAfter.missingTables.join(', ')}`);
    }
    console.log(`Database migrations verified (${REQUIRED_SCHEMA_TABLES.length}/${REQUIRED_SCHEMA_TABLES.length} tables present).`);
  } catch (err) {
    console.error('Database migration failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await migrationPool.end();
  }
}

void main();
