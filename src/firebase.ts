// Unified Firebase initialization for the `shishir-pokhrel` project (Spark free plan).
// Uses public Web App config from Vite environment variables (`.env.local`).
// Firebase Storage is intentionally NOT used to keep the project 100% Spark-plan compatible.

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  messagingSenderId: string;
  appId: string;
}

const env = import.meta.env;

const firebaseConfig: FirebaseWebConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (env.VITE_FIREBASE_APP_ID || '').trim(),
};

/**
 * True only when all required public Firebase Web App config values are supplied.
 * Never falls back to hardcoded keys or a different project.
 */
export const isFirebaseConfigured: boolean = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.messagingSenderId &&
    firebaseConfig.appId
);

export const configuredProjectId: string = firebaseConfig.projectId || 'shishir-pokhrel';

export let app: FirebaseApp | null = null;
export let auth: Auth | null = null;
export let db: Firestore | null = null;
export let googleProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
  auth = getAuth(app);
  // Connects to the `(default)` Firestore database created in Production mode
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

let connectionTested = false;

/**
 * Lightweight startup check to detect misconfigured Firebase keys or offline client state.
 * Permission-denied on the default-deny probe path confirms Firestore IS reachable.
 */
export async function testConnection(): Promise<{
  configured: boolean;
  reachable: boolean;
  error?: string;
}> {
  if (!isFirebaseConfigured || !db) {
    return {
      configured: false,
      reachable: false,
      error: 'Firebase Web App configuration (.env.local) is missing.',
    };
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { configured: true, reachable: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration in .env.local.');
      return { configured: true, reachable: false, error: message };
    }
    // A permission-denied response proves Firestore responded over the network
    if (message.toLowerCase().includes('permission')) {
      return { configured: true, reachable: true };
    }
    return { configured: true, reachable: false, error: message };
  }
}

if (typeof window !== 'undefined' && isFirebaseConfigured && !connectionTested) {
  connectionTested = true;
  void testConnection();
}

export function requireFirestore(): Firestore {
  if (!db) {
    throw new Error(
      'Firebase Firestore is not configured yet. Add your VITE_FIREBASE_* values to .env.local.'
    );
  }
  return db;
}

export function requireAuth(): Auth {
  if (!auth) {
    throw new Error(
      'Firebase Authentication is not configured yet. Add your VITE_FIREBASE_* values to .env.local.'
    );
  }
  return auth;
}
