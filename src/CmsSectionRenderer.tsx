interface CmsSection {
  id: string
  type: string
  order: number
  visible: boolean
  content: Record<string, any>
  ui?: { backgroundVariant?: string; textAlign?: string; paddingY?: string }
}

export default function CmsSectionRenderer({
  sections,
  onNavigate,
}: {
  sections: CmsSection[]
  onNavigate?: (target: string) => void
}) {
  const visible = [...(sections || [])]
    .filter((s) => s.visible !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

  if (!visible.length) return null

  const mapTarget = (target: string) => {
    if (!target || !onNavigate) return
    if (target === 'catalog') onNavigate('shop')
    else if (target === 'custom-order') onNavigate('custom')
    else onNavigate(target)
  }

  return (
    <div className="space-y-0">
      {visible.map((s) => {
        const bg = s.ui?.backgroundVariant || 'warm'
        const align = s.ui?.textAlign === 'center' ? 'text-center items-center' : 'text-left items-start'
        const pad = s.ui?.paddingY === 'lg' ? 'py-16' : s.ui?.paddingY === 'sm' ? 'py-6' : 'py-12'

        const bgClass =
          bg === 'brass'
            ? 'bg-brass text-cream'
            : bg === 'dark'
              ? 'bg-charcoal text-ivory'
              : bg === 'surface'
                ? 'bg-cream text-charcoal'
                : 'bg-ivory text-charcoal'

        const items = Array.isArray(s.content?.items) ? s.content.items : []

        return (
          <section key={s.id} className={`${bgClass} ${pad} px-6 border-b border-sand/30`}>
            <div className={`max-w-6xl mx-auto flex flex-col ${align} gap-4`}>
              {s.content?.badge && (
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] opacity-80">
                  {s.content.badge}
                </span>
              )}
              {s.content?.heading && (
                <h2 className="font-display text-2xl md:text-4xl font-semibold leading-tight max-w-3xl">
                  {s.content.heading}
                </h2>
              )}
              {s.content?.subheading && (
                <p className="text-sm md:text-base opacity-85 max-w-2xl leading-relaxed">
                  {s.content.subheading}
                </p>
              )}
              {s.content?.body && (
                <p className="text-sm opacity-80 max-w-3xl leading-relaxed whitespace-pre-line">
                  {s.content.body}
                </p>
              )}
              {s.content?.imageUrl && (
                <img
                  src={s.content.imageUrl}
                  alt={s.content.heading || 'Section visual'}
                  className="w-full max-w-3xl max-h-80 object-cover rounded-lg border border-sand/40 mt-2"
                />
              )}

              {s.type === 'features' && items.length > 0 && (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 w-full mt-4 text-left">
                  {items.map((it: any, i: number) => (
                    <div key={i} className="p-5 rounded-xl bg-white/80 text-charcoal border border-sand/60 shadow-sm">
                      <h3 className="font-display text-base font-semibold mb-1.5">{it.title}</h3>
                      <p className="text-xs text-brown-mid leading-relaxed">{it.description}</p>
                    </div>
                  ))}
                </div>
              )}

              {s.type === 'faq_list' && items.length > 0 && (
                <div className="w-full max-w-3xl space-y-3 mt-4 text-left">
                  {items.map((it: any, i: number) => (
                    <div key={i} className="p-4 rounded-xl bg-white/85 text-charcoal border border-sand/60">
                      <h3 className="font-semibold text-sm mb-1">{it.question}</h3>
                      <p className="text-xs text-brown-mid leading-relaxed">{it.answer}</p>
                    </div>
                  ))}
                </div>
              )}

              {s.content?.ctaText && (
                <button
                  type="button"
                  onClick={() => mapTarget(s.content.ctaTarget || 'shop')}
                  className={`mt-2 px-6 py-3 text-xs font-semibold uppercase tracking-wider rounded-lg transition-opacity hover:opacity-90 ${
                    bg === 'brass' || bg === 'dark' ? 'bg-ivory text-charcoal' : 'bg-brass text-cream'
                  }`}
                >
                  {s.content.ctaText}
                </button>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
