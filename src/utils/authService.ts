// Firebase Google Authentication & Firestore-verified admin authorization service.
// SECURITY:
// - Zero hardcoded passwords or client-side bypass tokens in localStorage/sessionStorage.
// - No admin UID is invented or hardcoded here.
// - Admin status is verified ONLY by checking `/admins/{uid}` in Firestore, which is
//   enforced server-side by Firestore Security Rules.

import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider, isFirebaseConfigured } from '../firebase';

function getAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code || '').trim().toLowerCase();
  }
  return '';
}

export function getUserFriendlyAuthError(
  error: unknown,
  fallbackMessage = 'Authentication failed. Please try again.'
): string {
  const code = getAuthErrorCode(error);
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup request was cancelled. Please try again.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet in Firebase Authentication → Settings → Authorized domains.';
    case 'auth/network-request-failed':
      return 'Unable to reach the authentication service. Please check your internet connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-in is not enabled in Firebase Authentication settings.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'Authentication configuration error. Please check your Firebase Web App settings.';
    default:
      return fallbackMessage;
  }
}

function logDevAuthDiagnostic(context: string, error: unknown): void {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV) {
    const code = getAuthErrorCode(error);
    console.warn(context, code ? { code } : { code: 'unknown' });
  }
}

export type AdminAuthStatus =
  | 'unconfigured'
  | 'loading'
  | 'signed_out'
  | 'pending_admin'
  | 'authorized_admin';

export interface AdminAuthState {
  status: AdminAuthStatus;
  user: User | null;
  isAdmin: boolean;
  error: string | null;
}

/**
 * Checks Firestore `/admins/{uid}` to confirm whether the signed-in user is authorized.
 * Client SDK writes to `/admins` are blocked by Firestore Security Rules; only the project
 * owner in Firebase Console (or server Admin SDK) can create an admin document.
 */
export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !db || !isFirebaseConfigured) return false;
  if (!user.emailVerified) return false;

  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    if (!snap.exists()) return false;
    return snap.data()?.role === 'admin';
  } catch (error) {
    // Expected if `/admins/{uid}` rules have not yet been published or deny access
    logDevAuthDiagnostic('Admin authorization check did not pass:', error);
    return false;
  }
}

export function subscribeAdminAuth(
  callback: (state: AdminAuthState) => void
): () => void {
  if (!isFirebaseConfigured || !auth) {
    callback({
      status: 'unconfigured',
      user: null,
      isAdmin: false,
      error: null,
    });
    return () => {};
  }

  callback({
    status: 'loading',
    user: null,
    isAdmin: false,
    error: null,
  });

  let authCheckVersion = 0;
  let isUnsubscribed = false;

  const unsubscribe = onAuthStateChanged(
    auth,
    async (user) => {
      const currentVersion = ++authCheckVersion;

      if (!user) {
        if (!isUnsubscribed) {
          callback({
            status: 'signed_out',
            user: null,
            isAdmin: false,
            error: null,
          });
        }
        return;
      }

      const isAdmin = await checkUserIsAdmin(user);
      if (
        isUnsubscribed ||
        currentVersion !== authCheckVersion ||
        auth?.currentUser?.uid !== user.uid
      ) {
        return;
      }

      callback({
        status: isAdmin ? 'authorized_admin' : 'pending_admin',
        user,
        isAdmin,
        error: null,
      });
    },
    (error) => {
      authCheckVersion++;
      logDevAuthDiagnostic('Auth state listener error:', error);
      if (isUnsubscribed) return;
      callback({
        status: 'signed_out',
        user: null,
        isAdmin: false,
        error: getUserFriendlyAuthError(
          error,
          'Authentication session error. Please sign in again.'
        ),
      });
    }
  );

  return () => {
    isUnsubscribed = true;
    authCheckVersion++;
    unsubscribe();
  };
}

export async function signInWithGoogle(): Promise<{
  success: boolean;
  user?: User;
  isAdmin?: boolean;
  error?: string;
}> {
  if (!isFirebaseConfigured || !auth || !googleProvider) {
    return {
      success: false,
      error:
        'Firebase is not configured yet. Add your VITE_FIREBASE_* values to .env.local first.',
    };
  }

  try {
    const result = await signInWithPopup(auth, googleProvider);
    const isAdmin = await checkUserIsAdmin(result.user);
    return { success: true, user: result.user, isAdmin };
  } catch (error) {
    logDevAuthDiagnostic('Google Sign-in failed:', error);
    return {
      success: false,
      error: getUserFriendlyAuthError(error, 'Google Sign-in failed. Please try again.'),
    };
  }
}

export async function signOutAdmin(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export function getCurrentAuthUser(): User | null {
  return auth?.currentUser ?? null;
}
