// Re-export wrapper to guarantee a single Firebase app instance across the codebase.
// Do not call initializeApp() here — all configuration lives in src/firebase.ts.

export {
  app,
  auth,
  db,
  googleProvider,
  isFirebaseConfigured,
  configuredProjectId,
  testConnection,
  requireFirestore,
  requireAuth,
} from '../firebase';

export {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  collection,
  addDoc,
  deleteDoc,
  updateDoc,
  query,
  orderBy,
  limit,
  where,
  getDocs,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
