import { auth } from '../firebase';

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
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const currentUser = auth?.currentUser ?? null;
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function getUserFriendlyFirestoreError(
  error: unknown,
  fallbackMessage = 'A database error occurred. Please try again.'
): string {
  const rawMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const lower = rawMessage.toLowerCase();

  if (code.includes('permission-denied') || lower.includes('permission')) {
    return 'You do not have permission to perform this action right now.';
  }
  if (code.includes('unauthenticated') || lower.includes('unauthenticated')) {
    return 'Please sign in again to continue.';
  }
  if (
    code.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('offline') ||
    lower.includes('network')
  ) {
    return 'Unable to reach the database. Please check your internet connection and try again.';
  }
  if (code.includes('resource-exhausted') || lower.includes('quota')) {
    return 'Database usage limit reached temporarily. Please try again later.';
  }
  if (code.includes('deadline-exceeded') || lower.includes('timeout')) {
    return 'The request timed out. Please try again.';
  }
  if (code.includes('invalid-argument') || lower.includes('exceeds maximum')) {
    return 'The submitted data could not be accepted because it is invalid or too large.';
  }
  if (code.includes('not-found') || lower.includes('not found')) {
    return 'The requested record could not be found.';
  }
  if (code.includes('failed-precondition') || lower.includes('requires an index')) {
    return 'This database query requires a configuration update in Firebase Console.';
  }

  return fallbackMessage;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  // Keep internal diagnostics in console only (never expose UID, email, or JSON in thrown UI errors)
  console.error('Firestore Error:', {
    operationType: errInfo.operationType,
    path: errInfo.path,
    error: errInfo.error,
    isSignedIn: Boolean(errInfo.authInfo.userId),
    emailVerified: errInfo.authInfo.emailVerified,
  });
  throw new Error(getUserFriendlyFirestoreError(error));
}
