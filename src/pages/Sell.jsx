import { useEffect, useMemo, useRef, useState } from 'react'
import { collection, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase'
import { useLive, useSession } from '../lib/data'
import {
  PESOS_PER_POINT,
  cleanRewardCode,
  createSale,
  deleteOpenOrder,
  formatRewardCode,
  getRewardCard,
  renameOpenOrder,
  rewardCodeProblem,
  saveOpenOrder,
} from '../lib/ops'
import { useMedia, WIDE } from '../lib/useMedia'
import { byMenuOrder, peso, r2, shortId, fmtDateTime, tracksStock } from '../lib/format'
import BarcodeScanner from '../components/BarcodeScanner'
import { Button, CategoryBar, CategoryHeading, Empty, Field, Icon, Input, Modal, ProductImage, SearchBox, cx, useConfirm, useToast } from '../components/ui'

const CART_KEY = 'cart:v1'
const ORDER_KEY = 'openOrder:v1'

const sameItems = (a = {}, b = {}) => {
  const ka = Object.keys(a).filter((k) => a[k] > 0)
  const kb = Object.keys(b).filter((k) => b[k] > 0)
  return ka.length === kb.length && ka.every((k) => a[k] === b[k])
}
const timeLabel = () =>
  new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' })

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
  // The open order being edited right now ({ id, name }), or null for a new sale.
  const [current, setCurrent] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(ORDER_KEY)) || null
    } catch {
      return null
    }
  })
  const [ordersOpen, setOrdersOpen] = useState(false)
  const [naming, setNaming] = useState(null) // { initial, onDone }
  const [confirm, confirmDialog] = useConfirm()
  const ordersLive = useLive(query(collection(db, 'openOrders'), orderBy('createdAt')), [])
  const orders = ordersLive.data || []

  useEffect(() => sessionStorage.setItem(CART_KEY, JSON.stringify(cart)), [cart])
  useEffect(() => sessionStorage.setItem(ORDER_KEY, JSON.stringify(current)), [current])

  // The order open here was finished or cancelled on another device.
  const currentDoc = current ? orders.find((o) => o.id === current.id) : null
  useEffect(() => {
    if (current && ordersLive.data && !currentDoc) {
      setCurrent(null)
      setCart({})
      toast(`${current.name} was completed or cancelled on another device.`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordersLive.data])
  const dirty = current ? !sameItems(cart, currentDoc?.items) : false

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
    const { sale, done } = createSale({ cart: lines, session, openOrderId: current?.id, ...opts })
    done.catch((e) => {
      console.error(e)
      toast(`Sale ${shortId(sale.id)} failed to save: ${e.code || e.message}`, 'error')
    })
    setCart({})
    setCurrent(null)
    setCheckoutOpen(false)
    setSaleNo((n) => n + 1)
    setReceipt(sale)
  }

  const failed = (what) => (e) => {
    console.error(e)
    toast(`${what} failed to save: ${e.code || e.message}`, 'error')
  }

  /** Saves the cart as an open order (new or the one being edited), then starts a fresh sale. */
  const saveOrder = () => {
    if (!lines.length) return
    const finish = (name, id) => {
      const res = saveOpenOrder({ id, name, cart: lines, session })
      res.done.catch(failed(name))
      setCart({})
      setCurrent(null)
      setCheckoutOpen(false)
      setSaleNo((n) => n + 1)
      toast(id ? `Saved changes to ${name}` : `Saved ${name}. It's waiting in Open orders.`)
    }
    if (current) finish(current.name, current.id)
    else setNaming({ initial: '', onDone: (name) => finish(name || `Order ${timeLabel()}`) })
  }

  /** Puts whatever is in the cart away safely before switching to another order. */
  const parkCart = () => {
    if (current) {
      if (dirty && lines.length) saveOpenOrder({ id: current.id, name: current.name, cart: lines, session }).done.catch(failed(current.name))
      return current.name
    }
    if (!lines.length) return null
    const name = `Order ${timeLabel()}`
    saveOpenOrder({ name, cart: lines, session }).done.catch(failed(name))
    return name
  }

  const openOrder = (o) => {
    if (current?.id === o.id) return setOrdersOpen(false)
    const parked = parkCart()
    const items = {}
    for (const [id, qty] of Object.entries(o.items || {})) if (byId.has(id) && qty > 0) items[id] = qty
    setCart(items)
    setCurrent({ id: o.id, name: o.name })
    setOrdersOpen(false)
    setSaleNo((n) => n + 1)
    const missing = Object.keys(o.items || {}).length - Object.keys(items).length
    toast(
      (parked && !current ? `Saved the cart as ${parked}. ` : '') +
        `Opened ${o.name}` +
        (missing > 0 ? ` (${missing} item${missing === 1 ? ' is' : 's are'} no longer on the menu)` : ''),
    )
  }

  const newSale = () => {
    const parked = parkCart()
    setCart({})
    setCurrent(null)
    setOrdersOpen(false)
    setSaleNo((n) => n + 1)
    if (parked) toast(`${parked} is saved in Open orders.`)
  }

  const cancelOrder = async (o) => {
    const ok = await confirm({
      title: `Cancel ${o.name}?`,
      message: `This removes the unpaid order (${o.itemCount || 0} items, ${peso(o.total)}). Nothing is charged and no stock is used.`,
      confirmText: 'Cancel order',
      danger: true,
    })
    if (!ok) return
    deleteOpenOrder(o.id).catch(failed(o.name))
    if (current?.id === o.id) {
      setCart({})
      setCurrent(null)
      setSaleNo((n) => n + 1)
    }
    toast(`Cancelled ${o.name}`)
  }

  const rename = () =>
    current &&
    setNaming({
      initial: current.name,
      onDone: (name) => {
        if (!name || name === current.name) return
        renameOpenOrder({ id: current.id, name, session }).catch(failed(name))
        setCurrent({ ...current, name })
      },
    })

  const orderProps = {
    orderName: current?.name,
    dirty,
    onSaveOrder: saveOrder,
    onRename: rename,
    onNewSale: newSale,
  }

  if (products.loading && !products.data) return <p className="p-6 text-center text-brand-900/50">Loading products…</p>

  return (
    <div className="lg:flex lg:items-start">
      <div className="min-w-0 flex-1">
      <div className="sticky top-[57px] z-20 lg:top-0 space-y-2.5 bg-brand-50/95 px-4 pb-2.5 pt-3 backdrop-blur">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SearchBox value={search} onChange={setSearch} placeholder="Search menu…" />
          </div>
          <button
            onClick={() => setOrdersOpen(true)}
            className={cx(
              'flex shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold ring-1 transition-colors',
              orders.length ? 'bg-tint-100 text-brand-800 ring-brand-700/40' : 'bg-surface text-brand-900/70 ring-brand-200',
            )}
          >
            <Icon name="receipt" size={18} />
            <span className="hidden sm:inline">Open orders</span>
            <span
              className={cx(
                'rounded-full px-2 py-0.5 text-xs font-bold tabular-nums',
                orders.length ? 'bg-brand-700 text-on-accent' : 'bg-brand-100 text-brand-900/60',
              )}
            >
              {orders.length}
            </span>
          </button>
        </div>
        {current && (
          <div className="flex items-center gap-2 rounded-xl bg-tint-100 px-3 py-2 text-sm text-brand-800 ring-1 ring-brand-700/30">
            <Icon name="edit" size={16} />
            <span className="min-w-0 flex-1 truncate">
              Editing <b>{current.name}</b>
              {dirty ? ' · unsaved changes' : ''}
            </span>
            <button onClick={newSale} className="-my-1.5 flex h-10 shrink-0 items-center rounded-lg px-3 text-sm font-semibold hover:bg-tint-200">
              New sale
            </button>
          </div>
        )}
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
          {...orderProps}
        />
      )}

      {!wide && count > 0 && (
        <div className="fixed inset-x-0 bottom-[72px] z-30 px-4">
          <div className="mx-auto max-w-3xl">
            <button
              onClick={() => setCheckoutOpen(true)}
              className="flex w-full items-center gap-3 rounded-2xl bg-brand-700 px-4 py-3.5 text-on-accent ring-4 ring-brand-50 active:opacity-90"
            >
              <span className="rounded-full bg-surface/15 px-2.5 py-0.5 text-sm font-semibold">{count}</span>
              <span className="min-w-0 flex-1 truncate text-left font-semibold">
                {current ? `${current.name} · checkout` : 'View cart & checkout'}
              </span>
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
        {...orderProps}
      />
      <Receipt sale={receipt} onClose={() => setReceipt(null)} />
      <OpenOrders
        open={ordersOpen}
        onClose={() => setOrdersOpen(false)}
        orders={orders}
        byId={byId}
        currentId={current?.id}
        onOpen={openOrder}
        onCancel={cancelOrder}
        onNewSale={newSale}
        loading={ordersLive.loading && !ordersLive.data}
        error={ordersLive.error}
      />
      <OrderName state={naming} onClose={() => setNaming(null)} />
      {confirmDialog}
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
        <span className="absolute -right-1.5 -top-1.5 flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-700 px-1.5 text-sm font-semibold text-on-accent ring-2 ring-brand-50">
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

function Checkout({ open, inline, onClose, lines, total: gross, onAdd, onClear, onConfirm, orderName, dirty, onSaveOrder, onRename }) {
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
  const label = (t) => <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-900/60">{t}</p>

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
        variant="outline"
        className="w-full rounded-2xl"
        disabled={!lines.length || (orderName && !dirty)}
        onClick={onSaveOrder}
      >
        <Icon name="receipt" size={18} />
        {orderName ? (dirty ? `Save changes to ${orderName}` : `${orderName} is saved`) : 'Save order · pay later'}
      </Button>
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
          <button onClick={onClear} className="-mr-2 flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-red-600 hover:bg-red-50">
            <Icon name="trash" size={16} /> Clear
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
                  className={cx('flex h-10 w-10 items-center justify-center rounded-full', qty === 1 ? 'text-red-600' : 'text-brand-900')}
                  aria-label={qty === 1 ? `Remove ${product.name}` : 'One less'}
                >
                  <Icon name={qty === 1 ? 'trash' : 'minus'} size={17} />
                </button>
                <span className="min-w-7 text-center text-sm font-bold tabular-nums">{qty}</span>
                <button onClick={() => onAdd(product, 1)} className="flex h-10 w-10 items-center justify-center rounded-full text-brand-700" aria-label="One more">
                  <Icon name="plus" size={17} />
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
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-semibold text-brand-900/55">₱</span>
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
          {orderName ? (
            <button onClick={onRename} className="flex min-w-0 items-center gap-1.5 text-left" title="Rename order">
              <h2 className="truncate text-lg font-semibold tracking-tight">{orderName}</h2>
              <Icon name="edit" size={15} className="shrink-0 text-brand-900/60" />
            </button>
          ) : (
            <h2 className="text-lg font-semibold tracking-tight">Current sale</h2>
          )}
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
    <Modal open={open} onClose={onClose} title={orderName ? `Checkout · ${orderName}` : 'Checkout'} footer={footer}>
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

const ago = (v) => {
  const t = v?.toDate ? v.toDate() : v instanceof Date ? v : null
  if (!t) return 'just now'
  const m = Math.max(0, Math.round((Date.now() - t.getTime()) / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h} hr ${m % 60 ? `${m % 60} min ` : ''}ago` : `${Math.floor(h / 24)} day${h >= 48 ? 's' : ''} ago`
}

/** Every order saved without paying yet: open one to edit or finish it, or cancel it. */
function OpenOrders({ open, onClose, orders, byId, currentId, onOpen, onCancel, onNewSale, loading, error }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [open])
  const total = r2(orders.reduce((s, o) => s + (o.total || 0), 0))
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Open orders · ${orders.length}`}
      footer={
        <div className="pb-2">
          <Button variant="outline" size="lg" className="w-full" onClick={onNewSale}>
            <Icon name="plus" /> Start a new sale
          </Button>
        </div>
      }
    >
      {error ? (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">Could not load open orders: {error.code || error.message}</p>
      ) : loading ? (
        <p className="py-6 text-center text-brand-900/50">Loading…</p>
      ) : orders.length === 0 ? (
        <div className="py-6 text-center text-brand-900/60">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-tint-100 text-brand-600">
            <Icon name="receipt" size={24} />
          </div>
          <p className="font-medium text-brand-900">No unpaid orders</p>
          <p className="mt-1 text-sm">Add items, then tap “Save order · pay later” to keep a customer's order here while you take the next one.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-sm text-brand-900/60">
            {orders.length} unpaid {orders.length === 1 ? 'order' : 'orders'} · {peso(total)} to collect
          </p>
          {orders.map((o) => {
            const entries = Object.entries(o.items || {})
            const summary = entries
              .slice(0, 3)
              .map(([id, q]) => `${q}× ${byId.get(id)?.name || 'Removed item'}`)
              .join(', ')
            const on = o.id === currentId
            return (
              <div key={o.id} className={cx('rounded-2xl p-3.5 ring-1', on ? 'bg-tint-100 ring-brand-700' : 'bg-brand-50 ring-brand-200')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-brand-900">
                      {o.name}
                      {on && <span className="ml-2 rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-bold text-on-accent">Open here</span>}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-sm text-brand-900/65">
                      {summary}
                      {entries.length > 3 ? ` +${entries.length - 3} more` : ''}
                    </p>
                    <p className="mt-1 text-xs text-brand-900/60">
                      {o.itemCount || 0} {o.itemCount === 1 ? 'item' : 'items'} · {ago(o.createdAt)}
                      {o.byName ? ` · by ${o.byName}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-lg font-bold tabular-nums text-brand-900">{peso(o.total)}</span>
                </div>
                <div className="mt-3 flex gap-2">
                  <Button className="flex-1" onClick={() => onOpen(o)}>
                    {on ? 'Back to order' : 'Open · edit or pay'}
                  </Button>
                  <Button variant="outline" onClick={() => onCancel(o)} aria-label={`Cancel ${o.name}`}>
                    <Icon name="trash" size={18} className="text-red-600" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

/** Asks for a name for a new or renamed open order (customer name or table). */
function OrderName({ state, onClose }) {
  const [name, setName] = useState('')
  useEffect(() => {
    if (state) setName(state.initial || '')
  }, [state])
  const done = () => {
    state?.onDone(name.trim().slice(0, 40))
    onClose()
  }
  return (
    <Modal
      open={!!state}
      onClose={onClose}
      title={state?.initial ? 'Rename order' : 'Save order for later'}
      footer={
        <div className="flex gap-2 pb-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Back
          </Button>
          <Button className="flex-1" onClick={done}>
            {state?.initial ? 'Rename' : 'Save order'}
          </Button>
        </div>
      }
    >
      <Field label="Customer name or table" hint="Optional. Leave blank to use the time.">
        <Input
          autoFocus
          maxLength={40}
          placeholder="e.g. Maria, Table 2, Grab rider"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && done()}
        />
      </Field>
      {!state?.initial && (
        <p className="mt-3 text-sm text-brand-900/60">
          The order waits unpaid in Open orders. No stock is used until you complete the sale.
        </p>
      )}
    </Modal>
  )
}
