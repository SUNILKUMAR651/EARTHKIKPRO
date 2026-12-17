import { auth } from './firebase.ts';
import {
  buildApiUrlFromBase,
  formatMissingApiError,
  isTransientNonJsonGatewayError,
  normalizeApiBaseUrl,
} from '../utils/apiHelper.ts';
import type { SolutionDiagram, SolutionVisualMode } from '../utils/diagramHelper.ts';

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
export const API_BASE_URL = normalizeApiBaseUrl(
  import.meta.env?.VITE_API_BASE_URL as string | undefined,
);

export function buildApiUrl(path: string): string {
  return buildApiUrlFromBase(API_BASE_URL, path);
}

const TRANSIENT_RETRY_DELAYS_MS = [700, 1400];

async function fetchWithGatewayRetry(
  resolvedUrl: string,
  init: RequestInit,
): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 0; attempt <= TRANSIENT_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(resolvedUrl, init);
      const contentType = res.headers.get('content-type') || '';
      if (
        !res.ok &&
        isTransientNonJsonGatewayError(res.status, contentType) &&
        attempt < TRANSIENT_RETRY_DELAYS_MS.length
      ) {
        lastRes = res;
        await new Promise((r) => setTimeout(r, TRANSIENT_RETRY_DELAYS_MS[attempt]));
        continue;
      }
      return res;
    } catch (err) {
      if (isAbortError(err) || attempt >= TRANSIENT_RETRY_DELAYS_MS.length) {
        if (lastRes) return lastRes;
        throw err;
      }
      await new Promise((r) => setTimeout(r, TRANSIENT_RETRY_DELAYS_MS[attempt]));
    }
  }
  return lastRes as Response;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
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

  const res = await fetchWithGatewayRetry(buildApiUrl(url), {
    ...init,
    headers,
    credentials: 'include',
  });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    if (res.status === 401 && !PUBLIC_AUTH_ROUTES.has(url)) {
      memorySessionToken = null;
    }
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    let errMsg =
      res.status === 404
        ? formatMissingApiError(currentOrigin, API_BASE_URL)
        : `Request failed (${res.status})`;
    let errCode: string | undefined;
    if (contentType.includes('application/json')) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (body.error) errMsg = body.error;
      if (body.code) errCode = body.code;
    }
    throw new ApiError(errMsg, res.status, errCode);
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

  const res = await fetchWithGatewayRetry(buildApiUrl(url), {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    if (res.status === 401) {
      memorySessionToken = null;
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const err = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      throw new ApiError(err.error || 'Failed to generate export file.', res.status, err.code);
    }
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    throw new ApiError(
      res.status === 404
        ? formatMissingApiError(currentOrigin, API_BASE_URL)
        : `Failed to generate export file (${res.status}).`,
      res.status,
    );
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

export type GeneratedDiagramPayload = SolutionDiagram;

export async function generateQuestionDiagram<TQuestion = unknown>(
  questionId: number,
  options?: { customPrompt?: string; visualMode?: SolutionVisualMode } | string,
): Promise<{
  question: TQuestion;
  diagram: GeneratedDiagramPayload;
  providerUsed?: string;
  modelUsed?: string;
  fallbackNotice?: string;
}> {
  const payload =
    typeof options === 'string'
      ? options
        ? { customPrompt: options }
        : {}
      : {
          ...(options?.customPrompt ? { customPrompt: options.customPrompt } : {}),
          ...(options?.visualMode ? { visualMode: options.visualMode } : {}),
        };
  return apiFetch<{
    question: TQuestion;
    diagram: GeneratedDiagramPayload;
    providerUsed?: string;
    modelUsed?: string;
    fallbackNotice?: string;
  }>(`/api/questions/${questionId}/diagram`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteQuestionDiagram<TQuestion = unknown>(
  questionId: number,
): Promise<{ question: TQuestion }> {
  return apiFetch<{ question: TQuestion }>(`/api/questions/${questionId}/diagram`, {
    method: 'DELETE',
  });
}

export async function generateStandaloneDiagram(payload: {
  questionText: string;
  correctAnswerText?: string;
  explanation?: string;
  subject?: string;
  topic?: string;
  language?: string;
  customPrompt?: string;
  visualMode?: SolutionVisualMode;
}): Promise<{
  diagram: GeneratedDiagramPayload;
  providerUsed?: string;
  modelUsed: string;
  fallbackNotice?: string;
}> {
  return apiFetch<{
    diagram: GeneratedDiagramPayload;
    providerUsed?: string;
    modelUsed: string;
    fallbackNotice?: string;
  }>('/api/diagrams/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
