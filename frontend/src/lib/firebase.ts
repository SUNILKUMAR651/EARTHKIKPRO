import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

declare global {
  interface Window {
    recaptchaVerifier?: RecaptchaVerifier;
    confirmationResult?: ConfirmationResult;
  }
}

const env = import.meta.env || {};

export const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY as string | undefined) || 'AIzaSyBxPaQw_EUB5dPVEnfDvrp0JsGReIvC9vo',
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) || 'earthkikpro.firebaseapp.com',
  projectId: (env.VITE_FIREBASE_PROJECT_ID as string | undefined) || 'earthkikpro',
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined) || 'earthkikpro.firebasestorage.app',
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined) || '418844022607',
  appId: (env.VITE_FIREBASE_APP_ID as string | undefined) || '1:418844022607:web:8fbad2b773891d080fd73a',
};

// Initialize Firebase
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const firestoreDb = getFirestore(app);

// 1. Google (Gmail) Login
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const loginWithGoogle = async (): Promise<User> => {
  const result = await signInWithPopup(auth, googleAuthProvider);
  return result.user;
};

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

// 2. Indian Mobile Number (+91) OTP Helpers
export const resetPhoneRecaptcha = () => {
  if (typeof window === 'undefined') return;
  if (window.recaptchaVerifier) {
    try {
      window.recaptchaVerifier.clear();
    } catch {
      // Ignore already-cleared widget
    }
    window.recaptchaVerifier = undefined;
  }
  const container = document.getElementById('recaptcha-container');
  if (container) {
    container.innerHTML = '';
  }
};

export const sendPhoneOTP = async (phoneNumber: string): Promise<boolean> => {
  try {
    if (typeof window === 'undefined') {
      throw new Error('Phone OTP verification is only available in the browser.');
    }
    if (!window.recaptchaVerifier) {
      window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
        size: 'invisible',
      });
    }
    // phoneNumber format: "+91XXXXXXXXXX"
    const confirmationResult = await signInWithPhoneNumber(
      auth,
      phoneNumber,
      window.recaptchaVerifier,
    );
    window.confirmationResult = confirmationResult;
    return true;
  } catch (error) {
    // Clear stale reCAPTCHA instance so user can immediately retry without page reload
    resetPhoneRecaptcha();
    throw error;
  }
};

// 3. Verify 6-digit OTP to complete Login
export const verifyPhoneOTP = async (otpCode: string): Promise<User> => {
  if (typeof window === 'undefined' || !window.confirmationResult) {
    throw new Error('Missing confirmationResult. Please request a new OTP first.');
  }
  const result = await window.confirmationResult.confirm(otpCode);
  window.confirmationResult = undefined;
  resetPhoneRecaptcha();
  return result.user;
};

export const logOutFirebase = () => {
  if (typeof window !== 'undefined') {
    window.confirmationResult = undefined;
  }
  resetPhoneRecaptcha();
  return signOut(auth);
};

export const FIREBASE_META = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: '(default)',
  authDomain: firebaseConfig.authDomain,
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
    return true;
  } catch {
    return true;
  }
}
