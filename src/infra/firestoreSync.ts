import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type { CabinetState } from '../domain/types';
import { getFirebaseServices } from './firebase';

export const DBM_WORKSPACE_ID = 'cabinet_dbm_workspace';

export const DBM_AUTHORIZED_EMAILS = [
  'e.boyer@delrueboyermarien.com',
  'l.marien@delrueboyermarien.com',
  'b.delrue@delrueboyermarien.com',
  'avocats@delrueboyermarien.com',
  'locollinet@gmail.com',
] as const;

export function isAuthorizedDbmEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized.endsWith('@delrueboyermarien.com')) return true;
  return (DBM_AUTHORIZED_EMAILS as readonly string[]).includes(normalized);
}

function sanitizeForFirestore(val: unknown): unknown {
  if (val === undefined) return null;
  if (val === null) return null;
  if (typeof val === 'number' && !Number.isFinite(val)) return null;
  if (Array.isArray(val)) return val.map((item) => sanitizeForFirestore(item));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out;
  }
  return val;
}

export async function loadCabinetStateFromFirestore(): Promise<CabinetState | null> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) return null;

  const ref = doc(services.db, 'workspaces', DBM_WORKSPACE_ID, 'state', 'current');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  if (!data || !Array.isArray(data.dossiers)) return null;
  return data as unknown as CabinetState;
}

export async function pushCabinetStateToFirestore(state: CabinetState): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) return;

  const ref = doc(services.db, 'workspaces', DBM_WORKSPACE_ID, 'state', 'current');
  const clean = sanitizeForFirestore(state) as Record<string, unknown>;
  await setDoc(
    ref,
    {
      ...clean,
      workspaceId: DBM_WORKSPACE_ID,
      updatedByUid: services.auth.currentUser.uid,
      updatedByEmail: services.auth.currentUser.email || null,
      cloudSyncedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export function subscribeCabinetStateFromFirestore(
  onUpdate: (state: CabinetState) => void
): Unsubscribe | null {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) return null;

  const ref = doc(services.db, 'workspaces', DBM_WORKSPACE_ID, 'state', 'current');
  return onSnapshot(ref, (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();
    if (data && Array.isArray(data.dossiers)) {
      onUpdate(data as unknown as CabinetState);
    }
  });
}
