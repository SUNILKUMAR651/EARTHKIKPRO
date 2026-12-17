import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../.env');
const backendEnvPath = path.resolve(__dirname, '../../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config({ path: backendEnvPath });
dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();
const sqlHost = process.env['SQL_HOST'] || process.env['PGHOST'];
const sqlDbName = process.env['SQL_DB_NAME'] || process.env['PGDATABASE'];
const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'] || process.env['PGUSER'];
const password =
  process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'] || process.env['PGPASSWORD'];
const portRaw = process.env['SQL_PORT'] || process.env['PGPORT'];

if (!databaseUrl && (!sqlHost || !sqlDbName || !user || !password)) {
  throw new Error(
    'Set DATABASE_URL (recommended for VPS/production) or SQL_HOST, SQL_DB_NAME, SQL_USER/SQL_ADMIN_USER, and SQL_PASSWORD/SQL_ADMIN_PASSWORD.',
  );
}

const schemaPath = path.relative(process.cwd(), path.resolve(__dirname, 'schema.ts'));
const outDir = path.relative(process.cwd(), path.resolve(__dirname, '../../drizzle'));

export default defineConfig({
  schema: schemaPath,
  out: outDir,
  dialect: 'postgresql',
  schemaFilter: ['public'],
  migrations: {
    table: '__drizzle_migrations',
    schema: 'public',
  },
  dbCredentials: databaseUrl
    ? {
        url: databaseUrl,
      }
    : {
        host: sqlHost!,
        port: portRaw ? Number(portRaw) : 5432,
        user: user!,
        password: password!,
        database: sqlDbName!,
        ssl: process.env['DATABASE_SSL'] === 'true' ? { rejectUnauthorized: false } : false,
      },
  verbose: true,
});
