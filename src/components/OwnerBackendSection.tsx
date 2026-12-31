import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Lock,
  ShieldCheck,
  UserCheck,
  Trash2,
  CheckCircle2,
  CircleDot,
  Reply,
  Download,
  AlertCircle,
  Camera,
  LogOut,
  School,
  RefreshCw,
  ArrowLeft,
  Copy,
  Check,
  KeyRound,
  ClipboardList,
} from 'lucide-react';
import {
  VisitorMessage,
  subscribeAdminVisitorMessages,
  toggleMessageRead,
  deleteVisitorMessage,
  formatMessageTimestamp,
} from '../utils/messagesManager';
import {
  saveStoredProfilePhoto,
  removeStoredProfilePhoto,
  getStoredProfilePhoto,
  getStoredSchoolLogo,
  saveStoredSchoolLogo,
  removeStoredSchoolLogo,
  subscribeSchoolLogo,
  subscribeProfilePhoto,
  DEFAULT_PHOTO_PATHS,
  downloadDataUrlFile,
  compressImage,
  retryMediaFetch,
} from '../utils/photoManager';
import {
  subscribeAdminAuth,
  signInWithGoogle,
  signOutAdmin,
  checkUserIsAdmin,
  type AdminAuthState,
} from '../utils/authService';
import { auth, configuredProjectId } from '../firebase';
import { COLLECTIONS } from '../utils/portfolioFirestore';
import { CollectionManager } from './admin/CollectionManager';
import { OrdersManager } from './admin/OrdersManager';
import {
  AboutSectionEditor,
  ContactSectionEditor,
  FooterSectionEditor,
  FutureGoalEditor,
  HeroSectionEditor,
  ProfileSettingsEditor,
} from './admin/SectionForms';

interface OwnerBackendSectionProps {
  onBackToHome?: () => void;
}

export const OwnerBackendSection: React.FC<OwnerBackendSectionProps> = ({ onBackToHome }) => {
  const [authState, setAuthState] = useState<AdminAuthState>({
    status: 'loading',
    user: null,
    isAdmin: false,
    error: null,
  });
  const [authActionLoading, setAuthActionLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);
  const mountedRef = useRef(true);
  const reverifyVersionRef = useRef(0);

  // Admin messages state (only subscribed once Firestore confirms admin access)
  const [messages, setMessages] = useState<VisitorMessage[]>([]);
  const [isMessagesLoading, setIsMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesRetryKey, setMessagesRetryKey] = useState(0);
  const [pendingMessageIds, setPendingMessageIds] = useState<Record<string, 'toggle' | 'delete'>>({});
  const pendingMessageIdsRef = useRef<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<
    | 'messages'
    | 'orders'
    | 'customization'
    | 'profile'
    | 'hero'
    | 'about'
    | 'education'
    | 'skills'
    | 'hobbies'
    | 'projects'
    | 'certificates'
    | 'social_links'
    | 'services'
    | 'future_goals'
    | 'contact'
    | 'footer'
  >('messages');

  // Media previews inside admin
  const [ownerPhoto, setOwnerPhoto] = useState<string | null>(null);
  const [schoolLogo, setSchoolLogo] = useState<string | null>(null);
  const [photoFeedback, setPhotoFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [logoFeedback, setLogoFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [isPhotoSyncing, setIsPhotoSyncing] = useState(false);
  const [isLogoSyncing, setIsLogoSyncing] = useState(false);
  const [photoAction, setPhotoAction] = useState<'upload' | 'remove' | null>(null);
  const [logoAction, setLogoAction] = useState<'upload' | 'remove' | null>(null);
  const photoBusyRef = useRef(false);
  const logoBusyRef = useRef(false);
  const authOpIdRef = useRef(0);
  const activeAuthOpRef = useRef<number | null>(null);
  const signOutBusyRef = useRef(false);

  // Subscribe to real Firebase Auth state + Firestore admin check
  useEffect(() => {
    mountedRef.current = true;
    const unsubscribeAuth = subscribeAdminAuth((nextState) => {
      reverifyVersionRef.current++;
      setAuthState(nextState);
      setAuthError(nextState.error || null);
    });
    return () => {
      mountedRef.current = false;
      reverifyVersionRef.current++;
      unsubscribeAuth();
    };
  }, []);

  // Subscribe to public media preview
  useEffect(() => {
    setOwnerPhoto(getStoredProfilePhoto() || DEFAULT_PHOTO_PATHS[0]);
    setSchoolLogo(getStoredSchoolLogo());

    const unsubPhoto = subscribeProfilePhoto((newPhoto) => {
      setOwnerPhoto(newPhoto || DEFAULT_PHOTO_PATHS[0]);
    });
    const unsubLogo = subscribeSchoolLogo((newLogo) => {
      setSchoolLogo(newLogo);
    });

    return () => {
      unsubPhoto();
      unsubLogo();
    };
  }, []);

  // Subscribe to visitor messages ONLY after verified admin authorization
  useEffect(() => {
    if (authState.status !== 'authorized_admin') {
      setMessages([]);
      setIsMessagesLoading(false);
      setMessagesError(null);
      return;
    }

    setIsMessagesLoading(true);
    setMessagesError(null);
    void retryMediaFetch();

    const unsubscribe = subscribeAdminVisitorMessages(
      (updated) => {
        if (!mountedRef.current) return;
        setMessages(updated);
        setIsMessagesLoading(false);
        setMessagesError(null);
      },
      (err) => {
        if (!mountedRef.current) return;
        setIsMessagesLoading(false);
        setMessagesError(err.message || 'Unable to load visitor messages from Firestore.');
      }
    );

    return unsubscribe;
  }, [authState.status, messagesRetryKey]);

  const beginAuthOp = (): number | null => {
    if (activeAuthOpRef.current !== null || signOutBusyRef.current) return null;
    const opId = ++authOpIdRef.current;
    activeAuthOpRef.current = opId;
    return opId;
  };

  const endAuthOp = (opId: number) => {
    if (activeAuthOpRef.current === opId) {
      activeAuthOpRef.current = null;
      if (mountedRef.current) {
        setAuthActionLoading(false);
      }
    }
  };

  const handleGoogleSignIn = async () => {
    const opId = beginAuthOp();
    if (opId === null) return;
    setAuthError(null);
    setAuthActionLoading(true);
    try {
      const res = await signInWithGoogle();
      if (mountedRef.current && activeAuthOpRef.current === opId && !res.success) {
        setAuthError(res.error || 'Google Sign-in failed.');
      }
    } finally {
      endAuthOp(opId);
    }
  };

  const handleReverifyAdmin = async () => {
    const targetUser = authState.user;
    if (!targetUser) return;
    const opId = beginAuthOp();
    if (opId === null) return;

    const targetUid = targetUser.uid;
    const requestVersion = ++reverifyVersionRef.current;
    const isStale = () =>
      !mountedRef.current ||
      requestVersion !== reverifyVersionRef.current ||
      activeAuthOpRef.current !== opId ||
      auth?.currentUser?.uid !== targetUid;

    setAuthError(null);
    setAuthActionLoading(true);
    try {
      await targetUser.reload();
      if (isStale()) return;

      const refreshedUser = auth?.currentUser;
      if (!refreshedUser || refreshedUser.uid !== targetUid) return;

      await refreshedUser.getIdToken(true);
      if (isStale()) return;

      const isAdmin = await checkUserIsAdmin(refreshedUser);
      if (isStale()) return;

      setAuthState((prev) => ({
        ...prev,
        user: refreshedUser,
        isAdmin,
        status: isAdmin ? 'authorized_admin' : 'pending_admin',
      }));
    } catch {
      if (isStale()) return;
      setAuthError('Failed to refresh authentication state. Please sign in again.');
      setAuthState((prev) => ({
        ...prev,
        isAdmin: false,
        status: 'pending_admin',
      }));
    } finally {
      endAuthOp(opId);
    }
  };

  const handleSignOut = async () => {
    if (signOutBusyRef.current) return;
    signOutBusyRef.current = true;
    reverifyVersionRef.current++;
    const signOutOpId = ++authOpIdRef.current;
    activeAuthOpRef.current = signOutOpId;
    setAuthError(null);
    setAuthActionLoading(true);
    try {
      await signOutAdmin();
      if (mountedRef.current && activeAuthOpRef.current === signOutOpId) {
        setMessages([]);
        setIsMessagesLoading(false);
      }
    } catch {
      if (mountedRef.current && activeAuthOpRef.current === signOutOpId) {
        setAuthError('Failed to sign out. Please try again.');
      }
    } finally {
      signOutBusyRef.current = false;
      endAuthOp(signOutOpId);
    }
  };

  const handleCopyUid = async () => {
    if (!authState.user?.uid) return;
    try {
      await navigator.clipboard.writeText(authState.user.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2500);
    } catch {
      // Clipboard API unavailable in some contexts
    }
  };

  const handleSchoolLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || logoBusyRef.current) return;

    logoBusyRef.current = true;
    setLogoFeedback(null);
    setIsLogoSyncing(true);
    setLogoAction('upload');
    try {
      const compressed = await compressImage(file, 450, 450, 0.85);
      const result = await saveStoredSchoolLogo(compressed);
      if (!mountedRef.current) return;
      if (result.success) {
        setSchoolLogo(compressed);
        setLogoFeedback({
          text: 'College logo saved to Firestore and synced across devices.',
          isError: false,
        });
      } else {
        setLogoFeedback({
          text: result.error || 'Failed to save college logo to Firestore.',
          isError: true,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setLogoFeedback({
        text: err instanceof Error ? err.message : 'Failed to process logo file.',
        isError: true,
      });
    } finally {
      logoBusyRef.current = false;
      if (mountedRef.current) {
        setIsLogoSyncing(false);
        setLogoAction(null);
      }
    }
  };

  const handleRemoveSchoolLogo = async () => {
    if (logoBusyRef.current) return;

    logoBusyRef.current = true;
    setLogoFeedback(null);
    setIsLogoSyncing(true);
    setLogoAction('remove');
    try {
      const result = await removeStoredSchoolLogo();
      if (!mountedRef.current) return;
      if (result.success) {
        setSchoolLogo(null);
        setLogoFeedback({ text: 'College logo removed from Firestore.', isError: false });
      } else {
        setLogoFeedback({
          text: result.error || 'Failed to remove college logo.',
          isError: true,
        });
      }
    } finally {
      logoBusyRef.current = false;
      if (mountedRef.current) {
        setIsLogoSyncing(false);
        setLogoAction(null);
      }
    }
  };

  const handleOwnerPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || photoBusyRef.current) return;

    photoBusyRef.current = true;
    setPhotoFeedback(null);
    setIsPhotoSyncing(true);
    setPhotoAction('upload');
    try {
      const compressed = await compressImage(file, 650, 650, 0.8);
      const result = await saveStoredProfilePhoto(compressed);
      if (!mountedRef.current) return;
      if (result.success) {
        setOwnerPhoto(compressed);
        setPhotoFeedback({
          text: 'Profile photo saved to Firestore and updated across devices.',
          isError: false,
        });
      } else {
        setPhotoFeedback({
          text: result.error || 'Failed to save profile photo to Firestore.',
          isError: true,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setPhotoFeedback({
        text: err instanceof Error ? err.message : 'Failed to process photo file.',
        isError: true,
      });
    } finally {
      photoBusyRef.current = false;
      if (mountedRef.current) {
        setIsPhotoSyncing(false);
        setPhotoAction(null);
      }
    }
  };

  const handleRemoveOwnerPhoto = async () => {
    if (photoBusyRef.current) return;

    photoBusyRef.current = true;
    setPhotoFeedback(null);
    setIsPhotoSyncing(true);
    setPhotoAction('remove');
    try {
      const result = await removeStoredProfilePhoto();
      if (!mountedRef.current) return;
      if (result.success) {
        setOwnerPhoto(DEFAULT_PHOTO_PATHS[0]);
        setPhotoFeedback({ text: 'Custom cloud photo cleared. Default asset restored.', isError: false });
      } else {
        setPhotoFeedback({ text: result.error || 'Failed to clear photo.', isError: true });
      }
    } finally {
      photoBusyRef.current = false;
      if (mountedRef.current) {
        setIsPhotoSyncing(false);
        setPhotoAction(null);
      }
    }
  };

  const handleToggleRead = async (msg: VisitorMessage) => {
    if (pendingMessageIdsRef.current.has(msg.id)) return;
    pendingMessageIdsRef.current.add(msg.id);
    setPendingMessageIds((prev) => ({ ...prev, [msg.id]: 'toggle' }));
    setMessagesError(null);
    try {
      await toggleMessageRead(msg.id, !msg.read);
    } catch (err) {
      if (mountedRef.current) {
        setMessagesError(err instanceof Error ? err.message : 'Failed to update message status.');
      }
    } finally {
      pendingMessageIdsRef.current.delete(msg.id);
      if (mountedRef.current) {
        setPendingMessageIds((prev) => {
          const next = { ...prev };
          delete next[msg.id];
          return next;
        });
      }
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (pendingMessageIdsRef.current.has(messageId)) return;
    pendingMessageIdsRef.current.add(messageId);
    setPendingMessageIds((prev) => ({ ...prev, [messageId]: 'delete' }));
    setMessagesError(null);
    try {
      await deleteVisitorMessage(messageId);
    } catch (err) {
      if (mountedRef.current) {
        setMessagesError(err instanceof Error ? err.message : 'Failed to delete message.');
      }
    } finally {
      pendingMessageIdsRef.current.delete(messageId);
      if (mountedRef.current) {
        setPendingMessageIds((prev) => {
          const next = { ...prev };
          delete next[messageId];
          return next;
        });
      }
    }
  };

  const handleRetryMessages = () => {
    setMessagesError(null);
    setMessagesRetryKey((prev) => prev + 1);
  };

  const handleExportJSON = () => {
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(messages, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `shishir_visitor_messages_${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const unreadCount = messages.filter((m) => !m.read).length;

  return (
    <div
      id="backend"
      className="min-h-screen bg-slate-950 text-slate-100 relative overflow-hidden pt-24 pb-20 border-t-4 border-amber-400"
    >
      {/* Subtle backdrop ambient glows */}
      <div className="absolute top-0 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-1/4 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Top Back to Portfolio Navigation Bar */}
        <div className="flex items-center justify-between mb-8 pb-4 border-b border-slate-800">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-300 hover:text-white border border-slate-700 text-xs font-bold transition-all shadow-xs cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-amber-400" />
            <span>Back to Public Portfolio</span>
          </button>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-950 border border-blue-800 text-sky-300 text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span>Firebase Admin Portal</span>
          </div>
        </div>

        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-10">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-blue-950 border border-blue-800 text-sky-300 text-xs font-bold uppercase tracking-wider mb-3 shadow-inner">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span>Owner Portal • Google Authentication & Firestore Rules</span>
          </div>

          <h2 className="font-display text-3xl sm:text-4xl font-black text-white tracking-tight">
            Direct Visitor Messages & Seat Admin
          </h2>
          <p className="text-slate-400 text-sm sm:text-base mt-2">
            Protected with Firebase Google Sign-in and server-enforced Firestore Security Rules on the Spark (free) plan.
          </p>
        </div>

        {/* MAIN CONTAINER */}
        <div className="max-w-4xl mx-auto">
          <AnimatePresence mode="wait">
            {authState.status === 'loading' ? (
              <motion.div
                key="loading-view"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-3xl bg-slate-800/90 border border-slate-700 p-10 text-center"
              >
                <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto mb-3" />
                <p className="text-sm text-slate-300 font-semibold">
                  Verifying Firebase Authentication session...
                </p>
              </motion.div>
            ) : authState.status === 'unconfigured' ? (
              /* STATE 1: .env.local Firebase Web App config has not been supplied yet */
              <motion.div
                key="unconfigured-view"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                className="rounded-3xl bg-slate-800/90 border border-amber-500/40 p-6 sm:p-10 shadow-2xl space-y-5"
              >
                <div className="flex items-center gap-3 pb-4 border-b border-slate-700">
                  <div className="w-12 h-12 rounded-2xl bg-amber-400/10 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
                    <KeyRound className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg text-white">
                      Firebase Web App Configuration Required
                    </h3>
                    <p className="text-xs text-slate-400">
                      Target project: <code className="text-amber-300">{configuredProjectId}</code> (Spark plan)
                    </p>
                  </div>
                </div>

                <p className="text-sm text-slate-300 leading-relaxed">
                  Hardcoded passwords and browser-only login tokens have been removed. To connect this admin portal to your Firebase project, copy{' '}
                  <code className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">.env.example</code>{' '}
                  to{' '}
                  <code className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">.env.local</code>{' '}
                  and add the public Web App values from Firebase Console → Project Settings → General → Your apps:
                </p>

                <ul className="text-xs text-slate-300 space-y-1.5 bg-slate-900/90 border border-slate-700 rounded-2xl p-4 font-mono">
                  <li>VITE_FIREBASE_API_KEY</li>
                  <li>VITE_FIREBASE_AUTH_DOMAIN=shishir-pokhrel.firebaseapp.com</li>
                  <li>VITE_FIREBASE_PROJECT_ID=shishir-pokhrel</li>
                  <li>VITE_FIREBASE_MESSAGING_SENDER_ID</li>
                  <li>VITE_FIREBASE_APP_ID</li>
                </ul>

                <p className="text-xs text-slate-400">
                  Never place service account private keys or admin passwords in frontend files.
                </p>
              </motion.div>
            ) : authState.status === 'signed_out' ? (
              /* STATE 2: Signed out -> Google Sign-In */
              <motion.div
                key="signed-out-view"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.3 }}
                className="rounded-3xl bg-slate-800/90 border border-slate-700 p-6 sm:p-10 shadow-2xl backdrop-blur-md"
              >
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-6 border-b border-slate-700/80 mb-8">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-amber-400/10 border border-amber-400/30 flex items-center justify-center text-amber-400">
                      <Lock className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-bold text-lg text-white">Admin Sign-In Required</h3>
                      <p className="text-xs text-slate-400">
                        Project: {configuredProjectId} • Verified Google account only
                      </p>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-amber-400/40 text-xs font-extrabold text-amber-300">
                    <UserCheck className="w-4 h-4 text-amber-400" />
                    <span>Firestore Rules Enforced</span>
                  </div>
                </div>

                {authError && (
                  <div className="mb-6 p-4 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{authError}</span>
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-amber-200 text-xs sm:text-sm leading-relaxed mb-6">
                  Sign in with your Google account to verify your identity with Firebase Authentication.
                  Access to messages and site editing is only unlocked if your account UID is listed in{' '}
                  <code className="text-amber-300">admins/&#123;uid&#125;</code> in Cloud Firestore.
                </div>

                <button
                  type="button"
                  id="admin-google-signin-btn"
                  disabled={authActionLoading}
                  onClick={handleGoogleSignIn}
                  className="w-full py-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-blue-950 font-extrabold text-sm transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  {authActionLoading ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{authActionLoading ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              </motion.div>
            ) : authState.status === 'pending_admin' ? (
              /* STATE 3: Signed in, NOT yet authorized in Firestore `/admins/{uid}` */
              <motion.div
                key="pending-admin-view"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                className="rounded-3xl bg-slate-800/95 border border-amber-400/40 p-6 sm:p-10 shadow-2xl space-y-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-700">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-amber-400/10 border border-amber-400/30 flex items-center justify-center text-amber-400">
                      <Lock className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-bold text-lg text-white">
                        Admin Authorization Pending
                      </h3>
                      <p className="text-xs text-slate-400">
                        Signed in as {authState.user?.email || 'unknown account'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>

                {authError && (
                  <div className="p-4 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{authError}</span>
                  </div>
                )}

                <p className="text-sm text-slate-300 leading-relaxed">
                  You are authenticated with Firebase, but no authorized admin document exists yet for this account in Cloud Firestore. Admin privileges are never assigned automatically by frontend code.
                </p>

                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-700 space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                    {authState.user?.emailVerified
                      ? 'Your Verified Firebase User UID'
                      : 'Your Firebase User UID (Email Not Verified)'}
                  </span>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <code className="text-xs sm:text-sm font-mono text-amber-300 break-all">
                      {authState.user?.uid}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors cursor-pointer shrink-0"
                    >
                      {copiedUid ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-amber-400" />
                          <span>Copy UID</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-blue-950/50 border border-blue-800/60 text-xs text-sky-200 leading-relaxed">
                  To authorize this account, create a document in Firebase Console → Firestore Database → collection{' '}
                  <code className="text-amber-300">admins</code> → Document ID:{' '}
                  <code className="text-amber-300">{authState.user?.uid}</code> with field{' '}
                  <code className="text-amber-300">role: &quot;admin&quot;</code>, then click re-check below.
                </div>

                <button
                  type="button"
                  disabled={authActionLoading}
                  onClick={handleReverifyAdmin}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${authActionLoading ? 'animate-spin' : ''}`} />
                  <span>Re-check Admin Authorization</span>
                </button>
              </motion.div>
            ) : (
              /* STATE 4: Authorized Admin Dashboard */
              <motion.div
                key="dashboard-view"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.3 }}
                className="rounded-3xl bg-slate-800/95 border border-slate-700 p-6 sm:p-8 shadow-2xl backdrop-blur-md"
              >
                {/* Admin Navbar */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-700 mb-6">
                  <div className="flex items-center gap-3">
                    <div className="relative w-12 h-12 rounded-full overflow-hidden border-2 border-amber-400 shadow-xs shrink-0 bg-sky-950">
                      {ownerPhoto ? (
                        <img
                          src={ownerPhoto}
                          alt="Shishir Pokhrel"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <span className="flex items-center justify-center h-full text-xs font-bold text-amber-300">
                          SP
                        </span>
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-base sm:text-lg text-white">
                          Shishir&apos;s Admin Seat
                        </h3>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700 text-[10px] font-bold">
                          Verified
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        {authState.user?.email} • Project: {configuredProjectId}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      onClick={handleExportJSON}
                      title="Download messages as JSON"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-amber-400" />
                      <span>Export JSON</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-200 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="mb-6 p-3 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{authError}</span>
                  </div>
                )}

                {/* Sub-Navigation Tabs */}
                <div className="space-y-3 mb-6 border-b border-slate-700/60 pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('messages')}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        activeTab === 'messages'
                          ? 'bg-amber-400 text-blue-950 shadow-xs'
                          : 'bg-slate-900/60 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>Direct Visitor Messages</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                          activeTab === 'messages'
                            ? 'bg-blue-950 text-amber-300'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {messages.length}
                      </span>
                      {unreadCount > 0 && (
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                      )}
                    </button>

                    <button
                      type="button"
                      id="admin-tab-orders"
                      onClick={() => setActiveTab('orders')}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        activeTab === 'orders'
                          ? 'bg-amber-400 text-blue-950 shadow-xs'
                          : 'bg-slate-900/60 text-slate-400 hover:text-white'
                      }`}
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      <span>Orders</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('customization')}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        activeTab === 'customization'
                          ? 'bg-amber-400 text-blue-950 shadow-xs'
                          : 'bg-slate-900/60 text-slate-400 hover:text-white'
                      }`}
                    >
                      <School className="w-3.5 h-3.5" />
                      <span>College Logo & Profile Photo</span>
                    </button>
                  </div>

                  {/* Selected Sections Content Management System */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2">
                    {(
                      [
                        ['profile', 'Profile'],
                        ['hero', 'Hero'],
                        ['about', 'About'],
                        ['education', 'Education'],
                        ['skills', 'Skills'],
                        ['hobbies', 'Hobbies'],
                        ['projects', 'Projects'],
                        ['certificates', 'Certificates'],
                        ['social_links', 'Social Links'],
                        ['services', 'Services'],
                        ['future_goals', 'Future Goals'],
                        ['contact', 'Contact'],
                        ['footer', 'Footer'],
                      ] as const
                    ).map(([tabKey, label]) => (
                      <button
                        key={tabKey}
                        type="button"
                        onClick={() => setActiveTab(tabKey)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          activeTab === tabKey
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-900/80 text-slate-300 hover:bg-slate-700 hover:text-white border border-slate-700/70'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* TAB 1: VISITOR MESSAGES LIST */}
                {activeTab === 'messages' && (
                  <div className="space-y-4">
                    {messagesError && (
                      <div className="p-3 rounded-xl bg-rose-950 border border-rose-800 text-rose-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                          <span>{messagesError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleRetryMessages}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold transition-colors cursor-pointer shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-slate-400 pb-2">
                      <span>
                        {isMessagesLoading
                          ? 'Loading messages...'
                          : (
                            <>
                              Total messages received: <strong>{messages.length}</strong>
                            </>
                          )}
                      </span>
                    </div>

                    {isMessagesLoading ? (
                      <div className="p-12 text-center rounded-2xl bg-slate-900/70 border border-slate-700/60">
                        <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto mb-3" />
                        <h4 className="text-white font-bold text-sm">Loading visitor messages...</h4>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                          Fetching the latest inbox entries from Cloud Firestore.
                        </p>
                      </div>
                    ) : messagesError && messages.length === 0 ? (
                      <div className="p-12 text-center rounded-2xl bg-slate-900/70 border border-rose-800/60">
                        <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-3" />
                        <h4 className="text-white font-bold text-sm">Could not load visitor messages</h4>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto mb-4">
                          {messagesError}
                        </p>
                        <button
                          type="button"
                          onClick={handleRetryMessages}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-extrabold transition-colors cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Try Again</span>
                        </button>
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="p-12 text-center rounded-2xl bg-slate-900/70 border border-slate-700/60">
                        <CircleDot className="w-10 h-10 text-slate-500 mx-auto mb-3" />
                        <h4 className="text-white font-bold text-sm">No visitor messages yet</h4>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                          When visitors submit the contact form, their messages will appear here.
                        </p>
                      </div>
                    ) : (
                      messages.map((msg) => {
                        const pendingAction = pendingMessageIds[msg.id];
                        const isPending = Boolean(pendingAction);
                        return (
                        <div
                          key={msg.id}
                          className={`p-5 rounded-2xl border transition-all ${
                            msg.read
                              ? 'bg-slate-900/60 border-slate-700/60 text-slate-300'
                              : 'bg-slate-900 border-amber-400/60 shadow-md text-white'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-sm text-amber-300">
                                  {msg.name}
                                </span>
                                {!msg.read && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/40 text-[10px] font-bold">
                                    NEW
                                  </span>
                                )}
                              </div>
                              <span className="text-xs text-slate-400">
                                {msg.email || 'No email provided'}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 text-xs">
                              <span className="text-[11px] text-slate-500">
                                {formatMessageTimestamp(msg.createdAt)}
                              </span>

                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => void handleToggleRead(msg)}
                                title={msg.read ? 'Mark as Unread' : 'Mark as Read'}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-slate-400 hover:text-white transition-colors cursor-pointer"
                              >
                                {pendingAction === 'toggle' ? (
                                  <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                                ) : (
                                  <CheckCircle2
                                    className={`w-4 h-4 ${
                                      msg.read ? 'text-emerald-400' : 'text-slate-500'
                                    }`}
                                  />
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => void handleDeleteMessage(msg.id)}
                                title="Delete Message"
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 disabled:opacity-50 disabled:cursor-not-allowed text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                              >
                                {pendingAction === 'delete' ? (
                                  <RefreshCw className="w-4 h-4 animate-spin text-rose-400" />
                                ) : (
                                  <Trash2 className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="pt-3">
                            <p className="text-sm leading-relaxed whitespace-pre-line text-slate-200">
                              {msg.message}
                            </p>

                            {msg.email && (
                              <div className="mt-4 pt-3 border-t border-slate-800 flex justify-end">
                                <a
                                  href={`mailto:${encodeURIComponent(msg.email)}?subject=${encodeURIComponent(
                                    'Re: Your message on my portfolio'
                                  )}&body=${encodeURIComponent(
                                    `Hi ${msg.name},\n\nThank you for reaching out through my portfolio!\n\nBest regards,\nShishir Pokhrel`
                                  )}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors"
                                >
                                  <Reply className="w-3.5 h-3.5" />
                                  <span>Reply to {msg.name}</span>
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* TAB 2: COLLEGE LOGO & PROFILE PHOTO (Spark-plan Firestore, no Storage) */}
                {activeTab === 'customization' && (
                  <div className="space-y-8">
                    {/* 1. College Logo */}
                    <div className="p-5 rounded-2xl bg-slate-900 border border-slate-700">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <School className="w-4 h-4 text-amber-400" />
                          <h4 className="font-bold text-sm text-white">
                            College & School Logo (Everest Secondary School & College)
                          </h4>
                        </div>
                      </div>
                      <p className="text-xs text-slate-400 mb-4">
                        Images are compressed to fit within Cloud Firestore&apos;s free Spark plan limits (no Firebase Storage required).
                      </p>

                      {logoFeedback && (
                        <div
                          className={`mb-4 p-3 rounded-xl text-xs flex items-center gap-2 border ${
                            logoFeedback.isError
                              ? 'bg-rose-950 border-rose-800 text-rose-200'
                              : 'bg-emerald-950 border-emerald-600 text-emerald-200'
                          }`}
                        >
                          {logoFeedback.isError ? (
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          <span>{logoFeedback.text}</span>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row items-center gap-5">
                        <div className="w-24 h-24 rounded-2xl border-2 border-dashed border-amber-400/50 bg-slate-950 p-2 flex items-center justify-center shrink-0">
                          {schoolLogo ? (
                            <img
                              src={schoolLogo}
                              alt="Everest College / School Logo"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <div className="text-center text-[10px] text-slate-500">
                              <School className="w-6 h-6 mx-auto mb-1 text-slate-600" />
                              <span>No college logo yet</span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label
                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs transition-colors shadow-xs ${
                              isLogoSyncing
                                ? 'opacity-60 cursor-not-allowed'
                                : 'hover:bg-blue-500 cursor-pointer'
                            }`}
                          >
                            {logoAction === 'upload' ? (
                              <RefreshCw className="w-4 h-4 text-amber-300 animate-spin" />
                            ) : (
                              <School className="w-4 h-4 text-amber-300" />
                            )}
                            <span>
                              {logoAction === 'upload' ? 'Saving...' : 'Upload College Logo File'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={isLogoSyncing}
                              onChange={handleSchoolLogoUpload}
                              className="hidden"
                            />
                          </label>

                          {schoolLogo && (
                            <>
                              <button
                                type="button"
                                onClick={() => downloadDataUrlFile(schoolLogo, 'college-logo.jpg')}
                                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download</span>
                              </button>

                              <button
                                type="button"
                                disabled={isLogoSyncing}
                                onClick={() => void handleRemoveSchoolLogo()}
                                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-950 disabled:opacity-60 disabled:cursor-not-allowed border border-slate-700 text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                              >
                                {logoAction === 'remove' ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                                <span>{logoAction === 'remove' ? 'Removing...' : 'Remove'}</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 2. Owner Profile Photo */}
                    <div className="p-5 rounded-2xl bg-slate-900 border border-slate-700">
                      <div className="flex items-center gap-2 mb-2">
                        <Camera className="w-4 h-4 text-amber-400" />
                        <h4 className="font-bold text-sm text-white">Owner Profile Photo</h4>
                      </div>
                      <p className="text-xs text-slate-400 mb-4">
                        Automatically resized to keep Firestore documents compact on the free Spark plan.
                      </p>

                      {photoFeedback && (
                        <div
                          className={`mb-4 p-3 rounded-xl text-xs flex items-center gap-2 border ${
                            photoFeedback.isError
                              ? 'bg-rose-950 border-rose-800 text-rose-200'
                              : 'bg-emerald-950 border-emerald-600 text-emerald-200'
                          }`}
                        >
                          {photoFeedback.isError ? (
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          <span>{photoFeedback.text}</span>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row items-center gap-5">
                        <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-amber-400 ring-4 ring-slate-800 shrink-0 bg-slate-950">
                          {ownerPhoto ? (
                            <img
                              src={ownerPhoto}
                              alt="Shishir Pokhrel"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-500">
                              SP
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label
                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 text-blue-950 font-extrabold text-xs transition-colors shadow-md ${
                              isPhotoSyncing
                                ? 'opacity-60 cursor-not-allowed'
                                : 'hover:bg-amber-300 cursor-pointer'
                            }`}
                          >
                            {photoAction === 'upload' ? (
                              <RefreshCw className="w-4 h-4 animate-spin" />
                            ) : (
                              <Camera className="w-4 h-4" />
                            )}
                            <span>
                              {photoAction === 'upload' ? 'Saving...' : 'Upload New Photo'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={isPhotoSyncing}
                              onChange={handleOwnerPhotoUpload}
                              className="hidden"
                            />
                          </label>

                          {ownerPhoto && (
                            <button
                              type="button"
                              onClick={() => downloadDataUrlFile(ownerPhoto, 'shishir-photo.jpg')}
                              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isPhotoSyncing}
                            onClick={() => void handleRemoveOwnerPhoto()}
                            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-950 disabled:opacity-60 disabled:cursor-not-allowed border border-slate-700 text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                          >
                            {photoAction === 'remove' ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {photoAction === 'remove' ? 'Resetting...' : 'Reset to Default'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'orders' && <OrdersManager />}
                {activeTab === 'profile' && <ProfileSettingsEditor />}
                {activeTab === 'hero' && <HeroSectionEditor />}
                {activeTab === 'about' && <AboutSectionEditor />}
                {activeTab === 'education' && (
                  <CollectionManager collectionName={COLLECTIONS.EDUCATION} />
                )}
                {activeTab === 'skills' && (
                  <CollectionManager collectionName={COLLECTIONS.SKILLS} />
                )}
                {activeTab === 'hobbies' && (
                  <CollectionManager collectionName={COLLECTIONS.HOBBIES} />
                )}
                {activeTab === 'projects' && (
                  <CollectionManager collectionName={COLLECTIONS.PROJECTS} />
                )}
                {activeTab === 'certificates' && (
                  <CollectionManager collectionName={COLLECTIONS.CERTIFICATES} />
                )}
                {activeTab === 'social_links' && (
                  <CollectionManager collectionName={COLLECTIONS.SOCIAL_LINKS} />
                )}
                {activeTab === 'services' && (
                  <CollectionManager collectionName={COLLECTIONS.SERVICES} />
                )}
                {activeTab === 'future_goals' && <FutureGoalEditor />}
                {activeTab === 'contact' && (
                  <ContactSectionEditor
                    onOpenSocialLinks={() => setActiveTab('social_links')}
                    onOpenMessages={() => setActiveTab('messages')}
                  />
                )}
                {activeTab === 'footer' && <FooterSectionEditor />}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
