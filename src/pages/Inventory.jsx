import { useMemo, useState } from 'react'
import { collection, deleteDoc, doc, limit, orderBy, query, where } from 'firebase/firestore'
import { db } from '../firebase'
import { useLive, useSession } from '../lib/data'
import { changeStock, importProducts, saveProduct } from '../lib/ops'
import { STARTER_PRODUCTS } from '../lib/starterProducts'
import { photoToSquare } from '../lib/image'
import { CATEGORY_SUGGESTIONS, byMenuOrder, fmtDateTime, peso, r2, tracksStock } from '../lib/format'
import {
  Badge,
  CategoryBar,
  CategoryHeading,
  Button,
  Empty,
  Field,
  Icon,
  Input,
  Modal,
  ProductImage,
  SearchBox,
  cx,
  useConfirm,
  useToast,
} from '../components/ui'

const stockTone = (p) =>
  !tracksStock(p) ? 'none' : (p.stock || 0) <= 0 ? 'out' : p.stock <= (p.lowStock || 0) ? 'low' : 'ok'

export default function Inventory({ products }) {
  const { isOwner } = useSession()
  const list = products.data || []
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [category, setCategory] = useState('All')
  const [editing, setEditing] = useState(null) // product | 'new' | null
  const [importing, setImporting] = useState(false)
  const bizList = list
  const noCost = list.filter((p) => !p.cost).length
  // Bottled drinks etc. can still be stock-counted; show stock tools only when something is.
  const hasCounted = useMemo(() => list.some(tracksStock), [list])

  const catList = useMemo(
    () =>
      [...new Map(bizList.map((p) => [p.category || 'Others', 0])).keys()].sort(byMenuOrder),
    [bizList],
  )
  const activeCategory = category !== 'All' && !catList.includes(category) ? 'All' : category
  const inCategory = useMemo(
    () => (activeCategory === 'All' ? bizList : bizList.filter((p) => (p.category || 'Others') === activeCategory)),
    [bizList, activeCategory],
  )

  const counts = useMemo(
    () => ({
      all: inCategory.length,
      low: inCategory.filter((p) => stockTone(p) === 'low').length,
      out: inCategory.filter((p) => stockTone(p) === 'out').length,
    }),
    [bizList, inCategory],
  )

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return inCategory.filter((p) => {
      if (filter === 'low' && stockTone(p) !== 'low') return false
      if (filter === 'out' && stockTone(p) !== 'out') return false
      return (
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.barcode && p.barcode.includes(q))
      )
    })
  }, [inCategory, search, filter])

  const categories = useMemo(
    () => [...new Set([...list.map((p) => p.category).filter(Boolean), ...CATEGORY_SUGGESTIONS])],
    [list],
  )
  const groupedShown = useMemo(() => {
    const m = new Map()
    for (const p of shown) {
      const c = p.category || 'Others'
      m.set(c, [...(m.get(c) || []), p])
    }
    return [...m.entries()].sort((a, b) => byMenuOrder(a[0], b[0]))
  }, [shown])

  return (
    <div className="space-y-3 px-4 pt-3 lg:mx-auto lg:max-w-4xl lg:px-6 lg:pt-5">
      {isOwner && bizList.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Menu items" value={bizList.length} />
          <Stat
            label="Items without a cost"
            value={noCost}
            tone={noCost ? 'text-amber-700' : 'text-brand-900'}
          />
        </div>
      )}

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search menu…"
      />
      {hasCounted && (
      <div className="flex gap-2">
        {[
          ['all', `All (${counts.all})`],
          ['low', `Low (${counts.low})`],
          ['out', `Out (${counts.out})`],
        ].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            aria-pressed={filter === k}
            className="chip inline-flex items-center gap-1.5"
          >
            {k !== 'all' && (
              <span
                className={cx(
                  'h-2 w-2 rounded-full',
                  k === 'low' ? 'bg-amber-400' : 'bg-red-400',
                  !(k === 'low' ? counts.low : counts.out) && 'opacity-30',
                )}
              />
            )}
            {l}
          </button>
        ))}
      </div>
      )}
      {catList.length > 1 && (
        <CategoryBar categories={catList} items={bizList} active={activeCategory} onChange={setCategory} allLabel="All items" />
      )}

      {bizList.length === 0 ? (
        <Empty title="No menu items yet">
          {isOwner ? (
            <div className="space-y-3">
              <p>
                Add your drinks and food one by one, or load the JacqueNgel menu.
              </p>
              <Button variant="secondary" onClick={() => setImporting(true)}>
                <Icon name="box" size={18} /> Load JacqueNgel menu
              </Button>
            </div>
          ) : (
            'The owner hasn’t added menu items yet.'
          )}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon="search" title="Nothing here" />
      ) : (
        <div className="space-y-4">
          {groupedShown.map(([cat, items]) => (
            <section key={cat}>
              <CategoryHeading name={cat} count={items.length} className="mb-2" />
            <div className="divide-y divide-brand-200/60 overflow-hidden rounded-2xl bg-surface ring-1 ring-brand-200/70">
              {items.map((p) => (
            <button
              key={p.id}
              onClick={() => isOwner && setEditing(p)}
              className={cx('flex w-full items-center gap-3 px-4 py-3 text-left', isOwner && 'hover:bg-brand-50')}
            >
              <ProductImage product={p} iconSize={20} className="h-10 w-10 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-brand-900">{p.name}</p>
                <p className="truncate text-xs text-brand-900/55">
                  {peso(p.price)}
                  {isOwner && !!p.cost && `, cost ${peso(p.cost)}`}
                  {isOwner && !p.cost && <span className="text-amber-700">, no cost yet</span>}
                </p>
              </div>
              {!tracksStock(p) ? (
                <Badge tone="info">Made to order</Badge>
              ) : (
              <Badge tone={stockTone(p)}>
                {p.stock || 0} {p.unit || 'pc'}
              </Badge>
              )}
              {isOwner && <Icon name="chevron" size={16} className="text-brand-300" />}
            </button>
          ))}
        </div>
            </section>
          ))}
        </div>
      )}

      {isOwner && <div className="h-16" />}
      {isOwner && (
        <div className="fixed bottom-[84px] right-4 z-30 sm:right-[calc(50%-23rem)] lg:bottom-6 lg:right-8">
          <Button size="lg" className="rounded-full ring-4 ring-brand-50" onClick={() => setEditing('new')}>
            <Icon name="plus" /> Add menu item
          </Button>
        </div>
      )}

      {isOwner && bizList.length > 0 && (
        <button onClick={() => setImporting(true)} className="w-full py-2 text-center text-sm font-medium text-brand-600">
          + Add from the JacqueNgel menu
        </button>
      )}

      {importing && <StarterImport existing={list} onClose={() => setImporting(false)} />}

      {editing && (
        <ProductEditor
          product={editing === 'new' ? null : list.find((p) => p.id === editing.id) || editing}
          defaults={{ madeToOrder: true, unit: 'cup' }}
          categories={categories}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-2xl bg-surface p-3 ring-1 ring-brand-200/70">
      <p className="text-xs font-medium text-brand-900/55">{label}</p>
      <p className={cx('text-lg font-semibold', tone || 'text-brand-900')}>{value}</p>
    </div>
  )
}

function ProductEditor({ product, defaults, categories, onClose }) {
  const session = useSession()
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const isNew = !product
  const [f, setF] = useState(() => ({
    name: product?.name || '',
    category: product?.category || defaults?.category || '',
    price: product?.price ?? '',
    cost: product?.cost ?? '',
    stock: '',
    lowStock: product?.lowStock ?? session.store.lowStockDefault ?? 5,
    unit: product?.unit || defaults?.unit || 'pc',
    barcode: product?.barcode || '',
    madeToOrder: product ? !!product.madeToOrder : !!defaults?.madeToOrder,
    image: product?.image || '',
  }))
  const [photoBusy, setPhotoBusy] = useState(false)
  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setPhotoBusy(true)
    try {
      const image = await photoToSquare(file)
      setF((x) => ({ ...x, image }))
    } catch (err) {
      console.error(err)
      toast('Could not read that photo. Try another one.', 'error')
    } finally {
      setPhotoBusy(false)
    }
  }
  const [mode, setMode] = useState('details') // details | restock | count
  const set = (k) => (e) => {
    const v = e.target.value
    setF({ ...f, [k]: v })
  }
  const margin = Number(f.price) && Number(f.cost) ? r2(Number(f.price) - Number(f.cost)) : null

  const save = (e) => {
    e.preventDefault()
    if (Number(f.price) <= 0) return toast('Enter a selling price.', 'error')
    saveProduct({ product, data: f, session }).catch((err) => toast(`Save failed: ${err.code || err.message}`, 'error'))
    toast(isNew ? `${f.name} added` : `${f.name} saved`)
    onClose()
  }

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete menu item?',
      message: `“${product.name}” will be removed from the menu. Past sales are kept.`,
      confirmText: 'Delete',
      danger: true,
    })
    if (!ok) return
    deleteDoc(doc(db, 'products', product.id)).catch((err) => toast(`Delete failed: ${err.code}`, 'error'))
    toast(`${product.name} deleted`)
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add menu item' : product.name}
      footer={
        mode === 'details' ? (
          <div className="flex gap-2 pb-2">
            {!isNew && (
              <Button variant="outline" onClick={remove} aria-label="Delete">
                <Icon name="trash" />
              </Button>
            )}
            <Button form="product-form" type="submit" size="lg" className="flex-1">
              {isNew ? 'Add menu item' : 'Save changes'}
            </Button>
          </div>
        ) : null
      }
    >
      {!isNew && tracksStock(product) && (
        <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-brand-100 p-1 text-sm">
          {[
            ['details', 'Details'],
            ['restock', 'Restock'],
            ['count', 'Stock count'],
          ].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setMode(k)}
              className={cx(
                'rounded-xl py-2 font-semibold',
                mode === k ? 'bg-surface text-brand-900 ring-1 ring-brand-200' : 'text-brand-800/60',
              )}
            >
              {l}
            </button>
          ))}
        </div>
      )}

      {mode === 'details' && (
        <form id="product-form" onSubmit={save} className="space-y-3">
          <div className="flex items-center gap-4">
            <div className="flex h-[125px] w-[125px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-100 ring-1 ring-brand-200/70">
              {f.image ? (
                <img src={f.image} alt="" className="h-full w-full object-cover" />
              ) : (
                <Icon name="camera" size={28} className="text-brand-400" />
              )}
            </div>
            <div className="space-y-2">
              {photoBusy ? (
                <p className="text-sm font-medium text-brand-900/60">Loading photo…</p>
              ) : (
                <>
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-tint-100 px-3 py-1.5 text-sm font-semibold text-brand-800 hover:bg-tint-200">
                    <Icon name="camera" size={16} />
                    Take photo
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={pickPhoto}
                    />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-surface px-3 py-1.5 text-sm font-semibold text-brand-800 ring-1 ring-inset ring-brand-200 hover:bg-brand-50">
                    <Icon name="image" size={16} />
                    Choose photo
                    <input type="file" accept="image/*" className="sr-only" onChange={pickPhoto} />
                  </label>
                </>
              )}
              {f.image && (
                <button
                  type="button"
                  onClick={() => setF({ ...f, image: '' })}
                  className="block text-sm font-medium text-red-600"
                >
                  Remove photo
                </button>
              )}
              <p className="text-xs text-brand-900/50">Optional, cropped to a square.</p>
            </div>
          </div>
          <Field label="Item name">
            <Input value={f.name} onChange={set('name')} placeholder="e.g. Iced Spanish Latte" required autoFocus={isNew} />
          </Field>
          <Field label="Category">
            <Input value={f.category} onChange={set('category')} list="cat-list" placeholder="e.g. Classic" />
            <datalist id="cat-list">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Selling price (₱)">
              <Input type="number" inputMode="decimal" step="0.01" min="0" value={f.price} onChange={set('price')} required />
            </Field>
            <Field label="Cost / puhunan (₱)">
              <Input type="number" inputMode="decimal" step="0.01" min="0" value={f.cost} onChange={set('cost')} />
            </Field>
          </div>
          {margin !== null && (
            <p className={cx('text-sm', margin < 0 ? 'text-red-600' : 'text-emerald-700')}>
              Profit per {f.unit || 'pc'}: <b>{peso(margin)}</b>
            </p>
          )}
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-brand-50 p-3 ring-1 ring-brand-200/70">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 accent-brand-700"
              checked={f.madeToOrder}
              onChange={(e) => setF({ ...f, madeToOrder: e.target.checked })}
            />
            <span className="text-sm">
              <span className="block font-medium text-brand-900">Made to order</span>
              <span className="text-brand-900/60">
                For drinks and cooked food. Untick for items you count, like bottled water.
              </span>
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {isNew && !f.madeToOrder && (
              <Field label="Starting stock">
                <Input type="number" inputMode="numeric" min="0" value={f.stock} onChange={set('stock')} placeholder="0" />
              </Field>
            )}
            {!f.madeToOrder && (
              <Field label="Low-stock alert at">
                <Input type="number" inputMode="numeric" min="0" value={f.lowStock} onChange={set('lowStock')} />
              </Field>
            )}
            <Field label="Unit">
              <Input value={f.unit} onChange={set('unit')} placeholder="cup, order, pc…" />
            </Field>
          </div>
          <Field label="Barcode (optional)">
            <Input value={f.barcode} onChange={set('barcode')} inputMode="numeric" />
          </Field>
          {!isNew && tracksStock(product) && <StockHistory productId={product.id} />}
        </form>
      )}

      {mode === 'restock' && <Restock product={product} onDone={onClose} />}
      {mode === 'count' && <StockCount product={product} onDone={onClose} />}
      {confirmDialog}
    </Modal>
  )
}

function Restock({ product, onDone }) {
  const session = useSession()
  const toast = useToast()
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const submit = (e) => {
    e.preventDefault()
    const n = parseInt(qty, 10)
    if (!n || n <= 0) return
    changeStock({ product, delta: n, reason: 'restock', newCost: cost, session }).catch((err) =>
      toast(`Restock failed: ${err.code || err.message}`, 'error'),
    )
    toast(`+${n} ${product.name}`)
    onDone()
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-brand-900/70">
        Current stock: <b>{product.stock || 0}</b> {product.unit || 'pc'}
      </p>
      <Field label="Quantity received">
        <Input type="number" inputMode="numeric" min="1" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus required />
      </Field>
      <Field label="New cost per unit (optional)" hint={`Current cost: ${peso(product.cost)}. Leave blank to keep it.`}>
        <Input type="number" inputMode="decimal" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full">
        <Icon name="restock" /> Add to stock
      </Button>
    </form>
  )
}

function StockCount({ product, onDone }) {
  const session = useSession()
  const toast = useToast()
  const [count, setCount] = useState('')
  const [note, setNote] = useState('')
  const delta = count === '' ? 0 : parseInt(count, 10) - (product.stock || 0)
  const submit = (e) => {
    e.preventDefault()
    if (count === '' || delta === 0) return onDone()
    changeStock({ product, delta, reason: 'count', note, session }).catch((err) =>
      toast(`Update failed: ${err.code || err.message}`, 'error'),
    )
    toast(`${product.name} stock set to ${count}`)
    onDone()
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-brand-900/70">
        Use this after a physical count, or to record spoiled / expired / lost items. System says{' '}
        <b>{product.stock || 0}</b>.
      </p>
      <Field label="Actual count on the shelf">
        <Input type="number" inputMode="numeric" min="0" value={count} onChange={(e) => setCount(e.target.value)} autoFocus required />
      </Field>
      {count !== '' && delta !== 0 && (
        <p className={cx('text-sm font-semibold', delta < 0 ? 'text-red-600' : 'text-emerald-700')}>
          {delta > 0 ? '+' : ''}
          {delta} {product.unit || 'pc'}
          {delta < 0 && product.cost ? ` (loss of ${peso(-delta * product.cost)} at cost)` : ''}
        </p>
      )}
      <Field label="Reason (optional)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. expired, damaged, miscount" />
      </Field>
      <Button type="submit" size="lg" className="w-full">
        Save count
      </Button>
    </form>
  )
}

function StockHistory({ productId }) {
  const moves =
    useLive(
      query(collection(db, 'stockMoves'), where('productId', '==', productId), orderBy('createdAt', 'desc'), limit(8)),
      [productId],
    ).data || []
  if (!moves.length) return null
  const label = { restock: 'Restock', count: 'Count', initial: 'Starting stock' }
  return (
    <div className="pt-2">
      <p className="mb-1 text-sm font-semibold text-brand-900/80">Recent stock changes</p>
      <div className="divide-y divide-brand-200/60 rounded-xl bg-brand-50 text-sm">
        {moves.map((m) => (
          <div key={m.id} className="flex items-center justify-between px-3 py-2">
            <span>
              {label[m.reason] || m.reason}
              {m.note ? ` · ${m.note}` : ''}
              <span className="block text-xs text-brand-900/50">
                {fmtDateTime(m.createdAt)} · {m.byName}
              </span>
            </span>
            <span className={cx('font-semibold', m.delta < 0 ? 'text-red-600' : 'text-emerald-700')}>
              {m.delta > 0 ? '+' : ''}
              {m.delta}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function StarterImport({ existing, onClose }) {
  const session = useSession()
  const toast = useToast()
  const have = useMemo(() => new Set(existing.map((p) => p.name.toLowerCase())), [existing])
  const available = STARTER_PRODUCTS.filter((p) => !have.has(p.name.toLowerCase()))
  const [picked, setPicked] = useState(() => new Set(available.map((p) => p.name)))
  const [stock, setStock] = useState('0')
  const pickedCounted = available.filter((p) => picked.has(p.name) && !p.madeToOrder).length
  const groups = useMemo(() => {
    const m = new Map()
    for (const p of available) m.set(p.category, [...(m.get(p.category) || []), p])
    return [...m.entries()]
  }, [available])

  const toggle = (names, on) =>
    setPicked((s) => {
      const n = new Set(s)
      names.forEach((x) => (on ? n.add(x) : n.delete(x)))
      return n
    })

  const submit = () => {
    const items = available.filter((p) => picked.has(p.name))
    if (!items.length) return
    importProducts({ items, stock, session }).catch((err) => toast(`Import failed: ${err.code || err.message}`, 'error'))
    toast(`${items.length} menu items added`)
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="JacqueNgel menu"
      footer={
        available.length ? (
          <div className="space-y-2 pb-2">
            {pickedCounted > 0 ? (
              <Field
                label={`Starting stock for each of the ${pickedCounted} counted item${pickedCounted === 1 ? '' : 's'}`}
                hint={
                  pickedCounted < picked.size
                    ? 'Made-to-order items have no stock, so this doesn’t apply to them.'
                    : 'Leave 0 and use Restock / Stock count later, or set a number to start selling right away.'
                }
              >
                <Input type="number" inputMode="numeric" min="0" value={stock} onChange={(e) => setStock(e.target.value)} />
              </Field>
            ) : (
              picked.size > 0 && (
                <p className="text-sm text-brand-900/60">These are made to order, so no stock is needed.</p>
              )
            )}
            <Button size="lg" className="w-full" disabled={!picked.size} onClick={submit}>
              Add {picked.size} item{picked.size === 1 ? '' : 's'}
            </Button>
          </div>
        ) : null
      }
    >
      {available.length === 0 ? (
        <p className="text-brand-900/70">Every item on the JacqueNgel menu is already in your inventory.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-brand-900/70">
            The drinks and food from the JacqueNgel menu, with their menu prices. Untick what you don’t sell. You can
            edit any price afterwards.
          </p>
          <div className="mb-3 flex gap-2">
            <button className="chip" onClick={() => toggle(available.map((p) => p.name), true)}>
              Tick everything
            </button>
            <button className="chip" onClick={() => toggle(available.map((p) => p.name), false)}>
              Untick everything
            </button>
          </div>
          {groups.map(([cat, items]) => {
            const all = items.every((p) => picked.has(p.name))
            return (
              <div key={cat} className="mb-4">
                <div className="mb-1 flex items-center justify-between">
                  <p className="font-semibold text-brand-900">{cat}</p>
                  <button
                    className="text-sm font-medium text-brand-600"
                    onClick={() => toggle(items.map((p) => p.name), !all)}
                  >
                    {all ? 'Untick all' : 'Tick all'}
                  </button>
                </div>
                <div className="divide-y divide-brand-200/60 rounded-xl ring-1 ring-brand-200/70">
                  {items.map((p) => (
                    <label key={p.name} className="flex cursor-pointer items-center gap-3 px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-brand-700"
                        checked={picked.has(p.name)}
                        onChange={(e) => toggle([p.name], e.target.checked)}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                      <span className="text-right text-xs text-brand-900/60">
                        <b className="text-sm text-brand-900">{peso(p.price)}</b>
                        <br />
                        {p.madeToOrder ? 'made to order' : `cost ${peso(p.cost)}`}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )
          })}
        </>
      )}
    </Modal>
  )
}
