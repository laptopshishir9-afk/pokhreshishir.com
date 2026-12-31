// Visitor messages service backed by Cloud Firestore (`visitor_messages`).
// SECURITY:
// - All hardcoded admin passwords and localStorage/sessionStorage auth tokens have been removed.
// - Visitors may only CREATE validated messages (enforced by Firestore Security Rules).
// - Reading, updating, and deleting messages requires an authorized Firebase Admin session
//   verified against `/admins/{uid}` in Firestore Security Rules.

import {
  db,
  doc,
  setDoc,
  collection,
  onSnapshot,
  deleteDoc,
  updateDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  isFirebaseConfigured,
  Timestamp,
} from './firebase';
import {
  OperationType,
  getUserFriendlyFirestoreError,
  handleFirestoreError,
} from './firestoreErrors';

export interface VisitorMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt?: Timestamp | number | null;
  read: boolean;
  replied: boolean;
}

const COLLECTION_NAME = 'visitor_messages';

export function formatMessageTimestamp(
  value: Timestamp | { seconds: number } | number | null | undefined
): string {
  if (!value) return 'Just now';
  if (typeof value === 'number') {
    return new Date(value).toLocaleString();
  }
  if (value instanceof Timestamp) {
    return value.toDate().toLocaleString();
  }
  if (typeof value === 'object' && 'seconds' in value && typeof value.seconds === 'number') {
    return new Date(value.seconds * 1000).toLocaleString();
  }
  return 'Just now';
}

/**
 * Public create: anyone visiting the portfolio can submit a contact inquiry.
 * Strict field keys, types, and length limits match `firestore.rules`.
 */
export async function saveVisitorMessage(msg: {
  name: string;
  email: string;
  subject?: string;
  message: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const cleanName = msg.name.trim();
  const cleanEmail = msg.email.trim();
  const cleanSubject = (msg.subject?.trim() || 'General Inquiry').slice(0, 160);
  const cleanMessage = msg.message.trim();

  if (!cleanName || cleanName.length > 120) {
    return { success: false, error: 'Please enter a valid name (1–120 characters).' };
  }
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (cleanEmail && (cleanEmail.length < 5 || cleanEmail.length > 160 || !emailRegex.test(cleanEmail))) {
    return { success: false, error: 'Please enter a valid email address or leave it blank.' };
  }
  if (!cleanMessage || cleanMessage.length > 4000) {
    return { success: false, error: 'Please enter a message (1–4000 characters).' };
  }

  if (!isFirebaseConfigured || !db) {
    return {
      success: false,
      error:
        'Firebase is not connected yet. Please add your Web App config to .env.local, or use the Email button below.',
    };
  }

  const id = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const path = `${COLLECTION_NAME}/${id}`;

  try {
    await setDoc(doc(db, COLLECTION_NAME, id), {
      name: cleanName,
      email: cleanEmail,
      subject: cleanSubject,
      message: cleanMessage,
      createdAt: serverTimestamp(),
      read: false,
      replied: false,
    });
    return { success: true, messageId: id };
  } catch (error) {
    console.error('Failed to submit visitor message:', {
      code:
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : undefined,
    });
    const message = getUserFriendlyFirestoreError(
      error,
      'Could not send message. Please check your connection or use the Email option.'
    );
    return { success: false, error: message };
  }
}

/**
 * Admin-only real-time listener. Call ONLY after verifying `status === 'authorized_admin'`.
 */
export function subscribeAdminVisitorMessages(
  onUpdate: (messages: VisitorMessage[]) => void,
  onError?: (error: Error) => void,
  maxItems = 50
): () => void {
  if (!isFirebaseConfigured || !db) {
    onUpdate([]);
    return () => {};
  }

  const clampedLimit = Math.max(
    1,
    Math.min(Math.floor(Number.isFinite(maxItems) ? maxItems : 50), 100)
  );
  const messagesQuery = query(
    collection(db, COLLECTION_NAME),
    orderBy('createdAt', 'desc'),
    limit(clampedLimit)
  );

  return onSnapshot(
    messagesQuery,
    (snapshot) => {
      const list: VisitorMessage[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<VisitorMessage, 'id'>;
        return {
          id: docSnap.id,
          name: data.name || '',
          email: data.email || '',
          subject: data.subject || 'General Inquiry',
          message: data.message || '',
          createdAt: data.createdAt ?? null,
          read: Boolean(data.read),
          replied: Boolean(data.replied),
        };
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      } catch (wrapped) {
        if (onError) {
          onError(
            new Error(
              wrapped instanceof Error
                ? wrapped.message
                : getUserFriendlyFirestoreError(
                    error,
                    'Unable to load visitor messages right now.'
                  )
            )
          );
        }
      }
    }
  );
}

export async function toggleMessageRead(
  messageId: string,
  nextRead: boolean
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const path = `${COLLECTION_NAME}/${messageId}`;
  try {
    await updateDoc(doc(db, COLLECTION_NAME, messageId), { read: nextRead });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markMessageAsReplied(messageId: string): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const path = `${COLLECTION_NAME}/${messageId}`;
  try {
    await updateDoc(doc(db, COLLECTION_NAME, messageId), {
      replied: true,
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVisitorMessage(messageId: string): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const path = `${COLLECTION_NAME}/${messageId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
