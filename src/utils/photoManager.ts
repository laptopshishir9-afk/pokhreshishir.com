// Photo and School Logo manager using Cloud Firestore (`site_media/default`)
// plus existing bundled static assets in `public/assets/`.
// Spark-plan compatible: does NOT use Firebase Storage.
// SECURITY:
// - Writes require an authenticated admin session verified by Firestore Security Rules.
// - Never falls back to hardcoded passwords or localStorage-only "admin" auth.

import {
  auth,
  db,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  isFirebaseConfigured,
} from './firebase';
import {
  OperationType,
  getUserFriendlyFirestoreError,
  handleFirestoreError,
} from './firestoreErrors';
import {
  MAX_COMBINED_MEDIA_BYTES,
  MAX_DUAL_MEDIA_FIELD_LENGTH,
  getUtf8ByteLength,
} from './imageOptimizer';

const EVENT_NAME = 'shishir_photo_updated';
const SCHOOL_LOGO_EVENT = 'shishir_school_logo_updated';
const MEDIA_PATH = 'site_media/default';
const MAX_MEDIA_VALUE_LENGTH = MAX_DUAL_MEDIA_FIELD_LENGTH;

// Universal relative paths that work on GitHub Pages, preview, and production
const baseUrl =
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
    ? import.meta.env.BASE_URL
    : './';
const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

export const DEFAULT_PHOTO_PATHS = [
  `${prefix}assets/shishir-photo.jpg`,
  `${prefix}assets/shishir-photo.png`,
  `${prefix}assets/shishir-avatar.svg`,
  `${prefix}assets/profile.jpg`,
  './assets/shishir-photo.jpg',
  './assets/shishir-avatar.svg',
  'assets/shishir-photo.jpg',
];

export const DEFAULT_COLLEGE_LOGO_PATHS = [
  `${prefix}assets/college-logo.png`,
  `${prefix}assets/college-logo.jpg`,
  `${prefix}assets/everest-logo.svg`,
  `${prefix}assets/school-logo.png`,
  './assets/college-logo.png',
  './assets/everest-logo.svg',
  'assets/college-logo.png',
];

// In-memory cache only (populated from Firestore `site_media/default` when configured)
let cachedProfilePhoto: string | null = null;
let cachedSchoolLogo: string | null = null;
let initialFetchSucceeded = false;
let inFlightMediaFetch: Promise<boolean> | null = null;

const photoSubscribers = new Set<(url: string | null) => void>();
const logoSubscribers = new Set<(url: string | null) => void>();

function notifyPhotoSubscribers(url: string | null) {
  cachedProfilePhoto = url;
  photoSubscribers.forEach((cb) => {
    try {
      cb(url);
    } catch (e) {
      console.error('Error notifying photo subscriber', e);
    }
  });
}

function notifyLogoSubscribers(url: string | null) {
  cachedSchoolLogo = url;
  logoSubscribers.forEach((cb) => {
    try {
      cb(url);
    } catch (e) {
      console.error('Error notifying logo subscriber', e);
    }
  });
}

const SAFE_MEDIA_REGEX =
  /^(https:\/\/[^\s<>"']+|data:image\/(jpeg|png|webp);base64,.+)$/;
const SAFE_ASSET_PATH_REGEX = /^\.?\/assets\/[a-zA-Z0-9._\-/]+$/;
const ASSET_TRAVERSAL_REGEX = /\/\.\.(\/|$)/;

function isAllowedMediaValue(value: string): boolean {
  if (!value) return true;
  if (value.length > MAX_MEDIA_VALUE_LENGTH || getUtf8ByteLength(value) > MAX_MEDIA_VALUE_LENGTH) {
    return false;
  }
  if (SAFE_MEDIA_REGEX.test(value)) return true;
  return SAFE_ASSET_PATH_REGEX.test(value) && !ASSET_TRAVERSAL_REGEX.test(value);
}

async function fetchMediaOnce(): Promise<boolean> {
  if (initialFetchSucceeded) return true;
  if (!isFirebaseConfigured || !db || typeof window === 'undefined') {
    return false;
  }
  if (inFlightMediaFetch) {
    return inFlightMediaFetch;
  }

  inFlightMediaFetch = (async () => {
    try {
      const snap = await getDoc(doc(db, 'site_media', 'default'));
      if (snap.exists()) {
        const data = snap.data() as { ownerPhoto?: string; collegeLogo?: string };
        if (data.ownerPhoto && isAllowedMediaValue(data.ownerPhoto)) {
          notifyPhotoSubscribers(data.ownerPhoto);
          window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: data.ownerPhoto }));
        }
        if (data.collegeLogo && isAllowedMediaValue(data.collegeLogo)) {
          notifyLogoSubscribers(data.collegeLogo);
          window.dispatchEvent(new CustomEvent(SCHOOL_LOGO_EVENT, { detail: data.collegeLogo }));
        }
      }
      initialFetchSucceeded = true;
      return true;
    } catch (err) {
      console.warn(
        'Firestore media fetch fell back to bundled assets:',
        getUserFriendlyFirestoreError(err, 'Unable to load saved media.')
      );
      return false;
    } finally {
      inFlightMediaFetch = null;
    }
  })();

  return inFlightMediaFetch;
}

export function retryMediaFetch(): Promise<boolean> {
  return fetchMediaOnce();
}

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  void fetchMediaOnce();
}

// ---------------------------------------------------------------------------
// PROFILE PHOTO METHODS
// ---------------------------------------------------------------------------

export function getStoredProfilePhoto(): string | null {
  return cachedProfilePhoto;
}

export async function saveStoredProfilePhoto(
  value: string
): Promise<{ success: boolean; error?: string }> {
  if (!isFirebaseConfigured || !db) {
    return {
      success: false,
      error: 'Firebase is not configured yet. Add your VITE_FIREBASE_* values to .env.local.',
    };
  }
  const uid = auth?.currentUser?.uid;
  if (!uid) {
    return {
      success: false,
      error: 'Sign in with Google as an authorized admin before saving media.',
    };
  }
  if (!isAllowedMediaValue(value)) {
    return {
      success: false,
      error:
        'Image must be a valid https:// URL, /assets/ path, or compressed JPEG/PNG/WebP under 450 KB so both images fit in Firestore.',
    };
  }
  if (
    cachedSchoolLogo &&
    getUtf8ByteLength(value) + getUtf8ByteLength(cachedSchoolLogo) > MAX_COMBINED_MEDIA_BYTES
  ) {
    return {
      success: false,
      error: 'Combined profile photo and college logo size exceeds the safe Firestore document limit.',
    };
  }

  try {
    await setDoc(
      doc(db, 'site_media', 'default'),
      {
        ownerPhoto: value,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
      { merge: true }
    );
    notifyPhotoSubscribers(value || null);
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: value || null }));
    return { success: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, MEDIA_PATH);
    } catch (wrapped) {
      return {
        success: false,
        error:
          wrapped instanceof Error
            ? wrapped.message
            : getUserFriendlyFirestoreError(err, 'Failed to save photo.'),
      };
    }
  }
}

export async function removeStoredProfilePhoto(): Promise<{ success: boolean; error?: string }> {
  return saveStoredProfilePhoto('');
}

export function subscribeProfilePhoto(
  callback: (photoUrl: string | null) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  photoSubscribers.add(callback);

  if (cachedProfilePhoto) {
    callback(cachedProfilePhoto);
  } else if (isFirebaseConfigured && !initialFetchSucceeded) {
    void fetchMediaOnce();
  }

  const handleUpdate = (e: Event) => {
    const customEvent = e as CustomEvent<string | null>;
    callback(customEvent.detail || null);
  };

  window.addEventListener(EVENT_NAME, handleUpdate);

  return () => {
    photoSubscribers.delete(callback);
    window.removeEventListener(EVENT_NAME, handleUpdate);
  };
}

// ---------------------------------------------------------------------------
// COLLEGE / SCHOOL LOGO METHODS
// ---------------------------------------------------------------------------

export function getStoredSchoolLogo(): string | null {
  return cachedSchoolLogo;
}

export async function saveStoredSchoolLogo(
  value: string
): Promise<{ success: boolean; error?: string }> {
  if (!isFirebaseConfigured || !db) {
    return {
      success: false,
      error: 'Firebase is not configured yet. Add your VITE_FIREBASE_* values to .env.local.',
    };
  }
  const uid = auth?.currentUser?.uid;
  if (!uid) {
    return {
      success: false,
      error: 'Sign in with Google as an authorized admin before saving media.',
    };
  }
  if (!isAllowedMediaValue(value)) {
    return {
      success: false,
      error:
        'Logo must be a valid https:// URL or a compressed JPEG/PNG/WebP under 450 KB so both images fit in Firestore.',
    };
  }
  if (
    cachedProfilePhoto &&
    getUtf8ByteLength(value) + getUtf8ByteLength(cachedProfilePhoto) > MAX_COMBINED_MEDIA_BYTES
  ) {
    return {
      success: false,
      error: 'Combined profile photo and college logo size exceeds the safe Firestore document limit.',
    };
  }

  try {
    await setDoc(
      doc(db, 'site_media', 'default'),
      {
        collegeLogo: value,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
      { merge: true }
    );
    notifyLogoSubscribers(value || null);
    window.dispatchEvent(new CustomEvent(SCHOOL_LOGO_EVENT, { detail: value || null }));
    return { success: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, MEDIA_PATH);
    } catch (wrapped) {
      return {
        success: false,
        error:
          wrapped instanceof Error
            ? wrapped.message
            : getUserFriendlyFirestoreError(err, 'Failed to save logo.'),
      };
    }
  }
}

export async function removeStoredSchoolLogo(): Promise<{ success: boolean; error?: string }> {
  return saveStoredSchoolLogo('');
}

export function subscribeSchoolLogo(
  callback: (logoUrl: string | null) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  logoSubscribers.add(callback);

  if (cachedSchoolLogo) {
    callback(cachedSchoolLogo);
  } else if (isFirebaseConfigured && !initialFetchSucceeded) {
    void fetchMediaOnce();
  }

  const handleUpdate = (e: Event) => {
    const customEvent = e as CustomEvent<string | null>;
    callback(customEvent.detail || null);
  };

  window.addEventListener(SCHOOL_LOGO_EVENT, handleUpdate);

  return () => {
    logoSubscribers.delete(callback);
    window.removeEventListener(SCHOOL_LOGO_EVENT, handleUpdate);
  };
}

export function downloadDataUrlFile(dataUrl: string, fileName: string): void {
  if (typeof window === 'undefined') return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export { optimizeImageForUpload as compressImage } from './imageOptimizer';
