import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Response } from 'express';
import { buildPoolConfig, isDatabaseConnectionError, isDatabaseSchemaMissingError } from '../db/index.ts';
import {
  requireAuth,
  requirePermission,
  signSessionToken,
  verifySessionToken,
  type AuthRequest,
} from './auth.ts';
import { resolveGeminiApiKey } from './aiService.ts';

function createMockResponse() {
  let statusCode = 200;
  let jsonBody: unknown = null;
  const headers: Record<string, string> = {};

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getJson: () => jsonBody as { error?: string; code?: string } | null,
    getHeaders: () => headers,
  };
}

describe('PostgreSQL connection configuration & diagnostics', () => {
  it('prefers DATABASE_URL when configured and preserves SSL toggles', () => {
    const prevUrl = process.env['DATABASE_URL'];
    const prevSsl = process.env['DATABASE_SSL'];
    try {
      process.env['DATABASE_URL'] = 'postgresql://earthpuls_user:secret@127.0.0.1:5432/earthpuls_db?sslmode=require';
      delete process.env['DATABASE_SSL'];

      const cfg = buildPoolConfig();
      assert.equal(cfg.connectionString, process.env['DATABASE_URL']);
      assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
    } finally {
      if (prevUrl === undefined) delete process.env['DATABASE_URL'];
      else process.env['DATABASE_URL'] = prevUrl;
      if (prevSsl === undefined) delete process.env['DATABASE_SSL'];
      else process.env['DATABASE_SSL'] = prevSsl;
    }
  });

  it('distinguishes missing tables (42P01) from database connectivity failures', () => {
    const missingTableErr = Object.assign(new Error('relation "organizations" does not exist'), {
      code: '42P01',
    });
    assert.equal(isDatabaseSchemaMissingError(missingTableErr), true);
    assert.equal(isDatabaseConnectionError(missingTableErr), false);

    const connRefusedErr = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
      code: 'ECONNREFUSED',
    });
    assert.equal(isDatabaseConnectionError(connRefusedErr), true);
    assert.equal(isDatabaseSchemaMissingError(connRefusedErr), false);
  });
});

describe('Authentication & RBAC enforcement', () => {
  it('signs and verifies session tokens while rejecting tampered tokens', () => {
    const token = signSessionToken({ userId: 42, uid: 'u_42', orgId: 1, sv: 2 });
    const decoded = verifySessionToken(token);
    assert.ok(decoded);
    assert.equal(decoded.userId, 42);
    assert.equal(decoded.orgId, 1);
    assert.equal(decoded.sv, 2);

    const tampered = `${token.slice(0, -4)}xxxx`;
    assert.equal(verifySessionToken(tampered), null);
  });

  it('returns HTTP 401 for malformed or invalid session bearer tokens', async () => {
    const req = {
      headers: { authorization: 'Bearer ep.invalid.signature' },
      query: {},
    } as unknown as AuthRequest;
    const mock = createMockResponse();
    let nextCalled = false;

    await requireAuth(req, mock.res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(mock.getStatus(), 401);
  });

  it('returns HTTP 401 when requirePermission is called without a profile', () => {
    const middleware = requirePermission('manage_team');
    const req = {} as unknown as AuthRequest;
    const mock = createMockResponse();
    let nextCalled = false;

    middleware(req, mock.res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(mock.getStatus(), 401);
  });

  it('returns HTTP 403 when a member lacks required admin permission', () => {
    const middleware = requirePermission('manage_team');
    const req = {
      profile: {
        id: 7,
        uid: 'member_7',
        email: 'member@example.com',
        fullName: 'Member User',
        displayName: 'Member User',
        avatarUrl: null,
        role: 'member',
        organizationId: 1,
        status: 'active',
        mustChangePassword: false,
        emailVerified: true,
        sessionVersion: 1,
        preferencesJson: {},
        notificationPrefsJson: {},
      },
    } as unknown as AuthRequest;
    const mock = createMockResponse();
    let nextCalled = false;

    middleware(req, mock.res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(mock.getStatus(), 403);
  });
});

describe('Gemini API key resolution', () => {
  it('ignores placeholder values and falls back across GEMINI_API_KEY, GOOGLE_API_KEY, and GOOGLE_GENAI_API_KEY', () => {
    const prevGemini = process.env['GEMINI_API_KEY'];
    const prevGoogle = process.env['GOOGLE_API_KEY'];
    const prevGenai = process.env['GOOGLE_GENAI_API_KEY'];
    try {
      process.env['GEMINI_API_KEY'] = 'MY_GEMINI_API_KEY';
      process.env['GOOGLE_API_KEY'] = '  AIzaSyTestFallbackKey12345  ';
      delete process.env['GOOGLE_GENAI_API_KEY'];
      assert.equal(resolveGeminiApiKey(), 'AIzaSyTestFallbackKey12345');

      delete process.env['GOOGLE_API_KEY'];
      process.env['GOOGLE_GENAI_API_KEY'] = 'short';
      assert.equal(resolveGeminiApiKey(), null);

      process.env['GOOGLE_GENAI_API_KEY'] = 'AIzaSyGenaiKey987654321';
      assert.equal(resolveGeminiApiKey(), 'AIzaSyGenaiKey987654321');
    } finally {
      if (prevGemini === undefined) delete process.env['GEMINI_API_KEY'];
      else process.env['GEMINI_API_KEY'] = prevGemini;
      if (prevGoogle === undefined) delete process.env['GOOGLE_API_KEY'];
      else process.env['GOOGLE_API_KEY'] = prevGoogle;
      if (prevGenai === undefined) delete process.env['GOOGLE_GENAI_API_KEY'];
      else process.env['GOOGLE_GENAI_API_KEY'] = prevGenai;
    }
  });
});
