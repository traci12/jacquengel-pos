import { useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from '../lib/data'
import { PESOS_PER_POINT, cleanRewardCode, createSale, formatRewardCode, getRewardCard, rewardCodeProblem } from '../lib/ops'
import { useMedia, WIDE } from '../lib/useMedia'
import { byMenuOrder, peso, r2, shortId, fmtDateTime, tracksStock } from '../lib/format'
import BarcodeScanner from '../components/BarcodeScanner'
import { Button, CategoryBar, CategoryHeading, Empty, Field, Icon, Input, Modal, ProductImage, SearchBox, cx, useToast } from '../components/ui'

const CART_KEY = 'cart:v1'

/** [[category, items], …] in menu order. */
function groupByCategory(items) {
  const m = new Map()
  for (const p of items) {
    const c = p.category || 'Others'
    m.set(c, [...(m.get(c) || []), p])
  }
  return [...m.entries()].sort((a, b) => byMenuOrder(a[0], b[0]))
}

export default function Sell({ products }) {
  const session = useSession()
  const toast = useToast()
  const list = products.data || []
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [cart, setCart] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(CART_KEY)) || {}
    } catch {
      return {}
    }
  })
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const wide = useMedia(WIDE)
  const [saleNo, setSaleNo] = useState(0)
  const [receipt, setReceipt] = useState(null)

  useEffect(() => sessionStorage.setItem(CART_KEY, JSON.stringify(cart)), [cart])

  const byId = useMemo(() => new Map(list.map((p) => [p.id, p])), [list])
  const categories = useMemo(() => ['All', ...[...new Set(list.map((p) => p.category || 'Others'))].sort(byMenuOrder)], [list])
  const activeCategory = categories.includes(category) ? category : 'All'

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return list.filter(
      (p) =>
        (activeCategory === 'All' || (p.category || 'Others') === activeCategory) &&
        (!q || p.name.toLowerCase().includes(q) || (p.barcode && p.barcode.includes(q))),
    )
  }, [list, search, activeCategory])

  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ product: byId.get(id), qty }))
    .filter((l) => l.product && l.qty > 0)
  const total = r2(lines.reduce((s, l) => s + l.product.price * l.qty, 0))
  const count = lines.reduce((s, l) => s + l.qty, 0)

  const add = (p, n = 1) => {
    const current = cart[p.id] || 0
    const next = current + n
    if (tracksStock(p) && next > (p.stock || 0)) {
      toast(`Only ${p.stock || 0} ${p.name} left in stock.`, 'error')
      return
    }
    setCart((c) => {
      const copy = { ...c }
      if (next <= 0) delete copy[p.id]
      else copy[p.id] = next
      return copy
    })
  }

  const remove = (p) => {
    if (!cart[p.id]) return
    setCart((c) => {
      const copy = { ...c }
      delete copy[p.id]
      return copy
    })
    navigator.vibrate?.(40)
    toast(`Removed ${p.name} from cart`)
  }

  const onCheckout = (opts) => {
    const { sale, done } = createSale({ cart: lines, session, ...opts })
    done.catch((e) => {
      console.error(e)
      toast(`Sale ${shortId(sale.id)} failed to save: ${e.code || e.message}`, 'error')
    })
    setCart({})
    setCheckoutOpen(false)
    setSaleNo((n) => n + 1)
    setReceipt(sale)
  }

  if (products.loading && !products.data) return <p className="p-6 text-center text-brand-900/50">Loading products…</p>

  return (
    <div className="lg:flex lg:items-start">
      <div className="min-w-0 flex-1">
      <div className="sticky top-[57px] z-20 lg:top-0 space-y-2.5 bg-brand-50/95 px-4 pb-2.5 pt-3 backdrop-blur">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search menu…"
        />
        {categories.length > 2 && (
          <CategoryBar
            categories={categories.slice(1)}
            items={list}
            active={activeCategory}
            onChange={setCategory}
            allLabel="All menu"
          />
        )}
      </div>

      {list.length === 0 ? (
        <Empty title="No menu items yet">
          {session.isOwner ? 'Go to Menu Items to load the JacqueNgel menu.' : 'Ask the owner to add the menu.'}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon="search" title="No match" />
      ) : (
        <>
          {count > 0 && (
            <p className="px-4 pb-1 text-xs text-brand-900/50">Tap to add · press and hold to remove from cart</p>
          )}
          {(activeCategory === 'All' ? groupByCategory(shown) : [[activeCategory, shown]]).map(([cat, items]) => (
            <section key={cat} className="px-4 pb-3 pt-2">
              <CategoryHeading name={cat} count={items.length} className="mb-2.5" />
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {items.map((p) => (
                  <ProductTile key={p.id} p={p} inCart={cart[p.id] || 0} onAdd={() => add(p)} onRemove={() => remove(p)} />
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      </div>

      {wide && (
        <Checkout
          key={saleNo}
          inline
          open
          lines={lines}
          total={total}
          onAdd={add}
          onClear={() => setCart({})}
          onConfirm={onCheckout}
        />
      )}

      {!wide && count > 0 && (
        <div className="fixed inset-x-0 bottom-[72px] z-30 px-4">
          <div className="mx-auto max-w-3xl">
            <button
              onClick={() => setCheckoutOpen(true)}
              className="flex w-full items-center gap-3 rounded-2xl bg-brand-700 px-4 py-3.5 text-[#0f1512] ring-4 ring-brand-50 active:opacity-90"
            >
              <span className="rounded-full bg-surface/15 px-2.5 py-0.5 text-sm font-semibold">{count}</span>
              <span className="flex-1 text-left font-semibold">View cart & checkout</span>
              <span className="text-lg font-semibold">{peso(total)}</span>
            </button>
          </div>
        </div>
      )}

      <Checkout
        open={!wide && checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        lines={lines}
        total={total}
        onAdd={add}
        onClear={() => {
          setCart({})
          setCheckoutOpen(false)
        }}
        onConfirm={onCheckout}
      />
      <Receipt sale={receipt} onClose={() => setReceipt(null)} />
    </div>
  )
}

const HOLD_MS = 500

/** Tap = add one. Press and hold = remove the item from the cart. */
function ProductTile({ p, inCart, onAdd, onRemove }) {
  const timer = useRef(null)
  const held = useRef(false)
  const start = useRef(null)
  const tracked = tracksStock(p)
  const out = tracked && (p.stock || 0) <= 0
  const low = tracked && !out && p.stock <= (p.lowStock || 0)

  const cancel = () => {
    clearTimeout(timer.current)
    timer.current = null
  }
  const onPointerDown = (e) => {
    held.current = false
    start.current = { x: e.clientX, y: e.clientY }
    if (!inCart) return
    timer.current = setTimeout(() => {
      held.current = true
      timer.current = null
      onRemove()
    }, HOLD_MS)
  }
  const onPointerMove = (e) => {
    if (!timer.current || !start.current) return
    if (Math.abs(e.clientX - start.current.x) > 10 || Math.abs(e.clientY - start.current.y) > 10) cancel()
  }
  const onClick = () => {
    if (held.current) {
      held.current = false
      return
    }
    onAdd()
  }

  return (
    <button
      disabled={out && !inCart}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      style={{ WebkitTouchCallout: 'none' }}
      className={cx(
        'relative flex min-h-[96px] select-none flex-col rounded-2xl bg-surface p-3 text-left ring-1 transition active:scale-[.97]',
        inCart ? 'ring-2 ring-brand-600' : 'ring-brand-100',
        out && 'opacity-50',
      )}
    >
      {inCart > 0 && (
        <span className="absolute -right-1.5 -top-1.5 flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-700 px-1.5 text-sm font-semibold text-[#0f1512] ring-2 ring-brand-50">
          {inCart}
        </span>
      )}
      <ProductImage
        product={p}
        iconSize={44}
        className="pointer-events-none -mx-3 -mt-3 mb-2.5 aspect-square w-[calc(100%+1.5rem)] max-w-none rounded-t-2xl lg:aspect-[4/3]"
      />
      <span className="line-clamp-2 text-[15px] font-medium leading-snug text-brand-900">{p.name}</span>
      <span className="mt-auto pt-3">
        <span className="block text-xl font-semibold tracking-tight tabular-nums text-brand-900">{peso(p.price)}</span>
        <span
          className={cx(
            'mt-0.5 flex items-center gap-1.5 text-xs',
            out ? 'text-red-600' : low ? 'text-amber-700' : 'text-brand-900/50',
          )}
        >
          <span
            className={cx(
              'h-1.5 w-1.5 rounded-full',
              !tracked ? 'bg-brand-400' : out ? 'bg-red-400' : low ? 'bg-amber-400' : 'bg-emerald-400',
            )}
          />
          {!tracked ? 'Made to order' : out ? 'Out of stock' : `${p.stock} in stock`}
        </span>
      </span>
    </button>
  )
}

function Checkout({ open, inline, onClose, lines, total: gross, onAdd, onClear, onConfirm }) {
  const [cash, setCash] = useState('')
  const [code, setCode] = useState('')
  const [card, setCard] = useState(null)
  const [checking, setChecking] = useState(false)
  const [cardError, setCardError] = useState('')
  const [use, setUse] = useState('')

  useEffect(() => {
    if (open) {
      setCash('')
      setCode('')
      setCard(null)
      setCardError('')
      setUse('')
    }
  }, [open])

  const [scanning, setScanning] = useState(false)

  const checkCard = async (typed = code) => {
    const c = cleanRewardCode(typed)
    if (!c) return setCardError('Enter the code on the reward card.')
    const problem = rewardCodeProblem(c)
    if (problem) {
      setCard(null)
      return setCardError(problem)
    }
    setChecking(true)
    setCardError('')
    try {
      const found = await getRewardCard(c)
      setCard(null)
      setUse('')
      if (!found) setCardError(`${formatRewardCode(c)} is not a valid card. Only cards from Cards can be used.`)
      else if (found.active === false) setCardError(`Card ${formatRewardCode(c)} is inactive and can't be used.`)
      else setCard(found)
    } catch (e) {
      setCardError(`Could not check the card: ${e.code || e.message}`)
    } finally {
      setChecking(false)
    }
  }

  const maxUse = card ? Math.max(0, Math.min(Math.floor(card.points || 0), Math.floor(gross))) : 0
  const redeem = card ? Math.max(0, Math.min(Math.floor(Number(use) || 0), maxUse)) : 0
  const total = r2(gross - redeem)
  const willEarn = card ? Math.floor(((card.carry || 0) + total) / PESOS_PER_POINT) : 0
  // A typed code that hasn't been checked yet is checked when the sale is completed.
  const cardPending = cleanRewardCode(code) !== '' && (!card || card.code !== cleanRewardCode(code))
  const cardBlocked = cardPending && !!cardError

  const cashNum = cash === '' ? total : Number(cash)
  const change = r2(cashNum - total)
  const canConfirm = lines.length > 0 && cashNum >= total

  const quick = [...new Set([total, 20, 50, 100, 200, 500, 1000].filter((v) => v >= total))].slice(0, 5)

  const itemCount = lines.reduce((s, l) => s + l.qty, 0)
  const label = (t) => <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-900/45">{t}</p>

  const footer = (
    <div className="space-y-3 pb-2">
      <div className="space-y-1.5 rounded-2xl bg-brand-50 p-3.5 ring-1 ring-brand-200">
        <div className="flex justify-between text-sm text-brand-900/65">
          <span>Subtotal · {itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
          <span className="tabular-nums">{peso(gross)}</span>
        </div>
        {redeem > 0 && (
          <div className="flex justify-between text-sm text-emerald-700">
            <span>Reward points ({redeem})</span>
            <span className="tabular-nums">−{peso(redeem)}</span>
          </div>
        )}
        <div className="flex items-end justify-between border-t border-dashed border-brand-300 pt-2">
          <span className="font-semibold text-brand-900">Total</span>
          <span className="text-3xl font-bold tabular-nums tracking-tight text-brand-900">{peso(total)}</span>
        </div>
        {lines.length > 0 &&
          (cashNum >= total ? (
            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-3 py-2">
              <span className="text-sm font-semibold text-emerald-800">Change (sukli)</span>
              <span className="text-xl font-bold tabular-nums text-emerald-700">{peso(change)}</span>
            </div>
          ) : (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
              Cash is short by {peso(total - cashNum)}
            </p>
          ))}
      </div>
      <Button
        size="lg"
        variant="success"
        className="w-full justify-between rounded-2xl py-4 text-base"
        disabled={!canConfirm || checking || cardPending}
        onClick={() =>
          onConfirm({
            payment: 'cash',
            cashReceived: cashNum,
            reward: card ? { card, redeem } : null,
          })
        }
      >
        <span className="flex items-center gap-2">
          <Icon name="check" /> Complete sale
        </span>
        <span className="tabular-nums">{peso(total)}</span>
      </Button>
    </div>
  )

  const body = (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          {label(`Order · ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`)}
          <button onClick={onClear} className="flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50">
            <Icon name="trash" size={14} /> Clear
          </button>
        </div>
        {lines.map(({ product, qty }) => (
          <div key={product.id} className="flex items-center gap-3 rounded-2xl bg-brand-50 p-2.5 ring-1 ring-brand-200/70">
            <ProductImage product={product} iconSize={22} className="h-14 w-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold leading-tight text-brand-900">{product.name}</p>
              <p className="mt-0.5 text-xs text-brand-900/55">{peso(product.price)} each</p>
              <div className="mt-1.5 inline-flex items-center rounded-full bg-brand-100 ring-1 ring-brand-200">
                <button
                  onClick={() => onAdd(product, -1)}
                  className={cx('rounded-full p-1.5', qty === 1 ? 'text-red-600' : 'text-brand-900')}
                  aria-label={qty === 1 ? `Remove ${product.name}` : 'One less'}
                >
                  <Icon name={qty === 1 ? 'trash' : 'minus'} size={15} />
                </button>
                <span className="min-w-7 text-center text-sm font-bold tabular-nums">{qty}</span>
                <button onClick={() => onAdd(product, 1)} className="rounded-full p-1.5 text-brand-700" aria-label="One more">
                  <Icon name="plus" size={15} />
                </button>
              </div>
            </div>
            <span className="self-start pt-0.5 font-bold tabular-nums text-brand-900">{peso(product.price * qty)}</span>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        {label('Reward card')}
            <Field label="Card code">
              <div className="flex gap-2">
                <Input
                  placeholder="XXXX-XXXX-XXXX"
                  autoCapitalize="characters"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value)
                    setCardError('')
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && checkCard()}
                />
                <Button variant="secondary" onClick={() => setScanning(true)} disabled={checking} aria-label="Scan card barcode">
                  <Icon name="camera" />
                </Button>
                <Button variant="secondary" onClick={() => checkCard()} disabled={checking || !code.trim()}>
                  {checking ? 'Checking…' : 'Check'}
                </Button>
              </div>
            </Field>
            <BarcodeScanner
              open={scanning}
              onClose={() => setScanning(false)}
              onCode={(value) => {
                setScanning(false)
                setCode(formatRewardCode(cleanRewardCode(value)))
                checkCard(value)
              }}
            />
            {cardError && <p className="text-sm font-medium text-red-700">{cardError}</p>}
            {cardBlocked && (
              <p className="text-xs text-brand-900/60">Clear the code to finish the sale without a card.</p>
            )}
            {cardPending && !cardError && !checking && (
              <p className="text-sm text-brand-900/60">Tap Check to load this card before completing the sale.</p>
            )}
            {card && !cardPending && (
              <div className="space-y-2 rounded-xl bg-brand-50 p-3 text-sm text-brand-900 ring-1 ring-brand-200">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Card {formatRewardCode(card.code)}</span>
                  <span>
                    <b className="text-lg">{card.points || 0}</b> {card.points === 1 ? 'point' : 'points'}
                  </span>
                </div>
                <p className="text-brand-900/70">
                  {peso(card.carry || 0)} saved toward the next point.{' '}
                  This sale earns <b>{willEarn}</b> {willEarn === 1 ? 'point' : 'points'}.
                </p>
                <Field label="Points to use (1 point = ₱1 off)">
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max={maxUse}
                      placeholder={maxUse > 0 ? `0 – ${maxUse}` : 'No points yet'}
                      value={use}
                      disabled={maxUse === 0}
                      onChange={(e) => setUse(e.target.value)}
                    />
                    <Button variant="secondary" disabled={maxUse === 0} onClick={() => setUse(String(maxUse))}>
                      Use all
                    </Button>
                  </div>
                </Field>
                {maxUse === 0 && (
                  <p className="text-xs text-brand-900/60">This card has no points to use yet. Every ₱100 paid earns 1 point.</p>
                )}
                {Number(use) > maxUse && <p className="text-xs text-red-700">Only {maxUse} points can be used here.</p>}
              </div>
            )}
      </section>

      <section className="space-y-2">
        {label('Cash received')}
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-semibold text-brand-900/40">₱</span>
          <Input
            type="number"
            inputMode="decimal"
            className="field pl-9 text-lg font-semibold tabular-nums"
            placeholder={total.toFixed(2)}
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            aria-label="Cash received"
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {quick.map((v, i) => {
            const on = cash !== '' && Number(cash) === v
            return (
              <button
                key={v}
                onClick={() => setCash(String(v))}
                className={cx(
                  'rounded-xl py-2.5 text-sm font-semibold tabular-nums ring-1 transition-colors',
                  on ? 'bg-tint-100 text-brand-700 ring-brand-700' : 'bg-surface text-brand-900 ring-brand-200 hover:bg-brand-100',
                )}
              >
                {i === 0 && v === total ? 'Exact' : peso(v).replace('.00', '')}
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )

  if (inline) {
    return (
      <aside className="sticky top-[57px] m-3 flex h-[calc(100dvh-57px)] w-[380px] shrink-0 flex-col overflow-hidden rounded-[28px] bg-surface shadow-lg ring-1 ring-brand-200/70 lg:top-3 lg:h-[calc(100dvh-24px)] xl:w-[420px]">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <h2 className="text-lg font-semibold tracking-tight">Current sale</h2>
          {lines.length > 0 && (
            <span className="rounded-full bg-tint-100 px-2.5 py-0.5 text-xs font-bold text-brand-700">
              {lines.reduce((s, l) => s + l.qty, 0)}
            </span>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-2">
          {lines.length ? (
            body
          ) : (
            <div className="flex h-full flex-col items-center justify-center text-center text-brand-900/50">
              <div className="mb-3 rounded-2xl bg-tint-100 p-4 text-brand-600">
                <Icon name="cart" size={26} />
              </div>
              <p className="font-medium text-brand-900">No items yet</p>
              <p className="text-sm">Tap menu items to add them here.</p>
            </div>
          )}
        </div>
        <div className="border-t border-brand-200/70 px-5 pt-3">{footer}</div>
      </aside>
    )
  }

  return (
    <Modal open={open} onClose={onClose} title="Checkout" footer={footer}>
      {body}
    </Modal>
  )
}

function Receipt({ sale, onClose }) {
  if (!sale) return null
  return (
    <Modal
      open
      onClose={onClose}
      title="Sale complete"
      footer={
        <div className="pb-2">
          <Button size="lg" className="w-full" onClick={onClose}>
            New sale
          </Button>
        </div>
      }
    >
      <div className="text-center">
        <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <Icon name="check" size={30} />
        </div>
        <p className="text-sm text-brand-900/60">Give change</p>
        <p className="text-4xl font-semibold text-emerald-700">{peso(sale.change)}</p>
      </div>
      <div className="mt-5 rounded-2xl bg-brand-50 p-4 font-mono text-sm tabular-nums">
        <div className="mb-2 flex justify-between text-xs text-brand-900/60">
          <span>#{shortId(sale.id)}</span>
          <span>{fmtDateTime(sale.createdAt)}</span>
        </div>
        {sale.items.map((i) => (
          <div key={i.productId} className="flex justify-between gap-2">
            <span className="truncate">
              {i.qty}× {i.name}
            </span>
            <span>{peso(i.subtotal)}</span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-dashed border-brand-300 pt-2 font-semibold">
          <span>TOTAL</span>
          <span>{peso(sale.total)}</span>
        </div>
        <div className="flex justify-between">
          <span>Cash</span>
          <span>{peso(sale.cashReceived)}</span>
        </div>
        <div className="flex justify-between">
          <span>Change</span>
          <span>{peso(sale.change)}</span>
        </div>
        {sale.rewardCode && (
          <div className="mt-2 border-t border-dashed border-brand-300 pt-2">
            <div className="flex justify-between">
              <span>Card {formatRewardCode(sale.rewardCode)}</span>
              <span>{sale.rewardPointsAfter} pts</span>
            </div>
            {sale.rewardRedeemed > 0 && (
              <div className="flex justify-between">
                <span>Points used</span>
                <span>−{sale.rewardRedeemed}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Points earned</span>
              <span>+{sale.rewardEarned}</span>
            </div>
            <div className="flex justify-between">
              <span>Toward next point</span>
              <span>{peso(sale.rewardCarryAfter)}</span>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
