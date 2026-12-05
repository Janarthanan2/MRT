import { useState, useCallback, useMemo, useEffect } from 'react'
import { adminApi, authApi, storeApi } from './api/api'
import CmsEditor from './CmsEditor'
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend
} from 'recharts'

// ─── Types ────────────────────────────────────────────────────────────────────

type AdminPage =
  | 'dashboard' | 'products' | 'categories' | 'inventory' | 'ai-classifier' | 'cms-editor'
  | 'orders' | 'customers' | 'custom-orders' | 'quotations'
  | 'reviews' | 'offers' | 'notifications' | 'analytics'
  | 'admin-users' | 'settings' | 'activity-log'

interface Product {
  id: number; name: string; category: string; price: number; stock: number
  status: 'Active' | 'Inactive' | 'Draft'; material: string; weight: string
  dimensions: string; sku: string; antique: boolean; customizable: boolean
  image_url?: string; description?: string
}

interface Order {
  dbId: number; id: string; customer: string; date: string; items: number; total: number
  payment: 'Paid' | 'Pending' | 'Failed' | 'Refunded'
  status: 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled' | 'Returned'
  city: string
}

interface Category { id: number; name: string; image_url?: string; description?: string; active?: boolean; status?: string; product_count?: number }

interface Customer {
  id: number; name: string; email: string; phone: string
  orders: number; totalSpent: number; joined: string; status: 'Active' | 'Inactive'
}

interface CustomRequest {
  id: string; name: string; email: string; phone: string; product: string
  qty: number; details: string; date: string; status: 'New' | 'In Review' | 'Quoted' | 'Renegotiating' | 'Confirmed' | 'Declined'
  budget?: number; renegotiationNote?: string
}

// ─── API-backed data ─────────────────────────────────────────────────────────

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BRASS = '#8B6318'
const GOLD = '#C4991E'

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    'Active': 'bg-green-100 text-green-800',
    'Inactive': 'bg-gray-100 text-gray-600',
    'Draft': 'bg-amber-100 text-amber-700',
    'Paid': 'bg-green-100 text-green-800',
    'Pending': 'bg-amber-100 text-amber-700',
    'Failed': 'bg-red-100 text-red-700',
    'Refunded': 'bg-blue-100 text-blue-700',
    'Processing': 'bg-blue-100 text-blue-700',
    'Shipped': 'bg-purple-100 text-purple-700',
    'Delivered': 'bg-green-100 text-green-800',
    'Cancelled': 'bg-red-100 text-red-700',
    'Returned': 'bg-orange-100 text-orange-700',
    'New': 'bg-blue-100 text-blue-700',
    'In Review': 'bg-amber-100 text-amber-700',
    'Quoted': 'bg-purple-100 text-purple-700',
    'Renegotiating': 'bg-orange-100 text-orange-800',
    'Renegotiation Requested': 'bg-orange-100 text-orange-800',
    'Confirmed': 'bg-green-100 text-green-800',
    'Accepted': 'bg-green-100 text-green-800',
    'Sent': 'bg-blue-100 text-blue-700',
    'Rejected': 'bg-red-100 text-red-700',
    'Declined': 'bg-red-100 text-red-700',
  }
  return (
    <span className={`inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${map[status] || 'bg-gray-100 text-gray-600'}`}>
      {status}
    </span>
  )
}

function StatCard({ icon, label, value, sub, trend, color = 'brass' }: {
  icon: string; label: string; value: string; sub?: string; trend?: string; color?: string
}) {
  const accent: Record<string, string> = {
    brass: 'border-l-brass',
    green: 'border-l-green-500',
    amber: 'border-l-amber-500',
    red: 'border-l-red-500',
    blue: 'border-l-blue-500',
    purple: 'border-l-purple-500',
  }
  return (
    <div className={`bg-white rounded-lg border border-stone-200 border-l-4 ${accent[color] || 'border-l-brass'} p-5 shadow-sm`}>
      <div className="flex items-start justify-between mb-3">
        <span className="text-xl">{icon}</span>
        {trend && <span className={`text-[10px] font-semibold ${trend.startsWith('+') ? 'text-green-600' : 'text-red-600'}`}>{trend}</span>}
      </div>
      <p className="text-2xl font-bold text-stone-800">{value}</p>
      <p className="text-xs font-medium text-stone-600 mt-1">{label}</p>
      {sub && <p className="text-[10px] text-stone-400 mt-0.5">{sub}</p>}
    </div>
  )
}

function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="flex items-center justify-between mb-6">
      <div>
        <h2 className="text-lg font-bold text-stone-800">{title}</h2>
        <div className="h-0.5 w-12 mt-1 rounded" style={{ background: `linear-gradient(90deg, ${BRASS}, ${GOLD})` }} />
      </div>
      {action && (
        <button onClick={onAction} className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-md transition-all hover:opacity-90" style={{ background: BRASS }}>
          <span>+</span> {action}
        </button>
      )}
    </div>
  )
}

function TableHeader({ cols }: { cols: string[] }) {
  return (
    <thead>
      <tr className="border-b border-stone-200">
        {cols.map(c => (
          <th key={c} className="text-left text-[10px] font-semibold uppercase tracking-widest text-stone-500 py-3 px-3 first:pl-5 last:pr-5">
            {c}
          </th>
        ))}
      </tr>
    </thead>
  )
}

function ConfirmDialog({ title, message, onConfirm, onCancel }: {
  title: string; message: string; onConfirm: () => void; onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-stone-900/50" onClick={onCancel} />
      <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-sm p-6">
        <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
          <span className="text-red-600 text-xl">⚠️</span>
        </div>
        <h3 className="font-bold text-stone-800 text-center mb-2">{title}</h3>
        <p className="text-sm text-stone-600 text-center mb-6">{message}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 py-2.5 text-sm font-semibold text-stone-700 border border-stone-300 rounded-lg hover:bg-stone-50">
            Cancel
          </button>
          <button onClick={onConfirm} className="flex-1 py-2.5 text-sm font-semibold text-white rounded-lg bg-red-600 hover:bg-red-700">
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Nav Items ────────────────────────────────────────────────────────────────

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: '◈' },
  { id: 'products', label: 'Products', icon: '⊞' },
  { id: 'categories', label: 'Categories', icon: '⊟' },
  { id: 'inventory', label: 'Inventory', icon: '◫' },
  { id: 'ai-classifier', label: 'AI Classifier', icon: '✦' },
  { id: 'cms-editor', label: 'Pages & UI/UX', icon: '✎' },
  { id: 'orders', label: 'Orders', icon: '◷' },
  { id: 'customers', label: 'Customers', icon: '◎' },
  { id: 'custom-orders', label: 'Custom & Bulk', icon: '◈' },
  { id: 'quotations', label: 'Quotations', icon: '◈' },
  { id: 'reviews', label: 'Reviews', icon: '★' },
  { id: 'offers', label: 'Offers & Discounts', icon: '%' },
  { id: 'notifications', label: 'Notifications', icon: '◉' },
  { id: 'analytics', label: 'Analytics', icon: '◌' },
  { id: 'admin-users', label: 'Admin Users', icon: '◍' },
  { id: 'settings', label: 'Settings', icon: '⊙' },
  { id: 'activity-log', label: 'Activity Log', icon: '◈' },
]

// ─── Admin Component ──────────────────────────────────────────────────────────

export default function Admin({
  onBack,
  initialPage = 'dashboard',
  initialCmsSlug = 'home',
}: {
  onBack: () => void
  initialPage?: AdminPage
  initialCmsSlug?: string
}) {
  const [loggedIn, setLoggedIn] = useState(false)
  const [adminUser, setAdminUser] = useState<{ name?: string; email?: string; role?: string } | null>(null)
  const [dbHealth, setDbHealth] = useState<{ mongodb: string; database?: string } | null>(null)
  const [adminNotice, setAdminNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [sessionChecking, setSessionChecking] = useState(() => Boolean(localStorage.getItem('mrt_access_token')))
  const [loginForm, setLoginForm] = useState({ email: '', password: '', remember: false })
  const [loginError, setLoginError] = useState('')
  const [forgotPw, setForgotPw] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotSent, setForgotSent] = useState(false)

  const [page, setPage] = useState<AdminPage>(initialPage)
  const [sidebarOpen, setSidebarOpen] = useState(true)

  // Products state
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [showCategoryForm, setShowCategoryForm] = useState(false)
  const [importingCategories, setImportingCategories] = useState(false)
  const [categoryImportNotice, setCategoryImportNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [editCategory, setEditCategory] = useState<Category | null>(null)
  const [categoryForm, setCategoryForm] = useState({ name: '', imageUrl: '', description: '', active: true })
  const [productSearch, setProductSearch] = useState('')
  const [productCategoryFilter, setProductCategoryFilter] = useState('')
  const [productStatusFilter, setProductStatusFilter] = useState('')
  const [showProductForm, setShowProductForm] = useState(false)
  const [editProduct, setEditProduct] = useState<Product | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const [productForm, setProductForm] = useState({
    name: '', category: 'Brass Statues & Idols', price: '', stock: '', material: 'Pure Brass',
    dimensions: '', weight: '', sku: '', status: 'Active' as 'Active' | 'Inactive' | 'Draft',
    antique: false, customizable: false, description: '', imageUrl: '',
  })
  const [uploadingImage, setUploadingImage] = useState(false)
  const [uploadError, setUploadError] = useState('')

  // Orders state
  const [orders, setOrders] = useState<Order[]>([])
  const [orderSearch, setOrderSearch] = useState('')
  const [orderFilter, setOrderFilter] = useState('')
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)

  // Customers state
  const [custSearch, setCustSearch] = useState('')

  // Custom orders
  const [requests, setRequests] = useState<CustomRequest[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [reviews, setReviews] = useState<any[]>([])
  const [offers, setOffers] = useState<any[]>([])
  const [notifications, setNotifications] = useState<any[]>([])
  const [adminUsers, setAdminUsers] = useState<any[]>([])
  const [activityLog, setActivityLog] = useState<any[]>([])
  const [revenueData, setRevenueData] = useState<any[]>([])
  const [dailyOrders, setDailyOrders] = useState<any[]>([])
  const [bestSellers, setBestSellers] = useState<any[]>([])
  const [categoryData, setCategoryData] = useState<any[]>([])
  const [dashboardSummary, setDashboardSummary] = useState<any>({})
  const [selectedReq, setSelectedReq] = useState<CustomRequest | null>(null)
  const [showQuoteForm, setShowQuoteForm] = useState(false)
  const [quoteForm, setQuoteForm] = useState({ amount: '', validity: '30', notes: '', deliveryDays: '45' })

  // Additional admin modal / form states for full backend connectivity
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [customerOrdersList, setCustomerOrdersList] = useState<any[]>([])
  const [showOfferForm, setShowOfferForm] = useState(false)
  const [editOffer, setEditOffer] = useState<any | null>(null)
  const [offerForm, setOfferForm] = useState({ code: '', title: '', discountType: 'PERCENTAGE', discountValue: '', minOrder: '0', validity: '31 Dec 2026', active: true })
  const [showAdminUserForm, setShowAdminUserForm] = useState(false)
  const [editAdminUser, setEditAdminUser] = useState<any | null>(null)
  const [adminUserForm, setAdminUserForm] = useState({ name: '', email: '', password: '', role: 'ADMIN' })
  const [stockEditProduct, setStockEditProduct] = useState<Product | null>(null)
  const [stockEditValue, setStockEditValue] = useState('')
  const [settingsMap, setSettingsMap] = useState<Record<string, string>>({
    storeName: 'MRT Metal Mart',
    gstNumber: '27AAFCM1234A1Z5',
    contactEmail: 'orders@mrtmetalmart.in',
    contactPhone: '+91 98765 43210',
    freeShippingThreshold: '2000',
    standardShippingRate: '120',
    expressShippingRate: '299',
    estimatedDeliveryDays: '5-7',
  })
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })

  const flashNotice = (type: 'ok' | 'err', text: string) => {
    setAdminNotice({ type, text })
    setTimeout(() => setAdminNotice(prev => prev?.text === text ? null : prev), 4000)
  }

  // ML v2 Classifier state
  const [mlQuery, setMlQuery] = useState('')
  const [mlLoading, setMlLoading] = useState(false)
  const [mlResult, setMlResult] = useState<any>(null)
  const [mlError, setMlError] = useState('')
  const [mlSampleQueries, setMlSampleQueries] = useState<string[]>([])
  const [modalMlLoading, setModalMlLoading] = useState(false)
  const [modalMlResult, setModalMlResult] = useState<any>(null)
  const [modalMlError, setModalMlError] = useState('')

  const mapMajorCategoryToStore = (majorCategory: string) => {
    const lower = (majorCategory || '').toLowerCase()
    const options = categories.map(c => c.name).filter(Boolean)
    if (!options.length) return majorCategory
    const exact = options.find(c => c.toLowerCase() === lower)
    if (exact) return exact
    const byKeyword = (keywords: string[]) => options.find(c => keywords.some(k => c.toLowerCase().includes(k)))
    if (lower.includes('idol') || lower.includes('statue')) return byKeyword(['idol', 'statue']) ?? options[0]
    if (lower.includes('lamp') || lower.includes('diya') || lower.includes('vilakku')) return byKeyword(['lamp', 'diya']) ?? options[0]
    if (lower.includes('pooja') || lower.includes('puja') || lower.includes('bell')) return byKeyword(['pooja', 'puja']) ?? options[0]
    if (lower.includes('urli') || lower.includes('decor') || lower.includes('décor')) return byKeyword(['decor', 'décor']) ?? options[0]
    if (lower.includes('vessel') || lower.includes('kalash') || lower.includes('utensil')) return byKeyword(['vessel', 'traditional']) ?? options[0]
    if (lower.includes('gift')) return byKeyword(['gift']) ?? options[0]
    if (lower.includes('antique')) return byKeyword(['antique']) ?? options[0]
    return options[0]
  }

  const handleImageUpload = async (file: File | undefined, target: 'product' | 'category') => {
    if (!file) return
    setUploadingImage(true)
    setUploadError('')
    try {
      const uploaded = await adminApi.uploadImage(file)
      if (target === 'product') {
        setProductForm(prev => ({ ...prev, imageUrl: uploaded.url }))
      } else {
        setCategoryForm(prev => ({ ...prev, imageUrl: uploaded.url }))
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Failed to upload image.')
    } finally {
      setUploadingImage(false)
    }
  }

  const runMlClassify = async (itemName: string, target: 'page' | 'modal') => {
    const trimmed = itemName.trim()
    if (!trimmed) return
    if (target === 'page') {
      setMlLoading(true)
      setMlError('')
    } else {
      setModalMlLoading(true)
      setModalMlError('')
    }
    try {
      const data = await adminApi.classifyProduct(trimmed, 3)
      if (target === 'page') setMlResult(data)
      else setModalMlResult(data)
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'ML classification failed'
      if (target === 'page') setMlError(msg)
      else setModalMlError(msg)
    } finally {
      if (target === 'page') setMlLoading(false)
      else setModalMlLoading(false)
    }
  }

  const handleLogin = async () => {
    try {
      const result = await authApi.login(loginForm.email, loginForm.password) as any
      const user = result?.user ?? result?.data?.user ?? result?.data ?? result
      const role = String(user?.role ?? user?.ROLE ?? user?.user_role ?? user?.USER_ROLE ?? user?.userRole ?? user?.USERROLE ?? '').trim().toUpperCase()

      if (role === 'SUPER_ADMIN' || role === 'ADMIN') {
        setAdminUser({ name: user?.name || user?.email || 'Admin', email: user?.email, role })
        setLoggedIn(true)
        setLoginError('')
      } else {
        await authApi.logout()
        const detectedRole = role || 'unknown'
        setLoginError(
          `Admin access required. The signed-in account role is "${detectedRole}". Use an ADMIN account or ask an authorized administrator to grant access.`
        )
      }
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Invalid credentials.')
    }
  }

  // Restore the authenticated admin session after a page refresh.
  useEffect(() => {
    const token = localStorage.getItem('mrt_access_token')
    if (!token) {
      setSessionChecking(false)
      return
    }

    let cancelled = false
    authApi.me()
      .then((result: any) => {
        if (cancelled) return
        const user = result?.user ?? result?.data?.user ?? result?.data ?? result
        const role = String(user?.role ?? user?.ROLE ?? user?.user_role ?? user?.USER_ROLE ?? user?.userRole ?? user?.USERROLE ?? '').trim().toUpperCase()
        if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
          setAdminUser({ name: user?.name || user?.email || 'Admin', email: user?.email, role })
          setLoggedIn(true)
          setLoginError('')
        } else {
          localStorage.removeItem('mrt_access_token')
          setLoggedIn(false)
          setLoginError('Your session is not authorized for admin access. Please sign in again.')
        }
      })
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem('mrt_access_token')
          setLoggedIn(false)
        }
      })
      .finally(() => {
        if (!cancelled) setSessionChecking(false)
      })

    return () => { cancelled = true }
  }, [])

  const filteredProducts = useMemo(() =>
    products.filter(p =>
      (!productCategoryFilter || p.category === productCategoryFilter) &&
      (!productStatusFilter || p.status === productStatusFilter) &&
      (p.name.toLowerCase().includes(productSearch.toLowerCase()) || p.sku.toLowerCase().includes(productSearch.toLowerCase()))
    ),
    [products, productSearch, productCategoryFilter, productStatusFilter]
  )

  const filteredOrders = useMemo(() =>
    orders.filter(o => {
      const matchSearch = o.id.includes(orderSearch) || o.customer.toLowerCase().includes(orderSearch.toLowerCase())
      const matchFilter = !orderFilter || o.status === orderFilter
      return matchSearch && matchFilter
    }),
    [orders, orderSearch, orderFilter]
  )

  const openEditCategory = (c: Category) => {
    setEditCategory(c)
    setCategoryForm({ name: c.name || '', imageUrl: c.image_url || '', description: c.description || '', active: c.active !== false })
    setShowCategoryForm(true)
  }

  const saveCategory = async () => {
    try {
      const payload = { name: categoryForm.name, imageUrl: categoryForm.imageUrl, description: categoryForm.description, active: categoryForm.active }
      const saved = editCategory
        ? await adminApi.updateCategory(editCategory.id, payload)
        : await adminApi.createCategory(payload)
      const rows = Array.isArray(saved) ? saved : []
      if (rows.length) setCategories(rows)
      else {
        const refreshed = await adminApi.categories()
        setCategories(refreshed)
      }
      setShowCategoryForm(false)
      setEditCategory(null)
      setCategoryForm({ name: '', imageUrl: '', description: '', active: true })
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Could not save category.')
    }
  }

  const deleteCategory = async (id: number) => {
    try {
      await adminApi.deleteCategory(id)
      setCategories(prev => prev.filter(c => c.id !== id))
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Could not delete category.')
    }
  }

  const openEditProduct = (p: Product) => {
    setEditProduct(p)
    setProductForm({ name: p.name, category: p.category, price: String(p.price), stock: String(p.stock), material: p.material, dimensions: p.dimensions, weight: p.weight, sku: p.sku, status: p.status, antique: p.antique, customizable: p.customizable, description: p.description || '', imageUrl: p.image_url || '' })
    setShowProductForm(true)
  }

  const mapAdminProduct = (p: any): Product => ({
    id: Number(p.id ?? p.product_id ?? p.productId ?? 0),
    name: String(p.name ?? p.product_name ?? p.productName ?? p.title ?? ''),
    category: String((typeof p.category === 'object' ? p.category?.name : p.category) ?? p.category_name ?? p.categoryName ?? p.category_id ?? ''),
    price: Number(p.price ?? p.sale_price ?? p.salePrice ?? p.selling_price ?? p.sellingPrice ?? p.unit_price ?? p.unitPrice ?? p.original_price ?? p.originalPrice ?? 0),
    stock: Number(p.stock ?? p.stock_quantity ?? p.stockQuantity ?? p.quantity ?? p.available_stock ?? p.availableStock ?? p.inventory_quantity ?? 0),
    status: (() => { const value = String(p.status ?? (p.active === false || p.is_active === false ? 'Inactive' : 'Active')).toUpperCase(); return (value === 'ACTIVE' ? 'Active' : value === 'DRAFT' ? 'Draft' : 'Inactive') as Product['status'] })(),
    material: String(p.material ?? ''),
    weight: String(p.weight ?? ''),
    dimensions: String(p.dimensions ?? ''),
    sku: String(p.sku ?? p.product_sku ?? p.productSku ?? p.sku_code ?? p.skuCode ?? ''),
    antique: Boolean(p.antique ?? p.is_antique),
    customizable: Boolean(p.customizable ?? p.is_customizable ?? p.isCustomizable),
    image_url: String(p.image_url ?? p.image ?? ''),
    description: String(p.description ?? ''),
  })

  const saveProduct = async () => {
    try {
      const payload = {
        name: productForm.name.trim(),
        category: productForm.category,
        price: Number(productForm.price),
        stock: Number(productForm.stock),
        status: productForm.status,
        material: productForm.material,
        weight: productForm.weight,
        dimensions: productForm.dimensions,
        sku: productForm.sku.trim(),
        description: productForm.description,
        imageUrl: productForm.imageUrl.trim() || undefined,
        antique: productForm.antique,
        customizable: productForm.customizable,
        featured: false,
      }

      if (!payload.name) throw new Error('Product name is required.')
      if (!Number.isFinite(payload.price) || payload.price < 0) throw new Error('Enter a valid product price.')
      if (!Number.isInteger(payload.stock) || payload.stock < 0) throw new Error('Stock must be a non-negative whole number.')

      if (editProduct) await adminApi.updateProduct(editProduct.id, payload)
      else await adminApi.createProduct(payload)

      // Reload the server's persisted records instead of manufacturing a local row.
      const rows = await adminApi.products()
      setProducts((Array.isArray(rows) ? rows : []).map(mapAdminProduct))
      setShowProductForm(false)
      setEditProduct(null)
      setLoginError('')
      flashNotice('ok', editProduct ? 'Product updated in MongoDB.' : 'Product created in MongoDB.')
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not save product.'
      setLoginError(msg)
      flashNotice('err', msg)
    }
  }

  const toggleProductStatus = async (product: Product) => {
    try {
      const nextStatus = product.status === 'Active' ? 'Inactive' : 'Active'
      await adminApi.productStatus(product.id, nextStatus.toUpperCase())
      const rows = await adminApi.products()
      setProducts((Array.isArray(rows) ? rows : []).map(mapAdminProduct))
      setLoginError('')
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Could not update product status.')
    }
  }

  const deleteProduct = async (id: number) => {
    try {
      await adminApi.deleteProduct(id)
      setProducts(prev => prev.filter(product => product.id !== id))
      setConfirmDelete(null)
      setLoginError('')
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Could not delete product.')
      setConfirmDelete(null)
    }
  }

  useEffect(() => {
    if (!loggedIn) return
    const load = <T,>(loader: () => Promise<T>, setter: (value: T) => void) => {
      loader().then(setter).catch(() => {})
    }

    load(storeApi.health, (h: any) => setDbHealth({ mongodb: h?.mongodb || 'CONNECTED', database: h?.database }))
    load(adminApi.dashboard, setDashboardSummary)
    load(adminApi.mlMetadata, (meta: any) => {
      if (Array.isArray(meta?.sampleQueries)) setMlSampleQueries(meta.sampleQueries)
    })
    load(adminApi.categories, (rows: any[]) => setCategories(rows.map((c: any) => ({ id: Number(c.id), name: c.name || '', image_url: c.image_url || '', description: c.description || '', active: c.active !== false, status: c.status || '', product_count: Number(c.product_count || 0) }))))
    load(adminApi.products, (rows: any[]) => setProducts((Array.isArray(rows) ? rows : []).map(mapAdminProduct)))
    load(adminApi.orders, (rows: any[]) => setOrders(rows.map((o: any) => ({
      dbId: Number(o.id ?? 0),
      id: o.order_number || String(o.id), customer: o.customer || '', date: o.created_at || '',
      items: Number(o.items_count ?? (Array.isArray(o.items) ? o.items.length : o.items) ?? 0), total: Number(o.total || 0),
      payment: (o.payment_status || 'Pending') as Order['payment'],
      status: (o.status || 'Processing') as Order['status'], city: o.city || '',
    }))))
    load(adminApi.settings, (rows: any) => {
      if (Array.isArray(rows) && rows.length) {
        setSettingsMap(prev => {
          const next = { ...prev }
          rows.forEach((r: any) => {
            if (r?.setting_key) next[r.setting_key] = String(r.setting_value ?? '')
          })
          return next
        })
      }
    })
    load(adminApi.customers, (rows: any[]) => setCustomers(rows.map((c: any) => ({
      id: Number(c.id ?? c.user_id ?? 0),
      name: String(c.name ?? c.full_name ?? [c.first_name ?? c.firstName, c.last_name ?? c.lastName].filter(Boolean).join(' ') ?? ''),
      email: String(c.email ?? c.email_address ?? ''),
      phone: String(c.phone ?? c.phone_number ?? ''),
      orders: Number(c.orders ?? c.order_count ?? c.total_orders ?? 0),
      totalSpent: Number(c.total_spent ?? c.totalSpent ?? c.total_spend ?? c.spend ?? 0),
      joined: String(c.joined ?? c.created_at ?? c.createdAt ?? ''),
      status: String(c.status ?? (c.active === false || c.is_active === false || c.account_locked ? 'Inactive' : 'Active')) as Customer['status'],
    }))))
    load(adminApi.customOrders, (rows: any[]) => setRequests(rows.map((r: any) => ({
      id: String(r.id || r.request_number || ''), name: r.name || r.customer_name || '',
      email: r.email || '', phone: r.phone || '', product: r.product || r.product_name || '',
      qty: Number(r.qty || r.quantity || 0), details: r.details || r.description || '',
      date: r.date || r.created_at || '', status: (r.status || 'New') as CustomRequest['status'],
      budget: r.budget == null ? undefined : Number(r.budget),
      renegotiationNote: r.renegotiation_note || '',
    }))))
    load(adminApi.reviews, setReviews)
    load(adminApi.offers, setOffers)
    load(adminApi.notifications, setNotifications)
    load(adminApi.users, (rows: any[]) => setAdminUsers(rows.map((u: any) => ({
      ...u,
      id: Number(u.id ?? u.user_id ?? 0),
      name: String(u.name ?? u.full_name ?? [u.first_name ?? u.firstName, u.last_name ?? u.lastName].filter(Boolean).join(' ') ?? u.email ?? ''),
      email: String(u.email ?? u.email_address ?? ''),
      role: String(u.role ?? u.user_role ?? 'Unknown').replaceAll('_', ' '),
      lastLogin: String(u.last_login ?? u.lastLogin ?? u.last_login_at ?? '—'),
      status: String(u.status ?? (u.active === false || u.is_active === false || u.account_locked ? 'Inactive' : 'Active')),
    }))))
    load(adminApi.activityLog, setActivityLog)
    load(adminApi.revenue, (rows: any[]) => setRevenueData(rows.map((r: any) => ({
      month: r.report_date ? new Date(r.report_date).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }) : '',
      revenue: Number(r.revenue || 0),
    })).reverse()))
    load(adminApi.analyticsOrders, (rows: any[]) => setDailyOrders(rows.map((r: any) => ({
      day: r.status || 'Unknown',
      orders: Number(r.count || 0),
    }))))
    load(adminApi.analyticsProducts, (rows: any[]) => setBestSellers(rows.map((p: any) => ({
      ...p, sold: Number(p.review_count || 0), revenue: 0,
    }))))
    load(adminApi.dashboardCategories, setCategoryData)
  }, [loggedIn])

  const unreadCount = notifications.filter(n => !n.read).length

  // ── Login Screen ─────────────────────────────────────────────────────────

  if (sessionChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center text-amber-200 text-xs tracking-widest uppercase" style={{ background: '#1C1308' }}>
        Restoring Admin Session…
      </div>
    )
  }

  if (!loggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #1C1308 0%, #2E1A06 50%, #1C1308 100%)' }}>
        {/* Background pattern */}
        <div className="absolute inset-0 opacity-5" style={{ backgroundImage: 'repeating-linear-gradient(45deg, #C4991E 0px 1px, transparent 1px 30px), repeating-linear-gradient(-45deg, #C4991E 0px 1px, transparent 1px 30px)' }} />

        <div className="relative w-full max-w-md mx-4">
          <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">
            {/* Header strip */}
            <div className="h-1" style={{ background: `linear-gradient(90deg, ${BRASS}, ${GOLD}, ${BRASS})` }} />

            <div className="p-8">
              {/* Logo */}
              <div className="text-center mb-8">
                <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl mb-4" style={{ background: `linear-gradient(135deg, ${BRASS}, ${GOLD})` }}>
                  <span className="text-white text-2xl font-serif font-bold">M</span>
                </div>
                <h1 className="text-xl font-bold text-stone-800">MRT Metal Mart</h1>
                <p className="text-xs text-stone-500 tracking-widest uppercase mt-0.5">Admin Portal</p>
                <div className="flex items-center gap-2 mt-3 mx-auto w-fit bg-amber-50 border border-amber-200 rounded-full px-3 py-1">
                  <span className="text-amber-700 text-[10px]">🔒</span>
                  <span className="text-[10px] text-amber-700 font-medium">Authorized Access Only</span>
                </div>
              </div>

              {forgotPw ? (
                <div>
                  <h2 className="font-semibold text-stone-700 mb-4 text-sm">Reset Password</h2>
                  {forgotSent ? (
                    <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-center">
                      <p className="text-green-700 text-sm font-medium">Reset link sent!</p>
                      <p className="text-green-600 text-xs mt-1">Check your admin email inbox.</p>
                    </div>
                  ) : (
                    <>
                      <input type="email" placeholder="Admin email address" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} className="w-full border border-stone-200 rounded-lg px-4 py-3 text-sm mb-4 outline-none focus:border-amber-600" />
                      <button onClick={async () => { try { await authApi.forgotPassword(forgotEmail); setForgotSent(true) } catch (error) { setLoginError(error instanceof Error ? error.message : "Could not send reset link.") } }} className="w-full py-3 text-sm font-semibold text-white rounded-lg mb-3" style={{ background: BRASS }}>
                        Send Reset Link
                      </button>
                    </>
                  )}
                  <button onClick={() => { setForgotPw(false); setForgotSent(false) }} className="w-full text-xs text-stone-500 hover:text-stone-700 mt-2">← Back to Login</button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Admin Email</label>
                    <input
                      type="email"
                      placeholder="Enter admin email"
                      value={loginForm.email}
                      onChange={e => setLoginForm(f => ({ ...f, email: e.target.value }))}
                      className="w-full border border-stone-200 rounded-lg px-4 py-3 text-sm outline-none focus:border-amber-600 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Password</label>
                    <input
                      type="password"
                      placeholder="••••••••"
                      value={loginForm.password}
                      onChange={e => setLoginForm(f => ({ ...f, password: e.target.value }))}
                      onKeyDown={e => e.key === 'Enter' && handleLogin()}
                      className="w-full border border-stone-200 rounded-lg px-4 py-3 text-sm outline-none focus:border-amber-600 transition-colors"
                    />
                  </div>

                  {loginError && (
                    <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 text-xs text-red-700">
                      🔒 {loginError}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs">
                    <label className="flex items-center gap-2 cursor-pointer text-stone-600">
                      <input type="checkbox" checked={loginForm.remember} onChange={e => setLoginForm(f => ({ ...f, remember: e.target.checked }))} className="accent-amber-700" />
                      Remember me
                    </label>
                    <button onClick={() => setForgotPw(true)} className="hover:underline" style={{ color: BRASS }}>Forgot password?</button>
                  </div>

                  <button onClick={handleLogin} className="w-full py-3.5 text-sm font-semibold text-white rounded-lg transition-opacity hover:opacity-90" style={{ background: `linear-gradient(135deg, ${BRASS}, ${GOLD})` }}>
                    Secure Login →
                  </button>
                </div>
              )}
            </div>

            <div className="bg-stone-50 border-t border-stone-100 px-8 py-4 flex items-center justify-between">
              <p className="text-[10px] text-stone-400">🛡️ SSL Secured · 2FA Available</p>
              <button onClick={onBack} className="text-[10px] text-stone-400 hover:text-stone-600">← Back to Store</button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── Dashboard Layout ─────────────────────────────────────────────────────

  const navItem = (id: AdminPage, label: string, icon: string, badge?: number) => (
    <button
      key={id}
      onClick={() => setPage(id)}
      className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm transition-all ${
        page === id
          ? 'text-white font-semibold shadow-sm'
          : 'text-stone-400 hover:text-white hover:bg-white/5'
      }`}
      style={page === id ? { background: `linear-gradient(90deg, ${BRASS}cc, ${GOLD}88)` } : {}}
    >
      <span className={`text-base flex-shrink-0 w-5 text-center ${page === id ? 'text-amber-200' : 'text-stone-500'}`}>{icon}</span>
      {sidebarOpen && (
        <>
          <span className="flex-1 text-left text-[13px]">{label}</span>
          {badge !== undefined && badge > 0 && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-500 text-white">{badge}</span>
          )}
        </>
      )}
    </button>
  )

  // ── Page: Dashboard ───────────────────────────────────────────────────────

  const money = (value: unknown) => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })
  const DashboardPage = () => (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-stone-800">Dashboard</h1>
        <p className="text-xs text-stone-500 mt-0.5">Here's your business at a glance, based on the latest available data.</p>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard icon="₹" label="Total Revenue" value={money(dashboardSummary.revenue)} sub="From recorded orders" color="brass" />
        <StatCard icon="📦" label="Total Orders" value={String(dashboardSummary.orders ?? orders.length)} sub="All recorded orders" color="green" />
        <StatCard icon="👥" label="Customers" value={String(dashboardSummary.customers ?? customers.length)} sub="Registered accounts" color="blue" />
        <StatCard icon="🏺" label="Products Listed" value={String(dashboardSummary.products ?? products.length)} sub={categories.length + ' categories'} color="purple" />
        <StatCard icon="⚠️" label="Low Stock Items" value={String(products.filter(p => p.stock > 0 && p.stock <= 10).length)} sub="10 units or fewer" color="amber" />
        <StatCard icon="⏳" label="Pending Orders" value={String(orders.filter(o => ['Pending', 'Processing', 'New'].includes(o.status)).length)} sub="Awaiting processing" color="amber" />
        <StatCard icon="✉️" label="Custom Requests" value={String(requests.filter(r => !['Confirmed', 'Declined'].includes(r.status)).length)} sub="Open requests" color="red" />
        <StatCard icon="↩️" label="Return Requests" value={String(orders.filter(o => o.status === 'Returned').length)} sub="Marked as returned" color="red" />
      </div>

      {/* Charts row */}
      <div className="grid md:grid-cols-3 gap-5">
        <div className="md:col-span-2 bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <h3 className="font-semibold text-stone-700 text-sm">Revenue & Orders — Last 6 Months</h3>
            <span className="text-[10px] text-stone-400">Based on recorded order dates</span>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={revenueData}>
              <defs>
                <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={BRASS} stopOpacity={0.15}/>
                  <stop offset="95%" stopColor={BRASS} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0ece4" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#9e8a70' }} />
              <YAxis tick={{ fontSize: 10, fill: '#9e8a70' }} tickFormatter={v => `₹${(v/1000).toFixed(0)}k`} />
              <Tooltip formatter={(v) => [`₹${Number(v).toLocaleString()}`]} />
              <Area type="monotone" dataKey="revenue" stroke={BRASS} strokeWidth={2} fill="url(#rev)" />
              <Line type="monotone" dataKey="orders" stroke={GOLD} strokeWidth={2} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="font-semibold text-stone-700 text-sm mb-5">Revenue by Category</h3>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie data={categoryData} dataKey="value" cx="50%" cy="50%" outerRadius={65} innerRadius={35}>
                {categoryData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
              <Tooltip formatter={(v: unknown) => [`${v}%`, "Share"]} />
            </PieChart>
          </ResponsiveContainer>
          <div className="space-y-1.5 mt-2">
            {categoryData.slice(0, 4).map(c => (
              <div key={c.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full" style={{ background: c.color }} />
                  <span className="text-stone-600">{c.name}</span>
                </div>
                <span className="font-semibold text-stone-700">{c.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid md:grid-cols-2 gap-5">
        {/* Recent orders */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-stone-700 text-sm">Recent Orders</h3>
            <button onClick={() => setPage('orders')} className="text-[11px] font-medium hover:underline" style={{ color: BRASS }}>View all →</button>
          </div>
          <div className="space-y-2">
            {orders.slice(0, 5).map(o => (
              <div key={o.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0">
                <div>
                  <p className="text-xs font-medium text-stone-700">{o.id}</p>
                  <p className="text-[10px] text-stone-400">{o.customer} · {o.date}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-stone-700">₹{o.total.toLocaleString()}</p>
                  <StatusBadge status={o.status} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Low stock & activity */}
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
            <h3 className="font-semibold text-stone-700 text-sm mb-4">⚠️ Low Stock Alert</h3>
            <div className="space-y-2">
              {products.filter(p => p.stock <= 5).slice(0, 4).map(p => (
                <div key={p.id} className="flex items-center justify-between">
                  <span className="text-xs text-stone-700 truncate max-w-[200px]">{p.name}</span>
                  <span className={`text-xs font-bold ${p.stock === 0 ? 'text-red-600' : 'text-amber-600'}`}>{p.stock === 0 ? 'Out' : `${p.stock} left`}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
            <h3 className="font-semibold text-stone-700 text-sm mb-4">Recent Activity</h3>
            <div className="space-y-2.5">
              {activityLog.slice(0, 4).map(a => (
                <div key={a.id} className="text-xs text-stone-600">
                  <span className="font-medium text-stone-700">{a.user}</span> — {a.action}
                  <p className="text-[10px] text-stone-400">{a.time}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )

  // ── Page: Products ────────────────────────────────────────────────────────

  const ProductsPage = () => (
    <div>
      <SectionHeader title="Product Management" action="Add Product" onAction={() => { setEditProduct(null); setProductForm({ name:'',category: categories[0]?.name || 'Brass Statues & Idols',price:'',stock:'',material:'Pure Brass',dimensions:'',weight:'',sku:'',status:'Active',antique:false,customizable:false,description:'',imageUrl:'' }); setUploadError(''); setShowProductForm(true) }} />

      <div className="flex items-center gap-3 mb-4">
        <input type="text" placeholder="Search products or SKU…" value={productSearch} onChange={e => setProductSearch(e.target.value)} className="border border-stone-200 rounded-lg px-4 py-2 text-sm outline-none focus:border-amber-600 flex-1 max-w-xs" />
        <select value={productCategoryFilter} onChange={e => setProductCategoryFilter(e.target.value)} className="border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600">
          <option value="">All Categories</option>
          {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <select value={productStatusFilter} onChange={e => setProductStatusFilter(e.target.value)} className="border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600">
          <option value="">All Status</option>
          <option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Draft">Draft</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['SKU', 'Product Name', 'Category', 'Price', 'Stock', 'Status', 'Tags', 'Actions']} />
          <tbody>
            {filteredProducts.map(p => (
              <tr key={p.id} className="border-b border-stone-100 hover:bg-amber-50/30 transition-colors">
                <td className="py-3 px-3 pl-5 text-[10px] text-stone-400 font-mono">{p.sku}</td>
                <td className="py-3 px-3 text-sm font-medium text-stone-700 max-w-[180px]">{p.name}</td>
                <td className="py-3 px-3 text-xs text-stone-500">{p.category}</td>
                <td className="py-3 px-3 text-sm font-semibold text-stone-700">₹{p.price.toLocaleString()}</td>
                <td className="py-3 px-3">
                  <span className={`text-xs font-bold ${p.stock === 0 ? 'text-red-600' : p.stock <= 5 ? 'text-amber-600' : 'text-green-600'}`}>
                    {p.stock}
                  </span>
                </td>
                <td className="py-3 px-3"><StatusBadge status={p.status} /></td>
                <td className="py-3 px-3 text-[10px] space-x-1">
                  {p.antique && <span className="bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">Antique</span>}
                  {p.customizable && <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">Custom</span>}
                </td>
                <td className="py-3 px-3 pr-5">
                  <div className="flex items-center gap-2">
                    <button onClick={() => openEditProduct(p)} className="text-xs font-medium hover:underline" style={{ color: BRASS }}>Edit</button>
                    <button onClick={() => void toggleProductStatus(p)} className="text-xs text-stone-500 hover:text-stone-700">
                      {p.status === 'Active' ? 'Deactivate' : 'Activate'}
                    </button>
                    <button onClick={() => setConfirmDelete(p.id)} className="text-xs text-red-600 hover:text-red-800">Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Product form modal */}
      {showProductForm && (
        <div className="fixed inset-0 z-50 flex items-start justify-end">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setShowProductForm(false)} />
          <div className="relative bg-white h-full w-full max-w-lg shadow-2xl overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-stone-200 p-5 flex items-center justify-between z-10">
              <h3 className="font-bold text-stone-800">{editProduct ? 'Edit Product' : 'Add New Product'}</h3>
              <button onClick={() => setShowProductForm(false)} className="text-stone-400 hover:text-stone-700">✕</button>
            </div>
            <div className="p-6 space-y-4">
              {[
                { label: 'Product Name *', key: 'name', type: 'text', placeholder: 'e.g. Dancing Ganesha Idol' },
                { label: 'SKU', key: 'sku', type: 'text', placeholder: 'e.g. MRT-BSI-001' },
                { label: 'Price (₹) *', key: 'price', type: 'number', placeholder: '2499' },
                { label: 'Stock Quantity *', key: 'stock', type: 'number', placeholder: '50' },
                { label: 'Material', key: 'material', type: 'text', placeholder: 'Pure Brass' },
                { label: 'Dimensions', key: 'dimensions', type: 'text', placeholder: '15 × 10 × 8 cm' },
                { label: 'Weight', key: 'weight', type: 'text', placeholder: '1.2 kg' },
              ].map(f => (
                <div key={f.key}>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500">{f.label}</label>
                    {f.key === 'name' && (
                      <button
                        type="button"
                        disabled={!productForm.name.trim() || modalMlLoading}
                        onClick={() => void runMlClassify(productForm.name, 'modal')}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded border border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-50"
                      >
                        {modalMlLoading ? 'Classifying…' : '✦ AI Classify (ML v2)'}
                      </button>
                    )}
                  </div>
                  <input type={f.type} placeholder={f.placeholder} value={productForm[f.key as keyof typeof productForm] as string} onChange={e => setProductForm(prev => ({ ...prev, [f.key]: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600 transition-colors" />
                  {f.key === 'name' && modalMlError && (
                    <p className="mt-1.5 text-xs text-red-600">{modalMlError}</p>
                  )}
                  {f.key === 'name' && modalMlResult && (
                    <div className="mt-2 p-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-stone-800">ML Prediction ({modalMlResult.modelVersion})</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${modalMlResult.reviewRequired ? 'bg-amber-200 text-amber-900' : 'bg-green-100 text-green-800'}`}>
                          {modalMlResult.reviewRequired ? 'Review Recommended' : 'High Confidence'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <div><span className="text-stone-500 block text-[10px]">HSN Code</span><strong>{modalMlResult.hsnCode}</strong> ({(Number(modalMlResult.hsnConfidence || 0) * 100).toFixed(0)}%)</div>
                        <div><span className="text-stone-500 block text-[10px]">Major Category</span><strong>{modalMlResult.majorCategory}</strong> ({(Number(modalMlResult.categoryConfidence || 0) * 100).toFixed(0)}%)</div>
                        <div><span className="text-stone-500 block text-[10px]">Product Type</span><strong>{modalMlResult.productType}</strong> ({(Number(modalMlResult.productTypeConfidence || 0) * 100).toFixed(0)}%)</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setProductForm(prev => ({ ...prev, category: mapMajorCategoryToStore(modalMlResult.majorCategory) }))}
                        className="text-[11px] font-semibold text-amber-800 hover:underline pt-1"
                      >
                        Apply Suggested Category →
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Category</label>
                <select value={productForm.category} onChange={e => setProductForm(f => ({ ...f, category: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600">
                  {(categories.length
                    ? Array.from(new Set([...categories.map(c => c.name), ...(productForm.category ? [productForm.category] : [])]))
                    : ['Brass Statues & Idols','Brass Lamps & Diyas','Brass Pooja Items','Brass Home Décor','Brass Vessels & Traditional Items','Brass Gifts','Indian Antiques','Antique-Style Collectibles']
                  ).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Status</label>
                <select value={productForm.status} onChange={e => setProductForm(f => ({ ...f, status: e.target.value as 'Active' | 'Inactive' | 'Draft' }))} className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600">
                  <option>Active</option><option>Inactive</option><option>Draft</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Description / Craftsmanship Details</label>
                <textarea rows={3} value={productForm.description} onChange={e => setProductForm(f => ({ ...f, description: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600 resize-none" placeholder="Describe the craftsmanship…" />
              </div>
              <div className="flex gap-6">
                <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
                  <input type="checkbox" checked={productForm.antique} onChange={e => setProductForm(f => ({ ...f, antique: e.target.checked }))} className="accent-amber-700" />
                  Antique Classification
                </label>
                <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
                  <input type="checkbox" checked={productForm.customizable} onChange={e => setProductForm(f => ({ ...f, customizable: e.target.checked }))} className="accent-amber-700" />
                  Customizable
                </label>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Product Image</label>
                <div
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault()
                    void handleImageUpload(e.dataTransfer.files?.[0], 'product')
                  }}
                  className="border-2 border-dashed border-stone-200 rounded-lg p-6 text-center"
                >
                  {productForm.imageUrl && (
                    <div className="mb-3 flex flex-col items-center gap-2">
                      <img src={productForm.imageUrl} alt="Product preview" className="w-24 h-24 object-cover rounded-lg border border-stone-200" />
                      <button type="button" onClick={() => setProductForm(f => ({ ...f, imageUrl: '' }))} className="text-[11px] text-red-600 hover:underline">Remove image</button>
                    </div>
                  )}
                  <p className="text-stone-400 text-xs">{uploadingImage ? 'Uploading image…' : 'Drag & drop an image or click to upload'}</p>
                  <p className="text-[10px] text-stone-300 mt-1">PNG, JPG, WebP up to 10MB</p>
                  <label className="inline-block mt-3 text-xs font-medium px-4 py-2 rounded-lg cursor-pointer" style={{ color: BRASS, border: `1px solid ${BRASS}` }}>
                    Browse Files
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={e => void handleImageUpload(e.target.files?.[0], 'product')}
                    />
                  </label>
                  {uploadError && <p className="text-xs text-red-600 mt-2">{uploadError}</p>}
                </div>
              </div>
            </div>
            <div className="sticky bottom-0 bg-white border-t border-stone-200 p-5 flex gap-3">
              <button onClick={() => setShowProductForm(false)} className="flex-1 py-2.5 text-sm font-semibold border border-stone-300 rounded-lg text-stone-700 hover:bg-stone-50">Cancel</button>
              <button onClick={saveProduct} className="flex-1 py-2.5 text-sm font-semibold text-white rounded-lg" style={{ background: BRASS }}>
                {editProduct ? 'Save Changes' : 'Add Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete !== null && (
        <ConfirmDialog
          title="Delete Product"
          message="This will permanently remove the product and all associated data. This action cannot be undone."
          onConfirm={() => void deleteProduct(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )

  // ── Page: Orders ──────────────────────────────────────────────────────────

  const OrdersPage = () => (
    <div>
      <SectionHeader title="Order Management" />
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <input type="text" placeholder="Search by Order ID or Customer…" value={orderSearch} onChange={e => setOrderSearch(e.target.value)} className="border border-stone-200 rounded-lg px-4 py-2 text-sm outline-none focus:border-amber-600 flex-1 max-w-xs" />
        <div className="flex gap-2">
          {['','Processing','Shipped','Delivered','Cancelled'].map(s => (
            <button key={s} onClick={() => setOrderFilter(s)} className={`text-xs px-3 py-1.5 rounded-full border transition-all ${orderFilter === s ? 'text-white border-transparent' : 'border-stone-200 text-stone-500 hover:border-stone-400'}`} style={orderFilter === s ? { background: BRASS } : {}}>
              {s || 'All'}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['Order ID', 'Customer', 'Date', 'Items', 'Total', 'Payment', 'Status', 'Actions']} />
          <tbody>
            {filteredOrders.map(o => (
              <tr key={o.id} className="border-b border-stone-100 hover:bg-amber-50/30 transition-colors">
                <td className="py-3 px-3 pl-5 text-xs font-mono text-stone-600">{o.id}</td>
                <td className="py-3 px-3">
                  <p className="text-sm font-medium text-stone-700">{o.customer}</p>
                  <p className="text-[10px] text-stone-400">{o.city}</p>
                </td>
                <td className="py-3 px-3 text-xs text-stone-500">{o.date}</td>
                <td className="py-3 px-3 text-xs text-stone-600">{o.items} item{o.items > 1 ? 's' : ''}</td>
                <td className="py-3 px-3 text-sm font-semibold text-stone-700">₹{o.total.toLocaleString()}</td>
                <td className="py-3 px-3"><StatusBadge status={o.payment} /></td>
                <td className="py-3 px-3"><StatusBadge status={o.status} /></td>
                <td className="py-3 px-3 pr-5">
                  <div className="flex gap-2">
                    <button onClick={() => setSelectedOrder(o)} className="text-xs font-medium hover:underline" style={{ color: BRASS }}>View</button>
                    {o.status === 'Processing' && (
                      <button
                        onClick={async () => {
                          try {
                            await adminApi.orderStatus(o.dbId, 'Shipped')
                            setOrders(prev => prev.map(x => x.dbId === o.dbId ? { ...x, status: 'Shipped' } : x))
                            flashNotice('ok', `Order ${o.id} marked as Shipped.`)
                          } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update order') }
                        }}
                        className="text-xs text-purple-600 hover:underline"
                      >
                        Ship
                      </button>
                    )}
                    {o.status === 'Shipped' && (
                      <button
                        onClick={async () => {
                          try {
                            await adminApi.orderStatus(o.dbId, 'Delivered')
                            setOrders(prev => prev.map(x => x.dbId === o.dbId ? { ...x, status: 'Delivered' } : x))
                            flashNotice('ok', `Order ${o.id} marked as Delivered.`)
                          } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update order') }
                        }}
                        className="text-xs text-green-600 hover:underline"
                      >
                        Deliver
                      </button>
                    )}
                    {['Processing','Shipped'].includes(o.status) && (
                      <button
                        onClick={async () => {
                          try {
                            await adminApi.orderStatus(o.dbId, 'Cancelled')
                            setOrders(prev => prev.map(x => x.dbId === o.dbId ? { ...x, status: 'Cancelled' } : x))
                            flashNotice('ok', `Order ${o.id} cancelled.`)
                          } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to cancel order') }
                        }}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Order Detail Panel */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setSelectedOrder(null)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-bold text-stone-800">{selectedOrder.id}</h3>
                <p className="text-xs text-stone-500">{selectedOrder.date}</p>
              </div>
              <button onClick={() => setSelectedOrder(null)} className="text-stone-400 hover:text-stone-700">✕</button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[['Customer', selectedOrder.customer], ['City', selectedOrder.city], ['Items', String(selectedOrder.items)], ['Total', `₹${selectedOrder.total.toLocaleString()}`]].map(([l,v]) => (
                  <div key={l} className="bg-stone-50 rounded-lg p-3">
                    <p className="text-[10px] text-stone-400 uppercase tracking-wider">{l}</p>
                    <p className="text-sm font-semibold text-stone-700 mt-0.5">{v}</p>
                  </div>
                ))}
              </div>
              <div className="flex gap-3">
                <div className="flex-1 bg-stone-50 rounded-lg p-3">
                  <p className="text-[10px] text-stone-400 uppercase tracking-wider">Payment</p>
                  <StatusBadge status={selectedOrder.payment} />
                </div>
                <div className="flex-1 bg-stone-50 rounded-lg p-3">
                  <p className="text-[10px] text-stone-400 uppercase tracking-wider">Status</p>
                  <StatusBadge status={selectedOrder.status} />
                </div>
              </div>

              {/* Order timeline */}
              <div>
                <p className="text-xs font-semibold text-stone-600 mb-3">Order Timeline</p>
                {['Order Placed','Payment Confirmed','Processing','Shipped','Delivered'].map((step, i) => {
                  const statusMap = { 'Processing': 2, 'Shipped': 3, 'Delivered': 4, 'Cancelled': 1, 'Returned': 4 }
                  const current = statusMap[selectedOrder.status as keyof typeof statusMap] ?? 0
                  const done = i < current
                  const active = i === current - 1
                  return (
                    <div key={step} className="flex items-center gap-3 mb-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] flex-shrink-0 ${done || active ? 'text-white' : 'bg-stone-100 text-stone-400'}`} style={done || active ? { background: BRASS } : {}}>
                        {done || active ? '✓' : i + 1}
                      </div>
                      <span className={`text-xs ${done || active ? 'text-stone-700 font-medium' : 'text-stone-400'}`}>{step}</span>
                    </div>
                  )
                })}
              </div>

              <div className="flex gap-3 pt-2">
                {selectedOrder.payment === 'Paid' && selectedOrder.status !== 'Returned' && (
                  <button
                    onClick={async () => {
                      try {
                        await adminApi.refund(selectedOrder.dbId)
                        setOrders(prev => prev.map(x => x.dbId === selectedOrder.dbId ? { ...x, status: 'Returned', payment: 'Refunded' } : x))
                        setSelectedOrder(prev => prev ? { ...prev, status: 'Returned', payment: 'Refunded' } : null)
                        flashNotice('ok', `Refund processed for ${selectedOrder.id}.`)
                      } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Refund failed') }
                    }}
                    className="flex-1 py-2 text-xs font-semibold border border-red-300 text-red-600 rounded-lg hover:bg-red-50"
                  >
                    Process Refund
                  </button>
                )}
                <button onClick={() => setSelectedOrder(null)} className="flex-1 py-2 text-xs font-semibold text-white rounded-lg" style={{ background: BRASS }}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  // ── Page: Categories ─────────────────────────────────────────────────────

  const handleCategoryExcelImport = async (file: File | undefined) => {
    if (!file) return
    setImportingCategories(true)
    setCategoryImportNotice(null)
    try {
      const res = await adminApi.importCategoriesExcel(file)
      if (Array.isArray(res?.categories)) {
        setCategories(res.categories.map((c: any) => ({
          id: Number(c.id),
          name: c.name || '',
          image_url: c.image_url || '',
          description: c.description || '',
          active: c.active !== false,
          status: c.status || '',
          product_count: Number(c.product_count || 0),
        })))
      }
      setCategoryImportNotice({
        type: 'ok',
        text: `Imported ${res.imported} new categor${res.imported === 1 ? 'y' : 'ies'} and updated ${res.updated} existing (${res.total} unique rows processed).`,
      })
    } catch (e) {
      setCategoryImportNotice({
        type: 'err',
        text: e instanceof Error ? e.message : 'Failed to import Excel file.',
      })
    } finally {
      setImportingCategories(false)
    }
  }

  const handleDownloadCategoryTemplate = async () => {
    try {
      const blob = await adminApi.downloadCategoriesTemplate()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'categories_template.xlsx'
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setCategoryImportNotice({
        type: 'err',
        text: e instanceof Error ? e.message : 'Could not download template.',
      })
    }
  }

  const CategoriesPage = () => (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-stone-800">Categories</h1>
          <p className="text-xs text-stone-500 mt-0.5">Add manually or bulk-upload categories from Excel (.xlsx, .xls) or CSV.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadCategoryTemplate()}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
          >
            ⬇ Excel Template
          </button>
          <label className="px-4 py-2 text-xs font-semibold rounded-lg border cursor-pointer hover:bg-amber-50/60 transition-colors" style={{ color: BRASS, borderColor: BRASS }}>
            {importingCategories ? 'Uploading Excel…' : '⬆ Upload Excel'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              className="hidden"
              disabled={importingCategories}
              onChange={e => {
                const f = e.target.files?.[0]
                e.target.value = ''
                void handleCategoryExcelImport(f)
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => { setEditCategory(null); setCategoryForm({ name: '', imageUrl: '', description: '', active: true }); setShowCategoryForm(true) }}
            className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90"
            style={{ background: BRASS }}
          >
            + Add Category
          </button>
        </div>
      </div>

      {categoryImportNotice && (
        <div className={`mb-4 p-3 rounded-lg border text-xs flex items-center justify-between ${categoryImportNotice.type === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          <span>{categoryImportNotice.text}</span>
          <button type="button" onClick={() => setCategoryImportNotice(null)} className="ml-3 opacity-60 hover:opacity-100">✕</button>
        </div>
      )}
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['Category', 'Description', 'Products', 'Status', 'Actions']} />
          <tbody>
            {categories.map(c => (
              <tr key={c.id} className="border-b border-stone-100 hover:bg-amber-50/30">
                <td className="py-3 px-3 pl-5">
                  <div className="flex items-center gap-3">
                    {c.image_url ? <img src={c.image_url} alt="" className="w-10 h-10 rounded-lg object-cover border border-stone-100" /> : <div className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center text-stone-400">◫</div>}
                    <span className="text-sm font-semibold text-stone-700">{c.name}</span>
                  </div>
                </td>
                <td className="py-3 px-3 text-xs text-stone-500 max-w-md">{c.description || '—'}</td>
                <td className="py-3 px-3 text-sm text-stone-600">{c.product_count ?? 0}</td>
                <td className="py-3 px-3"><StatusBadge status={c.active === false ? 'Inactive' : 'Active'} /></td>
                <td className="py-3 px-3 pr-5">
                  <div className="flex gap-3">
                    <button onClick={() => openEditCategory(c)} className="text-xs font-medium hover:underline" style={{ color: BRASS }}>Edit</button>
                    <button onClick={() => deleteCategory(c.id)} className="text-xs text-red-600 hover:underline">Delete</button>
                  </div>
                </td>
              </tr>
            ))}
            {!categories.length && <tr><td colSpan={5} className="py-12 text-center text-sm text-stone-400">No categories found.</td></tr>}
          </tbody>
        </table>
      </div>

      {showCategoryForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setShowCategoryForm(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h3 className="font-bold text-stone-800 mb-5">{editCategory ? 'Edit Category' : 'Add Category'}</h3>
            <div className="space-y-4">
              <input value={categoryForm.name} onChange={e => setCategoryForm(x => ({ ...x, name: e.target.value }))} placeholder="Category name" className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600" />
              <div className="flex gap-2">
                <input value={categoryForm.imageUrl} onChange={e => setCategoryForm(x => ({ ...x, imageUrl: e.target.value }))} placeholder="Image URL or upload" className="flex-1 border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600" />
                <label className="px-3 py-2.5 text-xs font-medium rounded-lg cursor-pointer shrink-0 border border-stone-200 hover:bg-stone-50 text-stone-700">
                  {uploadingImage ? 'Uploading…' : 'Upload'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => void handleImageUpload(e.target.files?.[0], 'category')} />
                </label>
              </div>
              <textarea rows={3} value={categoryForm.description} onChange={e => setCategoryForm(x => ({ ...x, description: e.target.value }))} placeholder="Description" className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600 resize-none" />
              <label className="flex items-center gap-2 text-xs text-stone-600"><input type="checkbox" checked={categoryForm.active} onChange={e => setCategoryForm(x => ({ ...x, active: e.target.checked }))} /> Active</label>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setShowCategoryForm(false)} className="flex-1 py-2.5 text-sm border border-stone-300 rounded-lg text-stone-700">Cancel</button>
                <button onClick={saveCategory} disabled={!categoryForm.name.trim()} className="flex-1 py-2.5 text-sm font-semibold text-white rounded-lg disabled:opacity-50" style={{ background: BRASS }}>{editCategory ? 'Save Changes' : 'Add Category'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  // ── Page: Customers ───────────────────────────────────────────────────────

  const CustomersPage = () => (
    <div>
      <SectionHeader title="Customer Management" />
      <input type="text" placeholder="Search customers…" value={custSearch} onChange={e => setCustSearch(e.target.value)} className="border border-stone-200 rounded-lg px-4 py-2 text-sm outline-none focus:border-amber-600 mb-4 w-full max-w-xs" />
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['Customer', 'Contact', 'Orders', 'Total Spent', 'Member Since', 'Status', 'Actions']} />
          <tbody>
            {customers.filter(c => c.name.toLowerCase().includes(custSearch.toLowerCase()) || c.email.includes(custSearch)).map(c => (
              <tr key={c.id} className="border-b border-stone-100 hover:bg-amber-50/30 transition-colors">
                <td className="py-3 px-3 pl-5">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0" style={{ background: BRASS }}>{c.name[0]}</div>
                    <span className="text-sm font-medium text-stone-700">{c.name}</span>
                  </div>
                </td>
                <td className="py-3 px-3">
                  <p className="text-xs text-stone-600">{c.email}</p>
                  <p className="text-[10px] text-stone-400">{c.phone}</p>
                </td>
                <td className="py-3 px-3 text-sm text-stone-600">{c.orders}</td>
                <td className="py-3 px-3 text-sm font-semibold text-stone-700">₹{c.totalSpent.toLocaleString()}</td>
                <td className="py-3 px-3 text-xs text-stone-500">{c.joined}</td>
                <td className="py-3 px-3"><StatusBadge status={c.status} /></td>
                <td className="py-3 px-3 pr-5">
                  <div className="flex gap-2">
                    <button
                      onClick={async () => {
                        setSelectedCustomer(c)
                        const rows = await adminApi.customerOrders(c.id).catch(() => [])
                        setCustomerOrdersList(Array.isArray(rows) ? rows : [])
                      }}
                      className="text-xs font-medium hover:underline"
                      style={{ color: BRASS }}
                    >
                      Orders
                    </button>
                    <button
                      onClick={async () => {
                        const next = c.status === 'Active' ? 'SUSPENDED' : 'ACTIVE'
                        try {
                          await adminApi.customerStatus(c.id, next)
                          setCustomers(prev => prev.map(x => x.id === c.id ? { ...x, status: next === 'ACTIVE' ? 'Active' : 'Inactive' } : x))
                          flashNotice('ok', `Updated ${c.name} status to ${next === 'ACTIVE' ? 'Active' : 'Inactive'}.`)
                        } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update customer') }
                      }}
                      className="text-xs text-stone-500 hover:text-stone-700"
                    >
                      {c.status === 'Active' ? 'Suspend' : 'Activate'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setSelectedCustomer(null)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-stone-800">{selectedCustomer.name}</h3>
                <p className="text-xs text-stone-500">{selectedCustomer.email}</p>
              </div>
              <button onClick={() => setSelectedCustomer(null)} className="text-stone-400 hover:text-stone-700">✕</button>
            </div>
            {customerOrdersList.length === 0 ? (
              <p className="text-xs text-stone-400 py-6 text-center">No orders found for this customer.</p>
            ) : (
              <div className="space-y-2">
                {customerOrdersList.map((o: any) => (
                  <div key={o.id} className="border border-stone-200 rounded-lg p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-mono font-semibold text-stone-700">{o.order_number || `#${o.id}`}</p>
                      <p className="text-[10px] text-stone-400">{o.created_at}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-stone-800">₹{Number(o.total || 0).toLocaleString()}</p>
                      <StatusBadge status={o.status || 'Processing'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )

  // ── Page: Custom Orders ───────────────────────────────────────────────────

  const CustomOrdersPage = () => (
    <div>
      <SectionHeader title="Custom & Bulk Order Requests" />
      <div className="grid gap-4">
        {requests.map(r => (
          <div key={r.id} className="bg-white rounded-xl border border-stone-200 shadow-sm p-5">
            <div className="flex items-start justify-between mb-3">
              <div>
                <div className="flex items-center gap-3 mb-1">
                  <span className="font-mono text-xs text-stone-400">{r.id}</span>
                  <StatusBadge status={r.status} />
                </div>
                <h3 className="font-semibold text-stone-800">{r.name}</h3>
                <p className="text-xs text-stone-500">{r.email} · {r.phone}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-stone-400">{r.date}</p>
                {r.budget && <p className="text-sm font-bold text-stone-700 mt-1">Budget: ₹{r.budget.toLocaleString()}</p>}
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-3 mb-3">
              <div className="bg-stone-50 rounded p-2.5">
                <p className="text-[9px] text-stone-400 uppercase tracking-wider">Product Required</p>
                <p className="text-xs font-medium text-stone-700 mt-0.5">{r.product}</p>
              </div>
              <div className="bg-stone-50 rounded p-2.5">
                <p className="text-[9px] text-stone-400 uppercase tracking-wider">Quantity</p>
                <p className="text-sm font-bold text-stone-700 mt-0.5">{r.qty} units</p>
              </div>
              <div className="bg-stone-50 rounded p-2.5">
                <p className="text-[9px] text-stone-400 uppercase tracking-wider">Status</p>
                <StatusBadge status={r.status} />
              </div>
            </div>
            <p className="text-xs text-stone-600 leading-relaxed mb-3 bg-amber-50/50 rounded p-3">{r.details}</p>
            {r.renegotiationNote && (
              <div className="mb-4 bg-orange-50 border border-orange-200 rounded p-3 text-xs text-orange-900">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-orange-700 mb-0.5">💬 Customer Renegotiation Request</p>
                <p>{r.renegotiationNote}</p>
              </div>
            )}
            <div className="flex gap-2">
              {r.status === 'New' && (
                <button
                  onClick={async () => {
                    try {
                      await adminApi.customOrderStatus(Number(r.id), 'In Review')
                      setRequests(prev => prev.map(x => x.id === r.id ? { ...x, status: 'In Review' } : x))
                      flashNotice('ok', `Custom request #${r.id} moved to In Review.`)
                    } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update status') }
                  }}
                  className="text-xs font-semibold px-4 py-2 rounded-lg"
                  style={{ background: BRASS, color: 'white' }}
                >
                  Start Review
                </button>
              )}
              {['New','In Review','Renegotiating'].includes(r.status) && (
                <button onClick={() => { setSelectedReq(r); setShowQuoteForm(true) }} className="text-xs font-semibold px-4 py-2 rounded-lg border" style={{ borderColor: BRASS, color: BRASS }}>
                  {r.status === 'Renegotiating' ? 'Send Revised Quotation' : 'Create Quotation'}
                </button>
              )}
              {['New','Renegotiating'].includes(r.status) && (
                <button
                  onClick={async () => {
                    try {
                      await adminApi.customOrderStatus(Number(r.id), 'Declined')
                      setRequests(prev => prev.map(x => x.id === r.id ? { ...x, status: 'Declined' } : x))
                      flashNotice('ok', `Custom request #${r.id} declined.`)
                    } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update status') }
                  }}
                  className="text-xs px-4 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                >
                  Decline
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Quotation Form */}
      {showQuoteForm && selectedReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setShowQuoteForm(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h3 className="font-bold text-stone-800 mb-1">Create Quotation</h3>
            <p className="text-xs text-stone-500 mb-5">For: {selectedReq.name} — {selectedReq.product}</p>
            <div className="space-y-4">
              {[
                { label: 'Quote Amount (₹)', key: 'amount', type: 'number', placeholder: '250000' },
                { label: 'Validity (days)', key: 'validity', type: 'number', placeholder: '30' },
                { label: 'Estimated Delivery (days)', key: 'deliveryDays', type: 'number', placeholder: '45' },
              ].map(f => (
                <div key={f.key}>
                  <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">{f.label}</label>
                  <input type={f.type} placeholder={f.placeholder} value={quoteForm[f.key as keyof typeof quoteForm]} onChange={e => setQuoteForm(q => ({ ...q, [f.key]: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600" />
                </div>
              ))}
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5">Notes to Customer</label>
                <textarea rows={3} value={quoteForm.notes} onChange={e => setQuoteForm(q => ({ ...q, notes: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-amber-600 resize-none" placeholder="Customization details, payment terms…" />
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setShowQuoteForm(false)} className="flex-1 py-2.5 text-sm border border-stone-300 rounded-lg text-stone-700 hover:bg-stone-50">Cancel</button>
                <button
                  onClick={async () => {
                    try {
                      await adminApi.quoteCustomOrder(Number(selectedReq.id), {
                        amount: Number(quoteForm.amount || 0),
                        validity: quoteForm.validity,
                        deliveryDays: quoteForm.deliveryDays,
                        notes: quoteForm.notes,
                      })
                      setRequests(prev => prev.map(x => x.id === selectedReq.id ? { ...x, status: 'Quoted' } : x))
                      setShowQuoteForm(false)
                      setQuoteForm({ amount: '', validity: '30', notes: '', deliveryDays: '45' })
                      flashNotice('ok', `Quotation saved and sent for request #${selectedReq.id}.`)
                    } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to send quotation') }
                  }}
                  className="flex-1 py-2.5 text-sm font-semibold text-white rounded-lg"
                  style={{ background: BRASS }}
                >
                  Send Quotation
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  // ── Page: Analytics ───────────────────────────────────────────────────────

  const AnalyticsPage = () => (
    <div className="space-y-6">
      <SectionHeader title="Analytics & Insights" />

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard icon="₹" label="Recorded Revenue" value={money(dashboardSummary.revenue)} sub="From recorded orders" color="brass" />
        <StatCard icon="📦" label="Orders" value={String(dashboardSummary.orders ?? orders.length)} sub="All recorded orders" color="green" />
        <StatCard icon="🛒" label="Average Order Value" value={money(orders.length ? orders.reduce((sum, order) => sum + order.total, 0) / orders.length : 0)} sub="Based on loaded orders" color="blue" />
        <StatCard icon="↩️" label="Returned Orders" value={String(orders.filter(o => o.status === 'Returned').length)} sub="Recorded returns" color="amber" />
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        {/* Revenue trend */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="font-semibold text-stone-700 text-sm mb-5">Revenue Trend — 6 Months</h3>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={revenueData}>
              <defs>
                <linearGradient id="rev2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={BRASS} stopOpacity={0.2}/>
                  <stop offset="95%" stopColor={BRASS} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f5f1e8" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#78716c' }} />
              <YAxis tickFormatter={v => `₹${v/1000}k`} tick={{ fontSize: 10, fill: '#78716c' }} />
              <Tooltip formatter={(v: unknown) => [`₹${Number(v).toLocaleString()}`, "Revenue"]} />
              <Area type="monotone" dataKey="revenue" stroke={BRASS} strokeWidth={2.5} fill="url(#rev2)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Daily orders */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="font-semibold text-stone-700 text-sm mb-5">Daily Orders — This Week</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={dailyOrders} barSize={28}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f5f1e8" />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#78716c' }} />
              <YAxis tick={{ fontSize: 10, fill: '#78716c' }} />
              <Tooltip formatter={(v: unknown) => [v as number, "Orders"]} />
              <Bar dataKey="orders" fill={GOLD} radius={[4,4,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Bestsellers */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="font-semibold text-stone-700 text-sm mb-5">🏆 Bestselling Products</h3>
          <div className="space-y-3">
            {bestSellers.map((p, i) => (
              <div key={p.name}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold w-4" style={{ color: i < 3 ? GOLD : '#78716c' }}>#{i+1}</span>
                    <span className="text-xs text-stone-700">{p.name}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-semibold text-stone-700">{Number(p.stock || 0)} in stock</span>
                    <p className="text-[10px] text-stone-400">{Number(p.review_count || 0)} reviews</p>
                  </div>
                </div>
                <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, Number(p.stock || 0))}%`, background: i === 0 ? BRASS : GOLD }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Category breakdown */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="font-semibold text-stone-700 text-sm mb-5">Category Revenue Share</h3>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie data={categoryData} dataKey="value" cx="50%" cy="50%" outerRadius={70} innerRadius={30} paddingAngle={2}>
                {categoryData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
              <Tooltip formatter={(v: unknown) => [`${v}%`, "Share"]} />
              <Legend formatter={(value) => <span style={{ fontSize: 11, color: '#78716c' }}>{value}</span>} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Inventory performance */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
        <h3 className="font-semibold text-stone-700 text-sm mb-4">Inventory Performance</h3>
        <div className="overflow-x-auto">
          <table className="w-full">
            <TableHeader cols={['Product', 'Stock', 'Units Sold', 'Turnover Rate', 'Status']} />
            <tbody>
              {products.slice(0, 6).map(p => {
                // Product data does not currently include units sold, so don't treat review_count as sales.
                return (
                  <tr key={p.id} className="border-b border-stone-100">
                    <td className="py-2.5 px-3 pl-5 text-sm text-stone-700">{p.name}</td>
                    <td className="py-2.5 px-3 text-sm">{p.stock}</td>
                    <td className="py-2.5 px-3 text-sm text-stone-400">—</td>
                    <td className="py-2.5 px-3 text-xs text-stone-400">Unavailable</td>
                    <td className="py-2.5 px-3 pr-5"><StatusBadge status={p.stock === 0 ? 'Inactive' : p.stock < 5 ? 'Draft' : 'Active'} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  // ── Page: Reviews ─────────────────────────────────────────────────────────

  const ReviewsPage = () => (
    <div>
      <SectionHeader title="Customer Reviews" />
      <div className="space-y-4">
        {reviews.length === 0 && (
          <div className="bg-white rounded-xl border border-stone-200 p-12 text-center text-sm text-stone-400">No customer reviews yet.</div>
        )}
        {reviews.map(r => (
          <div key={r.id} className="bg-white rounded-xl border border-stone-200 shadow-sm p-5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-bold" style={{ background: BRASS }}>{(r.customer || 'C')[0]}</div>
                <div>
                  <p className="text-sm font-semibold text-stone-700">{r.customer || 'Customer'}</p>
                  <p className="text-[10px] text-stone-400">{r.product || `Product #${r.product_id}`} · {r.date || r.created_at || ''}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex text-amber-400 text-sm">{Array.from({length: Number(r.rating || 0)}).map((_,i) => <span key={i}>★</span>)}</div>
                <StatusBadge status={r.status || 'PENDING'} />
              </div>
            </div>
            <p className="text-sm text-stone-600 mt-3 leading-relaxed italic">"{r.comment || r.body || ''}"</p>
            <div className="flex gap-3 mt-3">
              {String(r.status || '').toUpperCase() !== 'APPROVED' && (
                <button
                  onClick={async () => {
                    try {
                      await adminApi.reviewStatus(Number(r.id), 'APPROVED')
                      setReviews(prev => prev.map(x => x.id === r.id ? { ...x, status: 'APPROVED' } : x))
                      flashNotice('ok', 'Review approved.')
                    } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to approve review') }
                  }}
                  className="text-xs text-green-600 hover:underline font-medium"
                >
                  Approve
                </button>
              )}
              <button
                onClick={async () => {
                  try {
                    await adminApi.deleteReview(Number(r.id))
                    setReviews(prev => prev.filter(x => x.id !== r.id))
                    flashNotice('ok', 'Review removed.')
                  } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to delete review') }
                }}
                className="text-xs text-red-600 hover:underline"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )

  // ── Page: Offers ──────────────────────────────────────────────────────────

  const OffersPage = () => (
    <div>
      <SectionHeader
        title="Offers & Discount Codes"
        action="Create Offer"
        onAction={() => {
          setEditOffer(null)
          setOfferForm({ code: '', title: '', discountType: 'PERCENTAGE', discountValue: '10', minOrder: '0', validity: '31 Dec 2026', active: true })
          setShowOfferForm(true)
        }}
      />
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['Code', 'Discount', 'Type', 'Min. Order', 'Times Used', 'Validity', 'Status', 'Actions']} />
          <tbody>
            {offers.map(o => (
              <tr key={o.id} className="border-b border-stone-100 hover:bg-amber-50/30">
                <td className="py-3 px-3 pl-5 font-mono text-sm font-bold" style={{ color: BRASS }}>{o.code}</td>
                <td className="py-3 px-3 text-sm font-semibold text-stone-700">
                  {String(o.discount_type || o.type || '').toUpperCase().includes('PERCENT')
                    ? `${o.discount_value ?? o.discount ?? 0}%`
                    : `₹${Number(o.discount_value ?? o.discount ?? 0).toLocaleString()}`}
                </td>
                <td className="py-3 px-3 text-xs text-stone-500">{o.discount_type || o.type || 'PERCENTAGE'}</td>
                <td className="py-3 px-3 text-xs text-stone-600">₹{Number(o.min_order ?? o.minOrder ?? 0).toLocaleString()}</td>
                <td className="py-3 px-3 text-sm text-stone-600">{o.used ?? 0}</td>
                <td className="py-3 px-3 text-xs text-stone-500">{o.validity || 'No expiry'}</td>
                <td className="py-3 px-3"><StatusBadge status={o.active === false ? 'Inactive' : (o.status || 'Active')} /></td>
                <td className="py-3 px-3 pr-5">
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setEditOffer(o)
                        setOfferForm({
                          code: o.code || '',
                          title: o.title || '',
                          discountType: o.discount_type || 'PERCENTAGE',
                          discountValue: String(o.discount_value ?? ''),
                          minOrder: String(o.min_order ?? 0),
                          validity: o.validity || '31 Dec 2026',
                          active: o.active !== false,
                        })
                        setShowOfferForm(true)
                      }}
                      className="text-xs font-medium hover:underline"
                      style={{ color: BRASS }}
                    >
                      Edit
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const updated = await adminApi.offerStatus(Number(o.id), o.active === false ? 'ACTIVE' : 'INACTIVE')
                          setOffers(Array.isArray(updated) ? updated : await adminApi.offers())
                        } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update offer') }
                      }}
                      className="text-xs text-stone-500 hover:underline"
                    >
                      {o.active === false ? 'Enable' : 'Disable'}
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await adminApi.deleteOffer(Number(o.id))
                          setOffers(prev => prev.filter(x => x.id !== o.id))
                          flashNotice('ok', 'Offer deleted.')
                        } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to delete offer') }
                      }}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {offers.length === 0 && <tr><td colSpan={8} className="py-12 text-center text-sm text-stone-400">No offers configured yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {showOfferForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setShowOfferForm(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-3">
            <h3 className="font-bold text-stone-800">{editOffer ? 'Edit Offer' : 'Create Offer'}</h3>
            <input placeholder="Coupon Code (e.g. FIRSTBUY)" value={offerForm.code} onChange={e => setOfferForm(f => ({ ...f, code: e.target.value.toUpperCase() }))} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            <input placeholder="Title" value={offerForm.title} onChange={e => setOfferForm(f => ({ ...f, title: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <select value={offerForm.discountType} onChange={e => setOfferForm(f => ({ ...f, discountType: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm">
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FLAT">Flat Amount (₹)</option>
              </select>
              <input type="number" placeholder="Discount value" value={offerForm.discountValue} onChange={e => setOfferForm(f => ({ ...f, discountValue: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="number" placeholder="Min. order (₹)" value={offerForm.minOrder} onChange={e => setOfferForm(f => ({ ...f, minOrder: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm" />
              <input placeholder="Validity" value={offerForm.validity} onChange={e => setOfferForm(f => ({ ...f, validity: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowOfferForm(false)} className="flex-1 py-2 text-sm border border-stone-300 rounded-lg text-stone-700">Cancel</button>
              <button
                onClick={async () => {
                  try {
                    const payload = { ...offerForm, discountValue: Number(offerForm.discountValue || 0), minOrder: Number(offerForm.minOrder || 0) }
                    const rows = editOffer ? await adminApi.updateOffer(Number(editOffer.id), payload) : await adminApi.createOffer(payload)
                    setOffers(Array.isArray(rows) ? rows : await adminApi.offers())
                    setShowOfferForm(false)
                    flashNotice('ok', editOffer ? 'Offer updated.' : 'Offer created.')
                  } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to save offer') }
                }}
                className="flex-1 py-2 text-sm font-semibold text-white rounded-lg"
                style={{ background: BRASS }}
              >
                Save Offer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  // ── Page: Notifications ───────────────────────────────────────────────────

  const NotificationsPage = () => (
    <div>
      <SectionHeader
        title={`Notifications (${unreadCount} unread)`}
        action={unreadCount > 0 ? 'Mark All Read' : undefined}
        onAction={async () => {
          await adminApi.notificationsReadAll().catch(() => {})
          setNotifications(prev => prev.map(n => ({ ...n, read: true, read_flag: true })))
        }}
      />
      <div className="space-y-3">
        {notifications.length === 0 && (
          <div className="bg-white rounded-xl border border-stone-200 p-12 text-center text-sm text-stone-400">No notifications yet.</div>
        )}
        {notifications.map(n => (
          <div
            key={n.id}
            onClick={async () => {
              if (n.read) return
              await adminApi.notificationRead(Number(n.id)).catch(() => {})
              setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true, read_flag: true } : x))
            }}
            className={`flex items-start gap-4 p-4 rounded-xl border transition-colors cursor-pointer ${n.read ? 'bg-white border-stone-200' : 'bg-amber-50/40 border-amber-200/60'}`}
          >
            <span className="text-xl flex-shrink-0">{n.type || '🔔'}</span>
            <div className="flex-1">
              <p className={`text-sm ${n.read ? 'text-stone-600' : 'text-stone-800 font-medium'}`}>{n.msg || n.message}</p>
              <p className="text-[10px] text-stone-400 mt-1">{n.time || n.created_at}</p>
            </div>
            {!n.read && <div className="w-2 h-2 rounded-full bg-amber-500 mt-1 flex-shrink-0" />}
          </div>
        ))}
      </div>
    </div>
  )

  // ── Page: Admin Users ─────────────────────────────────────────────────────

  const AdminUsersPage = () => (
    <div>
      <SectionHeader
        title="Admin Users & Roles"
        action="Add Admin"
        onAction={() => {
          setEditAdminUser(null)
          setAdminUserForm({ name: '', email: '', password: '', role: 'ADMIN' })
          setShowAdminUserForm(true)
        }}
      />
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['Admin', 'Email', 'Role', 'Last Login', 'Status', 'Actions']} />
          <tbody>
            {adminUsers.map(u => (
              <tr key={u.id} className="border-b border-stone-100 hover:bg-amber-50/30">
                <td className="py-3 px-3 pl-5">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold" style={{ background: u.id === 1 ? BRASS : '#78716c' }}>{(u.name || u.email || 'A')[0]}</div>
                    <span className="text-sm font-medium text-stone-700">{u.name}</span>
                    {u.email === adminUser?.email && <span className="text-[9px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-semibold">YOU</span>}
                  </div>
                </td>
                <td className="py-3 px-3 text-xs text-stone-500">{u.email}</td>
                <td className="py-3 px-3">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded" style={{ background: u.role === 'SUPER ADMIN' ? '#fef3c7' : '#f5f5f4', color: u.role === 'SUPER ADMIN' ? BRASS : '#57534e' }}>
                    {u.role}
                  </span>
                </td>
                <td className="py-3 px-3 text-xs text-stone-500">{u.lastLogin}</td>
                <td className="py-3 px-3"><StatusBadge status={u.status} /></td>
                <td className="py-3 px-3 pr-5">
                  {u.email !== adminUser?.email && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setEditAdminUser(u)
                          setAdminUserForm({ name: u.name || '', email: u.email || '', password: '', role: String(u.role || 'ADMIN').replaceAll(' ', '_') })
                          setShowAdminUserForm(true)
                        }}
                        className="text-xs hover:underline"
                        style={{ color: BRASS }}
                      >
                        Edit
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await adminApi.deleteUser(Number(u.id))
                            setAdminUsers(prev => prev.filter(x => x.id !== u.id))
                            flashNotice('ok', 'User removed.')
                          } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to remove user') }
                        }}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showAdminUserForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setShowAdminUserForm(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-3">
            <h3 className="font-bold text-stone-800">{editAdminUser ? 'Edit User' : 'Add Admin User'}</h3>
            <input placeholder="Full Name" value={adminUserForm.name} onChange={e => setAdminUserForm(f => ({ ...f, name: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            <input type="email" placeholder="Email" value={adminUserForm.email} onChange={e => setAdminUserForm(f => ({ ...f, email: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            {!editAdminUser && (
              <input type="password" placeholder="Initial Password" value={adminUserForm.password} onChange={e => setAdminUserForm(f => ({ ...f, password: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm" />
            )}
            <select value={adminUserForm.role} onChange={e => setAdminUserForm(f => ({ ...f, role: e.target.value }))} className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm">
              <option value="SUPER_ADMIN">Super Admin</option>
              <option value="ADMIN">Admin</option>
              <option value="STAFF">Staff</option>
              <option value="CUSTOMER">Customer</option>
            </select>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowAdminUserForm(false)} className="flex-1 py-2 text-sm border border-stone-300 rounded-lg text-stone-700">Cancel</button>
              <button
                onClick={async () => {
                  try {
                    const rows = editAdminUser
                      ? await adminApi.updateUser(Number(editAdminUser.id), adminUserForm)
                      : await adminApi.createUser(adminUserForm)
                    if (Array.isArray(rows)) {
                      setAdminUsers(rows.map((u: any) => ({
                        ...u,
                        id: Number(u.id ?? 0),
                        name: String(u.name ?? u.email ?? ''),
                        email: String(u.email ?? ''),
                        role: String(u.role ?? 'STAFF').replaceAll('_', ' '),
                        lastLogin: String(u.last_login_at ?? '—'),
                        status: String(u.status ?? 'Active'),
                      })))
                    }
                    setShowAdminUserForm(false)
                    flashNotice('ok', editAdminUser ? 'User updated.' : 'User created.')
                  } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to save user') }
                }}
                className="flex-1 py-2 text-sm font-semibold text-white rounded-lg"
                style={{ background: BRASS }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roles legend */}
      <div className="mt-6 bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-stone-700 mb-4">Role Permissions</h3>
        <div className="grid md:grid-cols-3 gap-4">
          {[
            { role: 'Super Admin', perms: ['Full system access','User management','Settings','All modules'] },
            { role: 'Manager', perms: ['Products & Inventory','Orders & Customers','Custom orders','Analytics'] },
            { role: 'Order Manager', perms: ['View & update orders','Customer communication','Shipping management'] },
          ].map(r => (
            <div key={r.role} className="bg-stone-50 rounded-lg p-4">
              <p className="text-xs font-bold text-stone-700 mb-2">{r.role}</p>
              <ul className="space-y-1">
                {r.perms.map(p => <li key={p} className="text-[11px] text-stone-500 flex items-center gap-1"><span className="text-green-500">✓</span> {p}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  // ── Page: Settings ────────────────────────────────────────────────────────

  const SettingsPage = () => (
    <div>
      <SectionHeader title="Settings" />
      <div className="grid md:grid-cols-2 gap-5">
        {[
          {
            title: 'Store Information',
            fields: [
              { label: 'Store Name', key: 'storeName' },
              { label: 'GST Number', key: 'gstNumber' },
              { label: 'Contact Email', key: 'contactEmail' },
              { label: 'Contact Phone', key: 'contactPhone' },
            ],
          },
          {
            title: 'Shipping Settings',
            fields: [
              { label: 'Free Shipping Threshold (₹)', key: 'freeShippingThreshold' },
              { label: 'Standard Shipping Rate (₹)', key: 'standardShippingRate' },
              { label: 'Express Shipping Rate (₹)', key: 'expressShippingRate' },
              { label: 'Estimated Delivery Days', key: 'estimatedDeliveryDays' },
            ],
          },
        ].map(section => (
          <div key={section.title} className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-stone-700 mb-4">{section.title}</h3>
            <div className="space-y-3">
              {section.fields.map(f => (
                <div key={f.key}>
                  <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-400 mb-1">{f.label}</label>
                  <input
                    type="text"
                    value={settingsMap[f.key] ?? ''}
                    onChange={e => setSettingsMap(prev => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              ))}
            </div>
            <button
              onClick={async () => {
                try {
                  const payload: Record<string, string> = {}
                  section.fields.forEach(f => { payload[f.key] = settingsMap[f.key] ?? '' })
                  await adminApi.updateSettings(payload)
                  flashNotice('ok', `${section.title} saved to MongoDB.`)
                } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to save settings') }
              }}
              className="mt-4 px-4 py-2 text-xs font-semibold text-white rounded-lg"
              style={{ background: BRASS }}
            >
              Save Changes
            </button>
          </div>
        ))}
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-stone-700 mb-4">Security Settings</h3>
          <div className="space-y-3">
            {[
              { label: 'Current Password', key: 'currentPassword' },
              { label: 'New Password', key: 'newPassword' },
              { label: 'Confirm New Password', key: 'confirmPassword' },
            ].map(f => (
              <div key={f.key}>
                <label className="block text-[10px] font-semibold uppercase tracking-widest text-stone-400 mb-1">{f.label}</label>
                <input
                  type="password"
                  placeholder="••••••••"
                  value={pwForm[f.key as keyof typeof pwForm]}
                  onChange={e => setPwForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>
            ))}
          </div>
          <button
            onClick={async () => {
              if (!pwForm.newPassword || pwForm.newPassword.length < 6) {
                flashNotice('err', 'New password must be at least 6 characters.')
                return
              }
              if (pwForm.newPassword !== pwForm.confirmPassword) {
                flashNotice('err', 'New password and confirmation do not match.')
                return
              }
              try {
                await adminApi.updatePassword({ currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword })
                setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
                flashNotice('ok', 'Admin password updated in MongoDB.')
              } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update password') }
            }}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white rounded-lg"
            style={{ background: BRASS }}
          >
            Update Password
          </button>
        </div>
        <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-stone-700 mb-4">Notifications</h3>
          {[['New order received','Email & SMS'],['Low stock alert','Email'],['Custom order request','Email & SMS'],['Payment failures','Email & SMS'],['New review posted','Email']].map(([event, channel]) => (
            <div key={event} className="flex items-center justify-between py-2.5 border-b border-stone-100 last:border-0">
              <div>
                <p className="text-xs font-medium text-stone-700">{event}</p>
                <p className="text-[10px] text-stone-400">{channel}</p>
              </div>
              <div className="w-10 h-5 rounded-full relative cursor-pointer" style={{ background: BRASS }}>
                <div className="absolute right-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  // ── Page: Inventory ───────────────────────────────────────────────────────

  const InventoryPage = () => (
    <div>
      <SectionHeader title="Inventory Management" />
      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard icon="📦" label="Total SKUs" value={String(products.length)} color="brass" />
        <StatCard icon="⚠️" label="Low Stock" value={String(products.filter(p => p.stock > 0 && p.stock <= 10).length)} sub="Below or equal to 10 units" color="amber" />
        <StatCard icon="🚫" label="Out of Stock" value={String(products.filter(p => p.stock === 0).length)} color="red" />
      </div>
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <table className="w-full">
          <TableHeader cols={['SKU', 'Product', 'Category', 'Current Stock', 'Stock Status', 'Last Updated', 'Actions']} />
          <tbody>
            {products.map(p => {
              const stockStatus = p.stock === 0 ? 'Out of Stock' : p.stock <= 5 ? 'Critical' : p.stock <= 10 ? 'Low' : 'Healthy'
              const stockColor = p.stock === 0 ? 'text-red-600' : p.stock <= 5 ? 'text-orange-600' : p.stock <= 10 ? 'text-amber-600' : 'text-green-600'
              return (
                <tr key={p.id} className="border-b border-stone-100 hover:bg-amber-50/30">
                  <td className="py-2.5 px-3 pl-5 font-mono text-[10px] text-stone-400">{p.sku}</td>
                  <td className="py-2.5 px-3 text-sm text-stone-700">{p.name}</td>
                  <td className="py-2.5 px-3 text-xs text-stone-500">{p.category}</td>
                  <td className="py-2.5 px-3">
                    <span className={`text-sm font-bold ${stockColor}`}>{p.stock}</span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`text-[10px] font-semibold ${stockColor}`}>{stockStatus}</span>
                  </td>
                  <td className="py-2.5 px-3 text-[10px] text-stone-400">—</td>
                  <td className="py-2.5 px-3 pr-5">
                    <button
                      onClick={() => { setStockEditProduct(p); setStockEditValue(String(p.stock)) }}
                      className="text-xs font-medium hover:underline"
                      style={{ color: BRASS }}
                    >
                      Update
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {stockEditProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setStockEditProduct(null)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <h3 className="font-bold text-stone-800">Update Stock</h3>
            <p className="text-xs text-stone-500">{stockEditProduct.name}</p>
            <input
              type="number"
              min="0"
              value={stockEditValue}
              onChange={e => setStockEditValue(e.target.value)}
              className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
            />
            <div className="flex gap-3">
              <button onClick={() => setStockEditProduct(null)} className="flex-1 py-2 text-sm border border-stone-300 rounded-lg text-stone-700">Cancel</button>
              <button
                onClick={async () => {
                  const qty = Math.max(0, Number(stockEditValue || 0))
                  try {
                    await adminApi.updateInventory(stockEditProduct.id, { stock: qty })
                    setProducts(prev => prev.map(x => x.id === stockEditProduct.id ? { ...x, stock: qty } : x))
                    setStockEditProduct(null)
                    flashNotice('ok', `Stock updated for ${stockEditProduct.name}.`)
                  } catch (e) { flashNotice('err', e instanceof Error ? e.message : 'Failed to update stock') }
                }}
                className="flex-1 py-2 text-sm font-semibold text-white rounded-lg"
                style={{ background: BRASS }}
              >
                Save Stock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  // ── Page: Activity Log ────────────────────────────────────────────────────

  const ActivityLogPage = () => (
    <div>
      <SectionHeader title="Activity Log" />
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-5 space-y-0">
        {activityLog.map((a, idx) => (
          <div key={`${a.id}-${idx}`} className="flex items-start gap-4 py-3.5 border-b border-stone-100 last:border-0">
            <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs flex-shrink-0" style={{ background: a.type === 'delete' ? '#dc2626' : a.type === 'add' ? '#16a34a' : BRASS }}>
              {a.type === 'login' ? '→' : a.type === 'delete' ? '✕' : a.type === 'add' ? '+' : '✎'}
            </div>
            <div className="flex-1">
              <p className="text-sm text-stone-700"><span className="font-semibold">{a.user}</span> — {a.action}</p>
              <p className="text-[10px] text-stone-400 mt-0.5">{a.time}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )

  // ── Simple placeholder for remaining pages ─────────────────────────────────


  const QuotationsPage = () => {
    const [quotationSearch, setQuotationSearch] = useState('')
    const [quotationStatus, setQuotationStatus] = useState('')
    const [showQuotationForm, setShowQuotationForm] = useState(false)
    const [editQuotation, setEditQuotation] = useState<any | null>(null)
    const [quotationForm, setQuotationForm] = useState({
      customOrderId: '', userId: '', amount: '', notes: '', status: 'Draft',
    })
    const [quotationData, setQuotationData] = useState<any[]>([])

    useEffect(() => {
      let active = true
      adminApi.quotations().then((rows: any[]) => {
        if (active) setQuotationData(Array.isArray(rows) ? rows : [])
      }).catch(() => {})
      return () => { active = false }
    }, [])

    const filteredQuotations = quotationData.filter((q: any) => {
      const term = quotationSearch.toLowerCase()
      const matchesSearch = !term ||
        String(q.id || '').includes(term) ||
        String(q.custom_order_id || '').includes(term) ||
        String(q.user_id || '').includes(term) ||
        String(q.notes || '').toLowerCase().includes(term)
      const matchesStatus = !quotationStatus || String(q.status || '') === quotationStatus
      return matchesSearch && matchesStatus
    })

    const openCreateQuotation = () => {
      setEditQuotation(null)
      setQuotationForm({ customOrderId: '', userId: '', amount: '', notes: '', status: 'Draft' })
      setShowQuotationForm(true)
    }

    const openEditQuotation = (q: any) => {
      setEditQuotation(q)
      setQuotationForm({
        customOrderId: q.custom_order_id == null ? '' : String(q.custom_order_id),
        userId: q.user_id == null ? '' : String(q.user_id),
        amount: q.amount == null ? '' : String(q.amount),
        notes: q.notes || '',
        status: q.status || 'Draft',
      })
      setShowQuotationForm(true)
    }

    const saveQuotation = async () => {
      try {
        const payload = {
          customOrderId: quotationForm.customOrderId ? Number(quotationForm.customOrderId) : null,
          userId: quotationForm.userId ? Number(quotationForm.userId) : null,
          amount: quotationForm.amount ? Number(quotationForm.amount) : null,
          notes: quotationForm.notes,
          status: quotationForm.status,
        }
        const saved = editQuotation
          ? await adminApi.updateQuotation(editQuotation.id, payload)
          : await adminApi.createQuotation(payload)
        const rows = Array.isArray(saved) ? saved : null
        if (rows) setQuotationData(rows)
        else setQuotationData(await adminApi.quotations())
        setShowQuotationForm(false)
        setEditQuotation(null)
      } catch (error) {
        setLoginError(error instanceof Error ? error.message : 'Could not save quotation.')
      }
    }

    const changeQuotationStatus = async (id: number, status: string) => {
      try {
        const updated = await adminApi.quotationStatus(id, status)
        if (updated && typeof updated === 'object' && 'id' in updated) {
          setQuotationData(prev => prev.map(q => q.id === id ? { ...q, ...updated } : q))
        } else {
          setQuotationData(await adminApi.quotations())
        }
      } catch (error) {
        setLoginError(error instanceof Error ? error.message : 'Could not update quotation status.')
      }
    }

    return (
      <div>
        <SectionHeader title="Quotations" action="New Quotation" onAction={openCreateQuotation} />
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-4 mb-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              value={quotationSearch}
              onChange={e => setQuotationSearch(e.target.value)}
              placeholder="Search quotations..."
              className="flex-1 px-3 py-2 text-xs border border-stone-200 rounded-lg outline-none focus:border-stone-400"
            />
            <select
              value={quotationStatus}
              onChange={e => setQuotationStatus(e.target.value)}
              className="px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white outline-none"
            >
              <option value="">All statuses</option>
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Renegotiation Requested">Renegotiation Requested</option>
              <option value="Accepted">Accepted</option>
              <option value="Rejected">Rejected</option>
              <option value="Expired">Expired</option>
            </select>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          {filteredQuotations.length === 0 ? (
            <div className="p-16 text-center">
              <div className="text-3xl mb-3">◈</div>
              <p className="text-sm font-semibold text-stone-700">No quotations found</p>
              <p className="text-xs text-stone-400 mt-1">Create a quotation or wait for quotation data from the API.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <TableHeader cols={['ID', 'Custom Order', 'Customer', 'Amount', 'Status', 'Created', 'Actions']} />
                <tbody>
                  {filteredQuotations.map((q: any) => (
                    <tr key={q.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                      <td className="py-3 px-3 first:pl-5 text-xs font-semibold text-stone-700">#{q.id}</td>
                      <td className="py-3 px-3 text-xs text-stone-600">{q.custom_order_id ?? '—'}</td>
                      <td className="py-3 px-3 text-xs text-stone-600">{q.user_id ?? '—'}</td>
                      <td className="py-3 px-3 text-xs font-semibold text-stone-800">
                        {q.amount == null ? '—' : '₹' + Number(q.amount).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3"><StatusBadge status={q.status || 'Draft'} /></td>
                      <td className="py-3 px-3 text-xs text-stone-500">
                        {q.created_at ? new Date(q.created_at).toLocaleDateString('en-IN') : '—'}
                      </td>
                      <td className="py-3 px-3 last:pr-5">
                        <div className="flex items-center gap-2">
                          <button onClick={() => openEditQuotation(q)} className="text-[11px] font-semibold text-stone-600 hover:text-stone-900">Edit</button>
                          <select
                            value={q.status || 'Draft'}
                            onChange={e => changeQuotationStatus(Number(q.id), e.target.value)}
                            className="text-[10px] border border-stone-200 rounded px-1.5 py-1 bg-white"
                            aria-label={'Change status for quotation ' + q.id}
                          >
                            <option value="Draft">Draft</option>
                            <option value="Sent">Sent</option>
                            <option value="Accepted">Accepted</option>
                            <option value="Rejected">Rejected</option>
                            <option value="Expired">Expired</option>
                          </select>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {showQuotationForm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-stone-900/50" onClick={() => setShowQuotationForm(false)} />
            <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-lg p-6">
              <div className="flex items-center justify-between mb-5">
                <h3 className="font-bold text-stone-800">{editQuotation ? 'Edit Quotation' : 'New Quotation'}</h3>
                <button onClick={() => setShowQuotationForm(false)} className="text-stone-400 hover:text-stone-700 text-lg">×</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="text-xs font-medium text-stone-600">
                  Custom Order ID
                  <input value={quotationForm.customOrderId} onChange={e => setQuotationForm(v => ({ ...v, customOrderId: e.target.value }))} className="mt-1 w-full px-3 py-2 text-xs border border-stone-200 rounded-lg" />
                </label>
                <label className="text-xs font-medium text-stone-600">
                  User ID
                  <input value={quotationForm.userId} onChange={e => setQuotationForm(v => ({ ...v, userId: e.target.value }))} className="mt-1 w-full px-3 py-2 text-xs border border-stone-200 rounded-lg" />
                </label>
                <label className="text-xs font-medium text-stone-600">
                  Amount
                  <input type="number" min="0" step="0.01" value={quotationForm.amount} onChange={e => setQuotationForm(v => ({ ...v, amount: e.target.value }))} className="mt-1 w-full px-3 py-2 text-xs border border-stone-200 rounded-lg" />
                </label>
                <label className="text-xs font-medium text-stone-600">
                  Status
                  <select value={quotationForm.status} onChange={e => setQuotationForm(v => ({ ...v, status: e.target.value }))} className="mt-1 w-full px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white">
                    <option value="Draft">Draft</option>
                    <option value="Sent">Sent</option>
                    <option value="Accepted">Accepted</option>
                    <option value="Rejected">Rejected</option>
                    <option value="Expired">Expired</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-stone-600 sm:col-span-2">
                  Notes
                  <textarea value={quotationForm.notes} onChange={e => setQuotationForm(v => ({ ...v, notes: e.target.value }))} rows={4} className="mt-1 w-full px-3 py-2 text-xs border border-stone-200 rounded-lg resize-none" />
                </label>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button onClick={() => setShowQuotationForm(false)} className="px-4 py-2 text-xs font-semibold text-stone-600 border border-stone-200 rounded-lg">Cancel</button>
                <button onClick={saveQuotation} className="px-4 py-2 text-xs font-semibold text-white rounded-lg" style={{ background: BRASS }}>
                  {editQuotation ? 'Save Changes' : 'Create Quotation'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  const PlaceholderPage = ({ title }: { title: string }) => (
    <div>
      <SectionHeader title={title} />
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-16 text-center">
        <p className="text-stone-400 text-sm">This section is under development.</p>
      </div>
    </div>
  )

  const AiClassifierPage = () => (
    <div className="space-y-6">
      <SectionHeader title="AI Product Classifier (ML v2)" />
      <p className="text-xs text-stone-500 -mt-4">Predict HSN Code, Major Category, and Product Type via Spring Boot → FastAPI</p>
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={mlQuery}
            onChange={e => setMlQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && void runMlClassify(mlQuery, 'page')}
            placeholder="Enter item name (e.g. Kerala Temple Brass Nilavilakku 18 inch)…"
            className="flex-1 border border-stone-200 rounded-lg px-4 py-2.5 text-sm outline-none focus:border-amber-600"
          />
          <button
            type="button"
            disabled={!mlQuery.trim() || mlLoading}
            onClick={() => void runMlClassify(mlQuery, 'page')}
            className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg disabled:opacity-50"
            style={{ background: BRASS }}
          >
            {mlLoading ? 'Classifying…' : 'Classify Item'}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {mlSampleQueries.map(sample => (
            <button
              key={sample}
              type="button"
              onClick={() => { setMlQuery(sample); void runMlClassify(sample, 'page') }}
              className="text-xs px-3 py-1 rounded-full bg-stone-100 hover:bg-amber-50 text-stone-700 border border-stone-200"
            >
              {sample}
            </button>
          ))}
        </div>
        {mlError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{mlError}</div>
        )}
        {mlResult && (
          <div className="space-y-5 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-4">
              <div>
                <p className="text-xs text-stone-500">Item: <strong className="text-stone-800">{mlResult.itemName}</strong></p>
                <p className="text-[11px] text-stone-400">Model: {mlResult.modelVersion}</p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${mlResult.reviewRequired ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}>
                {mlResult.reviewRequired ? '⚠ Manual Review Recommended (< 80%)' : '✓ High-Confidence Prediction'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { title: 'HSN Code', value: mlResult.hsnCode, conf: mlResult.hsnConfidence, top: (mlResult.topHsnPredictions || []).map((p: any) => ({ label: p.hsnCode, confidence: p.confidence })) },
                { title: 'Major Category', value: mlResult.majorCategory, conf: mlResult.categoryConfidence, top: mlResult.topCategoryPredictions || [] },
                { title: 'Product Type', value: mlResult.productType, conf: mlResult.productTypeConfidence, top: mlResult.topProductTypePredictions || [] },
              ].map(card => (
                <div key={card.title} className="p-4 rounded-xl border border-stone-200 bg-stone-50/50 space-y-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-stone-500">{card.title}</p>
                    <p className="text-lg font-bold text-stone-900 mt-1">{card.value}</p>
                    <p className="text-xs text-amber-800 font-medium">{(Number(card.conf || 0) * 100).toFixed(2)}% confidence</p>
                  </div>
                  <div className="space-y-1.5 border-t border-stone-200 pt-2">
                    {card.top.map((cand: any, i: number) => (
                      <div key={i} className="flex items-center justify-between text-xs">
                        <span className="text-stone-700 truncate pr-2">{i + 1}. {cand.label}</span>
                        <span className="font-mono text-stone-500">{(Number(cand.confidence || 0) * 100).toFixed(1)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )

  const renderAdminPage = () => {
    switch (page) {
      // These page render functions are declared inside Admin and have no hooks.
      // Calling them directly keeps their element tree stable while controlled inputs update.
      // QuotationsPage owns hooks, so it must remain a separate React component.
      case 'dashboard':     return DashboardPage()
      case 'products':      return ProductsPage()
      case 'categories':    return CategoriesPage()
      case 'inventory':     return InventoryPage()
      case 'ai-classifier': return AiClassifierPage()
      case 'cms-editor':    return <CmsEditor initialSlug={initialCmsSlug} />
      case 'orders':        return OrdersPage()
      case 'customers':     return CustomersPage()
      case 'custom-orders': return CustomOrdersPage()
      case 'quotations':    return <QuotationsPage />
      case 'reviews':       return ReviewsPage()
      case 'offers':        return OffersPage()
      case 'notifications': return NotificationsPage()
      case 'analytics':     return AnalyticsPage()
      case 'admin-users':   return AdminUsersPage()
      case 'settings':      return SettingsPage()
      case 'activity-log':  return ActivityLogPage()
      default:              return DashboardPage()
    }
  }

  // ── Full Dashboard Layout ─────────────────────────────────────────────────

  return (
    <div className="relative flex h-screen w-full min-w-0 bg-stone-50 font-body overflow-hidden">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close admin navigation"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed md:relative inset-y-0 left-0 z-50 flex-shrink-0 flex flex-col transition-all duration-200 overflow-y-auto overflow-x-hidden ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'} w-64 ${sidebarOpen ? 'md:w-56' : 'md:w-14'}`}
        style={{ background: '#1C1308' }}>
        {/* Sidebar header */}
        <div className={`flex items-center ${sidebarOpen ? 'justify-between px-4' : 'justify-center'} py-4 border-b border-white/10 flex-shrink-0`}>
          {sidebarOpen && (
            <div>
              <div className="text-white font-bold text-sm leading-none">MRT Metal Mart</div>
              <div className="text-[9px] tracking-widest uppercase mt-0.5" style={{ color: GOLD }}>Admin Portal</div>
            </div>
          )}
          <button onClick={() => setSidebarOpen(o => !o)} className="text-stone-400 hover:text-white p-1.5 rounded-lg hover:bg-white/5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={sidebarOpen ? "M15 19l-7-7 7-7" : "M9 5l7 7-7 7"}/></svg>
          </button>
        </div>

        {/* Brass accent strip */}
        <div className="h-0.5 flex-shrink-0" style={{ background: `linear-gradient(90deg, ${BRASS}, ${GOLD}, ${BRASS})` }} />

        {/* Nav items */}
        <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">
          {navItem('dashboard', 'Dashboard', '◈')}

          {sidebarOpen && <div className="text-[8px] text-stone-600 uppercase tracking-widest px-4 pt-3 pb-1">Catalog</div>}
          {navItem('products', 'Products', '⊞')}
          {navItem('categories', 'Categories', '⊟')}
          {navItem('inventory', 'Inventory', '◫')}
          {navItem('ai-classifier', 'AI Classifier', '✦')}
          {navItem('cms-editor', 'Pages & UI/UX', '✎')}

          {sidebarOpen && <div className="text-[8px] text-stone-600 uppercase tracking-widest px-4 pt-3 pb-1">Commerce</div>}
          {navItem('orders', 'Orders', '◷')}
          {navItem('customers', 'Customers', '◎')}
          {navItem('custom-orders', 'Custom & Bulk', '◈', requests.filter(r => r.status === 'New').length)}
          {navItem('quotations', 'Quotations', '◈')}

          {sidebarOpen && <div className="text-[8px] text-stone-600 uppercase tracking-widest px-4 pt-3 pb-1">Engagement</div>}
          {navItem('reviews', 'Reviews', '★')}
          {navItem('offers', 'Offers & Discounts', '%')}
          {navItem('notifications', 'Notifications', '◉', unreadCount)}
          {navItem('analytics', 'Analytics', '◌')}

          {sidebarOpen && <div className="text-[8px] text-stone-600 uppercase tracking-widest px-4 pt-3 pb-1">Admin</div>}
          {navItem('admin-users', 'Admin Users', '◍')}
          {navItem('settings', 'Settings', '⊙')}
          {navItem('activity-log', 'Activity Log', '◈')}
        </nav>

        {/* Sidebar footer */}
        <div className="border-t border-white/10 p-3 flex-shrink-0">
          <button
            onClick={() => { void authApi.logout(); setLoggedIn(false) }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-stone-400 hover:text-red-400 hover:bg-red-900/20 transition-all"
          >
            <span className="text-base flex-shrink-0 w-5 text-center">→</span>
            {sidebarOpen && <span className="text-[13px]">Logout</span>}
          </button>
          {sidebarOpen && (
            <div className="mt-2 flex items-center gap-2 px-2">
              <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold" style={{ background: BRASS }}>
                {(adminUser?.name || adminUser?.email || 'A')[0].toUpperCase()}
              </div>
              <div>
                <p className="text-[11px] text-stone-300 font-medium leading-none">{adminUser?.name || 'MRT Admin'}</p>
                <p className="text-[9px] text-stone-500 mt-0.5">{(adminUser?.role || 'SUPER_ADMIN').replaceAll('_', ' ')}</p>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main content */}
      {/* Main content */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="bg-white border-b border-stone-200 px-3 sm:px-6 py-3.5 flex items-center justify-between gap-2 flex-shrink-0 shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" onClick={() => setSidebarOpen(true)} className="md:hidden p-2 rounded-lg text-stone-500 hover:bg-stone-100" aria-label="Open admin navigation">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
            </button>
            <div className="text-xs text-stone-400 truncate">
              {NAV.find(n => n.id === page)?.label || 'Dashboard'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
            {dbHealth && (
              <span
                className={`hidden md:inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full border ${
                  dbHealth.mongodb === 'CONNECTED'
                    ? 'bg-green-50 border-green-200 text-green-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${dbHealth.mongodb === 'CONNECTED' ? 'bg-green-500' : 'bg-red-500'}`} />
                MongoDB: {dbHealth.database || dbHealth.mongodb}
              </span>
            )}
            <div className="hidden sm:flex items-center gap-2 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2">
              <svg className="w-3.5 h-3.5 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
              <input placeholder="Quick search…" className="bg-transparent text-xs outline-none w-32 text-stone-600" />
            </div>
            <button onClick={() => setPage('notifications')} className="relative p-2 text-stone-500 hover:text-stone-700">
              <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/></svg>
              {unreadCount > 0 && <span className="absolute top-1 right-1 w-3.5 h-3.5 bg-red-500 text-white text-[8px] font-bold rounded-full flex items-center justify-center">{unreadCount}</span>}
            </button>
            <button onClick={onBack} className="text-[11px] sm:text-xs font-medium px-2 sm:px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 whitespace-nowrap">
              ← Back to Store
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6">
          {adminNotice && (
            <div className={`mb-4 px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between ${adminNotice.type === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
              <span>{adminNotice.text}</span>
              <button onClick={() => setAdminNotice(null)} className="ml-3 opacity-60 hover:opacity-100">✕</button>
            </div>
          )}
          {renderAdminPage()}
        </main>
      </div>
    </div>
  )
}