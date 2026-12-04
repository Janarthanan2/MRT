import { useEffect, useState } from 'react'
import { adminApi } from './api/api'

interface CmsSection {
  id: string
  type: string
  order: number
  visible: boolean
  content: Record<string, any>
  ui: { backgroundVariant?: string; textAlign?: string; paddingY?: string }
}

interface CmsPage {
  slug: string
  title: string
  seoTitle?: string
  seoDescription?: string
  status?: string
  updatedAt?: string
  sections: CmsSection[]
}

const BRASS = '#8B6318'

const DEFAULT_THEME = {
  storeName: 'MRT Metal Mart',
  tagline: 'Crafted in Pure Brass',
  logoUrl: '',
  announcementBar: {
    enabled: true,
    text: 'Free shipping on orders above ₹2,000 | Use code FIRSTBUY for 15% off your first order',
    link: 'catalog',
    bgColor: '#8B6318',
    textColor: '#FDF8EE',
  },
  colors: {
    primaryBrass: '#8B6318',
    accentGold: '#C4991E',
    background: '#F7F0DF',
    surface: '#FDF8EE',
    textPrimary: '#1C1308',
    textMuted: '#7A5530',
  },
  typography: {
    headingFont: "'Playfair Display', Georgia, serif",
    bodyFont: "'Outfit', system-ui, sans-serif",
    baseScale: '100%',
  },
  layout: {
    borderRadius: '12px',
    containerMaxWidth: '1280px',
  },
}

const THEME_PRESETS = [
  {
    id: 'default',
    name: 'MRT Heritage Brass (Default)',
    description: 'Warm Kerala ivory, antique brass & Playfair serif',
    colors: DEFAULT_THEME.colors,
    typography: DEFAULT_THEME.typography,
    layout: DEFAULT_THEME.layout,
    announcementBg: '#8B6318',
    announcementText: '#FDF8EE',
  },
  {
    id: 'ivory-gold',
    name: 'Temple Ivory & Pure Gold',
    description: 'Bright pearl cream with luminous festival gold',
    colors: {
      primaryBrass: '#9A6E12',
      accentGold: '#D4A843',
      background: '#FCF9F2',
      surface: '#FFFFFF',
      textPrimary: '#22170A',
      textMuted: '#85623A',
    },
    typography: {
      headingFont: "'Cormorant Garamond', Georgia, serif",
      bodyFont: "'Outfit', system-ui, sans-serif",
      baseScale: '100%',
    },
    layout: { borderRadius: '12px', containerMaxWidth: '1280px' },
    announcementBg: '#9A6E12',
    announcementText: '#FFFFFF',
  },
  {
    id: 'kansa-bronze',
    name: 'Antique Kansa Bronze',
    description: 'Deep bell-metal bronze with earthy parchment tones',
    colors: {
      primaryBrass: '#6B4C12',
      accentGold: '#B08223',
      background: '#EFE6D5',
      surface: '#F9F4EA',
      textPrimary: '#1A1208',
      textMuted: '#684B2C',
    },
    typography: DEFAULT_THEME.typography,
    layout: { borderRadius: '8px', containerMaxWidth: '1280px' },
    announcementBg: '#4A2E0E',
    announcementText: '#F7F0DF',
  },
]

function mergeWithDefaultTheme(raw: any) {
  return {
    ...DEFAULT_THEME,
    ...(raw || {}),
    announcementBar: { ...DEFAULT_THEME.announcementBar, ...(raw?.announcementBar || {}) },
    colors: { ...DEFAULT_THEME.colors, ...(raw?.colors || {}) },
    typography: { ...DEFAULT_THEME.typography, ...(raw?.typography || {}) },
    layout: { ...DEFAULT_THEME.layout, ...(raw?.layout || {}) },
  }
}

function applyThemeCssVars(t: any) {
  if (typeof document === 'undefined' || !t) return
  const root = document.documentElement.style
  if (t.colors?.primaryBrass) root.setProperty('--color-brass', t.colors.primaryBrass)
  if (t.colors?.accentGold) root.setProperty('--color-brass-light', t.colors.accentGold)
  if (t.colors?.background) root.setProperty('--color-ivory', t.colors.background)
  if (t.colors?.surface) root.setProperty('--color-cream', t.colors.surface)
  if (t.colors?.textPrimary) root.setProperty('--color-charcoal', t.colors.textPrimary)
  if (t.typography?.headingFont) root.setProperty('--font-family-display', t.typography.headingFont)
  if (t.typography?.bodyFont) root.setProperty('--font-family-body', t.typography.bodyFont)
}

const SECTION_TEMPLATES: Record<string, () => CmsSection> = {
  hero: () => ({
    id: `hero-${Date.now()}`,
    type: 'hero',
    order: 99,
    visible: true,
    content: {
      badge: 'New Collection',
      heading: 'Handcrafted Kerala Brassware',
      subheading: 'Timeless pieces cast by master artisans.',
      ctaText: 'Shop Now',
      ctaTarget: 'catalog',
      imageUrl: '',
    },
    ui: { backgroundVariant: 'warm', textAlign: 'left', paddingY: 'lg' },
  }),
  features: () => ({
    id: `features-${Date.now()}`,
    type: 'features',
    order: 99,
    visible: true,
    content: {
      badge: 'Highlights',
      heading: 'Crafted With Tradition',
      subheading: 'Authentic materials and heirloom quality.',
      items: [
        { title: 'Pure Brass', description: 'Temple-grade lead-free brass.' },
        { title: 'Artisan Made', description: 'Hand-finished by Kerala sthapathis.' },
      ],
    },
    ui: { backgroundVariant: 'surface', textAlign: 'center', paddingY: 'md' },
  }),
  story: () => ({
    id: `story-${Date.now()}`,
    type: 'story',
    order: 99,
    visible: true,
    content: {
      badge: 'Our Story',
      heading: 'Three Generations of Heritage',
      subheading: 'Preserving sacred bell-metal craft since 1962.',
      body: 'Every lamp and idol is poured in small batches using traditional moulds.',
      imageUrl: '',
    },
    ui: { backgroundVariant: 'warm', textAlign: 'left', paddingY: 'md' },
  }),
  faq_list: () => ({
    id: `faq-${Date.now()}`,
    type: 'faq_list',
    order: 99,
    visible: true,
    content: {
      badge: 'FAQ',
      heading: 'Common Questions',
      subheading: 'Care, shipping, and custom commissions.',
      items: [{ question: 'How do I clean brass?', answer: 'Use tamarind paste or pitambari and dry immediately.' }],
    },
    ui: { backgroundVariant: 'warm', textAlign: 'left', paddingY: 'md' },
  }),
  cta_banner: () => ({
    id: `cta-${Date.now()}`,
    type: 'cta_banner',
    order: 99,
    visible: true,
    content: {
      badge: 'Custom Commissions',
      heading: 'Looking for Bespoke Temple Brassware?',
      subheading: 'Request a custom quote from our foundry.',
      ctaText: 'Request Quote',
      ctaTarget: 'custom-order',
      imageUrl: '',
    },
    ui: { backgroundVariant: 'brass', textAlign: 'center', paddingY: 'md' },
  }),
  rich_text: () => ({
    id: `text-${Date.now()}`,
    type: 'rich_text',
    order: 99,
    visible: true,
    content: {
      badge: 'Editorial',
      heading: 'Section Title',
      subheading: 'Optional subtitle',
      body: 'Write your page copy here.',
    },
    ui: { backgroundVariant: 'surface', textAlign: 'left', paddingY: 'md' },
  }),
}

export default function CmsEditor({ initialSlug = 'home' }: { initialSlug?: string }) {
  const [tab, setTab] = useState<'pages' | 'theme' | 'preview'>('pages')
  const [theme, setTheme] = useState<any>(DEFAULT_THEME)
  const [pages, setPages] = useState<CmsPage[]>([])
  const [selectedSlug, setSelectedSlug] = useState(initialSlug || 'home')
  const [currentPage, setCurrentPage] = useState<CmsPage | null>(null)
  const [selectedSectionId, setSelectedSectionId] = useState<string>('')
  const [revisions, setRevisions] = useState<any[]>([])
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop')
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  const notify = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg)
      setStatusMsg('')
    } else {
      setStatusMsg(msg)
      setErrorMsg('')
    }
  }

  useEffect(() => {
    Promise.all([adminApi.cmsTheme(), adminApi.cmsPages()])
      .then(([themeData, pageList]) => {
        setTheme(mergeWithDefaultTheme(themeData))
        if (Array.isArray(pageList) && pageList.length) {
          setPages(pageList)
          const targetSlug = initialSlug || 'home'
          const initial = pageList.find((p: CmsPage) => p.slug === targetSlug) || pageList.find((p: CmsPage) => p.slug === 'home') || pageList[0]
          setSelectedSlug(initial.slug)
          setCurrentPage(initial)
          setSelectedSectionId(initial.sections?.[0]?.id || '')
        }
      })
      .catch((e) => notify(e instanceof Error ? e.message : 'Failed to load CMS data', true))
  }, [])

  useEffect(() => {
    if (!selectedSlug) return
    adminApi.cmsPage(selectedSlug)
      .then((p: CmsPage) => {
        setCurrentPage(p)
        setSelectedSectionId(p.sections?.[0]?.id || '')
      })
      .catch(() => {})
    adminApi.cmsRevisions(selectedSlug)
      .then((revs: any[]) => setRevisions(Array.isArray(revs) ? revs : []))
      .catch(() => setRevisions([]))
  }, [selectedSlug])

  const selectedSection = currentPage?.sections?.find((s) => s.id === selectedSectionId) || null

  const updateSection = (id: string, updater: (s: CmsSection) => CmsSection) => {
    if (!currentPage) return
    setCurrentPage({
      ...currentPage,
      sections: currentPage.sections.map((s) => (s.id === id ? updater(s) : s)),
    })
  }

  const moveSection = (index: number, dir: -1 | 1) => {
    if (!currentPage) return
    const next = [...currentPage.sections]
    const target = index + dir
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    setCurrentPage({
      ...currentPage,
      sections: next.map((s, i) => ({ ...s, order: i + 1 })),
    })
  }

  const addSection = (type: string) => {
    if (!currentPage) return
    const factory = SECTION_TEMPLATES[type] || SECTION_TEMPLATES.rich_text
    const sec = factory()
    sec.order = currentPage.sections.length + 1
    setCurrentPage({ ...currentPage, sections: [...currentPage.sections, sec] })
    setSelectedSectionId(sec.id)
  }

  const deleteSection = (id: string) => {
    if (!currentPage) return
    const remaining = currentPage.sections.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: i + 1 }))
    setCurrentPage({ ...currentPage, sections: remaining })
    if (selectedSectionId === id) setSelectedSectionId(remaining[0]?.id || '')
  }

  const uploadMedia = async (file: File | undefined, onUrl: (url: string) => void) => {
    if (!file) return
    setUploading(true)
    try {
      const res = await adminApi.uploadImage(file)
      onUrl(res.url)
      notify('Image uploaded to GridFS.')
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Image upload failed', true)
    } finally {
      setUploading(false)
    }
  }

  const saveDraft = async () => {
    if (!currentPage) return
    setSaving(true)
    try {
      const saved = await adminApi.saveCmsPage(currentPage.slug, {
        title: currentPage.title,
        seoTitle: currentPage.seoTitle,
        seoDescription: currentPage.seoDescription,
        sections: currentPage.sections,
      })
      setCurrentPage(saved)
      setPages((prev) => prev.map((p) => (p.slug === saved.slug ? saved : p)))
      notify(`Draft saved for "${saved.slug}".`)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save draft', true)
    } finally {
      setSaving(false)
    }
  }

  const publishPage = async () => {
    if (!currentPage) return
    setSaving(true)
    try {
      await adminApi.saveCmsPage(currentPage.slug, {
        title: currentPage.title,
        seoTitle: currentPage.seoTitle,
        seoDescription: currentPage.seoDescription,
        sections: currentPage.sections,
      })
      const published = await adminApi.publishCmsPage(currentPage.slug)
      setCurrentPage(published)
      setPages((prev) => prev.map((p) => (p.slug === published.slug ? published : p)))
      const revs = await adminApi.cmsRevisions(currentPage.slug)
      setRevisions(Array.isArray(revs) ? revs : [])
      notify(`Published "${published.slug}" live!`)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to publish page', true)
    } finally {
      setSaving(false)
    }
  }

  const rollback = async (revId: number) => {
    if (!currentPage) return
    setSaving(true)
    try {
      const restored = await adminApi.rollbackCmsPage(currentPage.slug, revId)
      setCurrentPage(restored)
      setSelectedSectionId(restored.sections?.[0]?.id || '')
      notify(`Rolled back "${currentPage.slug}" to revision #${revId}.`)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Rollback failed', true)
    } finally {
      setSaving(false)
    }
  }

  const saveTheme = async (overrideTheme?: any) => {
    const payload = overrideTheme || theme
    if (!payload) return
    setSaving(true)
    try {
      const saved = await adminApi.updateCmsTheme(payload)
      const merged = mergeWithDefaultTheme(saved)
      setTheme(merged)
      applyThemeCssVars(merged)
      notify(overrideTheme ? 'Reset to MRT Default Theme & applied live!' : 'Theme & UI/UX tokens saved and applied!')
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save theme', true)
    } finally {
      setSaving(false)
    }
  }

  const applyPreset = (preset: (typeof THEME_PRESETS)[number]) => {
    setTheme((prev: any) => ({
      ...mergeWithDefaultTheme(prev),
      colors: { ...preset.colors },
      typography: { ...preset.typography },
      layout: { ...preset.layout },
      announcementBar: {
        ...(prev?.announcementBar || DEFAULT_THEME.announcementBar),
        bgColor: preset.announcementBg,
        textColor: preset.announcementText,
      },
    }))
    notify(`Loaded preset "${preset.name}" — click "Save & Apply Theme" to publish.`)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-800">Pages & UI/UX Editor</h2>
          <p className="text-xs text-stone-500">Edit every storefront page, section layout, image, navigation, and live theme tokens.</p>
        </div>
        <div className="flex gap-2">
          {([
            { id: 'pages', label: 'All-Pages Editor' },
            { id: 'theme', label: 'Theme & UI/UX Studio' },
            { id: 'preview', label: 'Live Preview & Revisions' },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                tab === t.id ? 'text-white border-transparent' : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
              }`}
              style={tab === t.id ? { background: BRASS } : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800">{statusMsg}</div>}
      {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{errorMsg}</div>}

      {tab === 'pages' && currentPage && (
        <div className="space-y-4">
          {/* Page selector + Actions */}
          <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="border border-stone-200 rounded-lg px-3 py-2 text-sm font-medium text-stone-800 outline-none focus:border-amber-600"
              >
                {pages.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    /{p.slug} — {p.title}
                  </option>
                ))}
              </select>
              <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${currentPage.status === 'PUBLISHED' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
                {currentPage.status || 'DRAFT'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setTab('preview')} className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50">
                Preview
              </button>
              <button disabled={saving} onClick={() => void saveDraft()} className="px-4 py-2 text-xs font-semibold rounded-lg border border-amber-700 text-amber-800 hover:bg-amber-50 disabled:opacity-50">
                Save Draft
              </button>
              <button disabled={saving} onClick={() => void publishPage()} className="px-4 py-2 text-xs font-semibold rounded-lg text-white disabled:opacity-50" style={{ background: BRASS }}>
                {saving ? 'Saving…' : 'Publish Live'}
              </button>
            </div>
          </div>

          {/* SEO Metadata */}
          <div className="bg-white border border-stone-200 rounded-xl p-4 grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Page Title</label>
              <input value={currentPage.title || ''} onChange={(e) => setCurrentPage({ ...currentPage, title: e.target.value })} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-amber-600" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">SEO Title</label>
              <input value={currentPage.seoTitle || ''} onChange={(e) => setCurrentPage({ ...currentPage, seoTitle: e.target.value })} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-amber-600" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">SEO Description</label>
              <input value={currentPage.seoDescription || ''} onChange={(e) => setCurrentPage({ ...currentPage, seoDescription: e.target.value })} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-amber-600" />
            </div>
          </div>

          {/* Section List + Inspector */}
          <div className="grid lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">Sections ({currentPage.sections.length})</h3>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      addSection(e.target.value)
                      e.target.value = ''
                    }
                  }}
                  className="text-xs border border-stone-200 rounded-lg px-2 py-1 text-stone-700"
                >
                  <option value="">+ Add Section</option>
                  {Object.keys(SECTION_TEMPLATES).map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                {currentPage.sections.map((s, idx) => (
                  <div
                    key={s.id}
                    onClick={() => setSelectedSectionId(s.id)}
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      selectedSectionId === s.id ? 'border-amber-600 bg-amber-50/40' : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">{s.type}</span>
                        <p className="text-xs font-semibold text-stone-800 truncate mt-1">{s.content?.heading || s.id}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => moveSection(idx, -1)} className="px-1.5 py-0.5 text-xs border border-stone-200 rounded hover:bg-white" title="Move up">↑</button>
                        <button onClick={() => moveSection(idx, 1)} className="px-1.5 py-0.5 text-xs border border-stone-200 rounded hover:bg-white" title="Move down">↓</button>
                        <button
                          onClick={() => updateSection(s.id, (prev) => ({ ...prev, visible: !prev.visible }))}
                          className={`px-1.5 py-0.5 text-[10px] rounded border ${s.visible ? 'bg-green-50 text-green-700 border-green-200' : 'bg-stone-100 text-stone-500 border-stone-200'}`}
                        >
                          {s.visible ? 'Shown' : 'Hidden'}
                        </button>
                        <button onClick={() => deleteSection(s.id)} className="px-1.5 py-0.5 text-xs text-red-600 hover:bg-red-50 rounded" title="Delete">✕</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              {!selectedSection ? (
                <p className="text-sm text-stone-400">Select a section on the left to edit its content and UI/UX layout.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                    <h3 className="text-sm font-bold text-stone-800">Editing Section: {selectedSection.type}</h3>
                    <div className="flex gap-2">
                      <select
                        value={selectedSection.ui?.backgroundVariant || 'warm'}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, ui: { ...s.ui, backgroundVariant: e.target.value } }))}
                        className="text-xs border border-stone-200 rounded-lg px-2.5 py-1.5"
                      >
                        <option value="warm">Bg: Warm Sand</option>
                        <option value="surface">Bg: Surface White</option>
                        <option value="brass">Bg: Brass Accent</option>
                        <option value="dark">Bg: Dark Charcoal</option>
                      </select>
                      <select
                        value={selectedSection.ui?.textAlign || 'left'}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, ui: { ...s.ui, textAlign: e.target.value } }))}
                        className="text-xs border border-stone-200 rounded-lg px-2.5 py-1.5"
                      >
                        <option value="left">Align: Left</option>
                        <option value="center">Align: Center</option>
                      </select>
                      <select
                        value={selectedSection.ui?.paddingY || 'md'}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, ui: { ...s.ui, paddingY: e.target.value } }))}
                        className="text-xs border border-stone-200 rounded-lg px-2.5 py-1.5"
                      >
                        <option value="sm">Padding: Compact</option>
                        <option value="md">Padding: Medium</option>
                        <option value="lg">Padding: Spacious</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Badge</label>
                      <input
                        value={selectedSection.content?.badge || ''}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, badge: e.target.value } }))}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Heading</label>
                      <input
                        value={selectedSection.content?.heading || ''}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, heading: e.target.value } }))}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Subheading</label>
                    <input
                      value={selectedSection.content?.subheading || ''}
                      onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, subheading: e.target.value } }))}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                    />
                  </div>

                  {'body' in (selectedSection.content || {}) || selectedSection.type === 'story' || selectedSection.type === 'rich_text' ? (
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Body Copy</label>
                      <textarea
                        rows={3}
                        value={selectedSection.content?.body || ''}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, body: e.target.value } }))}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600 resize-none"
                      />
                    </div>
                  ) : null}

                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">CTA Label</label>
                      <input
                        value={selectedSection.content?.ctaText || ''}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, ctaText: e.target.value } }))}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">CTA Target</label>
                      <input
                        value={selectedSection.content?.ctaTarget || ''}
                        onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, ctaTarget: e.target.value } }))}
                        placeholder="catalog / custom-order"
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Section Image</label>
                      <div className="flex gap-2">
                        <input
                          value={selectedSection.content?.imageUrl || ''}
                          onChange={(e) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, imageUrl: e.target.value } }))}
                          placeholder="/api/media/..."
                          className="flex-1 min-w-0 border border-stone-200 rounded-lg px-2.5 py-2 text-xs outline-none focus:border-amber-600"
                        />
                        <label className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 cursor-pointer hover:bg-stone-50 shrink-0">
                          {uploading ? '…' : 'Upload'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => void uploadMedia(e.target.files?.[0], (url) => updateSection(selectedSection.id, (s) => ({ ...s, content: { ...s.content, imageUrl: url } })))}
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  {Array.isArray(selectedSection.content?.items) && (
                    <div className="space-y-2 border-t border-stone-100 pt-3">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-semibold uppercase tracking-widest text-stone-500">Items ({selectedSection.content.items.length})</label>
                        <button
                          type="button"
                          onClick={() => updateSection(selectedSection.id, (s) => ({
                            ...s,
                            content: {
                              ...s.content,
                              items: [...(s.content.items || []), selectedSection.type === 'faq_list' ? { question: 'New Question', answer: 'Answer' } : { title: 'New Item', description: 'Description' }],
                            },
                          }))}
                          className="text-xs font-semibold px-2.5 py-1 rounded border border-stone-200 hover:bg-stone-50"
                        >
                          + Add Item
                        </button>
                      </div>
                      {selectedSection.content.items.map((item: any, idx: number) => (
                        <div key={idx} className="grid sm:grid-cols-12 gap-2 items-center bg-stone-50 p-2.5 rounded-lg">
                          <input
                            value={item.title ?? item.question ?? ''}
                            onChange={(e) => updateSection(selectedSection.id, (s) => {
                              const items = [...s.content.items]
                              items[idx] = 'question' in item ? { ...item, question: e.target.value } : { ...item, title: e.target.value }
                              return { ...s, content: { ...s.content, items } }
                            })}
                            placeholder="Title / Question"
                            className="sm:col-span-4 border border-stone-200 bg-white rounded px-2.5 py-1.5 text-xs"
                          />
                          <input
                            value={item.description ?? item.answer ?? ''}
                            onChange={(e) => updateSection(selectedSection.id, (s) => {
                              const items = [...s.content.items]
                              items[idx] = 'answer' in item ? { ...item, answer: e.target.value } : { ...item, description: e.target.value }
                              return { ...s, content: { ...s.content, items } }
                            })}
                            placeholder="Description / Answer"
                            className="sm:col-span-7 border border-stone-200 bg-white rounded px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => updateSection(selectedSection.id, (s) => ({
                              ...s,
                              content: { ...s.content, items: s.content.items.filter((_: any, i: number) => i !== idx) },
                            }))}
                            className="sm:col-span-1 text-xs text-red-600 hover:underline"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'theme' && theme && (
        <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-stone-800">Theme, Branding & Navigation</h3>
              <p className="text-xs text-stone-500">Pick a preset, customize tokens, or reset to the original MRT Heritage Brass default at any time.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveTheme(DEFAULT_THEME)}
                className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                ↺ Reset to Default
              </button>
              <button disabled={saving} onClick={() => void saveTheme()} className="px-5 py-2.5 text-xs font-semibold text-white rounded-lg disabled:opacity-50" style={{ background: BRASS }}>
                {saving ? 'Saving…' : 'Save & Apply Theme'}
              </button>
            </div>
          </div>

          {/* Theme Presets */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2.5">Quick Theme Presets</h4>
            <div className="grid sm:grid-cols-3 gap-3">
              {THEME_PRESETS.map((p) => {
                const isActive =
                  theme.colors?.primaryBrass?.toLowerCase() === p.colors.primaryBrass.toLowerCase() &&
                  theme.colors?.background?.toLowerCase() === p.colors.background.toLowerCase()
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`text-left p-3.5 rounded-xl border transition-all ${
                      isActive ? 'border-amber-700 bg-amber-50/40 ring-1 ring-amber-700/30' : 'border-stone-200 hover:border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-stone-800">{p.name}</span>
                      <div className="flex -space-x-1">
                        {Object.values(p.colors).slice(0, 4).map((hex, idx) => (
                          <span key={idx} className="w-4 h-4 rounded-full border border-white shadow-xs" style={{ background: hex }} />
                        ))}
                      </div>
                    </div>
                    <p className="text-[11px] text-stone-500">{p.description}</p>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Store Name</label>
              <input value={theme.storeName || ''} onChange={(e) => setTheme({ ...theme, storeName: e.target.value })} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Tagline</label>
              <input value={theme.tagline || ''} onChange={(e) => setTheme({ ...theme, tagline: e.target.value })} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Logo (GridFS Upload)</label>
              <div className="flex gap-2">
                <input value={theme.logoUrl || ''} onChange={(e) => setTheme({ ...theme, logoUrl: e.target.value })} placeholder="/api/media/..." className="flex-1 min-w-0 border border-stone-200 rounded-lg px-2.5 py-2 text-xs" />
                <label className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 cursor-pointer hover:bg-stone-50">
                  {uploading ? '…' : 'Upload'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void uploadMedia(e.target.files?.[0], (url) => setTheme({ ...theme, logoUrl: url }))} />
                </label>
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-3">UI Color Tokens</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {Object.entries(theme.colors || {}).map(([key, val]) => (
                <div key={key} className="border border-stone-200 rounded-lg p-2.5 space-y-1.5">
                  <label className="block text-[10px] font-semibold text-stone-600">{key}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={String(val)}
                      onChange={(e) => setTheme({ ...theme, colors: { ...theme.colors, [key]: e.target.value } })}
                      className="w-8 h-8 rounded border border-stone-200 cursor-pointer"
                    />
                    <input
                      value={String(val)}
                      onChange={(e) => setTheme({ ...theme, colors: { ...theme.colors, [key]: e.target.value } })}
                      className="w-full text-xs font-mono border border-stone-200 rounded px-1.5 py-1"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Heading Font</label>
              <select
                value={theme.typography?.headingFont || "'Playfair Display', Georgia, serif"}
                onChange={(e) => setTheme({ ...theme, typography: { ...theme.typography, headingFont: e.target.value } })}
                className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
              >
                <option value="'Playfair Display', Georgia, serif">Playfair Display — Serif (Default)</option>
                <option value="'Cormorant Garamond', Georgia, serif">Cormorant Garamond (Heritage)</option>
                <option value="'Inter', system-ui, sans-serif">Inter (Modern Sans)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Body Font</label>
              <select
                value={theme.typography?.bodyFont || "'Outfit', system-ui, sans-serif"}
                onChange={(e) => setTheme({ ...theme, typography: { ...theme.typography, bodyFont: e.target.value } })}
                className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
              >
                <option value="'Outfit', system-ui, sans-serif">Outfit — Heritage Sans (Default)</option>
                <option value="'Inter', system-ui, sans-serif">Inter (Clean Sans)</option>
                <option value="'Plus Jakarta Sans', system-ui, sans-serif">Plus Jakarta Sans</option>
                <option value="Georgia, serif">Georgia (Classic)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1">Corner Radius</label>
              <select
                value={theme.layout?.borderRadius || '12px'}
                onChange={(e) => setTheme({ ...theme, layout: { ...theme.layout, borderRadius: e.target.value } })}
                className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
              >
                <option value="4px">Sharp (4px)</option>
                <option value="8px">Subtle (8px)</option>
                <option value="12px">Rounded — 12px (Default)</option>
                <option value="20px">Soft Pill (20px)</option>
              </select>
            </div>
          </div>

          <div className="border-t border-stone-100 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-stone-500">Announcement Bar</h4>
              <label className="flex items-center gap-2 text-xs text-stone-600">
                <input
                  type="checkbox"
                  checked={Boolean(theme.announcementBar?.enabled)}
                  onChange={(e) => setTheme({ ...theme, announcementBar: { ...theme.announcementBar, enabled: e.target.checked } })}
                />
                Enabled
              </label>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <input
                value={theme.announcementBar?.text || ''}
                onChange={(e) => setTheme({ ...theme, announcementBar: { ...theme.announcementBar, text: e.target.value } })}
                placeholder="Announcement text"
                className="sm:col-span-2 border border-stone-200 rounded-lg px-3 py-2 text-sm"
              />
              <input
                value={theme.announcementBar?.bgColor || '#8B6318'}
                onChange={(e) => setTheme({ ...theme, announcementBar: { ...theme.announcementBar, bgColor: e.target.value } })}
                placeholder="Background hex"
                className="border border-stone-200 rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {tab === 'preview' && currentPage && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-800">Live Preview — /{currentPage.slug}</h3>
              <div className="flex gap-2">
                <button onClick={() => setPreviewViewport('desktop')} className={`px-3 py-1 text-xs rounded border ${previewViewport === 'desktop' ? 'bg-stone-800 text-white border-stone-800' : 'border-stone-200 text-stone-600'}`}>Desktop</button>
                <button onClick={() => setPreviewViewport('mobile')} className={`px-3 py-1 text-xs rounded border ${previewViewport === 'mobile' ? 'bg-stone-800 text-white border-stone-800' : 'border-stone-200 text-stone-600'}`}>Mobile</button>
              </div>
            </div>
            <div
              className={`mx-auto border border-stone-200 rounded-xl overflow-hidden transition-all ${previewViewport === 'mobile' ? 'max-w-sm' : 'w-full'}`}
              style={{
                background: theme?.colors?.background || '#FAF7F2',
                color: theme?.colors?.textPrimary || '#1C1917',
                fontFamily: theme?.typography?.bodyFont || 'Inter, sans-serif',
              }}
            >
              {theme?.announcementBar?.enabled && (
                <div className="px-4 py-2 text-center text-xs font-medium" style={{ background: theme.announcementBar.bgColor, color: theme.announcementBar.textColor }}>
                  {theme.announcementBar.text}
                </div>
              )}
              {currentPage.sections.filter((s) => s.visible).map((s) => (
                <div
                  key={s.id}
                  className={`px-6 ${s.ui?.paddingY === 'lg' ? 'py-10' : s.ui?.paddingY === 'sm' ? 'py-4' : 'py-7'} ${s.ui?.textAlign === 'center' ? 'text-center' : 'text-left'}`}
                  style={{
                    background:
                      s.ui?.backgroundVariant === 'brass'
                        ? (theme?.colors?.primaryBrass || BRASS)
                        : s.ui?.backgroundVariant === 'dark'
                          ? '#1C1917'
                          : s.ui?.backgroundVariant === 'surface'
                            ? (theme?.colors?.surface || '#FFFFFF')
                            : (theme?.colors?.background || '#FAF7F2'),
                    color: s.ui?.backgroundVariant === 'brass' || s.ui?.backgroundVariant === 'dark' ? '#FFFFFF' : undefined,
                  }}
                >
                  {s.content?.badge && <span className="inline-block text-[10px] font-semibold uppercase tracking-widest opacity-80 mb-2">{s.content.badge}</span>}
                  <h4 className="text-xl font-bold mb-2" style={{ fontFamily: theme?.typography?.headingFont }}>{s.content?.heading}</h4>
                  {s.content?.subheading && <p className="text-sm opacity-85 mb-3">{s.content.subheading}</p>}
                  {s.content?.body && <p className="text-xs opacity-80 mb-3 whitespace-pre-line">{s.content.body}</p>}
                  {s.content?.imageUrl && <img src={s.content.imageUrl} alt={s.content.heading} className="w-full max-h-48 object-cover rounded-lg mb-3" />}
                  {s.content?.ctaText && (
                    <span className="inline-block px-4 py-2 text-xs font-semibold rounded-lg text-white" style={{ background: s.ui?.backgroundVariant === 'brass' ? '#1C1917' : (theme?.colors?.primaryBrass || BRASS), borderRadius: theme?.layout?.borderRadius || '12px' }}>
                      {s.content.ctaText}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-stone-800">Revision History</h3>
            {!revisions.length ? (
              <p className="text-xs text-stone-400">No published revisions yet. Click "Publish Live" to create a snapshot.</p>
            ) : (
              <div className="space-y-2">
                {revisions.map((r) => (
                  <div key={r.id} className="p-3 rounded-lg border border-stone-200 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-stone-800">Revision #{r.id}</p>
                      <p className="text-[10px] text-stone-400">{r.publishedAt}</p>
                    </div>
                    <button onClick={() => void rollback(r.id)} className="px-2.5 py-1 text-xs font-medium rounded border border-amber-700 text-amber-800 hover:bg-amber-50">
                      Rollback
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
