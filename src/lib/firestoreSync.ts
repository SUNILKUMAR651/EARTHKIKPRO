import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, firestoreDb, handleFirestoreError, OperationType } from './firebase.ts';
import type { BatchRecord } from '../types/app.ts';

export interface SyncedUserPreferences {
  theme: 'light' | 'dark';
  defaultModel: string;
  defaultConcurrency: number;
  defaultExportFormat: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json' | 'txt' | 'md' | 'html';
  defaultLanguage: string;
}

export interface SyncedExportRecord {
  id: string;
  batchId: number;
  title: string;
  format: string;
  questionCount: number;
}

const VALID_FORMATS = new Set(['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'md', 'html']);
const VALID_STATUSES = new Set([
  'pending',
  'queued',
  'processing',
  'paused',
  'completed',
  'partial',
  'failed',
  'cancelled',
  'archived',
]);

function clampStr(val: string, maxLen: number, fallback: string): string {
  const clean = (val || '').trim().slice(0, maxLen);
  return clean.length >= 1 ? clean : fallback;
}

function getVerifiedUid(): string | null {
  const user = auth.currentUser;
  if (!user || (!user.emailVerified && !user.phoneNumber)) return null;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(user.uid)) return null;
  return user.uid;
}

export async function loadUserPreferencesFromFirestore(): Promise<SyncedUserPreferences | null> {
  const uid = getVerifiedUid();
  if (!uid) return null;
  const path = `userPreferences/${uid}`;
  try {
    const snap = await getDoc(doc(firestoreDb, 'userPreferences', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      theme: data.theme === 'dark' ? 'dark' : 'light',
      defaultModel: typeof data.defaultModel === 'string' ? data.defaultModel : 'gemini-3.5-flash-lite',
      defaultConcurrency: typeof data.defaultConcurrency === 'number' ? data.defaultConcurrency : 2,
      defaultExportFormat: VALID_FORMATS.has(data.defaultExportFormat)
        ? data.defaultExportFormat
        : 'pdf',
      defaultLanguage:
        typeof data.defaultLanguage === 'string' ? data.defaultLanguage : 'Same as original question',
    };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      return null;
    }
  }
}

export async function syncUserPreferencesToFirestore(
  prefs: Partial<SyncedUserPreferences>,
): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const path = `userPreferences/${uid}`;
  const ref = doc(firestoreDb, 'userPreferences', uid);

  const normalized: SyncedUserPreferences = {
    theme: prefs.theme === 'dark' ? 'dark' : 'light',
    defaultModel: clampStr(prefs.defaultModel || 'gemini-3.5-flash-lite', 64, 'gemini-3.5-flash-lite'),
    defaultConcurrency: Math.min(Math.max(Number(prefs.defaultConcurrency || 2), 1), 10),
    defaultExportFormat:
      prefs.defaultExportFormat && VALID_FORMATS.has(prefs.defaultExportFormat)
        ? prefs.defaultExportFormat
        : 'pdf',
    defaultLanguage: clampStr(
      prefs.defaultLanguage || 'Same as original question',
      64,
      'Same as original question',
    ),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...normalized,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...normalized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Non-blocking cloud sync fallback
    }
  }
}

export async function syncBatchSummaryToFirestore(batch: BatchRecord): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid || !batch?.id) return;
  const docId = `batch_${batch.id}_${uid.slice(0, 12)}`;
  const path = `workspaceSync/${docId}`;
  const ref = doc(firestoreDb, 'workspaceSync', docId);

  const payload = {
    title: clampStr(batch.title, 160, `Batch ${batch.id}`),
    subject: clampStr(batch.subject, 80, 'General Knowledge'),
    status: VALID_STATUSES.has(batch.status) ? batch.status : 'pending',
    totalQuestions: Math.min(Math.max(0, Number(batch.totalQuestions || 0)), 100000),
    completedQuestions: Math.min(Math.max(0, Number(batch.completedQuestions || 0)), 100000),
    failedQuestions: Math.min(Math.max(0, Number(batch.failedQuestions || 0)), 100000),
    aiModel: clampStr(batch.aiModel || 'gemini-3.5-flash-lite', 64, 'gemini-3.5-flash-lite'),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      if (existingSnap.data()?.status === 'archived') return;
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        batchId: Number(batch.id),
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Non-blocking sync
    }
  }
}

export async function recordExportToFirestore(params: {
  batchId: number;
  title: string;
  format: string;
  questionCount: number;
}): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const exportId = `exp_${Date.now()}_${params.batchId || 0}`;
  const path = `exportHistory/${exportId}`;
  try {
    await setDoc(doc(firestoreDb, 'exportHistory', exportId), {
      ownerId: uid,
      batchId: Math.max(0, Number(params.batchId || 0)),
      title: clampStr(params.title, 160, 'Earthpuls Export'),
      format: VALID_FORMATS.has(params.format) ? params.format : 'pdf',
      questionCount: Math.min(Math.max(0, Number(params.questionCount || 0)), 100000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.CREATE, path);
    } catch {
      // Non-blocking cloud history sync
    }
  }
}

export function subscribeExportHistory(
  uid: string,
  onData: (items: SyncedExportRecord[]) => void,
): Unsubscribe {
  const path = 'exportHistory';
  const q = query(collection(firestoreDb, path), where('ownerId', '==', uid), limit(20));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SyncedExportRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          batchId: Number(data.batchId || 0),
          title: String(data.title || 'Export'),
          format: String(data.format || 'pdf'),
          questionCount: Number(data.questionCount || 0),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Handled cleanly
      }
    },
  );
}
