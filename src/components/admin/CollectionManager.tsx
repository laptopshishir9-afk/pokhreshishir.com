import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { usePortfolioContent } from '../../context/PortfolioContentContext';
import type {
  CertificateRecord,
  EducationRecord,
  HobbyRecord,
  ProjectRecord,
  ServiceRecord,
  SkillRecord,
  SocialLinkRecord,
} from '../../types';
import { optimizeImageForUpload } from '../../utils/imageOptimizer';
import {
  COLLECTIONS,
  deletePortfolioItem,
  fetchOrderedCollection,
  updatePortfolioItem,
  upsertPortfolioItem,
  type PortfolioCollectionName,
  type PortfolioRecord,
} from '../../utils/portfolioFirestore';

type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'url'
  | 'media'
  | 'select'
  | 'boolean'
  | 'list';

interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  options?: { value: string; label: string }[];
  hint?: string;
}

interface CollectionConfig {
  collection: PortfolioCollectionName;
  title: string;
  singular: string;
  description: string;
  hasVisibility?: 'visible' | 'active';
  hasFeatured?: boolean;
  visibilityNote?: string;
  fields: FieldDef[];
  getLabel: (item: Record<string, unknown>) => string;
  getSublabel: (item: Record<string, unknown>) => string;
  createDefault: (nextOrder: number) => Record<string, unknown>;
}

const COLLECTION_CONFIGS: Record<PortfolioCollectionName, CollectionConfig> = {
  [COLLECTIONS.EDUCATION]: {
    collection: COLLECTIONS.EDUCATION,
    title: 'Education',
    singular: 'Education Record',
    description: 'Manage schools, class levels, milestones, subjects, and logos.',
    visibilityNote:
      'Education schema has no visibility boolean in firestore.rules; add, edit, reorder, or delete records to control display.',
    fields: [
      { key: 'institution', label: 'Institution', type: 'text', required: true, maxLength: 200 },
      { key: 'level', label: 'Class / Level', type: 'text', maxLength: 100, placeholder: 'Class 11' },
      { key: 'faculty', label: 'Faculty', type: 'text', maxLength: 120, placeholder: 'Computer Science' },
      { key: 'location', label: 'Location', type: 'text', maxLength: 200 },
      { key: 'period', label: 'Period', type: 'text', maxLength: 64, placeholder: '2025 - 2026' },
      { key: 'milestone', label: 'Milestone', type: 'text', maxLength: 200, placeholder: 'Passed SEE with A+' },
      { key: 'subjects', label: 'Subjects (comma-separated)', type: 'list', hint: 'Up to 20 items.' },
      { key: 'logoUrl', label: 'Logo URL or Image Upload', type: 'media', placeholder: 'https://... or /assets/college-logo.png' },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.institution || 'Untitled'),
    getSublabel: (i) => [i.level, i.faculty, i.period].filter(Boolean).join(' • '),
    createDefault: (order) => ({
      institution: '',
      level: '',
      faculty: '',
      location: '',
      period: '',
      milestone: '',
      subjects: [],
      logoUrl: '',
      order,
    }),
  },
  [COLLECTIONS.SKILLS]: {
    collection: COLLECTIONS.SKILLS,
    title: 'Skills',
    singular: 'Skill',
    description: 'Manage technical, learning, creative, and tools skills.',
    visibilityNote:
      'Skills schema has no visibility boolean in firestore.rules; add, edit, reorder, or delete items to control display.',
    fields: [
      { key: 'name', label: 'Skill Name', type: 'text', required: true, maxLength: 80 },
      { key: 'fullName', label: 'Full Name', type: 'text', maxLength: 120 },
      {
        key: 'category',
        label: 'Category',
        type: 'select',
        required: true,
        options: [
          { value: 'basic', label: 'Basic Knowledge' },
          { value: 'learning', label: 'Currently Learning' },
          { value: 'creative', label: 'Creative Skills' },
          { value: 'tools', label: 'Tools' },
        ],
      },
      { key: 'tag', label: 'Tag', type: 'text', maxLength: 60 },
      { key: 'description', label: 'Description', type: 'textarea', maxLength: 500 },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.name || 'Untitled'),
    getSublabel: (i) => [i.category, i.tag].filter(Boolean).join(' • '),
    createDefault: (order) => ({
      name: '',
      fullName: '',
      category: 'learning',
      tag: '',
      description: '',
      order,
    }),
  },
  [COLLECTIONS.HOBBIES]: {
    collection: COLLECTIONS.HOBBIES,
    title: 'Hobbies',
    singular: 'Hobby',
    description: 'Manage personal passions and disciplines displayed on the homepage.',
    visibilityNote:
      'Hobbies schema has no visibility boolean in firestore.rules; add, edit, reorder, or delete items to control display.',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true, maxLength: 100 },
      {
        key: 'icon',
        label: 'Icon',
        type: 'select',
        options: [
          { value: 'BookOpen', label: 'BookOpen' },
          { value: 'Hammer', label: 'Hammer' },
          { value: 'Code2', label: 'Code2' },
          { value: 'Layout', label: 'Layout' },
          { value: 'Film', label: 'Film' },
          { value: 'PenTool', label: 'PenTool' },
          { value: 'Compass', label: 'Compass' },
          { value: 'Sparkles', label: 'Sparkles' },
        ],
      },
      { key: 'shortDesc', label: 'Short Description', type: 'textarea', maxLength: 400 },
      { key: 'tags', label: 'Tags (comma-separated)', type: 'list', hint: 'Up to 10 tags.' },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.title || 'Untitled'),
    getSublabel: (i) => String(i.shortDesc || '').slice(0, 70),
    createDefault: (order) => ({
      title: '',
      icon: 'Sparkles',
      shortDesc: '',
      tags: [],
      order,
    }),
  },
  [COLLECTIONS.PROJECTS]: {
    collection: COLLECTIONS.PROJECTS,
    title: 'Projects',
    singular: 'Project',
    description: 'Showcase portfolio projects. Displayed publicly once at least one project is saved.',
    hasFeatured: true,
    fields: [
      { key: 'title', label: 'Project Title', type: 'text', required: true, maxLength: 120 },
      { key: 'tagline', label: 'Tagline', type: 'text', maxLength: 200 },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        required: true,
        options: [
          { value: 'Coming Soon', label: 'Coming Soon' },
          { value: 'In Progress', label: 'In Progress' },
          { value: 'Completed', label: 'Completed' },
        ],
      },
      { key: 'description', label: 'Description', type: 'textarea', maxLength: 2000 },
      { key: 'techStack', label: 'Tech Stack (comma-separated)', type: 'list', hint: 'Up to 15 items.' },
      { key: 'liveUrl', label: 'Live URL (https://)', type: 'url', maxLength: 500, placeholder: 'https://...' },
      { key: 'repoUrl', label: 'Repository URL (https://)', type: 'url', maxLength: 500, placeholder: 'https://github.com/...' },
      { key: 'imageUrl', label: 'Preview Image URL or Upload', type: 'media', placeholder: 'https://... or /assets/...' },
      { key: 'featured', label: 'Featured Project', type: 'boolean' },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.title || 'Untitled'),
    getSublabel: (i) => [i.status, i.featured ? 'Featured' : ''].filter(Boolean).join(' • '),
    createDefault: (order) => ({
      title: '',
      tagline: '',
      status: 'In Progress',
      description: '',
      techStack: [],
      liveUrl: '',
      repoUrl: '',
      imageUrl: '',
      featured: false,
      order,
    }),
  },
  [COLLECTIONS.CERTIFICATES]: {
    collection: COLLECTIONS.CERTIFICATES,
    title: 'Certificates',
    singular: 'Certificate',
    description: 'Manage certificates and verified achievements.',
    visibilityNote:
      'Certificates schema has no visibility boolean in firestore.rules; add, edit, reorder, or delete records to control display.',
    fields: [
      { key: 'title', label: 'Certificate Title', type: 'text', required: true, maxLength: 160 },
      { key: 'issuer', label: 'Issuer / Organization', type: 'text', required: true, maxLength: 160 },
      { key: 'issueDate', label: 'Issue Date', type: 'text', maxLength: 40, placeholder: '2025' },
      { key: 'credentialUrl', label: 'Credential URL (https://)', type: 'url', maxLength: 500, placeholder: 'https://...' },
      { key: 'imageUrl', label: 'Certificate Image URL or Upload', type: 'media', placeholder: 'https://...' },
      { key: 'description', label: 'Description', type: 'textarea', maxLength: 1000 },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.title || 'Untitled'),
    getSublabel: (i) => [i.issuer, i.issueDate].filter(Boolean).join(' • '),
    createDefault: (order) => ({
      title: '',
      issuer: '',
      issueDate: '',
      credentialUrl: '',
      imageUrl: '',
      description: '',
      order,
    }),
  },
  [COLLECTIONS.SOCIAL_LINKS]: {
    collection: COLLECTIONS.SOCIAL_LINKS,
    title: 'Social Links',
    singular: 'Social Link',
    description: 'Manage social media icons and visibility in Contact section.',
    hasVisibility: 'visible',
    fields: [
      {
        key: 'platform',
        label: 'Platform',
        type: 'select',
        required: true,
        options: [
          { value: 'facebook', label: 'Facebook' },
          { value: 'instagram', label: 'Instagram' },
          { value: 'tiktok', label: 'TikTok' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'email', label: 'Email' },
          { value: 'github', label: 'GitHub' },
          { value: 'youtube', label: 'YouTube' },
          { value: 'linkedin', label: 'LinkedIn' },
          { value: 'website', label: 'Website' },
        ],
      },
      { key: 'label', label: 'Display Label', type: 'text', maxLength: 80 },
      { key: 'url', label: 'URL (https:// or mailto:)', type: 'url', required: true, maxLength: 500, placeholder: 'https://... or mailto:...' },
      { key: 'visible', label: 'Visible on Public Website', type: 'boolean' },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.label || i.platform || 'Link'),
    getSublabel: (i) => `${i.visible ? 'Visible' : 'Hidden'} • ${String(i.url || '')}`,
    createDefault: (order) => ({
      platform: 'website',
      label: '',
      url: '',
      visible: true,
      order,
    }),
  },
  [COLLECTIONS.SERVICES]: {
    collection: COLLECTIONS.SERVICES,
    title: 'Services',
    singular: 'Service',
    description: 'Manage services & pricing packages displayed on the public site and available for online ordering.',
    hasVisibility: 'active',
    fields: [
      { key: 'title', label: 'Service Title', type: 'text', required: true, maxLength: 120 },
      { key: 'description', label: 'Description', type: 'textarea', maxLength: 1500 },
      { key: 'priceLabel', label: 'Price Label', type: 'text', required: true, maxLength: 64, placeholder: 'Starting at NPR 5,000' },
      { key: 'currency', label: 'Currency', type: 'text', maxLength: 10, placeholder: 'NPR' },
      { key: 'deliveryTime', label: 'Delivery Time', type: 'text', maxLength: 64, placeholder: '5-7 days' },
      { key: 'features', label: 'Features (comma-separated)', type: 'list', hint: 'Up to 15 features.' },
      { key: 'active', label: 'Visible (Active) on Public Website', type: 'boolean' },
      { key: 'order', label: 'Display Order', type: 'number' },
    ],
    getLabel: (i) => String(i.title || 'Untitled'),
    getSublabel: (i) => `${i.active ? 'Active' : 'Hidden'} • ${String(i.priceLabel || '')}`,
    createDefault: (order) => ({
      title: '',
      description: '',
      priceLabel: '',
      currency: 'NPR',
      deliveryTime: '',
      features: [],
      active: true,
      order,
    }),
  },
};

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function parseListInput(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

interface CollectionManagerProps {
  collectionName: PortfolioCollectionName;
}

export const CollectionManager: React.FC<CollectionManagerProps> = ({ collectionName }) => {
  const config = COLLECTION_CONFIGS[collectionName];
  const { refreshCollection } = usePortfolioContent();

  const [items, setItems] = useState<Array<Record<string, unknown> & { id: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [formDraft, setFormDraft] = useState<Record<string, unknown>>({});
  const [initialDraft, setInitialDraft] = useState<Record<string, unknown>>({});
  const [listTextMap, setListTextMap] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOrderedCollection<PortfolioRecord>(collectionName, 100, {
        includeHidden: true,
      });
      if (!mountedRef.current) return;
      setItems(data as unknown as Array<Record<string, unknown> & { id: string }>);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : `Failed to load ${config.title.toLowerCase()}.`);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [collectionName, config.title]);

  useEffect(() => {
    setEditingId(null);
    setIsCreating(false);
    setFeedback(null);
    setConfirmDeleteId(null);
    void loadItems();
  }, [loadItems]);

  const openCreate = () => {
    const nextOrder = items.length > 0 ? Math.max(...items.map((x) => Number(x.order) || 0)) + 1 : 1;
    const defaults = config.createDefault(nextOrder);
    const lists: Record<string, string> = {};
    for (const f of config.fields) {
      if (f.type === 'list') lists[f.key] = '';
    }
    setListTextMap(lists);
    setFormDraft(defaults);
    setInitialDraft(defaults);
    setEditingId(null);
    setIsCreating(true);
    setFeedback(null);
  };

  const openEdit = (item: Record<string, unknown> & { id: string }) => {
    const copy: Record<string, unknown> = { ...item };
    const lists: Record<string, string> = {};
    for (const f of config.fields) {
      if (f.type === 'list') {
        lists[f.key] = Array.isArray(item[f.key]) ? (item[f.key] as string[]).join(', ') : '';
      }
    }
    setListTextMap(lists);
    setFormDraft(copy);
    setInitialDraft(copy);
    setEditingId(item.id);
    setIsCreating(false);
    setFeedback(null);
  };

  const closeForm = () => {
    setEditingId(null);
    setIsCreating(false);
    setFormDraft({});
    setInitialDraft({});
    setListTextMap({});
  };

  const handleUploadMedia = async (fieldKey: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingKey) return;

    setUploadingKey(fieldKey);
    setFeedback(null);
    try {
      const optimized = await optimizeImageForUpload(file, 700, 700, 0.8, 450000);
      setFormDraft((prev) => ({ ...prev, [fieldKey]: optimized }));
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Failed to process image file.',
        isError: true,
      });
    } finally {
      setUploadingKey(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploadingKey) return;

    const prepared: Record<string, unknown> = { ...formDraft };
    for (const f of config.fields) {
      if (f.type === 'list') {
        prepared[f.key] = parseListInput(listTextMap[f.key] || '');
      } else if (f.type === 'number') {
        const parsed = Number(prepared[f.key]);
        prepared[f.key] = Number.isFinite(parsed) ? parsed : 0;
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      if (isCreating) {
        const id = makeDocId(collectionName.slice(0, 4));
        await upsertPortfolioItem(collectionName, {
          ...prepared,
          id,
        } as PortfolioRecord);
        setFeedback({ text: `${config.singular} added to Firestore.`, isError: false });
      } else if (editingId) {
        // Compute only changed fields for safe partial update
        const diff: Record<string, unknown> = {};
        for (const f of config.fields) {
          const nextVal = prepared[f.key];
          const prevVal = initialDraft[f.key];
          if (JSON.stringify(nextVal) !== JSON.stringify(prevVal)) {
            diff[f.key] = nextVal;
          }
        }
        if (Object.keys(diff).length === 0) {
          setFeedback({ text: 'No fields were changed.', isError: false });
          setSaving(false);
          return;
        }
        await updatePortfolioItem(collectionName, editingId, diff);
        setFeedback({ text: `${config.singular} updated.`, isError: false });
      }
      closeForm();
      await loadItems();
      await refreshCollection(collectionName);
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : `Failed to save ${config.singular.toLowerCase()}.`,
        isError: true,
      });
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleToggleBoolean = async (
    item: Record<string, unknown> & { id: string },
    fieldKey: 'visible' | 'active' | 'featured'
  ) => {
    if (busyId) return;
    setBusyId(item.id);
    setFeedback(null);
    try {
      await updatePortfolioItem(collectionName, item.id, {
        [fieldKey]: !Boolean(item[fieldKey]),
      } as Partial<EducationRecord | SkillRecord | HobbyRecord | SocialLinkRecord | ProjectRecord | CertificateRecord | ServiceRecord>);
      await loadItems();
      await refreshCollection(collectionName);
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Failed to update visibility.',
        isError: true,
      });
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setFeedback(null);
    try {
      await deletePortfolioItem(collectionName, id);
      setConfirmDeleteId(null);
      if (editingId === id) closeForm();
      setFeedback({ text: `${config.singular} deleted.`, isError: false });
      await loadItems();
      await refreshCollection(collectionName);
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : `Failed to delete ${config.singular.toLowerCase()}.`,
        isError: true,
      });
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-700">
        <div>
          <h4 className="font-bold text-sm text-white">{config.title} Manager</h4>
          <p className="text-xs text-slate-400 mt-0.5">{config.description}</p>
          {config.visibilityNote && (
            <p className="text-[11px] text-amber-300/80 mt-1">{config.visibilityNote}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadItems()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-extrabold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add {config.singular}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
            feedback.isError
              ? 'bg-rose-950 border-rose-800 text-rose-200'
              : 'bg-emerald-950 border-emerald-700 text-emerald-200'
          }`}
        >
          {feedback.isError ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Create / Edit Form */}
      {(isCreating || editingId) && (
        <form
          onSubmit={handleSave}
          className="p-5 rounded-2xl bg-slate-900 border border-amber-400/50 space-y-4"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-700">
            <h5 className="font-bold text-sm text-amber-300">
              {isCreating ? `Add New ${config.singular}` : `Edit ${config.singular}`}
            </h5>
            <button
              type="button"
              onClick={closeForm}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {config.fields.map((field) => {
              const isWide =
                field.type === 'textarea' || field.type === 'media' || field.type === 'list';
              const fieldId = `cms-${collectionName}-${field.key}`;
              return (
                <div key={field.key} className={isWide ? 'sm:col-span-2 space-y-1.5' : 'space-y-1.5'}>
                  {field.type !== 'boolean' && (
                    <label htmlFor={fieldId} className="block text-xs font-bold text-slate-200">
                      {field.label}
                      {field.required && <span className="text-amber-400 ml-0.5">*</span>}
                    </label>
                  )}

                  {field.type === 'textarea' ? (
                    <textarea
                      id={fieldId}
                      rows={3}
                      maxLength={field.maxLength}
                      value={String(formDraft[field.key] ?? '')}
                      onChange={(e) =>
                        setFormDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  ) : field.type === 'select' ? (
                    <select
                      id={fieldId}
                      value={String(formDraft[field.key] ?? '')}
                      onChange={(e) =>
                        setFormDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {field.options?.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'boolean' ? (
                    <label className="inline-flex items-center gap-2 pt-4 cursor-pointer text-xs font-bold text-slate-200">
                      <input
                        id={fieldId}
                        type="checkbox"
                        checked={Boolean(formDraft[field.key])}
                        onChange={(e) =>
                          setFormDraft((prev) => ({ ...prev, [field.key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-amber-400"
                      />
                      <span>{field.label}</span>
                    </label>
                  ) : field.type === 'list' ? (
                    <input
                      id={fieldId}
                      type="text"
                      value={listTextMap[field.key] ?? ''}
                      onChange={(e) =>
                        setListTextMap((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder="React, TypeScript, Tailwind CSS"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  ) : field.type === 'media' ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          id={fieldId}
                          type="text"
                          value={String(formDraft[field.key] ?? '')}
                          onChange={(e) =>
                            setFormDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <label
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold ${
                            uploadingKey === field.key
                              ? 'opacity-60 cursor-not-allowed'
                              : 'hover:bg-blue-500 cursor-pointer'
                          }`}
                        >
                          {uploadingKey === field.key ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Camera className="w-3.5 h-3.5" />
                          )}
                          <span>{uploadingKey === field.key ? 'Uploading...' : 'Upload Image'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={uploadingKey === field.key}
                            onChange={(e) => void handleUploadMedia(field.key, e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                      {Boolean(formDraft[field.key]) && (
                        <img
                          src={String(formDraft[field.key])}
                          alt={field.label}
                          referrerPolicy="no-referrer"
                          className="w-20 h-20 object-cover rounded-xl border border-slate-700 bg-slate-950"
                        />
                      )}
                    </div>
                  ) : (
                    <input
                      id={fieldId}
                      type={field.type === 'number' ? 'number' : 'text'}
                      min={field.type === 'number' ? 0 : undefined}
                      max={field.type === 'number' ? 10000 : undefined}
                      maxLength={field.maxLength}
                      required={field.required}
                      value={String(formDraft[field.key] ?? '')}
                      onChange={(e) =>
                        setFormDraft((prev) => ({
                          ...prev,
                          [field.key]:
                            field.type === 'number' ? Number(e.target.value) : e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  )}
                  {field.hint && <p className="text-[10px] text-slate-400">{field.hint}</p>}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-700">
            <button
              type="button"
              onClick={closeForm}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(uploadingKey)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-blue-950 text-xs font-extrabold cursor-pointer"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving...' : isCreating ? 'Create' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      )}

      {/* List */}
      {loading ? (
        <div className="p-10 text-center rounded-2xl bg-slate-900/70 border border-slate-700/60">
          <RefreshCw className="w-6 h-6 text-amber-400 animate-spin mx-auto mb-2" />
          <p className="text-xs text-slate-300">Loading {config.title.toLowerCase()}...</p>
        </div>
      ) : error ? (
        <div className="p-6 text-center rounded-2xl bg-rose-950/50 border border-rose-800 space-y-3">
          <p className="text-xs text-rose-200">{error}</p>
          <button
            type="button"
            onClick={() => void loadItems()}
            className="px-4 py-2 rounded-xl bg-amber-400 text-blue-950 text-xs font-extrabold cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="p-8 text-center rounded-2xl bg-slate-900/70 border border-slate-700/60 space-y-2">
          <p className="text-sm font-bold text-white">No {config.title.toLowerCase()} saved in Firestore yet</p>
          <p className="text-xs text-slate-400">
            Click &ldquo;Add {config.singular}&rdquo; above to create your first record. Existing static fallback content stays visible on sections that support it.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const isBusy = busyId === item.id;
            const visKey = config.hasVisibility;
            const isVis = visKey ? Boolean(item[visKey]) : true;
            return (
              <div
                key={item.id}
                className="p-4 rounded-2xl bg-slate-900/90 border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">
                      #{String(item.order ?? 0)}
                    </span>
                    <span className="font-bold text-sm text-white truncate">
                      {config.getLabel(item)}
                    </span>
                    {visKey && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          isVis
                            ? 'bg-emerald-950 border-emerald-700 text-emerald-300'
                            : 'bg-slate-800 border-slate-600 text-slate-400'
                        }`}
                      >
                        {isVis ? (visKey === 'active' ? 'Active' : 'Visible') : 'Hidden'}
                      </span>
                    )}
                    {config.hasFeatured && Boolean(item.featured) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300">
                        Featured
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 truncate mt-1">
                    {config.getSublabel(item)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {visKey && (
                    <button
                      type="button"
                      disabled={isBusy}
                      title={isVis ? 'Hide from public site' : 'Show on public site'}
                      onClick={() => void handleToggleBoolean(item, visKey)}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-50 cursor-pointer"
                    >
                      {isVis ? <Eye className="w-4 h-4 text-emerald-400" /> : <EyeOff className="w-4 h-4 text-slate-400" />}
                    </button>
                  )}

                  {config.hasFeatured && (
                    <button
                      type="button"
                      disabled={isBusy}
                      title={item.featured ? 'Unfeature project' : 'Mark as featured'}
                      onClick={() => void handleToggleBoolean(item, 'featured')}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-300 disabled:opacity-50 cursor-pointer"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          item.featured ? 'text-amber-400 fill-amber-400' : 'text-slate-400'
                        }`}
                      />
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    title={`Edit ${config.singular}`}
                    onClick={() => openEdit(item)}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-blue-900 text-sky-300 hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  {confirmDeleteId === item.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(item.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? 'Deleting...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      title={`Delete ${config.singular}`}
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
