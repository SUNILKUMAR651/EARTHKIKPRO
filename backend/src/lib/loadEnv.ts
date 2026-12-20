import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(__dirname, '../../..');

const PLACEHOLDER_RE = /^(MY_GEMINI_API_KEY|MY_APP_URL|YOUR_.*|PLACEHOLDER.*|REPLACE_.*)$/i;

const loadedFiles: string[] = [];

function applyEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  try {
    const parsed = dotenv.parse(fs.readFileSync(filePath, 'utf8'));
    loadedFiles.push(filePath);
    for (const [key, rawVal] of Object.entries(parsed)) {
      const value = rawVal.replace(/^\uFEFF/, '').trim();
      if (!value || PLACEHOLDER_RE.test(value)) continue;
      const existing = process.env[key]?.replace(/^\uFEFF/, '').trim();
      if (!existing || PLACEHOLDER_RE.test(existing)) {
        process.env[key] = value;
      }
    }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : 'ERROR';
    console.warn(`[env] Could not read ${filePath} (${code}).`);
  }
}

const customEnvFile = process.env['ENV_FILE']?.trim();

const candidates = [
  ...(customEnvFile ? [path.resolve(customEnvFile)] : []),
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(repoRoot, '.env.local'),
  path.resolve(repoRoot, '.env'),
  path.resolve(backendRoot, '.env.local'),
  path.resolve(backendRoot, '.env'),
  '/etc/earthplus/gemini.env',
  '/etc/earthplus/.env',
];

for (const candidate of new Set(candidates)) {
  applyEnvFile(candidate);
}

const hasGeminiKey = Boolean(
  [process.env['GEMINI_API_KEY'], process.env['GOOGLE_API_KEY'], process.env['GOOGLE_GENAI_API_KEY']].find(
    (v) => {
      const clean = (v || '').replace(/^\uFEFF/, '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
      return clean.length >= 8 && !PLACEHOLDER_RE.test(clean);
    },
  ),
);

if (!hasGeminiKey && process.env['NODE_ENV'] === 'production') {
  console.warn(
    `[env] GEMINI_API_KEY is missing or placeholder in production (files loaded: ${loadedFiles.join(', ') || 'none'}).`,
  );
}
