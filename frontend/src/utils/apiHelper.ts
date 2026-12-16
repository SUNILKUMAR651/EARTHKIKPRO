export function normalizeApiBaseUrl(raw?: string | null): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

export function buildApiUrlFromBase(apiBaseUrl: string, path: string): string {
  const base = normalizeApiBaseUrl(apiBaseUrl);
  if (!base || !path.startsWith('/')) return path;
  return `${base}${path}`;
}

/**
 * Returns true when an HTTP response is a proxy/cold-start failure that never
 * reached our JSON Express API (e.g. non-JSON 404/502/503/504 during server restart).
 */
export function isTransientNonJsonGatewayError(status: number, contentType: string): boolean {
  const isJson = contentType.toLowerCase().includes('application/json');
  if (isJson) return false;
  return status === 404 || status === 502 || status === 503 || status === 504;
}

export function formatMissingApiError(origin: string, apiBaseUrl: string): string {
  const host = origin.toLowerCase();
  const isStaticDeploy =
    host.includes('vercel.app') ||
    host.includes('netlify.app') ||
    host.includes('github.io') ||
    host.includes('web.app') ||
    host.includes('firebaseapp.com') ||
    host.includes(':5173') ||
    host.includes(':4173');

  if (isStaticDeploy && !normalizeApiBaseUrl(apiBaseUrl)) {
    return 'Backend API is not connected to this frontend URL (404). Set VITE_API_BASE_URL to your deployed backend URL (or run the backend server on port 4000 locally).';
  }

  return `API server is unavailable on ${origin || 'this URL'} (404). Please reload the app preview or open the live backend-enabled app URL and try again.`;
}
