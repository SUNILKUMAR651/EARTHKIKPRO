import { auth } from './firebase.ts';

// Keep custom session Bearer token strictly in memory (never localStorage/sessionStorage)
let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'AbortError') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('aborterror') || msg.toLowerCase().includes('operation was aborted');
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    // Ignore transient Firebase IndexedDB/iframe AbortError and fall back to HttpOnly session cookie
  }
  return null;
}

const PUBLIC_AUTH_ROUTES = new Set([
  '/api/auth/status',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/bootstrap',
  '/api/auth/bootstrap-google',
  '/api/auth/firebase-session',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
]);

// Optional external backend origin when frontend is deployed separately (e.g. Vercel -> Render).
// Leave VITE_API_BASE_URL unset for same-origin monorepo / Vite proxy deployments.
export const API_BASE_URL = (
  (import.meta.env?.VITE_API_BASE_URL as string | undefined) || ''
).replace(/\/+$/, '');

export function buildApiUrl(path: string): string {
  if (!API_BASE_URL || !path.startsWith('/')) return path;
  return `${API_BASE_URL}${path}`;
}

export async function apiFetch<T = unknown>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Authorization') && !PUBLIC_AUTH_ROUTES.has(url)) {
    const token = await getActiveBearerToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(buildApiUrl(url), { ...init, headers, credentials: 'include' });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let errMsg =
      res.status === 404
        ? 'API server is unavailable on this URL (404). Please reload the app preview and try again.'
        : `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (body.error) errMsg = body.error;
    }
    throw new Error(errMsg);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiDownload(
  url: string,
  body: Record<string, unknown>,
  fallbackFileName: string,
): Promise<void> {
  const token = await getActiveBearerToken();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(buildApiUrl(url), {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to generate export file.');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const fileName = match ? match[1] : fallbackFileName;

  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
