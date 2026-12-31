// Typed Cloud Firestore helpers for portfolio content & future admin-managed collections.
// Designed for the Firebase Spark (free) plan:
// - Uses bounded one-time reads (`getDoc` / `getDocs` with `limit <= 100`) by default.
// - Applies `where('visible', '==', true)` / `where('active', '==', true)` for public
//   `social_links` and `services` queries so they satisfy Firestore Security Rules.
// - Never uses Firebase Storage or paid services.

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../firebase';
import type {
  CertificateRecord,
  EducationRecord,
  HobbyRecord,
  InquiryRecord,
  OrderRecord,
  ProfileSettings,
  ProjectRecord,
  ServiceRecord,
  SkillRecord,
  SocialLinkRecord,
  ThemeSettings,
} from '../types';
import { OperationType, handleFirestoreError } from './firestoreErrors';
import {
  MAX_COMBINED_MEDIA_BYTES,
  MAX_DUAL_MEDIA_FIELD_LENGTH,
  MAX_PROFILE_DOCUMENT_BYTES,
  getUtf8ByteLength,
} from './imageOptimizer';

export const COLLECTIONS = {
  ADMINS: 'admins',
  SITE_SETTINGS: 'site_settings',
  SITE_CONTENT: 'site_content',
  SITE_MEDIA: 'site_media',
  EDUCATION: 'education',
  SKILLS: 'skills',
  HOBBIES: 'hobbies',
  SOCIAL_LINKS: 'social_links',
  PROJECTS: 'projects',
  CERTIFICATES: 'certificates',
  SERVICES: 'services',
  INQUIRIES: 'inquiries',
  ORDERS: 'orders',
  VISITOR_MESSAGES: 'visitor_messages',
} as const;

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 100;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const SAFE_HTTPS_REGEX = /^https:\/\/[^\s<>"']+$/;
const SAFE_SOCIAL_URL_REGEX =
  /^(https:\/\/[^\s<>"']+|mailto:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})$/;
const SAFE_MEDIA_REGEX =
  /^(https:\/\/[^\s<>"']+|data:image\/(jpeg|png|webp);base64,.+)$/;
const SAFE_ASSET_PATH_REGEX = /^\.?\/assets\/[a-zA-Z0-9._\-/]+$/;
const ASSET_TRAVERSAL_REGEX = /\/\.\.(\/|$)/;

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const THEME_MODES = ['light', 'dark', 'system'] as const;
const SKILL_CATEGORIES = ['basic', 'learning', 'creative', 'tools'] as const;
const PROJECT_STATUSES = ['Coming Soon', 'In Progress', 'Completed'] as const;
const INQUIRY_STATUSES = ['new', 'read', 'replied', 'archived'] as const;
const ORDER_STATUSES = [
  'pending',
  'accepted',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export type PortfolioCollectionName =
  | typeof COLLECTIONS.EDUCATION
  | typeof COLLECTIONS.SKILLS
  | typeof COLLECTIONS.HOBBIES
  | typeof COLLECTIONS.SOCIAL_LINKS
  | typeof COLLECTIONS.PROJECTS
  | typeof COLLECTIONS.CERTIFICATES
  | typeof COLLECTIONS.SERVICES;

export type PortfolioRecord =
  | EducationRecord
  | SkillRecord
  | HobbyRecord
  | SocialLinkRecord
  | ProjectRecord
  | CertificateRecord
  | ServiceRecord;

export interface PaginatedResult<T> {
  items: T[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export interface PaginationOptions {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

function ensureAdminUid(): string {
  const uid = auth?.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required. Please sign in with Google as an authorized admin.');
  }
  return uid;
}

function requireValidId(raw: unknown, label = 'Document ID'): string {
  if (typeof raw !== 'string') {
    throw new Error(`${label} is required.`);
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} is required.`);
  }
  if (!VALID_ID_REGEX.test(trimmed)) {
    throw new Error(`Invalid ${label.toLowerCase()}.`);
  }
  return trimmed;
}

function requireNonPlainOrThrow(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object with at least one field to update.`);
  }
  return value as Record<string, unknown>;
}

function mergeDefinedUpdates(
  existing: Record<string, unknown>,
  updates: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

function pickPartialUpdatePayload(
  validatedPayload: Record<string, unknown>,
  updates: Record<string, unknown>,
  extraFields: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) continue;
    if (key === 'id' || key === 'updatedAt' || key === 'updatedBy') continue;
    if (Object.prototype.hasOwnProperty.call(validatedPayload, key)) {
      result[key] = validatedPayload[key];
    }
  }
  if (Object.keys(result).length === 0) {
    throw new Error('No valid editable fields were provided to update.');
  }
  return { ...result, ...extraFields };
}

function safeTrimSlice(value: unknown, label: string, maxLen: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new Error(`${label} must be text.`);
  }
  return value.trim().slice(0, maxLen);
}

function getPaginationParams(pageSize = DEFAULT_LIST_LIMIT) {
  const safePageSize = clampLimit(pageSize);
  // Firestore rules enforce `limit <= 100` on public list queries, so only fetch a
  // lookahead document when `safePageSize < MAX_LIST_LIMIT`.
  const hasLookahead = safePageSize < MAX_LIST_LIMIT;
  const fetchLimit = hasLookahead ? safePageSize + 1 : MAX_LIST_LIMIT;
  return { safePageSize, hasLookahead, fetchLimit };
}

function buildPaginatedResult<T extends { id: string }>(
  docs: QueryDocumentSnapshot<DocumentData>[],
  safePageSize: number,
  hasLookahead: boolean
): PaginatedResult<T> {
  const hasMore = hasLookahead
    ? docs.length > safePageSize
    : docs.length === MAX_LIST_LIMIT;
  const pageDocs = hasLookahead ? docs.slice(0, safePageSize) : docs;
  const items = pageDocs.map(
    (d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T
  );
  const lastCursor = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
  return { items, lastCursor, hasMore };
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof Error && error.message === 'The requested record could not be found.';
}

function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return code.includes('permission-denied') || message.includes('missing or insufficient permissions');
}

function requireNonEmptyString(value: unknown, label: string, maxLen: number): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} is required.`);
  }
  const clean = value.trim();
  if (!clean) {
    throw new Error(`${label} is required.`);
  }
  if (clean.length > maxLen) {
    throw new Error(`${label} must be ${maxLen} characters or fewer.`);
  }
  return clean;
}

function optionalString(value: unknown, label: string, maxLen: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new Error(`${label} must be text.`);
  }
  const clean = value.trim();
  if (clean.length > maxLen) {
    throw new Error(`${label} must be ${maxLen} characters or fewer.`);
  }
  return clean;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`${label} must be true or false.`);
  }
  return value;
}

function requireEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new Error(`${label} must be one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

function validateStringList(
  value: unknown,
  label: string,
  maxItems: number,
  maxItemLen = 120
): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be a list of text items.`);
  }
  if (value.length > maxItems) {
    throw new Error(`${label} can contain at most ${maxItems} items.`);
  }
  return value.map((entry) => {
    if (typeof entry !== 'string') {
      throw new Error(`${label} must contain only text items.`);
    }
    const clean = entry.trim();
    if (clean.length > maxItemLen) {
      throw new Error(`Each item in ${label} must be ${maxItemLen} characters or fewer.`);
    }
    return clean;
  });
}

function clampLimit(maxItems: number): number {
  const normalized =
    typeof maxItems === 'number' && Number.isFinite(maxItems)
      ? Math.floor(maxItems)
      : DEFAULT_LIST_LIMIT;
  return Math.max(1, Math.min(normalized, MAX_LIST_LIMIT));
}

function clampSortOrder(order: number): number {
  if (typeof order !== 'number' || !Number.isFinite(order)) return 0;
  return Math.max(0, Math.min(order, 10000));
}

function isValidEmail(value: string): boolean {
  const clean = value.trim();
  return clean.length >= 5 && clean.length <= 160 && EMAIL_REGEX.test(clean);
}

function sanitizeHttpsUrl(value: unknown, maxLen = 500): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new Error('URL must be text.');
  }
  const clean = value.trim();
  if (!clean) return '';
  if (clean.length > maxLen) {
    throw new Error(`URL must be ${maxLen} characters or fewer.`);
  }
  if (!SAFE_HTTPS_REGEX.test(clean)) {
    throw new Error('URL must start with https:// and contain no spaces or unsafe characters.');
  }
  return clean;
}

function sanitizeMediaValue(value: string, maxLen = 850000): string {
  const clean = value.trim();
  if (!clean) return '';
  const isAllowed =
    SAFE_MEDIA_REGEX.test(clean) ||
    (SAFE_ASSET_PATH_REGEX.test(clean) && !ASSET_TRAVERSAL_REGEX.test(clean));
  if (clean.length > maxLen || getUtf8ByteLength(clean) > maxLen || !isAllowed) {
    throw new Error(
      `Media must be an https:// URL, /assets/ path, or compressed JPEG/PNG/WebP data URL under ${Math.round(maxLen / 1000)} KB.`
    );
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Public One-Time Readers (safe fallback to null / [] when unconfigured)
// ---------------------------------------------------------------------------

export interface PublicReadFallbackOptions {
  fallbackOnPermissionDenied?: boolean;
  onPermissionDenied?: (path: string) => void;
}

export async function fetchSiteSetting<T>(
  settingId: 'profile' | 'theme',
  options?: PublicReadFallbackOptions
): Promise<T | null> {
  if (!isFirebaseConfigured || !db) return null;
  const path = `${COLLECTIONS.SITE_SETTINGS}/${settingId}`;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.SITE_SETTINGS, settingId));
    return snap.exists() ? (snap.data() as T) : null;
  } catch (error) {
    if (options?.fallbackOnPermissionDenied && isPermissionDeniedError(error)) {
      options.onPermissionDenied?.(path);
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPortfolioItem<T extends { id: string }>(
  collectionName: PortfolioCollectionName,
  id: string
): Promise<T | null> {
  if (!isFirebaseConfigured || !db) return null;
  const docId = requireValidId(id, 'Document ID');
  const path = `${collectionName}/${docId}`;
  try {
    const snap = await getDoc(doc(db, collectionName, docId));
    return snap.exists() ? ({ ...(snap.data() as Omit<T, 'id'>), id: snap.id } as T) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Fetches ordered portfolio documents with strict Spark-safe limits.
 * Automatically filters `social_links` (`visible == true`) and `services` (`active == true`)
 * for public visitors to match Firestore Security Rules.
 * Pass `{ includeHidden: true }` ONLY from an authorized admin view.
 */
export async function fetchOrderedCollection<T extends { id: string }>(
  collectionName: PortfolioCollectionName,
  maxItems = DEFAULT_LIST_LIMIT,
  options?: { includeHidden?: boolean } & PublicReadFallbackOptions
): Promise<T[]> {
  if (!isFirebaseConfigured || !db) return [];

  const constraints: QueryConstraint[] = [];
  if (!options?.includeHidden) {
    if (collectionName === COLLECTIONS.SOCIAL_LINKS) {
      constraints.push(where('visible', '==', true));
    } else if (collectionName === COLLECTIONS.SERVICES) {
      constraints.push(where('active', '==', true));
    }
  }
  constraints.push(orderBy('order', 'asc'));
  constraints.push(limit(clampLimit(maxItems)));

  try {
    const q = query(collection(db, collectionName), ...constraints);
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T);
  } catch (error) {
    if (options?.fallbackOnPermissionDenied && isPermissionDeniedError(error)) {
      options.onPermissionDenied?.(collectionName);
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

/**
 * Cursor-based paginated read for ordered portfolio collections.
 * Passes the Firestore `QueryDocumentSnapshot` directly to `startAfter()` so no
 * additional composite indexes are required beyond the existing `order` indexes.
 */
export async function fetchOrderedCollectionPage<T extends { id: string }>(
  collectionName: PortfolioCollectionName,
  options?: PaginationOptions & { includeHidden?: boolean }
): Promise<PaginatedResult<T>> {
  if (!isFirebaseConfigured || !db) {
    return { items: [], lastCursor: null, hasMore: false };
  }

  const { safePageSize, hasLookahead, fetchLimit } = getPaginationParams(options?.pageSize);
  const constraints: QueryConstraint[] = [];
  if (!options?.includeHidden) {
    if (collectionName === COLLECTIONS.SOCIAL_LINKS) {
      constraints.push(where('visible', '==', true));
    } else if (collectionName === COLLECTIONS.SERVICES) {
      constraints.push(where('active', '==', true));
    }
  }
  constraints.push(orderBy('order', 'asc'));
  if (options?.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(fetchLimit));

  try {
    const q = query(collection(db, collectionName), ...constraints);
    const snap = await getDocs(q);
    return buildPaginatedResult<T>(snap.docs, safePageSize, hasLookahead);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

// ---------------------------------------------------------------------------
// Admin Writers (enforced server-side by Firestore Security Rules)
// ---------------------------------------------------------------------------

function buildValidatedProfilePayload(
  profile: Record<string, unknown>,
  uid: string
): Record<string, unknown> {
  const cleanEmail =
    profile.email === undefined || profile.email === null
      ? ''
      : typeof profile.email === 'string'
        ? profile.email.trim()
        : (() => {
            throw new Error('Email must be text.');
          })();
  if (cleanEmail && !isValidEmail(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  const name = requireNonEmptyString(profile.name, 'Name', 120);
  const headline = safeTrimSlice(profile.headline, 'Headline', 200);
  const bioShort = safeTrimSlice(profile.bioShort, 'Short bio', 1000);
  const bioFull = safeTrimSlice(profile.bioFull, 'Full bio', 8000);
  const location = safeTrimSlice(profile.location, 'Location', 200);
  const email = cleanEmail;
  const rawPhotoUrl =
    profile.photoUrl === undefined || profile.photoUrl === null
      ? ''
      : typeof profile.photoUrl === 'string'
        ? profile.photoUrl
        : (() => {
            throw new Error('Profile photo must be text.');
          })();
  const rawSchoolLogoUrl =
    profile.schoolLogoUrl === undefined || profile.schoolLogoUrl === null
      ? ''
      : typeof profile.schoolLogoUrl === 'string'
        ? profile.schoolLogoUrl
        : (() => {
            throw new Error('School logo must be text.');
          })();
  const photoUrl = sanitizeMediaValue(rawPhotoUrl, MAX_DUAL_MEDIA_FIELD_LENGTH);
  const schoolLogoUrl = sanitizeMediaValue(rawSchoolLogoUrl, MAX_DUAL_MEDIA_FIELD_LENGTH);
  const futureGoal = safeTrimSlice(profile.futureGoal, 'Future goal', 500);

  const combinedMediaBytes = getUtf8ByteLength(photoUrl) + getUtf8ByteLength(schoolLogoUrl);
  if (combinedMediaBytes > MAX_COMBINED_MEDIA_BYTES) {
    throw new Error(
      'Combined profile photo and school logo size exceeds the safe Firestore document limit.'
    );
  }

  const estimatedDocBytes =
    combinedMediaBytes +
    getUtf8ByteLength(name) +
    getUtf8ByteLength(headline) +
    getUtf8ByteLength(bioShort) +
    getUtf8ByteLength(bioFull) +
    getUtf8ByteLength(location) +
    getUtf8ByteLength(email) +
    getUtf8ByteLength(futureGoal) +
    getUtf8ByteLength(uid) +
    1024;
  if (estimatedDocBytes > MAX_PROFILE_DOCUMENT_BYTES) {
    throw new Error('Profile settings document is too large for Firestore (1 MiB limit).');
  }

  return {
    name,
    headline,
    bioShort,
    bioFull,
    location,
    email,
    photoUrl,
    schoolLogoUrl,
    futureGoal,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };
}

function buildValidatedThemePayload(
  theme: Record<string, unknown>,
  uid: string,
  requireShowAdminFlag: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    primaryColor: optionalString(theme.primaryColor, 'Primary color', 32),
    accentColor: optionalString(theme.accentColor, 'Accent color', 32),
    mode: requireEnum(theme.mode, THEME_MODES, 'Theme mode'),
    siteTitle: optionalString(theme.siteTitle, 'Site title', 120),
    siteDescription: optionalString(theme.siteDescription, 'Site description', 320),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };
  if (requireShowAdminFlag || theme.showAdminNavLink !== undefined) {
    payload.showAdminNavLink = requireBoolean(
      theme.showAdminNavLink,
      'Show admin navigation link'
    );
  }
  return payload;
}

function buildValidatedPortfolioPayload(
  collectionName: PortfolioCollectionName,
  item: Record<string, unknown>
): Record<string, unknown> {
  const sortOrder = clampSortOrder(item.order as number);

  switch (collectionName) {
    case COLLECTIONS.EDUCATION: {
      return {
        institution: requireNonEmptyString(item.institution, 'Institution', 200),
        level: optionalString(item.level, 'Level', 100),
        faculty: optionalString(item.faculty, 'Faculty', 120),
        location: optionalString(item.location, 'Location', 200),
        period: optionalString(item.period, 'Period', 64),
        milestone: optionalString(item.milestone, 'Milestone', 200),
        subjects: validateStringList(item.subjects, 'Subjects', 20, 120),
        logoUrl: sanitizeMediaValue(typeof item.logoUrl === 'string' ? item.logoUrl : ''),
        order: sortOrder,
        updatedAt: serverTimestamp(),
      };
    }
    case COLLECTIONS.SKILLS: {
      return {
        name: requireNonEmptyString(item.name, 'Skill name', 80),
        fullName: optionalString(item.fullName, 'Full name', 120),
        category: requireEnum(item.category, SKILL_CATEGORIES, 'Skill category'),
        tag: optionalString(item.tag, 'Tag', 60),
        description: optionalString(item.description, 'Description', 500),
        order: sortOrder,
        updatedAt: serverTimestamp(),
      };
    }
    case COLLECTIONS.HOBBIES: {
      return {
        title: requireNonEmptyString(item.title, 'Hobby title', 100),
        icon: optionalString(item.icon, 'Icon', 60),
        shortDesc: optionalString(item.shortDesc, 'Short description', 400),
        tags: validateStringList(item.tags, 'Tags', 10, 120),
        order: sortOrder,
        updatedAt: serverTimestamp(),
      };
    }
    case COLLECTIONS.SOCIAL_LINKS: {
      const socialUrl = requireNonEmptyString(item.url, 'Social link URL', 500);
      if (!SAFE_SOCIAL_URL_REGEX.test(socialUrl)) {
        throw new Error('Social link URL must be a valid https:// or mailto: address.');
      }
      return {
        platform: requireNonEmptyString(item.platform, 'Platform', 40),
        label: optionalString(item.label, 'Label', 80),
        url: socialUrl,
        order: sortOrder,
        visible: requireBoolean(item.visible, 'Visibility'),
        updatedAt: serverTimestamp(),
      };
    }
    case COLLECTIONS.PROJECTS: {
      return {
        title: requireNonEmptyString(item.title, 'Project title', 120),
        tagline: optionalString(item.tagline, 'Tagline', 200),
        status: requireEnum(item.status, PROJECT_STATUSES, 'Project status'),
        description: optionalString(item.description, 'Description', 2000),
        techStack: validateStringList(item.techStack, 'Tech stack', 15, 120),
        liveUrl: sanitizeHttpsUrl(item.liveUrl),
        repoUrl: sanitizeHttpsUrl(item.repoUrl),
        imageUrl: sanitizeMediaValue(typeof item.imageUrl === 'string' ? item.imageUrl : ''),
        order: sortOrder,
        featured: requireBoolean(item.featured, 'Featured flag'),
        updatedAt: serverTimestamp(),
      };
    }
    case COLLECTIONS.CERTIFICATES: {
      return {
        title: requireNonEmptyString(item.title, 'Certificate title', 160),
        issuer: requireNonEmptyString(item.issuer, 'Issuer', 160),
        issueDate: optionalString(item.issueDate, 'Issue date', 40),
        credentialUrl: sanitizeHttpsUrl(item.credentialUrl),
        imageUrl: sanitizeMediaValue(typeof item.imageUrl === 'string' ? item.imageUrl : ''),
        description: optionalString(item.description, 'Description', 1000),
        order: sortOrder,
        updatedAt: serverTimestamp(),
      };
    }
    case COLLECTIONS.SERVICES: {
      return {
        title: requireNonEmptyString(item.title, 'Service title', 120),
        description: optionalString(item.description, 'Description', 1500),
        priceLabel: requireNonEmptyString(item.priceLabel, 'Price label', 64),
        currency: optionalString(item.currency, 'Currency', 10),
        deliveryTime: optionalString(item.deliveryTime, 'Delivery time', 64),
        features: validateStringList(item.features, 'Features', 15, 120),
        active: requireBoolean(item.active, 'Active flag'),
        order: sortOrder,
        updatedAt: serverTimestamp(),
      };
    }
    default:
      throw new Error('Unsupported portfolio collection.');
  }
}

export async function saveProfileSettings(
  profile: Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const uid = ensureAdminUid();
  const payload = buildValidatedProfilePayload(profile as Record<string, unknown>, uid);
  const path = `${COLLECTIONS.SITE_SETTINGS}/profile`;
  try {
    await setDoc(doc(db, COLLECTIONS.SITE_SETTINGS, 'profile'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateProfileSettings(
  updates: Partial<Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>>
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const uid = ensureAdminUid();
  const rawUpdates = requireNonPlainOrThrow(updates, 'Profile updates');
  if (Object.keys(rawUpdates).length === 0) {
    throw new Error('No valid editable fields were provided to update.');
  }

  const path = `${COLLECTIONS.SITE_SETTINGS}/profile`;
  const ref = doc(db, COLLECTIONS.SITE_SETTINGS, 'profile');
  let existingData: Record<string, unknown>;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('The requested record could not be found.');
    }
    existingData = snap.data() as Record<string, unknown>;
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    handleFirestoreError(error, OperationType.GET, path);
  }

  const merged = mergeDefinedUpdates(existingData, rawUpdates);
  const validated = buildValidatedProfilePayload(merged, uid);
  const patchPayload = pickPartialUpdatePayload(validated, rawUpdates, {
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

  try {
    await updateDoc(ref, patchPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveThemeSettings(
  theme: Omit<ThemeSettings, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const uid = ensureAdminUid();
  const payload = buildValidatedThemePayload(theme as Record<string, unknown>, uid, true);
  const path = `${COLLECTIONS.SITE_SETTINGS}/theme`;
  try {
    await setDoc(doc(db, COLLECTIONS.SITE_SETTINGS, 'theme'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateThemeSettings(
  updates: Partial<Omit<ThemeSettings, 'updatedAt' | 'updatedBy'>>
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  const uid = ensureAdminUid();
  const rawUpdates = requireNonPlainOrThrow(updates, 'Theme updates');
  if (Object.keys(rawUpdates).length === 0) {
    throw new Error('No valid editable fields were provided to update.');
  }

  const path = `${COLLECTIONS.SITE_SETTINGS}/theme`;
  const ref = doc(db, COLLECTIONS.SITE_SETTINGS, 'theme');
  let existingData: Record<string, unknown>;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('The requested record could not be found.');
    }
    existingData = snap.data() as Record<string, unknown>;
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    handleFirestoreError(error, OperationType.GET, path);
  }

  const merged = mergeDefinedUpdates(existingData, rawUpdates);
  const validated = buildValidatedThemePayload(merged, uid, false);
  const patchPayload = pickPartialUpdatePayload(validated, rawUpdates, {
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

  try {
    await updateDoc(ref, patchPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertPortfolioItem<T extends PortfolioRecord>(
  collectionName: PortfolioCollectionName,
  item: T
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const id = requireValidId(item.id, 'Item ID');
  const path = `${collectionName}/${id}`;
  const payload = buildValidatedPortfolioPayload(
    collectionName,
    item as unknown as Record<string, unknown>
  );

  try {
    await setDoc(doc(db, collectionName, id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updatePortfolioItem<T extends PortfolioRecord>(
  collectionName: PortfolioCollectionName,
  id: string,
  updates: Partial<Omit<T, 'id' | 'updatedAt'>>
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const docId = requireValidId(id, 'Item ID');
  const rawUpdates = requireNonPlainOrThrow(updates, 'Item updates');
  if (Object.keys(rawUpdates).length === 0) {
    throw new Error('No valid editable fields were provided to update.');
  }

  const path = `${collectionName}/${docId}`;
  const ref = doc(db, collectionName, docId);
  let existingData: Record<string, unknown>;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('The requested record could not be found.');
    }
    existingData = snap.data() as Record<string, unknown>;
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    handleFirestoreError(error, OperationType.GET, path);
  }

  const merged = mergeDefinedUpdates(existingData, rawUpdates);
  const validated = buildValidatedPortfolioPayload(collectionName, merged);
  const patchPayload = pickPartialUpdatePayload(validated, rawUpdates, {
    updatedAt: serverTimestamp(),
  });

  try {
    await updateDoc(ref, patchPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePortfolioItem(
  collectionName: PortfolioCollectionName,
  id: string
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const docId = requireValidId(id, 'Document ID');
  const path = `${collectionName}/${docId}`;
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Public Create: Inquiries & Website Orders (Admin-only read/update/delete)
// ---------------------------------------------------------------------------

export async function submitInquiry(input: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<string> {
  if (!db) {
    throw new Error('Firebase is not configured yet. Please use the email option.');
  }
  const cleanName = input.name.trim().slice(0, 120);
  const cleanEmail = input.email.trim();
  const cleanMessage = input.message.trim().slice(0, 4000);
  if (!cleanName) throw new Error('Please enter your name.');
  if (!isValidEmail(cleanEmail)) throw new Error('Please enter a valid email address.');
  if (!cleanMessage) throw new Error('Please enter your message.');

  const id = `inq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `${COLLECTIONS.INQUIRIES}/${id}`;
  try {
    await setDoc(doc(db, COLLECTIONS.INQUIRIES, id), {
      name: cleanName,
      email: cleanEmail,
      subject: (input.subject.trim() || 'General Inquiry').slice(0, 160),
      message: cleanMessage,
      status: 'new',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitServiceOrder(input: {
  clientName: string;
  clientEmail: string;
  serviceId: string;
  serviceTitle: string;
  budgetLabel: string;
  details: string;
}): Promise<string> {
  if (!db) {
    throw new Error('Firebase is not configured yet. Please use the email option.');
  }
  const cleanName = input.clientName.trim().slice(0, 120);
  const cleanEmail = input.clientEmail.trim();
  const cleanServiceId = requireValidId(input.serviceId, 'Service ID');
  const requestedTitle = optionalString(input.serviceTitle, 'Service title', 160);
  const requestedBudgetLabel = requireNonEmptyString(
    input.budgetLabel,
    'Budget label',
    64
  );
  const cleanDetails = input.details.trim().slice(0, 4000);
  if (!cleanName) throw new Error('Please enter your name.');
  if (!isValidEmail(cleanEmail)) throw new Error('Please enter a valid email address.');
  if (!cleanDetails) throw new Error('Please describe your project details.');

  // Verify service existence, active flag, title, and priceLabel against Firestore
  const servicePath = `${COLLECTIONS.SERVICES}/${cleanServiceId}`;
  let serviceData: Partial<ServiceRecord> | null = null;
  try {
    const serviceSnap = await getDoc(doc(db, COLLECTIONS.SERVICES, cleanServiceId));
    if (!serviceSnap.exists()) {
      throw new Error('The selected service does not exist.');
    }
    serviceData = serviceSnap.data() as Partial<ServiceRecord>;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '').toLowerCase()
        : '';
    if (code.includes('permission-denied')) {
      throw new Error('The selected service is unavailable or no longer active.');
    }
    if (
      error instanceof Error &&
      error.message === 'The selected service does not exist.'
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, servicePath);
  }

  if (!serviceData || serviceData.active !== true) {
    throw new Error('The selected service is no longer active.');
  }

  const authoritativeTitle =
    typeof serviceData.title === 'string' ? serviceData.title.trim() : '';
  const authoritativePriceLabel =
    typeof serviceData.priceLabel === 'string' ? serviceData.priceLabel.trim() : '';

  if (
    !authoritativeTitle ||
    authoritativeTitle.length > 160 ||
    !authoritativePriceLabel ||
    authoritativePriceLabel.length > 64
  ) {
    throw new Error('The selected service has invalid pricing details. Please contact the owner.');
  }

  if (requestedTitle && requestedTitle !== authoritativeTitle) {
    throw new Error('Service title does not match the selected service.');
  }

  if (requestedBudgetLabel !== authoritativePriceLabel) {
    throw new Error('Budget label does not match the selected service pricing.');
  }

  const id = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `${COLLECTIONS.ORDERS}/${id}`;
  try {
    await setDoc(doc(db, COLLECTIONS.ORDERS, id), {
      clientName: cleanName,
      clientEmail: cleanEmail,
      serviceId: cleanServiceId,
      serviceTitle: authoritativeTitle,
      budgetLabel: authoritativePriceLabel,
      details: cleanDetails,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAdminInquiry(inquiryId: string): Promise<InquiryRecord | null> {
  if (!isFirebaseConfigured || !db) return null;
  ensureAdminUid();
  const id = requireValidId(inquiryId, 'Inquiry ID');
  const path = `${COLLECTIONS.INQUIRIES}/${id}`;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.INQUIRIES, id));
    return snap.exists()
      ? ({ ...(snap.data() as Omit<InquiryRecord, 'id'>), id: snap.id } as InquiryRecord)
      : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAdminOrder(orderId: string): Promise<OrderRecord | null> {
  if (!isFirebaseConfigured || !db) return null;
  ensureAdminUid();
  const id = requireValidId(orderId, 'Order ID');
  const path = `${COLLECTIONS.ORDERS}/${id}`;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.ORDERS, id));
    return snap.exists()
      ? ({ ...(snap.data() as Omit<OrderRecord, 'id'>), id: snap.id } as OrderRecord)
      : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAdminInquiries(maxItems = DEFAULT_LIST_LIMIT): Promise<InquiryRecord[]> {
  if (!db) return [];
  ensureAdminUid();
  try {
    const q = query(
      collection(db, COLLECTIONS.INQUIRIES),
      orderBy('createdAt', 'desc'),
      limit(clampLimit(maxItems))
    );
    const snap = await getDocs(q);
    return snap.docs.map(
      (d) => ({ ...(d.data() as Omit<InquiryRecord, 'id'>), id: d.id }) as InquiryRecord
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTIONS.INQUIRIES);
  }
}

export async function fetchAdminInquiriesPage(
  options?: PaginationOptions
): Promise<PaginatedResult<InquiryRecord>> {
  if (!isFirebaseConfigured || !db) {
    return { items: [], lastCursor: null, hasMore: false };
  }
  ensureAdminUid();
  const { safePageSize, hasLookahead, fetchLimit } = getPaginationParams(options?.pageSize);
  const constraints: QueryConstraint[] = [orderBy('createdAt', 'desc')];
  if (options?.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(fetchLimit));
  try {
    const q = query(collection(db, COLLECTIONS.INQUIRIES), ...constraints);
    const snap = await getDocs(q);
    return buildPaginatedResult<InquiryRecord>(snap.docs, safePageSize, hasLookahead);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTIONS.INQUIRIES);
  }
}

export async function fetchAdminOrders(maxItems = DEFAULT_LIST_LIMIT): Promise<OrderRecord[]> {
  if (!db) return [];
  ensureAdminUid();
  try {
    const q = query(
      collection(db, COLLECTIONS.ORDERS),
      orderBy('createdAt', 'desc'),
      limit(clampLimit(maxItems))
    );
    const snap = await getDocs(q);
    return snap.docs.map(
      (d) => ({ ...(d.data() as Omit<OrderRecord, 'id'>), id: d.id }) as OrderRecord
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ORDERS);
  }
}

export async function fetchAdminOrdersPage(
  options?: PaginationOptions
): Promise<PaginatedResult<OrderRecord>> {
  if (!isFirebaseConfigured || !db) {
    return { items: [], lastCursor: null, hasMore: false };
  }
  ensureAdminUid();
  const { safePageSize, hasLookahead, fetchLimit } = getPaginationParams(options?.pageSize);
  const constraints: QueryConstraint[] = [orderBy('createdAt', 'desc')];
  if (options?.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(fetchLimit));
  try {
    const q = query(collection(db, COLLECTIONS.ORDERS), ...constraints);
    const snap = await getDocs(q);
    return buildPaginatedResult<OrderRecord>(snap.docs, safePageSize, hasLookahead);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ORDERS);
  }
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderRecord['status']
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const id = requireValidId(orderId, 'Order ID');
  const validStatus = requireEnum(status, ORDER_STATUSES, 'Order status');
  const path = `${COLLECTIONS.ORDERS}/${id}`;
  try {
    await updateDoc(doc(db, COLLECTIONS.ORDERS, id), {
      status: validStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrder(orderId: string): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const id = requireValidId(orderId, 'Order ID');
  const path = `${COLLECTIONS.ORDERS}/${id}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.ORDERS, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateInquiryStatus(
  inquiryId: string,
  status: InquiryRecord['status']
): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const id = requireValidId(inquiryId, 'Inquiry ID');
  const validStatus = requireEnum(status, INQUIRY_STATUSES, 'Inquiry status');
  const path = `${COLLECTIONS.INQUIRIES}/${id}`;
  try {
    await updateDoc(doc(db, COLLECTIONS.INQUIRIES, id), {
      status: validStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInquiry(inquiryId: string): Promise<void> {
  if (!db) throw new Error('Firebase is not configured yet.');
  ensureAdminUid();
  const id = requireValidId(inquiryId, 'Inquiry ID');
  const path = `${COLLECTIONS.INQUIRIES}/${id}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.INQUIRIES, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
