import './src/lib/loadEnv.ts';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { authRouter } from './src/server/routes/authRoutes.ts';
import { batchRouter } from './src/server/routes/batchRoutes.ts';
import { workspaceRouter } from './src/server/routes/workspaceRoutes.ts';
import { adminRouter, handleAiHealthCheck } from './src/server/routes/adminRoutes.ts';
import { studioRouter } from './src/server/routes/studioRoutes.ts';
import { requireAuth, requirePermission } from './src/server/auth.ts';
import { recoverInterruptedBatches } from './src/server/batchWorker.ts';
import { ensurePythonSvgServiceRunning } from './src/server/pythonSvgClient.ts';

export const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'Earthpuls AI MCQ Processing API',
    version: '1.0.0',
    description:
      'Enterprise REST API for MCQ parsing, multi-provider AI solving, persistent batch processing, PDF/OCR extraction, review center, exports, and RBAC team administration.',
  },
  paths: {
    '/api/health': { get: { summary: 'Public liveness check' } },
    '/api/auth/status': { get: { summary: 'Check workspace bootstrap status and branding' } },
    '/api/auth/bootstrap': { post: { summary: 'One-time Super Admin initialization' } },
    '/api/auth/login': { post: { summary: 'Email & password sign in' } },
    '/api/auth/register': { post: { summary: 'Member or invitation-based registration' } },
    '/api/auth/me': { get: { summary: 'Authenticated profile, org, and limits' } },
    '/api/batches/parse': { post: { summary: 'Parse text/PDF/DOCX/CSV/XLSX/Image into validated MCQs' } },
    '/api/batches': {
      get: { summary: 'List batches with search, filters, and pagination' },
      post: { summary: 'Create batch and enqueue background AI processing' },
    },
    '/api/batches/{id}': {
      get: { summary: 'Get batch status, questions, and processing attempts' },
      patch: { summary: 'Rename, archive, or assign batch' },
      delete: { summary: 'Delete batch' },
    },
    '/api/batches/{id}/stream': { get: { summary: 'SSE stream for real-time batch monitor' } },
    '/api/batches/{id}/pause': { post: { summary: 'Pause background worker' } },
    '/api/batches/{id}/resume': { post: { summary: 'Resume paused batch' } },
    '/api/batches/{id}/cancel': { post: { summary: 'Cancel pending batch questions' } },
    '/api/batches/{id}/retry-failed': { post: { summary: 'Retry only failed questions' } },
    '/api/questions': { get: { summary: 'Searchable Question Bank with duplicate detection' } },
    '/api/questions/{id}': { patch: { summary: 'Edit, approve, or reject question with revision history' } },
    '/api/questions/{id}/regenerate': { post: { summary: 'Regenerate AI solution for one question' } },
    '/api/documents/extract': { post: { summary: 'Extract PDF/Image text with page tracking and Vision OCR' } },
    '/api/generator/mcqs': { post: { summary: 'Generate exact count of MCQs from uploaded Book PDF, Topic Image(s), or notes' } },
    '/api/prompts': { get: { summary: 'List prompt templates' }, post: { summary: 'Create prompt template' } },
    '/api/exports/generate': { post: { summary: 'Generate PDF, DOCX, XLSX, CSV, JSON, TXT, MD, or HTML export' } },
    '/api/dashboard/analytics': { get: { summary: 'Real PostgreSQL-backed workspace KPIs and charts' } },
    '/api/admin/team': { get: { summary: 'Team directory, quotas, and invitations' } },
    '/api/admin/providers': { get: { summary: 'AI providers, masked key status, and models' } },
    '/api/admin/health': { get: { summary: 'Live PostgreSQL, worker queue, and provider health' } },
  },
};

function parseAllowedOrigins(): Set<string> {
  const raw = process.env['FRONTEND_URL'] || '';
  return new Set(
    raw
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
}

/**
 * Builds the Express API app (without binding a port or mounting static/Vite middleware)
 * so it can run standalone via `backend/server.ts` OR be mounted by the root monorepo server.
 */
export function createApiApp(): Express {
  const app = express();
  const allowedOrigins = parseAllowedOrigins();

  app.set('trust proxy', 1);

  // Security headers (iframe-compatible)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Explicit allowlist CORS when FRONTEND_URL is set (for split frontend/backend deployments)
  if (allowedOrigins.size > 0) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin?.replace(/\/+$/, '');
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Simple in-memory per-IP rate limiter for auth routes
  const authHits = new Map<string, { count: number; resetAt: number }>();
  app.use('/api/auth', (req, res, next) => {
    if (req.method !== 'POST') return next();
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const bucket = authHits.get(key);
    if (!bucket || bucket.resetAt < now) {
      authHits.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    bucket.count++;
    if (bucket.count > 40) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
      return;
    }
    next();
  });

  // Per-IP rate limiter for AI generation / OCR endpoints
  const aiHits = new Map<string, { count: number; resetAt: number }>();
  app.use(['/api/studio/ai', '/api/generator', '/api/documents', '/api/studio/documents'], (req, res, next) => {
    if (req.method !== 'POST') return next();
    const key = `${req.ip}:${req.baseUrl}`;
    const now = Date.now();
    const bucket = aiHits.get(key);
    if (!bucket || bucket.resetAt < now) {
      aiHits.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    bucket.count++;
    if (bucket.count > 90) {
      res.status(429).json({
        code: 'quota_exceeded',
        error: 'Too many AI requests from this client. Please wait a minute before trying again.',
      });
      return;
    }
    next();
  });

  // Public liveness and OpenAPI endpoints
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'earthpuls-api', timestamp: new Date().toISOString() });
  });
  app.get('/api/health/ai', requireAuth, requirePermission('view_system_health'), handleAiHealthCheck);
  app.get('/api/docs.json', (_req, res) => {
    res.json(OPENAPI_SPEC);
  });

  // Mount API routers
  app.use('/api/auth', authRouter);
  app.use('/api', batchRouter);
  app.use('/api', workspaceRouter);
  app.use('/api', studioRouter);
  app.use('/api/admin', adminRouter);

  // Unknown API route 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Sanitized global error handler (never exposes stack traces or credentials)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    if (err instanceof Error && err.message.includes('File too large')) {
      res.status(413).json({ error: 'Uploaded file exceeds the 25 MB limit.' });
      return;
    }
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  return app;
}

export function scheduleBatchRecovery() {
  setTimeout(() => {
    void recoverInterruptedBatches();
  }, 1500);
}

// Run as a standalone backend server when invoked directly (`node server.ts` or `tsx server.ts`)
const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const app = createApiApp();
  const port = Number(process.env['PORT'] || 4000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Earthpuls backend API listening on http://0.0.0.0:${port}`);
    scheduleBatchRecovery();
    void ensurePythonSvgServiceRunning();
  });
}
