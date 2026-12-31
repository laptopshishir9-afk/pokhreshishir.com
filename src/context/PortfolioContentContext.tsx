import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isFirebaseConfigured } from '../firebase';
import { PERSONAL_INFO } from '../data/portfolioData';
import type {
  CertificateRecord,
  EducationRecord,
  HobbyRecord,
  ProfileSettings,
  ProjectRecord,
  ServiceRecord,
  SkillRecord,
  SocialLinkRecord,
} from '../types';
import {
  COLLECTIONS,
  fetchOrderedCollection,
  fetchSiteSetting,
  saveProfileSettings,
  updateProfileSettings,
  type PortfolioCollectionName,
} from '../utils/portfolioFirestore';
import {
  DEFAULT_SITE_CONTENT,
  getSiteContent,
  subscribeSiteContent,
  type SiteContent,
} from '../utils/siteContentManager';

export const DEFAULT_PROFILE_SETTINGS: Omit<ProfileSettings, 'updatedAt' | 'updatedBy'> = {
  name: PERSONAL_INFO.name,
  headline: 'Class 11 • Computer Science',
  bioShort: DEFAULT_SITE_CONTENT.heroIntro,
  bioFull: '',
  location: PERSONAL_INFO.location,
  email: PERSONAL_INFO.email,
  photoUrl: '',
  schoolLogoUrl: '',
  futureGoal: DEFAULT_SITE_CONTENT.futureGoal,
};

export interface PortfolioContentContextValue {
  profile: Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>;
  hasProfileDoc: boolean;
  siteContent: SiteContent;
  education: EducationRecord[];
  skills: SkillRecord[];
  hobbies: HobbyRecord[];
  socialLinks: SocialLinkRecord[];
  projects: ProjectRecord[];
  certificates: CertificateRecord[];
  services: ServiceRecord[];
  loading: boolean;
  refreshProfile: () => Promise<void>;
  refreshCollection: (collectionName: PortfolioCollectionName) => Promise<void>;
  refreshAll: () => Promise<void>;
  saveProfilePatch: (
    updates: Partial<Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>>
  ) => Promise<void>;
}

const PortfolioContentContext = createContext<PortfolioContentContextValue | null>(null);

export const PortfolioContentProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [profile, setProfile] = useState<Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>>(
    DEFAULT_PROFILE_SETTINGS
  );
  const [hasProfileDoc, setHasProfileDoc] = useState(false);
  const [siteContent, setSiteContent] = useState<SiteContent>(() => getSiteContent());
  const [education, setEducation] = useState<EducationRecord[]>([]);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [hobbies, setHobbies] = useState<HobbyRecord[]>([]);
  const [socialLinks, setSocialLinks] = useState<SocialLinkRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const warnedPermissionRef = useRef(false);

  const handlePublicPermissionDenied = useCallback(() => {
    if (warnedPermissionRef.current) return;
    warnedPermissionRef.current = true;
    console.warn(
      'Using default portfolio content: Firestore denied public reads on this project. Publish firestore.rules (and composite indexes from firestore.indexes.json) in Firebase Console to enable live content.'
    );
  }, []);

  // Keep siteContent synced with siteContentManager
  useEffect(() => {
    return subscribeSiteContent((next) => {
      setSiteContent(next);
    });
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!isFirebaseConfigured) return;
    try {
      const saved = await fetchSiteSetting<ProfileSettings>('profile', {
        fallbackOnPermissionDenied: true,
        onPermissionDenied: handlePublicPermissionDenied,
      });
      if (saved) {
        setHasProfileDoc(true);
        setProfile({
          name: saved.name || DEFAULT_PROFILE_SETTINGS.name,
          headline: saved.headline ?? DEFAULT_PROFILE_SETTINGS.headline,
          bioShort: saved.bioShort ?? DEFAULT_PROFILE_SETTINGS.bioShort,
          bioFull: saved.bioFull ?? '',
          location: saved.location ?? DEFAULT_PROFILE_SETTINGS.location,
          email: saved.email ?? DEFAULT_PROFILE_SETTINGS.email,
          photoUrl: saved.photoUrl ?? '',
          schoolLogoUrl: saved.schoolLogoUrl ?? '',
          futureGoal: saved.futureGoal ?? DEFAULT_PROFILE_SETTINGS.futureGoal,
        });
      } else {
        setHasProfileDoc(false);
      }
    } catch {
      // Safe fallback to default profile on transient read errors
    }
  }, [handlePublicPermissionDenied]);

  const refreshCollection = useCallback(async (collectionName: PortfolioCollectionName) => {
    if (!isFirebaseConfigured) return;
    const readOpts = {
      fallbackOnPermissionDenied: true,
      onPermissionDenied: handlePublicPermissionDenied,
    };
    try {
      switch (collectionName) {
        case COLLECTIONS.EDUCATION:
          setEducation(await fetchOrderedCollection<EducationRecord>(COLLECTIONS.EDUCATION, undefined, readOpts));
          break;
        case COLLECTIONS.SKILLS:
          setSkills(await fetchOrderedCollection<SkillRecord>(COLLECTIONS.SKILLS, undefined, readOpts));
          break;
        case COLLECTIONS.HOBBIES:
          setHobbies(await fetchOrderedCollection<HobbyRecord>(COLLECTIONS.HOBBIES, undefined, readOpts));
          break;
        case COLLECTIONS.SOCIAL_LINKS:
          setSocialLinks(await fetchOrderedCollection<SocialLinkRecord>(COLLECTIONS.SOCIAL_LINKS, undefined, readOpts));
          break;
        case COLLECTIONS.PROJECTS:
          setProjects(await fetchOrderedCollection<ProjectRecord>(COLLECTIONS.PROJECTS, undefined, readOpts));
          break;
        case COLLECTIONS.CERTIFICATES:
          setCertificates(
            await fetchOrderedCollection<CertificateRecord>(COLLECTIONS.CERTIFICATES, undefined, readOpts)
          );
          break;
        case COLLECTIONS.SERVICES:
          setServices(await fetchOrderedCollection<ServiceRecord>(COLLECTIONS.SERVICES, undefined, readOpts));
          break;
      }
    } catch {
      // Keep previous/fallback content if read fails
    }
  }, [handlePublicPermissionDenied]);

  const refreshAll = useCallback(async () => {
    if (!isFirebaseConfigured) return;
    setLoading(true);
    try {
      await Promise.allSettled([
        refreshProfile(),
        refreshCollection(COLLECTIONS.EDUCATION),
        refreshCollection(COLLECTIONS.SKILLS),
        refreshCollection(COLLECTIONS.HOBBIES),
        refreshCollection(COLLECTIONS.SOCIAL_LINKS),
        refreshCollection(COLLECTIONS.PROJECTS),
        refreshCollection(COLLECTIONS.CERTIFICATES),
        refreshCollection(COLLECTIONS.SERVICES),
      ]);
    } finally {
      setLoading(false);
    }
  }, [refreshProfile, refreshCollection]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const saveProfilePatch = useCallback(
    async (updates: Partial<Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>>) => {
      const existing = await fetchSiteSetting<ProfileSettings>('profile');
      if (existing) {
        await updateProfileSettings(updates);
      } else {
        await saveProfileSettings({
          ...DEFAULT_PROFILE_SETTINGS,
          ...profile,
          ...updates,
        });
      }
      setHasProfileDoc(true);
      setProfile((prev) => ({
        ...prev,
        ...updates,
      }));
    },
    [profile]
  );

  return (
    <PortfolioContentContext.Provider
      value={{
        profile,
        hasProfileDoc,
        siteContent,
        education,
        skills,
        hobbies,
        socialLinks,
        projects,
        certificates,
        services,
        loading,
        refreshProfile,
        refreshCollection,
        refreshAll,
        saveProfilePatch,
      }}
    >
      {children}
    </PortfolioContentContext.Provider>
  );
};

export function usePortfolioContent(): PortfolioContentContextValue {
  const ctx = useContext(PortfolioContentContext);
  if (!ctx) {
    return {
      profile: DEFAULT_PROFILE_SETTINGS,
      hasProfileDoc: false,
      siteContent: DEFAULT_SITE_CONTENT,
      education: [],
      skills: [],
      hobbies: [],
      socialLinks: [],
      projects: [],
      certificates: [],
      services: [],
      loading: false,
      refreshProfile: async () => {},
      refreshCollection: async () => {},
      refreshAll: async () => {},
      saveProfilePatch: async () => {
        throw new Error('PortfolioContentProvider is not mounted.');
      },
    };
  }
  return ctx;
}
