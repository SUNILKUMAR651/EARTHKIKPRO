import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiUrlFromBase,
  formatMissingApiError,
  isTransientNonJsonGatewayError,
} from './apiHelper';

test('buildApiUrlFromBase joins external API origin cleanly and preserves relative paths when empty', () => {
  assert.equal(buildApiUrlFromBase('', '/api/auth/login'), '/api/auth/login');
  assert.equal(
    buildApiUrlFromBase('https://api.earthpuls.com/', '/api/auth/login'),
    'https://api.earthpuls.com/api/auth/login',
  );
  assert.equal(
    buildApiUrlFromBase('https://api.earthpuls.com///', 'https://other.example/x'),
    'https://other.example/x',
  );
});

test('isTransientNonJsonGatewayError retries non-JSON proxy 404/502/503/504 but never retries Express JSON responses', () => {
  assert.equal(isTransientNonJsonGatewayError(404, 'text/html; charset=UTF-8'), true);
  assert.equal(isTransientNonJsonGatewayError(502, 'text/plain'), true);
  assert.equal(isTransientNonJsonGatewayError(503, ''), true);
  assert.equal(isTransientNonJsonGatewayError(404, 'application/json; charset=utf-8'), false);
  assert.equal(isTransientNonJsonGatewayError(401, 'text/html'), false);
});

test('formatMissingApiError gives tailored guidance for static frontend deploys vs preview URLs', () => {
  const vercelMsg = formatMissingApiError('https://earthpuls.vercel.app', '');
  assert.match(vercelMsg, /VITE_API_BASE_URL/);

  const previewMsg = formatMissingApiError('https://ais-pre-example.run.app', '');
  assert.match(previewMsg, /ais-pre-example\.run\.app/);
});
