import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import appletConfig from '../../firebase-applet-config.json';

export interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function readEnvConfig(): FirebaseRuntimeConfig | null {
  const env = (import.meta as any)?.env || {};
  const apiKey = env.VITE_FIREBASE_API_KEY?.trim();
  const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();
  const appId = env.VITE_FIREBASE_APP_ID?.trim();

  if (apiKey && authDomain && projectId && appId) {
    return {
      apiKey,
      authDomain,
      projectId,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || undefined,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || undefined,
      appId,
      firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID?.trim() || undefined,
    };
  }

  if (env.MODE === 'test') {
    return null;
  }

  const fallback = appletConfig as Partial<FirebaseRuntimeConfig>;
  if (fallback.apiKey && fallback.authDomain && fallback.projectId && fallback.appId) {
    return {
      apiKey: fallback.apiKey,
      authDomain: fallback.authDomain,
      projectId: fallback.projectId,
      storageBucket: fallback.storageBucket,
      messagingSenderId: fallback.messagingSenderId,
      appId: fallback.appId,
      firestoreDatabaseId: fallback.firestoreDatabaseId,
    };
  }

  return null;
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function isFirebaseConfigured(): boolean {
  return readEnvConfig() !== null;
}

export function getFirebaseServices(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  const cfg = readEnvConfig();
  if (!cfg) return null;

  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
    cachedAuth = getAuth(cachedApp);
    cachedDb = cfg.firestoreDatabaseId
      ? getFirestore(cachedApp, cfg.firestoreDatabaseId)
      : getFirestore(cachedApp);
  }

  return {
    app: cachedApp,
    auth: cachedAuth!,
    db: cachedDb!,
  };
}

export async function signInWithCabinetGoogle(): Promise<User | null> {
  const services = getFirebaseServices();
  if (!services) return null;
  const provider = new GoogleAuthProvider();
  const result = await signInWithPopup(services.auth, provider);
  return result.user;
}

export async function signOutCabinet(): Promise<void> {
  const services = getFirebaseServices();
  if (!services) return;
  await signOut(services.auth);
}
