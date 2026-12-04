import { useEffect, useState } from "react"
import { adminApi, productApi } from "./api/api"

interface QuickProductInput {
  id?: number
  name: string
  category: string
  price: number
  originalPrice?: number
  image: string
  material: string
  weight: string
  dimensions: string
  description: string
  inStock: boolean
  featured?: boolean
  badge?: string
  occasion?: string
  stock?: number
  sku?: string
}

export default function QuickProductEditModal({
  product,
  categories,
  onClose,
  onSaved,
  onDeleted,
}: {
  product: QuickProductInput | null // null = create new product
  categories: string[]
  onClose: () => void
  onSaved: (savedId?: number) => Promise<void> | void
  onDeleted?: (deletedId: number) => Promise<void> | void
}) {
  const isCreate = !product?.id

  const [form, setForm] = useState({
    name: product?.name || "",
    category: product?.category || categories[0] || "Brass Statues & Idols",
    price: product ? String(product.price) : "",
    originalPrice: product?.originalPrice != null ? String(product.originalPrice) : "",
    stock: product?.stock != null ? String(product.stock) : product?.inStock === false ? "0" : "20",
    status: product?.inStock === false ? "OUT_OF_STOCK" : "ACTIVE",
    sku: product?.sku || "",
    material: product?.material || "Pure Brass",
    weight: product?.weight || "",
    dimensions: product?.dimensions || "",
    occasion: product?.occasion || "",
    badge: product?.badge || "",
    featured: Boolean(product?.featured),
    imageUrl: product?.image || "",
    description: product?.description || "",
  })

  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState("")
  const [mlLoading, setMlLoading] = useState(false)
  const [mlResult, setMlResult] = useState<any>(null)

  // Hydrate full server record (stock, sku, status, featured, etc.) when editing
  useEffect(() => {
    if (!product?.id) return
    let cancelled = false
    productApi
      .get(product.id)
      .then((p: any) => {
        if (cancelled || !p) return
        setForm((prev) => ({
          ...prev,
          name: p.name ?? prev.name,
          category: p.category ?? prev.category,
          price: p.price != null ? String(p.price) : prev.price,
          originalPrice: p.original_price != null ? String(p.original_price) : "",
          stock: p.stock != null ? String(p.stock) : prev.stock,
          status: String(p.status || prev.status).toUpperCase(),
          sku: p.sku || prev.sku,
          material: p.material || prev.material,
          weight: p.weight || prev.weight,
          dimensions: p.dimensions || prev.dimensions,
          occasion: p.occasion || prev.occasion,
          badge: p.badge || "",
          featured: Boolean(p.featured),
          imageUrl: p.image_url || p.image || prev.imageUrl,
          description: p.description || prev.description,
        }))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [product?.id])

  const handleUpload = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    setError("")
    try {
      const res = await adminApi.uploadImage(file)
      setForm((f) => ({ ...f, imageUrl: res.url }))
    } catch (e) {
      setError(e instanceof Error ? e.message : "Image upload failed")
    } finally {
      setUploading(false)
    }
  }

  const handleAiClassify = async () => {
    if (!form.name.trim()) return
    setMlLoading(true)
    setError("")
    try {
      const res = await adminApi.classifyProduct(form.name.trim(), 3)
      setMlResult(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI classification failed")
    } finally {
      setMlLoading(false)
    }
  }

  const mapMlCategory = (major: string) => {
    const lower = (major || "").toLowerCase()
    if (!categories.length) return major
    const exact = categories.find((c) => c.toLowerCase() === lower)
    if (exact) return exact
    const match = (keys: string[]) => categories.find((c) => keys.some((k) => c.toLowerCase().includes(k)))
    if (lower.includes("idol") || lower.includes("statue") || lower.includes("figurine")) return match(["idol", "statue"]) || categories[0]
    if (lower.includes("lamp") || lower.includes("diya") || lower.includes("vilakku")) return match(["lamp", "diya"]) || categories[0]
    if (lower.includes("pooja") || lower.includes("puja") || lower.includes("bell")) return match(["pooja", "puja"]) || categories[0]
    if (lower.includes("urli") || lower.includes("decor") || lower.includes("décor")) return match(["decor", "décor"]) || categories[0]
    if (lower.includes("vessel") || lower.includes("utensil") || lower.includes("kalash")) return match(["vessel", "traditional"]) || categories[0]
    if (lower.includes("gift")) return match(["gift"]) || categories[0]
    if (lower.includes("antique")) return match(["antique"]) || categories[0]
    return categories[0]
  }

  const handleSave = async () => {
    setError("")
    const name = form.name.trim()
    const price = Number(form.price)
    const originalPrice = form.originalPrice.trim() ? Number(form.originalPrice) : null
    const stock = Number(form.stock)

    if (!name) {
      setError("Product name is required.")
      return
    }
    if (!Number.isFinite(price) || price < 0) {
      setError("Enter a valid selling price.")
      return
    }
    if (!Number.isInteger(stock) || stock < 0) {
      setError("Stock must be a whole number ≥ 0.")
      return
    }

    setSaving(true)
    try {
      const payload = {
        name,
        category: form.category,
        price,
        originalPrice,
        stock,
        status: stock === 0 && form.status === "ACTIVE" ? "OUT_OF_STOCK" : form.status,
        sku: form.sku.trim() || `MRT-${Math.abs(name.split("").reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0))}`,
        material: form.material.trim(),
        weight: form.weight.trim(),
        dimensions: form.dimensions.trim(),
        occasion: form.occasion.trim(),
        badge: form.badge.trim() || null,
        featured: form.featured,
        imageUrl: form.imageUrl.trim() || null,
        description: form.description.trim(),
      }

      if (isCreate) {
        await adminApi.createProduct(payload)
        await onSaved()
      } else if (product?.id) {
        await adminApi.updateProduct(product.id, payload)
        await onSaved(product.id)
      }
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save product")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!product?.id) return
    setSaving(true)
    setError("")
    try {
      await adminApi.deleteProduct(product.id)
      if (onDeleted) await onDeleted(product.id)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete product")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-charcoal/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-cream text-charcoal border border-sand rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-charcoal text-cream flex items-center justify-between border-b border-brass-light/30">
          <div>
            <span className="text-[10px] uppercase tracking-[0.25em] text-brass-light font-semibold">
              ✦ Admin On-Screen Editor
            </span>
            <h2 className="font-display text-lg font-semibold leading-snug">
              {isCreate ? "Add New Product" : `Edit: ${product?.name}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-sand hover:text-cream hover:bg-white/10"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Name + AI Classify */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] font-semibold uppercase tracking-widest text-brown-mid">
                Product Name *
              </label>
              <button
                type="button"
                disabled={mlLoading || !form.name.trim()}
                onClick={() => void handleAiClassify()}
                className="text-[11px] font-semibold text-brass hover:underline disabled:opacity-40"
              >
                {mlLoading ? "Classifying…" : "✦ AI Classify (HSN & Category)"}
              </button>
            </div>
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Kerala Temple Brass Nilavilakku"
              className="w-full border border-sand bg-white rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brass"
            />
            {mlResult && (
              <div className="mt-2 p-2.5 rounded-lg bg-amber-50/80 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-charcoal">HSN:</span> {mlResult.hsnCode} ·{" "}
                  <span className="font-semibold text-charcoal">Category:</span> {mlResult.majorCategory}
                </div>
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, category: mapMlCategory(mlResult.majorCategory) }))}
                  className="px-2.5 py-1 rounded bg-brass text-cream text-[11px] font-semibold"
                >
                  Apply Category →
                </button>
              </div>
            )}
          </div>

          {/* Category + Status */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Category
              </label>
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full border border-sand bg-white rounded-lg px-3 py-2.5 text-sm outline-none focus:border-brass"
              >
                {(categories.length ? categories : [form.category]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Visibility / Status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                className="w-full border border-sand bg-white rounded-lg px-3 py-2.5 text-sm outline-none focus:border-brass"
              >
                <option value="ACTIVE">ACTIVE (Shown in Store)</option>
                <option value="OUT_OF_STOCK">OUT OF STOCK</option>
                <option value="INACTIVE">HIDDEN / INACTIVE</option>
              </select>
            </div>
          </div>

          {/* Price, Original Price, Stock */}
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Selling Price (₹) *
              </label>
              <input
                type="number"
                min="0"
                value={form.price}
                onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                MRP / Original (₹)
              </label>
              <input
                type="number"
                min="0"
                value={form.originalPrice}
                onChange={(e) => setForm((f) => ({ ...f, originalPrice: e.target.value }))}
                placeholder="Optional"
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Stock Qty *
              </label>
              <input
                type="number"
                min="0"
                value={form.stock}
                onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
          </div>

          {/* Badge, SKU, Featured */}
          <div className="grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Badge
              </label>
              <select
                value={form.badge}
                onChange={(e) => setForm((f) => ({ ...f, badge: e.target.value }))}
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              >
                <option value="">None</option>
                <option value="Bestseller">Bestseller</option>
                <option value="New Arrival">New Arrival</option>
                <option value="Top Rated">Top Rated</option>
                <option value="Limited Stock">Limited Stock</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                SKU
              </label>
              <input
                value={form.sku}
                onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                placeholder="Auto-generated if empty"
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-charcoal pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => setForm((f) => ({ ...f, featured: e.target.checked }))}
                className="accent-amber-700 w-4 h-4"
              />
              Featured on Home Page
            </label>
          </div>

          {/* Material, Weight, Dimensions */}
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Material
              </label>
              <input
                value={form.material}
                onChange={(e) => setForm((f) => ({ ...f, material: e.target.value }))}
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Weight
              </label>
              <input
                value={form.weight}
                onChange={(e) => setForm((f) => ({ ...f, weight: e.target.value }))}
                placeholder="e.g. 1.8 kg"
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
                Dimensions
              </label>
              <input
                value={form.dimensions}
                onChange={(e) => setForm((f) => ({ ...f, dimensions: e.target.value }))}
                placeholder="e.g. 12 × 6 in"
                className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass"
              />
            </div>
          </div>

          {/* Image URL + Upload */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
              Product Image (URL or Upload to MongoDB GridFS)
            </label>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                void handleUpload(e.dataTransfer.files?.[0])
              }}
              className="flex items-center gap-3 p-3 rounded-xl border border-dashed border-sand bg-white"
            >
              {form.imageUrl ? (
                <img
                  src={form.imageUrl}
                  alt="Preview"
                  className="w-16 h-16 rounded-lg object-cover border border-sand shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-lg bg-parchment flex items-center justify-center text-[10px] text-brown-light shrink-0">
                  No Image
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1.5">
                <input
                  value={form.imageUrl}
                  onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                  placeholder="Paste image URL or upload file…"
                  className="w-full border border-sand rounded-lg px-3 py-1.5 text-xs outline-none focus:border-brass"
                />
                <div className="flex items-center gap-2">
                  <label className="px-3 py-1 text-xs font-semibold rounded-lg border border-brass text-brass hover:bg-brass hover:text-cream transition-colors cursor-pointer">
                    {uploading ? "Uploading…" : "Upload Image"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleUpload(e.target.files?.[0])}
                    />
                  </label>
                  {form.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, imageUrl: "" }))}
                      className="text-xs text-red-700 hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-widest text-brown-mid mb-1">
              Description
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Describe the craftsmanship, alloy, and care instructions…"
              className="w-full border border-sand bg-white rounded-lg px-3 py-2 text-sm outline-none focus:border-brass resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-ivory border-t border-sand flex flex-wrap items-center justify-between gap-3">
          {!isCreate ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-700 font-medium">Delete permanently?</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDelete()}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-700 text-white"
                >
                  Yes, Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-sand text-charcoal"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="text-xs font-semibold text-red-700 hover:underline"
              >
                Delete Product
              </button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-sand text-charcoal hover:bg-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || uploading}
              onClick={() => void handleSave()}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-brass text-cream hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Saving…" : isCreate ? "Create Product" : "Save Changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
