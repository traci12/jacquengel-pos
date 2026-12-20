import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'

const cx = (...c) => c.filter(Boolean).join(' ')

export function Button({ variant = 'primary', size = 'md', className, ...props }) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors active:opacity-80 disabled:opacity-40 disabled:pointer-events-none'
  const sizes = { sm: 'px-3 py-1.5 text-sm', md: 'px-4 py-2.5', lg: 'px-5 py-3.5 text-base' }
  const variants = {
    primary: 'bg-brand-700 text-on-accent hover:bg-accent-hover',
    secondary: 'bg-tint-100 text-brand-800 hover:bg-tint-200',
    outline: 'bg-surface text-brand-900 ring-1 ring-inset ring-brand-200 hover:bg-brand-50',
    danger: 'bg-danger text-white hover:bg-danger-hover',
    ghost: 'text-brand-700 hover:bg-brand-100',
    success: 'bg-brand-700 text-on-accent hover:bg-accent-hover',
  }
  return <button className={cx(base, sizes[size], variants[variant], className)} {...props} />
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="mb-1.5 block text-sm font-medium text-brand-900/70">{label}</span>}
      {children}
      {hint && <span className="mt-1 block text-xs text-brand-900/50">{hint}</span>}
    </label>
  )
}

export function Input(props) {
  return <input {...props} className={cx('field', props.className)} />
}

export function Select({ children, ...props }) {
  return (
    <select {...props} className={cx('field appearance-none', props.className)}>
      {children}
    </select>
  )
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Bottom sheet on phones, centered dialog on larger screens. Takes focus while
    open, keeps Tab inside, and hands focus back to what opened it. */
export function Modal({ open, onClose, title, children, footer, wide }) {
  const panel = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement
    const el = panel.current
    // Keep a field that asked for autofocus; otherwise focus the dialog itself, so
    // screen readers announce it and Enter can't trigger a button by accident.
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true })
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current?.()
        return
      }
      if (e.key !== 'Tab' || !el) return
      const items = [...el.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null)
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
    }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(
          'animate-sheet flex max-h-[92dvh] w-full flex-col rounded-t-[1.75rem] bg-surface outline-none sm:rounded-3xl',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-brand-200 sm:hidden" />
        <div className="flex items-center justify-between gap-3 pb-1 pl-5 pr-3 pt-2">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-brand-900">
            {title}
          </h2>
          <button
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-brand-900/70 hover:bg-brand-100"
            aria-label="Close"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100">
              <Icon name="x" size={18} />
            </span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {children}
        </div>
        {footer && <div className="pb-safe border-t border-brand-200/70 px-5 pt-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Empty({ icon = 'box', title, children }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center text-brand-900/60">
      <div className="mb-3 rounded-2xl bg-tint-100 p-4 text-brand-600">
        <Icon name={icon} size={26} />
      </div>
      <p className="font-semibold text-brand-900">{title}</p>
      {children && <div className="mt-1 text-sm">{children}</div>}
    </div>
  )
}

export function Badge({ tone = 'neutral', children }) {
  const tones = {
    neutral: 'bg-brand-100 text-brand-900/70',
    low: 'bg-amber-50 text-amber-700',
    out: 'bg-red-50 text-red-700',
    ok: 'bg-emerald-50 text-emerald-700',
    info: 'bg-tint-100 text-brand-700',
  }
  return (
    <span className={cx('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', tones[tone])}>{children}</span>
  )
}

export function SearchBox({ value, onChange, placeholder = 'Search…', autoFocus }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-400">
        <Icon name="search" size={18} />
      </span>
      <input
        className="field pl-10"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        type="search"
      />
    </div>
  )
}

const ICONS = {
  cart: 'M3 3h2l.4 2M7 13h10l4-8H5.4M7 13 5.4 5M7 13l-2.3 2.3c-.6.6-.2 1.7.7 1.7H17m0 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-8 2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  box: 'M20 7 12 3 4 7m16 0-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4',
  users: 'M17 20h5v-2a3 3 0 0 0-5.4-1.9M17 20H7m10 0v-2c0-.7-.1-1.3-.4-1.9M7 20H2v-2a3 3 0 0 1 5.4-1.9M7 20v-2c0-.7.1-1.3.4-1.9m0 0a5 5 0 0 1 9.2 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  chart: 'M9 19v-6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2Zm0 0V9a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v10m-6 0a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2m0 0V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z',
  cog: 'M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.6 1c1.5-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1 2.6c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1 2.6c.9 1.5-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.6 1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.6-1c-1.5.9-3.3-.8-2.4-2.4a1.7 1.7 0 0 0-1-2.6c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1-2.6c-.9-1.5.8-3.3 2.4-2.4 1 .6 2.3.1 2.6-1ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01M6 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm7 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm7 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  plus: 'M12 4v16m8-8H4',
  minus: 'M20 12H4',
  x: 'M6 18 18 6M6 6l12 12',
  search: 'm21 21-6-6m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  trash: 'm19 7-.9 12.1A2 2 0 0 1 16.1 21H7.9a2 2 0 0 1-2-1.9L5 7m5 4v6m4-6v6m1-10V4a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v3M4 7h16',
  edit: 'M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5m-1.4-9.6a2 2 0 1 1 2.8 2.8L11.8 15H9v-2.8l8.6-8.6Z',
  check: 'm5 13 4 4L19 7',
  alert: 'M12 9v2m0 4h.01M5.1 19h13.8c1.5 0 2.5-1.7 1.7-3L13.7 4c-.8-1.3-2.6-1.3-3.4 0L3.4 16c-.8 1.3.2 3 1.7 3Z',
  logout: 'M17 16l4-4m0 0-4-4m4 4H7m6 4v1a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v1',
  cash: 'M17 9V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2m2 4h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2Zm7-5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  wallet: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3Z',
  receipt: 'M9 14l2 2 4-4m5 9V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v16l4-2 4 2 4-2 4 2Z',
  restock: 'M4 4v5h.6m15.4 2A8 8 0 0 0 4.6 9m0 0H9m11 11v-5h-.6m0 0a8 8 0 0 1-15.4-2m15.4 2H15',
  wifiOff: 'M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.7M12 20h.01M1.4 9a15 15 0 0 1 4.3-2.6m6.3-.4a15 15 0 0 1 10.6 3',
  chevron: 'm9 5 7 7-7 7',
  image:
    'M4 16l4.6-4.6a2 2 0 0 1 2.8 0L16 16m-2-2 1.6-1.6a2 2 0 0 1 2.8 0L20 14M14 8h.01M6 20h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2Z',
  camera:
    'M3 9a2 2 0 0 1 2-2h.93a2 2 0 0 0 1.66-.89l.82-1.22A2 2 0 0 1 10.07 4h3.86a2 2 0 0 1 1.66.89l.82 1.22a2 2 0 0 0 1.66.89H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9Zm12 4a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
}

export function Icon({ name, size = 20, className }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICONS[name] || ICONS.box} />
    </svg>
  )
}

/* ─── Toasts ─────────────────────────────────────────────────────────────── */

const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const idRef = useRef(0)
  const push = useCallback((message, tone = 'ok') => {
    const id = ++idRef.current
    setToasts((t) => [...t, { id, message, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 2800)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4"
        role="status"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : undefined}
            className={cx(
              'animate-sheet pointer-events-auto max-w-sm rounded-xl px-4 py-2.5 text-sm font-medium',
              t.tone === 'error' ? 'bg-danger text-white' : 'bg-toast text-white ring-1 ring-white/10',
            )}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

/** Use when the user must confirm something destructive. */
export function useConfirm() {
  const [state, setState] = useState(null)
  const confirm = (opts) => new Promise((resolve) => setState({ ...opts, resolve }))
  const close = (v) => {
    state?.resolve(v)
    setState(null)
  }
  const dialog = (
    <Modal
      open={!!state}
      onClose={() => close(false)}
      title={state?.title || 'Are you sure?'}
      footer={
        <div className="flex gap-2 pb-2">
          <Button variant="outline" className="flex-1" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button variant={state?.danger ? 'danger' : 'primary'} className="flex-1" onClick={() => close(true)}>
            {state?.confirmText || 'Confirm'}
          </Button>
        </div>
      }
    >
      <p className="text-brand-900/80">{state?.message}</p>
    </Modal>
  )
  return [confirm, dialog]
}

/* ─── Product photo with placeholder ─────────────────────────────────────── */

const SWATCHES = [
  ['#2a2520', '#c9a58a'],
  ['#1f2a23', '#8fc4a0'],
  ['#2c2718', '#d6b46a'],
  ['#1f252c', '#94aec4'],
  ['#2c2122', '#d09a9a'],
  ['#26222d', '#b3a3cc'],
]
const swatchFor = (key = '') => {
  let h = 0
  for (const ch of key.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return SWATCHES[h % SWATCHES.length]
}
const kindFor = (p) => {
  const cat = (p.category || '').toLowerCase()
  const name = (p.name || '').toLowerCase()
  if (/\bbottled\b/.test(cat) || /\b(water|\d+(\.\d+)?\s?(ml|l))\b/.test(name)) return 'bottle'
  const drink = /\b(latte|coffee|milk|tea|soda|frappe|shake|juice|cocoa|americano|espresso|drinks?)\b/
  if (drink.test(cat) || drink.test(name)) return 'cup'
  return 'food'
}
const PLACEHOLDER_ICONS = {
  cup: 'M5 8h12v5a6 6 0 0 1-6 6h0a6 6 0 0 1-6-6V8Zm12 1h1.5a2.5 2.5 0 0 1 0 5H17M8 2.5c-.6.8-.6 1.7 0 2.5m3-2.5c-.6.8-.6 1.7 0 2.5m3-2.5c-.6.8-.6 1.7 0 2.5M4 21h14',
  bottle: 'M10 2h4v3l1.4 2.1A4 4 0 0 1 16 9.3V20a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9.3a4 4 0 0 1 .6-2.2L10 5V2Zm-2 10h8m-8 5h8',
  bag: 'M6 3h12l-1 3 1 3v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9l1-3-1-3Zm1 6h10M10 13.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  food: 'M3 13h18M4.5 13a7.5 7.5 0 0 0 15 0M12 5.5V4m-4.5 3.5L6.5 6m11 1.5 1-1.5M8 17.5h8',
}

/** Product photo, or a coloured placeholder with an icon when there is none. */
export function ProductImage({ product, className, iconSize = 36 }) {
  if (product.image) {
    return <img src={product.image} alt="" draggable={false} className={cx('object-cover', className)} />
  }
  const [bg, fg] = swatchFor(product.category || 'Others')
  return (
    <div className={cx('flex items-center justify-center', className)} style={{ background: bg, color: fg }} aria-hidden="true">
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={PLACEHOLDER_ICONS[kindFor(product)]} />
      </svg>
    </div>
  )
}

export { cx }

/* ─── Category picker (Sell and Menu Items) ──────────────────────────────── */

/**
 * Scrollable row of category cards: a photo from the category, its name and
 * how many items it has. `categories` excludes "All", which is always first.
 */
export function CategoryBar({ categories, items, active, onChange, allLabel = 'All' }) {
  const info = new Map()
  for (const p of items) {
    const c = p.category || 'Others'
    const cur = info.get(c) || { count: 0, sample: null }
    cur.count += 1
    if (!cur.sample || (!cur.sample.image && p.image)) cur.sample = p
    info.set(c, cur)
  }
  const tile = (key, label, count, thumb) => {
    const on = active === key
    return (
      <button
        key={key}
        onClick={() => onChange(key)}
        aria-pressed={on}
        className={cx(
          'group flex w-[84px] shrink-0 flex-col items-center gap-1.5 rounded-2xl px-1.5 pb-2 pt-2.5 text-center transition-colors',
          on ? 'bg-tint-100 ring-2 ring-brand-700' : 'bg-surface ring-1 ring-brand-200 hover:bg-brand-100',
        )}
      >
        <span
          className={cx(
            'flex h-12 w-12 items-center justify-center overflow-hidden rounded-full ring-2',
            on ? 'ring-brand-700' : 'ring-brand-200',
          )}
        >
          {thumb}
        </span>
        <span className={cx('line-clamp-2 text-[12px] font-semibold leading-tight', on ? 'text-brand-700' : 'text-brand-900')}>
          {label}
        </span>
        <span className={cx('text-[11px] leading-none', on ? 'text-brand-700/80' : 'text-brand-900/60')}>
          {count} {count === 1 ? 'item' : 'items'}
        </span>
      </button>
    )
  }
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
      {tile(
        'All',
        allLabel,
        items.length,
        <span className="flex h-full w-full items-center justify-center bg-brand-100 text-brand-700">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
          </svg>
        </span>,
      )}
      {categories.map((c) => {
        const i = info.get(c) || { count: 0, sample: null }
        return tile(
          c,
          c,
          i.count,
          i.sample ? <ProductImage product={i.sample} iconSize={22} className="h-full w-full" /> : null,
        )
      })}
    </div>
  )
}

/** Heading for a category section in a list or grid. */
export function CategoryHeading({ name, count, className }) {
  return (
    <div className={cx('flex items-center gap-3', className)}>
      <span className="h-5 w-1 rounded-full bg-brand-700" />
      <h3 className="text-base font-semibold tracking-tight text-brand-900">{name}</h3>
      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-900/60">{count}</span>
      <span className="h-px flex-1 bg-brand-200" />
    </div>
  )
}
