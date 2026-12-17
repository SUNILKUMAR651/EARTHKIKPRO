import { cert, getApp, getApps, initializeApp, type AppOptions } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const FIREBASE_PROJECT_ID =
  process.env['FIREBASE_PROJECT_ID']?.trim() ||
  process.env['VITE_FIREBASE_PROJECT_ID']?.trim() ||
  'earthkikpro';

function buildAdminOptions(): AppOptions {
  const options: AppOptions = {
    projectId: FIREBASE_PROJECT_ID,
  };

  const serviceAccountRaw = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  if (serviceAccountRaw) {
    try {
      const parsed = JSON.parse(serviceAccountRaw);
      options.credential = cert(parsed);
    } catch (err) {
      console.warn(
        'Invalid FIREBASE_SERVICE_ACCOUNT_JSON format; falling back to projectId-only token verification:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  return options;
}

const adminApp = getApps().length ? getApp() : initializeApp(buildAdminOptions());

export const adminAuth = getAuth(adminApp);
