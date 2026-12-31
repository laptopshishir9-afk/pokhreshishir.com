import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { usePortfolioContent } from '../../context/PortfolioContentContext';
import type { ProfileSettings } from '../../types';
import {
  MAX_DUAL_MEDIA_FIELD_LENGTH,
  optimizeImageForUpload,
} from '../../utils/imageOptimizer';
import { updateSiteContent, type SiteContent } from '../../utils/siteContentManager';

interface Feedback {
  text: string;
  isError: boolean;
}

interface IndependentFieldProps {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onSave: (nextValue: string) => Promise<void>;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  type?: 'text' | 'email' | 'url';
  required?: boolean;
  allowMediaUpload?: boolean;
}

const IndependentField: React.FC<IndependentFieldProps> = ({
  id,
  label,
  hint,
  value,
  onSave,
  multiline = false,
  rows = 3,
  maxLength,
  placeholder,
  type = 'text',
  required = false,
  allowMediaUpload = false,
}) => {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const isDirty = draft !== value;

  const handleSave = async () => {
    if (saving || uploading) return;
    if (required && !draft.trim()) {
      setFeedback({ text: `${label} cannot be empty.`, isError: true });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(draft);
      setFeedback({ text: `${label} saved to Firestore.`, isError: false });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : `Failed to save ${label.toLowerCase()}.`,
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploading || saving) return;

    setUploading(true);
    setFeedback(null);
    try {
      const optimized = await optimizeImageForUpload(
        file,
        650,
        650,
        0.8,
        MAX_DUAL_MEDIA_FIELD_LENGTH
      );
      setDraft(optimized);
      await onSave(optimized);
      setFeedback({ text: `${label} uploaded and saved.`, isError: false });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Failed to process image.',
        isError: true,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleClear = async () => {
    if (saving || uploading) return;
    setSaving(true);
    setFeedback(null);
    try {
      setDraft('');
      await onSave('');
      setFeedback({ text: `${label} cleared.`, isError: false });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : `Failed to clear ${label.toLowerCase()}.`,
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-700/80 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <label htmlFor={id} className="text-xs font-bold text-white block">
            {label}
          </label>
          {hint && <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allowMediaUpload && (
            <>
              <label
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-bold transition-colors ${
                  uploading || saving ? 'opacity-60 cursor-not-allowed' : 'hover:bg-blue-500 cursor-pointer'
                }`}
              >
                {uploading ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploading || saving}
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              {(draft || value) && (
                <button
                  type="button"
                  disabled={saving || uploading}
                  onClick={() => void handleClear()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 border border-slate-700 text-rose-300 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            disabled={saving || uploading || !isDirty}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed text-blue-950 text-[11px] font-extrabold transition-colors cursor-pointer"
          >
            {saving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{saving ? 'Saving...' : 'Save Field'}</span>
          </button>
        </div>
      </div>

      {allowMediaUpload && draft && (
        <div className="w-16 h-16 rounded-xl overflow-hidden border border-amber-400/50 bg-slate-950 flex items-center justify-center">
          <img
            src={draft}
            alt={label}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top"
          />
        </div>
      )}

      {multiline ? (
        <textarea
          id={id}
          rows={rows}
          maxLength={maxLength}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (feedback) setFeedback(null);
          }}
          placeholder={placeholder}
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
        />
      ) : (
        <input
          id={id}
          type={type}
          maxLength={maxLength}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (feedback) setFeedback(null);
          }}
          placeholder={placeholder}
          className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
        />
      )}

      {feedback && (
        <div
          className={`flex items-center gap-1.5 text-[11px] font-semibold ${
            feedback.isError ? 'text-rose-300' : 'text-emerald-300'
          }`}
        >
          {feedback.isError ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};

function useFieldSavers() {
  const { saveProfilePatch } = usePortfolioContent();

  const saveProfileField = async (
    field: keyof Omit<ProfileSettings, 'updatedAt' | 'updatedBy'>,
    value: string
  ) => {
    await saveProfilePatch({ [field]: value });
  };

  const saveContentField = async (
    field: keyof Omit<SiteContent, 'updatedAt' | 'updatedBy'>,
    value: string
  ) => {
    const res = await updateSiteContent({ [field]: value });
    if (!res.success) {
      throw new Error(res.error || 'Failed to update site content.');
    }
  };

  return { saveProfileField, saveContentField };
}

export const ProfileSettingsEditor: React.FC = () => {
  const { profile, hasProfileDoc, refreshProfile } = usePortfolioContent();
  const { saveProfileField } = useFieldSavers();

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-700">
        <div>
          <h4 className="font-bold text-sm text-white">Profile Settings</h4>
          <p className="text-xs text-slate-400">
            Stored in <code className="text-amber-300">site_settings/profile</code>. Each field saves independently without overwriting the rest.
            {!hasProfileDoc && ' (Currently showing defaults until you save your first field.)'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshProfile()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
          <span>Reload</span>
        </button>
      </div>

      <IndependentField
        id="cms-profile-name"
        label="Full Name"
        hint="Displayed in Navbar, About Me page, and Footer."
        value={profile.name}
        required
        maxLength={120}
        onSave={(v) => saveProfileField('name', v.trim())}
      />
      <IndependentField
        id="cms-profile-headline"
        label="Headline / Role"
        hint="Short subtitle shown in Navbar, About Me page, and Footer."
        value={profile.headline}
        maxLength={200}
        onSave={(v) => saveProfileField('headline', v.trim())}
      />
      <IndependentField
        id="cms-profile-location"
        label="Location"
        hint="Shown on About Me, Contact, and Footer."
        value={profile.location}
        maxLength={200}
        onSave={(v) => saveProfileField('location', v.trim())}
      />
      <IndependentField
        id="cms-profile-email"
        label="Public Email"
        hint="Shown in the Contact section and email links."
        type="email"
        value={profile.email}
        maxLength={160}
        onSave={(v) => saveProfileField('email', v.trim())}
      />
      <IndependentField
        id="cms-profile-bioshort"
        label="Short Bio"
        hint="Summary biography stored in profile settings."
        multiline
        rows={3}
        maxLength={1000}
        value={profile.bioShort}
        onSave={(v) => saveProfileField('bioShort', v)}
      />
      <IndependentField
        id="cms-profile-biofull"
        label="Full Biography (Separate Paragraphs With Blank Lines)"
        hint="Displayed on the dedicated About Me page. Leave empty to keep the existing default biography."
        multiline
        rows={6}
        maxLength={8000}
        value={profile.bioFull}
        onSave={(v) => saveProfileField('bioFull', v)}
      />
      <IndependentField
        id="cms-profile-goal"
        label="Profile Future Goal Summary"
        hint="Stored on site_settings/profile."
        multiline
        rows={2}
        maxLength={500}
        value={profile.futureGoal}
        onSave={(v) => saveProfileField('futureGoal', v)}
      />
      <IndependentField
        id="cms-profile-photo"
        label="Profile Photo URL / Image"
        hint="HTTPS URL, /assets/ path, or compressed image upload (≤ 450 KB; combined with school logo ≤ 900 KB). Leave empty to use the existing site_media/default photo."
        value={profile.photoUrl}
        allowMediaUpload
        placeholder="https://... or /assets/shishir-photo.jpg"
        onSave={(v) => saveProfileField('photoUrl', v.trim())}
      />
      <IndependentField
        id="cms-profile-logo"
        label="School Logo URL / Image"
        hint="HTTPS URL, /assets/ path, or compressed image upload (≤ 450 KB; combined with profile photo ≤ 900 KB). Leave empty to use the existing site_media/default logo."
        value={profile.schoolLogoUrl}
        allowMediaUpload
        placeholder="https://... or /assets/college-logo.png"
        onSave={(v) => saveProfileField('schoolLogoUrl', v.trim())}
      />
    </div>
  );
};

export const HeroSectionEditor: React.FC = () => {
  const { siteContent } = usePortfolioContent();
  const { saveContentField } = useFieldSavers();

  return (
    <div className="space-y-4">
      <div className="pb-2 border-b border-slate-700">
        <h4 className="font-bold text-sm text-white">Hero Section</h4>
        <p className="text-xs text-slate-400">
          Stored in <code className="text-amber-300">site_content/default</code>. Update any heading or intro text independently.
        </p>
      </div>
      <IndependentField
        id="cms-hero-prefix"
        label="Greeting Prefix"
        hint='Text typed before your name (e.g. "Hi, I’m ").'
        value={siteContent.heroPrefix}
        maxLength={60}
        onSave={(v) => saveContentField('heroPrefix', v)}
      />
      <IndependentField
        id="cms-hero-name"
        label="Display Name"
        hint="Main hero heading name."
        value={siteContent.heroName}
        required
        maxLength={120}
        onSave={(v) => saveContentField('heroName', v.trim())}
      />
      <IndependentField
        id="cms-hero-subtitle"
        label="Subtitle Line"
        hint="Uppercase subtitle below the main heading."
        value={siteContent.heroSubtitle}
        maxLength={200}
        onSave={(v) => saveContentField('heroSubtitle', v)}
      />
      <IndependentField
        id="cms-hero-intro"
        label="Hero Introduction Paragraph"
        hint="Shown inside the white introduction card beneath the photo."
        multiline
        rows={4}
        maxLength={1500}
        value={siteContent.heroIntro}
        onSave={(v) => saveContentField('heroIntro', v)}
      />
    </div>
  );
};

export const AboutSectionEditor: React.FC = () => {
  const { siteContent } = usePortfolioContent();
  const { saveContentField } = useFieldSavers();

  return (
    <div className="space-y-4">
      <div className="pb-2 border-b border-slate-700">
        <h4 className="font-bold text-sm text-white">About Section</h4>
        <p className="text-xs text-slate-400">
          Stored in <code className="text-amber-300">site_content/default</code>. Changes appear on the homepage About section and fallback education details.
        </p>
      </div>
      <IndependentField
        id="cms-about-story"
        label="About Narrative"
        hint="Main paragraph in the About Me section on the homepage."
        multiline
        rows={5}
        maxLength={5000}
        value={siteContent.aboutStory}
        onSave={(v) => saveContentField('aboutStory', v)}
      />
      <IndependentField
        id="cms-about-school"
        label="School Name"
        hint="Displayed in About badge, Education fallback, and Footer."
        value={siteContent.schoolName}
        maxLength={200}
        onSave={(v) => saveContentField('schoolName', v)}
      />
      <IndependentField
        id="cms-about-school-location"
        label="School Location"
        hint="Displayed on the About & Education fallback cards."
        value={siteContent.schoolLocation}
        maxLength={200}
        onSave={(v) => saveContentField('schoolLocation', v)}
      />
      <IndependentField
        id="cms-about-milestone"
        label="Academic Milestone"
        hint="Displayed in the Education fallback card when no education records exist."
        value={siteContent.academicMilestone}
        maxLength={200}
        onSave={(v) => saveContentField('academicMilestone', v)}
      />
    </div>
  );
};

export const FutureGoalEditor: React.FC = () => {
  const { siteContent } = usePortfolioContent();
  const { saveContentField } = useFieldSavers();

  return (
    <div className="space-y-4">
      <div className="pb-2 border-b border-slate-700">
        <h4 className="font-bold text-sm text-white">Future Goals</h4>
        <p className="text-xs text-slate-400">
          Updates the quote inside the homepage Future Goal section via <code className="text-amber-300">site_content/default</code>.
        </p>
      </div>
      <IndependentField
        id="cms-future-goal"
        label="Future Goal Statement"
        hint="Main quote displayed in the Future Goal banner."
        multiline
        rows={4}
        maxLength={1000}
        value={siteContent.futureGoal}
        onSave={(v) => saveContentField('futureGoal', v)}
      />
    </div>
  );
};

export const ContactSectionEditor: React.FC<{
  onOpenSocialLinks: () => void;
  onOpenMessages: () => void;
}> = ({ onOpenSocialLinks, onOpenMessages }) => {
  const { profile } = usePortfolioContent();
  const { saveProfileField } = useFieldSavers();

  return (
    <div className="space-y-4">
      <div className="pb-2 border-b border-slate-700">
        <h4 className="font-bold text-sm text-white">Contact Section</h4>
        <p className="text-xs text-slate-400">
          Uses <code className="text-amber-300">site_settings/profile</code> for email & location (no duplicate collection). Visitor submissions remain in <code className="text-amber-300">visitor_messages</code>.
        </p>
      </div>
      <IndependentField
        id="cms-contact-email"
        label="Contact Email Address"
        type="email"
        value={profile.email}
        maxLength={160}
        onSave={(v) => saveProfileField('email', v.trim())}
      />
      <IndependentField
        id="cms-contact-location"
        label="Contact Location"
        value={profile.location}
        maxLength={200}
        onSave={(v) => saveProfileField('location', v.trim())}
      />
      <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-700/80 flex flex-wrap items-center gap-3 text-xs">
        <span className="text-slate-300 font-semibold">Related Contact Content:</span>
        <button
          type="button"
          onClick={onOpenSocialLinks}
          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer"
        >
          Manage Social Links
        </button>
        <button
          type="button"
          onClick={onOpenMessages}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 font-bold cursor-pointer"
        >
          Open Visitor Messages Inbox
        </button>
      </div>
    </div>
  );
};

export const FooterSectionEditor: React.FC = () => {
  const { profile, siteContent } = usePortfolioContent();
  const { saveProfileField, saveContentField } = useFieldSavers();

  return (
    <div className="space-y-4">
      <div className="pb-2 border-b border-slate-700">
        <h4 className="font-bold text-sm text-white">Footer Identity</h4>
        <p className="text-xs text-slate-400">
          Reuses <code className="text-amber-300">site_settings/profile</code> and <code className="text-amber-300">site_content/default</code> so there is a single source of truth across the website.
        </p>
      </div>
      <IndependentField
        id="cms-footer-name"
        label="Brand / Owner Name"
        value={profile.name}
        required
        maxLength={120}
        onSave={(v) => saveProfileField('name', v.trim())}
      />
      <IndependentField
        id="cms-footer-headline"
        label="Subtitle Line"
        value={profile.headline}
        maxLength={200}
        onSave={(v) => saveProfileField('headline', v.trim())}
      />
      <IndependentField
        id="cms-footer-location"
        label="Footer Location"
        value={profile.location}
        maxLength={200}
        onSave={(v) => saveProfileField('location', v.trim())}
      />
      <IndependentField
        id="cms-footer-school"
        label="Copyright School Name"
        value={siteContent.schoolName}
        maxLength={200}
        onSave={(v) => saveContentField('schoolName', v)}
      />
    </div>
  );
};
