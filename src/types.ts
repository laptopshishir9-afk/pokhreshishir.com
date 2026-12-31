export type SkillLevel = 'Basic' | 'Learning' | 'Exploring';

export interface SkillItem {
  name: string;
  level: SkillLevel;
  category: 'programming' | 'web' | 'creative' | 'tools';
  icon: string;
  description: string;
  color: string;
}

export interface EducationInfo {
  school: string;
  class: string;
  faculty: string;
  location: string;
  subjects: string[];
  previousGrade: string;
}

export interface HobbyItem {
  id: string;
  title: string;
  icon: string;
  emoji: string;
  shortDesc: string;
  tags: string[];
}

export interface ProjectPlaceholder {
  id: string;
  title: string;
  tagline: string;
  status: 'Coming Soon' | 'In Progress';
  description: string;
  techStack: string[];
  plannedFeatures: string[];
}

export interface VideoEditPlaceholder {
  id: string;
  title: string;
  type: string;
  software: string;
  aspectRatio: string;
  duration?: string;
  description: string;
}

export interface JourneyStage {
  step: number;
  phase: string;
  subtitle: string;
  description: string;
  details: string[];
}

export interface SocialLink {
  platform: 'facebook' | 'instagram' | 'tiktok' | 'whatsapp' | 'email';
  name: string;
  url: string;
  color: string;
  ariaLabel: string;
}

// ---------------------------------------------------------------------------
// Firestore-Ready Types (Spark-plan compatible, no Firebase Storage required)
// ---------------------------------------------------------------------------

export interface ProfileSettings {
  name: string;
  headline: string;
  bioShort: string;
  bioFull: string;
  location: string;
  email: string;
  photoUrl: string;
  schoolLogoUrl: string;
  futureGoal: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface ThemeSettings {
  primaryColor: string;
  accentColor: string;
  mode: 'light' | 'dark' | 'system';
  siteTitle: string;
  siteDescription: string;
  showAdminNavLink: boolean;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface SocialLinkRecord {
  id: string;
  platform: string;
  label: string;
  url: string;
  order: number;
  visible: boolean;
  updatedAt?: unknown;
}

export interface EducationRecord {
  id: string;
  institution: string;
  level: string;
  faculty: string;
  location: string;
  period: string;
  milestone: string;
  subjects: string[];
  logoUrl: string;
  order: number;
  updatedAt?: unknown;
}

export interface SkillRecord {
  id: string;
  name: string;
  fullName: string;
  category: 'basic' | 'learning' | 'creative' | 'tools';
  tag: string;
  description: string;
  order: number;
  updatedAt?: unknown;
}

export interface HobbyRecord {
  id: string;
  title: string;
  icon: string;
  shortDesc: string;
  tags: string[];
  order: number;
  updatedAt?: unknown;
}

export interface ProjectRecord {
  id: string;
  title: string;
  tagline: string;
  status: 'Coming Soon' | 'In Progress' | 'Completed';
  description: string;
  techStack: string[];
  liveUrl: string;
  repoUrl: string;
  imageUrl: string;
  order: number;
  featured: boolean;
  updatedAt?: unknown;
}

export interface CertificateRecord {
  id: string;
  title: string;
  issuer: string;
  issueDate: string;
  credentialUrl: string;
  imageUrl: string;
  description: string;
  order: number;
  updatedAt?: unknown;
}

export interface ServiceRecord {
  id: string;
  title: string;
  description: string;
  priceLabel: string;
  currency: string;
  deliveryTime: string;
  features: string[];
  active: boolean;
  order: number;
  updatedAt?: unknown;
}

export interface InquiryRecord {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'new' | 'read' | 'replied' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderRecord {
  id: string;
  clientName: string;
  clientEmail: string;
  serviceId: string;
  serviceTitle: string;
  budgetLabel: string;
  details: string;
  status: 'pending' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

