import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const FIREBASE_PROJECT_ID = 'earthkikpro';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: FIREBASE_PROJECT_ID,
    });

export const adminAuth = getAuth(adminApp);
