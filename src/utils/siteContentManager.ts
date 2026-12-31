// Centralized Website Text & Content Manager with Cloud Firestore Sync.
// Falls back cleanly to DEFAULT_SITE_CONTENT until `.env.local` is configured.
// Admin writes require an authenticated user verified against `/admins/{uid}` in Firestore rules.

import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../firebase';
import {
  OperationType,
  getUserFriendlyFirestoreError,
  handleFirestoreError,
} from './firestoreErrors';

export interface SiteContent {
  heroPrefix: string;
  heroName: string;
  heroSubtitle: string;
  heroIntro: string;
  schoolName: string;
  schoolLocation: string;
  academicMilestone: string;
  futureGoal: string;
  aboutStory: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export const DEFAULT_SITE_CONTENT: SiteContent = {
  heroPrefix: "Hi, I’m ",
  heroName: "Shishir Pokhrel",
  heroSubtitle: "CLASS 11 COMPUTER SCIENCE STUDENT • BUTWAL, NEPAL",
  heroIntro:
    "I am a Class 11 Computer Science student studying at Everest English Boarding Secondary School. I live in Jitgadhi, Butwal-13, Rupandehi, Nepal. I am passionate about technology, coding websites, learning algorithms, and creative video editing.",
  schoolName: "Everest English Boarding Secondary School",
  schoolLocation: "Jitgadhi, Butwal-13, Rupandehi, Nepal",
  academicMilestone: "Passed SEE Examination with A+",
  futureGoal:
    "To become a highly skilled Software Engineer, creating scalable software applications, modern websites, and impactful technological solutions.",
  aboutStory:
    "My journey began with a natural curiosity for how computers work and how ideas can be turned into interactive software. Every day, I practice coding, study computer science fundamentals, and explore modern web development.",
};

const CONTENT_EVENT = 'shishir_content_updated_event';
const CONTENT_PATH = 'site_content/default';

let currentContent: SiteContent = { ...DEFAULT_SITE_CONTENT };
let initialFetchSucceeded = false;
let inFlightContentFetch: Promise<boolean> | null = null;

async function fetchInitialSiteContent(): Promise<boolean> {
  if (initialFetchSucceeded) return true;
  if (!isFirebaseConfigured || !db || typeof window === 'undefined') return false;
  if (inFlightContentFetch) return inFlightContentFetch;

  inFlightContentFetch = (async () => {
    try {
      const snap = await getDoc(doc(db, 'site_content', 'default'));
      if (snap.exists()) {
        const data = snap.data() as Partial<SiteContent>;
        currentContent = { ...DEFAULT_SITE_CONTENT, ...data };
        window.dispatchEvent(new CustomEvent(CONTENT_EVENT, { detail: currentContent }));
      }
      initialFetchSucceeded = true;
      return true;
    } catch (err) {
      console.warn(
        'Using default site content (Firestore fetch skipped):',
        getUserFriendlyFirestoreError(err, 'Unable to load site content.')
      );
      return false;
    } finally {
      inFlightContentFetch = null;
    }
  })();

  return inFlightContentFetch;
}

export function retrySiteContentFetch(): Promise<boolean> {
  return fetchInitialSiteContent();
}

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  void fetchInitialSiteContent();
}

export function getSiteContent(): SiteContent {
  return currentContent;
}

export function subscribeSiteContent(callback: (content: SiteContent) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  callback(currentContent);
  if (isFirebaseConfigured && !initialFetchSucceeded) {
    void fetchInitialSiteContent();
  }

  const handler = (e: Event) => {
    const custom = e as CustomEvent<SiteContent>;
    if (custom.detail) {
      callback(custom.detail);
    }
  };

  window.addEventListener(CONTENT_EVENT, handler);
  return () => window.removeEventListener(CONTENT_EVENT, handler);
}

const SITE_CONTENT_MAX_LENGTHS: Record<
  keyof Omit<SiteContent, 'updatedAt' | 'updatedBy'>,
  number
> = {
  heroPrefix: 60,
  heroName: 120,
  heroSubtitle: 200,
  heroIntro: 1500,
  schoolName: 200,
  schoolLocation: 200,
  academicMilestone: 200,
  futureGoal: 1000,
  aboutStory: 5000,
};

const SITE_CONTENT_FIELDS = Object.keys(SITE_CONTENT_MAX_LENGTHS) as Array<
  keyof Omit<SiteContent, 'updatedAt' | 'updatedBy'>
>;

/**
 * Admin-only update of site text content in Firestore.
 * Supports updating individual fields independently while preserving untouched fields.
 * Uses `serverTimestamp()` and the authenticated user's UID to match `firestore.rules`.
 */
export async function updateSiteContent(
  updates: Partial<Omit<SiteContent, 'updatedAt' | 'updatedBy'>>
): Promise<{ success: boolean; error?: string; content?: SiteContent }> {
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
      error: 'Please sign in with Google as an authorized admin to update site content.',
    };
  }

  // Ensure we merge against the latest saved document if initial fetch has not succeeded yet
  if (!initialFetchSucceeded) {
    await fetchInitialSiteContent();
  }

  const nextFields: Record<string, string> = {};
  let updatedCount = 0;

  for (const field of SITE_CONTENT_FIELDS) {
    const incoming = updates[field];
    if (incoming !== undefined) {
      if (typeof incoming !== 'string') {
        return { success: false, error: `Invalid value provided for ${field}.` };
      }
      const maxLen = SITE_CONTENT_MAX_LENGTHS[field];
      const cleaned = incoming.length > maxLen ? incoming.slice(0, maxLen) : incoming;
      if (field === 'heroName' && !cleaned.trim()) {
        return { success: false, error: 'Hero name cannot be empty.' };
      }
      nextFields[field] = cleaned;
      updatedCount++;
    } else {
      const existingVal = currentContent[field];
      nextFields[field] =
        typeof existingVal === 'string'
          ? existingVal.slice(0, SITE_CONTENT_MAX_LENGTHS[field])
          : DEFAULT_SITE_CONTENT[field];
    }
  }

  if (updatedCount === 0) {
    return { success: false, error: 'No editable content fields were provided.' };
  }

  const nextHeroName = nextFields.heroName.trim();
  if (!nextHeroName) {
    return { success: false, error: 'Hero name cannot be empty.' };
  }
  nextFields.heroName = nextHeroName;

  const nextPayload = {
    heroPrefix: nextFields.heroPrefix,
    heroName: nextFields.heroName,
    heroSubtitle: nextFields.heroSubtitle,
    heroIntro: nextFields.heroIntro,
    schoolName: nextFields.schoolName,
    schoolLocation: nextFields.schoolLocation,
    academicMilestone: nextFields.academicMilestone,
    futureGoal: nextFields.futureGoal,
    aboutStory: nextFields.aboutStory,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    await setDoc(doc(db, 'site_content', 'default'), nextPayload);
    currentContent = { ...nextPayload };
    initialFetchSucceeded = true;
    window.dispatchEvent(new CustomEvent(CONTENT_EVENT, { detail: currentContent }));
    return { success: true, content: currentContent };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, CONTENT_PATH);
    } catch (wrapped) {
      return {
        success: false,
        error:
          wrapped instanceof Error
            ? wrapped.message
            : getUserFriendlyFirestoreError(err, 'Failed to sync to Firestore.'),
      };
    }
  }
}
