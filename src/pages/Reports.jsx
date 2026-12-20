import { useMemo, useState } from 'react'
import { collection, orderBy, query, where } from 'firebase/firestore'
import { db } from '../firebase'
import { useLive, useSession } from '../lib/data'
import { voidSale } from '../lib/ops'
import { EXPENSE_CATEGORIES, categoryLabel } from '../lib/expenses'
import { RANGES, dayKeysBetween, inRange, keyToDate, monthKeysBetween, resolveRange } from '../lib/ranges'
import { dayKey, fmtDateTime, fmtDay, peso, r2, shortId, toDate, tracksStock } from '../lib/format'
import { Badge, Button, Empty, Field, Icon, Input, Modal, cx, useToast } from '../components/ui'
import TrendChart, { EXPENSE_COLOR } from '../components/TrendChart'
import { ExpenseForm } from './Expenses'

const DAY = 86400000
const shiftKey = (key, days) => dayKey(new Date(keyToDate(key).getTime() + days * DAY + 12 * 3600000))
const saleDay = (s) => s.day || dayKey(toDate(s.createdAt) || new Date())
const monthLabel = (m, withYear) =>
  new Date(`${m}-15T12:00:00+08:00`).toLocaleDateString('en-PH', { month: 'short', ...(withYear ? { year: 'numeric' } : {}) })
const shortDay = (k) => new Date(`${k}T12:00:00+08:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
const PAGE = 60

export default function Reports({ products }) {
  const [rangeId, setRangeId] = useState('today')
  const range = resolveRange(rangeId)
  const today = dayKey()
  const singleDay = rangeId === 'today' || rangeId === 'yesterday'
  // One-day ranges still load the week before, so the trend has something to show.
  const fetchKey = singleDay ? shiftKey(range.startKey, -6) : range.startKey

  const salesQ = useLive(
    query(collection(db, 'sales'), where('createdAt', '>=', keyToDate(fetchKey)), orderBy('createdAt', 'desc')),
    [fetchKey],
  )
  const expQ = useLive(query(collection(db, 'expenses'), where('day', '>=', fetchKey), orderBy('day', 'desc')), [fetchKey])

  const allSales = useMemo(
    () => (salesQ.data || []).filter((s) => inRange(saleDay(s), range.startKey, range.endKey)),
    [salesQ.data, range.startKey, range.endKey],
  )
  const expenses = useMemo(
    () => (expQ.data || []).filter((x) => inRange(x.day, range.startKey, range.endKey)),
    [expQ.data, range.startKey, range.endKey],
  )
  const [openSale, setOpenSale] = useState(null)
  const [openExpense, setOpenExpense] = useState(null)
  const [kind, setKind] = useState('all')
  const [limit, setLimit] = useState(PAGE)

  const live = useMemo(() => allSales.filter((s) => !s.voided), [allSales])

  const stats = useMemo(() => {
    const total = r2(live.reduce((a, s) => a + s.total, 0))
    const cost = r2(live.reduce((a, s) => a + s.items.reduce((c, i) => c + (i.cost || 0) * i.qty, 0), 0))
    const profit = r2(total - cost)
    const spent = r2(expenses.reduce((a, x) => a + (x.amount || 0), 0))
    const byProduct = new Map()
    const byCashier = new Map()
    for (const s of live) {
      for (const i of s.items) {
        const p = byProduct.get(i.productId) || { name: i.name, qty: 0, revenue: 0, profit: 0 }
        p.qty += i.qty
        p.revenue += i.subtotal
        p.profit += i.subtotal - (i.cost || 0) * i.qty
        byProduct.set(i.productId, p)
      }
      const c = byCashier.get(s.cashierName) || { count: 0, total: 0 }
      c.count += 1
      c.total = r2(c.total + s.total)
      byCashier.set(s.cashierName, c)
    }
    const byCat = EXPENSE_CATEGORIES.map((c) => ({
      ...c,
      amount: r2(expenses.filter((x) => x.category === c.id).reduce((a, x) => a + (x.amount || 0), 0)),
    }))
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount)
    return {
      total,
      cost,
      profit,
      spent,
      net: r2(total - spent),
      count: live.length,
      voided: allSales.length - live.length,
      avg: live.length ? r2(total / live.length) : 0,
      margin: total ? Math.round((profit / total) * 100) : 0,
      best: [...byProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
      cashiers: [...byCashier.entries()].sort((a, b) => b[1].total - a[1].total),
      byCat,
    }
  }, [live, allSales, expenses])

  // Trend: daily up to two months, monthly beyond that; one-day ranges show the 7 days ending that day.
  const trend = useMemo(() => {
    const sales = (salesQ.data || []).filter((s) => !s.voided)
    const exps = expQ.data || []
    let from = singleDay ? shiftKey(range.startKey, -6) : range.startKey
    const to = singleDay ? range.startKey : range.endKey ? shiftKey(range.endKey, -1) : today
    if (rangeId === 'all') {
      const first = [...sales.map(saleDay), ...exps.map((x) => x.day)].sort()[0]
      from = first && first < to ? first : to
    }
    const days = dayKeysBetween(from, to)
    const monthly = days.length > 62
    const keyOf = (k) => (monthly ? k.slice(0, 7) : k)
    const keys = monthly ? monthKeysBetween(from.slice(0, 7), to.slice(0, 7)) : days
    const multiYear = monthly && keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4)
    const map = new Map(keys.map((k) => [k, { key: k, sales: 0, expenses: 0 }]))
    for (const s of sales) {
      const b = map.get(keyOf(saleDay(s)))
      if (b && saleDay(s) >= from && saleDay(s) <= to) b.sales = r2(b.sales + s.total)
    }
    for (const x of exps) {
      const b = map.get(keyOf(x.day))
      if (b && x.day >= from && x.day <= to) b.expenses = r2(b.expenses + (x.amount || 0))
    }
    const buckets = [...map.values()].map((b) => ({
      ...b,
      label: monthly ? monthLabel(b.key, multiYear) : shortDay(b.key),
      long: monthly ? monthLabel(b.key, true) : fmtDay(b.key),
    }))
    return { buckets, monthly, title: singleDay ? 'Last 7 days' : monthly ? 'By month' : 'By day' }
  }, [salesQ.data, expQ.data, rangeId, range.startKey, range.endKey, singleDay, today])

  // Every money movement in the period: sales (voided ones too) and expenses, newest first.
  const txns = useMemo(() => {
    const rows = []
    if (kind !== 'expenses')
      for (const s of allSales) rows.push({ type: 'sale', id: s.id, at: toDate(s.createdAt)?.getTime() || 0, s })
    if (kind !== 'sales')
      for (const x of expenses) {
        const made = toDate(x.createdAt)
        const at = made && dayKey(made) === x.day ? made.getTime() : keyToDate(x.day).getTime() + 12 * 3600000
        rows.push({ type: 'expense', id: x.id, at, x })
      }
    return rows.sort((a, b) => b.at - a.at)
  }, [allSales, expenses, kind])

  const lowStock = products
    .filter((p) => tracksStock(p) && (p.stock || 0) <= (p.lowStock || 0))
    .sort((a, b) => (a.stock || 0) - (b.stock || 0))
  const missingCost = products.some((p) => !p.cost)
  const hasCounted = products.some(tracksStock)
  const loading = (salesQ.loading && !salesQ.data) || (expQ.loading && !expQ.data)

  return (
    <div className="space-y-4 px-4 pt-3 lg:mx-auto lg:max-w-5xl lg:px-6 lg:pt-5">
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {RANGES.map((r) => (
          <button
            key={r.id}
            onClick={() => {
              setRangeId(r.id)
              setLimit(PAGE)
            }}
            aria-pressed={rangeId === r.id}
            className="chip"
          >
            {r.label}
          </button>
        ))}
      </div>

      {(salesQ.error || expQ.error) && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          Could not load {salesQ.error ? 'sales' : 'expenses'}: {(salesQ.error || expQ.error).code || (salesQ.error || expQ.error).message}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        <Card label="Total sales" value={peso(stats.total)} big />
        <Card label="Total expenses" value={peso(stats.spent)} big />
        <Card
          label={stats.net >= 0 ? 'Net (sales − expenses)' : 'Net loss (sales − expenses)'}
          value={peso(stats.net)}
          big
          tone={stats.net < 0 ? 'text-red-700' : 'text-emerald-700'}
          className="col-span-2 lg:col-span-1"
        />
        <Card label={`Gross profit on items, ${stats.margin}%`} value={peso(stats.profit)} />
        <Card label="Sales transactions" value={`${stats.count}${stats.voided ? ` · ${stats.voided} void` : ''}`} />
        <Card label="Average sale" value={peso(stats.avg)} />
      </div>
      {missingCost && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Some menu items have no cost yet, so gross profit is shown too high. Add costs in Menu Items.
        </p>
      )}

      <Section title={`Sales vs expenses · ${trend.title}`}>
        {loading ? (
          <p className="text-sm text-brand-900/50">Loading…</p>
        ) : (
          <TrendChart buckets={trend.buckets} />
        )}
      </Section>

      {stats.byCat.length > 0 && (
        <Section title="Expenses by kind">
          <div className="space-y-1.5">
            {stats.byCat.map((c) => (
              <div key={c.id} className="flex items-center gap-2 text-sm">
                <span className="w-40 shrink-0 truncate text-brand-900/70">{c.label}</span>
                <span className="h-5 flex-1 overflow-hidden rounded-md bg-brand-100">
                  <span className="block h-full rounded-md" style={{ width: `${(c.amount / stats.byCat[0].amount) * 100}%`, background: EXPENSE_COLOR }} />
                </span>
                <span className="w-24 shrink-0 text-right font-semibold tabular-nums">{peso(c.amount)}</span>
                <span className="w-10 shrink-0 text-right text-xs tabular-nums text-brand-900/50">
                  {stats.spent ? Math.round((c.amount / stats.spent) * 100) : 0}%
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Best sellers">
        {stats.best.length === 0 ? (
          <p className="text-sm text-brand-900/50">No sales in this period.</p>
        ) : (
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-xs text-brand-900/50">
                <th className="pb-1 font-medium">Item</th>
                <th className="pb-1 text-right font-medium">Qty</th>
                <th className="pb-1 text-right font-medium">Sales</th>
                <th className="pb-1 text-right font-medium">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-200/60">
              {stats.best.map((p) => (
                <tr key={p.name}>
                  <td className="max-w-[9rem] truncate py-1.5 pr-2">{p.name}</td>
                  <td className="py-1.5 text-right font-semibold">{p.qty}</td>
                  <td className="py-1.5 text-right">{peso(p.revenue)}</td>
                  <td className="py-1.5 text-right text-emerald-700">{peso(p.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {stats.cashiers.length > 0 && (
        <Section title="By cashier">
          {stats.cashiers.map(([name, c]) => (
            <div key={name} className="flex justify-between py-1 text-sm">
              <span>
                {name} <span className="text-brand-900/50">({c.count} sales)</span>
              </span>
              <span className="font-semibold tabular-nums">{peso(c.total)}</span>
            </div>
          ))}
        </Section>
      )}

      {hasCounted && (
        <Section title={`Need to restock (${lowStock.length})`}>
          {lowStock.length === 0 ? (
            <p className="text-sm text-brand-900/50">All counted items are above their low-stock level.</p>
          ) : (
            lowStock.slice(0, 20).map((p) => (
              <div key={p.id} className="flex items-center justify-between py-1 text-sm">
                <span className="truncate">{p.name}</span>
                <Badge tone={(p.stock || 0) <= 0 ? 'out' : 'low'}>
                  {p.stock || 0} {p.unit || 'pc'}
                </Badge>
              </div>
            ))
          )}
        </Section>
      )}

      <Section title={`All transactions (${allSales.length + expenses.length})`}>
        <div className="no-scrollbar -mx-1 mb-2 flex gap-2 overflow-x-auto px-1">
          {[
            ['all', `All · ${allSales.length + expenses.length}`],
            ['sales', `Sales · ${allSales.length}`],
            ['expenses', `Expenses · ${expenses.length}`],
          ].map(([id, label]) => (
            <button
              key={id}
              className="chip"
              aria-pressed={kind === id}
              onClick={() => {
                setKind(id)
                setLimit(PAGE)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {loading ? (
          <p className="text-sm text-brand-900/50">Loading…</p>
        ) : txns.length === 0 ? (
          <Empty icon="receipt" title="No transactions in this period" />
        ) : (
          <>
            <div className="-mx-4 divide-y divide-brand-200/60">
              {txns.slice(0, limit).map((t) =>
                t.type === 'sale' ? (
                  <button
                    key={`s${t.id}`}
                    onClick={() => setOpenSale(t.s)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-50"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint-100 text-emerald-700">
                      <Icon name="cart" size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cx('truncate text-sm font-medium', t.s.voided && 'line-through opacity-50')}>
                        {t.s.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                      </p>
                      <p className="truncate text-xs text-brand-900/50">
                        Sale #{shortId(t.s.id)} · {fmtDateTime(t.s.createdAt)} · {t.s.cashierName}
                        {t.s.rewardCode ? ' · reward card' : ''}
                      </p>
                    </div>
                    {t.s.voided && <Badge tone="out">Void</Badge>}
                    <span className={cx('font-semibold tabular-nums text-emerald-700', t.s.voided && 'line-through opacity-50')}>
                      +{peso(t.s.total)}
                    </span>
                  </button>
                ) : (
                  <button
                    key={`e${t.id}`}
                    onClick={() => setOpenExpense(t.x)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-50"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                      <Icon name="cash" size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.x.note || categoryLabel(t.x.category)}</p>
                      <p className="truncate text-xs text-brand-900/50">
                        {categoryLabel(t.x.category)} · {fmtDay(t.x.day)}
                        {t.x.paidTo ? ` · ${t.x.paidTo}` : ''} · {t.x.method || 'Cash'}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums text-red-700">−{peso(t.x.amount)}</span>
                  </button>
                ),
              )}
            </div>
            {txns.length > limit && (
              <Button variant="outline" className="mt-3 w-full" onClick={() => setLimit((l) => l + PAGE * 2)}>
                Show more ({txns.length - limit} left)
              </Button>
            )}
          </>
        )}
      </Section>

      {openSale && (
        <SaleDetail
          sale={allSales.find((s) => s.id === openSale.id) || openSale}
          products={products}
          onClose={() => setOpenSale(null)}
        />
      )}
      <ExpenseForm expense={openExpense} onClose={() => setOpenExpense(null)} />
    </div>
  )
}

function Card({ label, value, tone, big, className }) {
  return (
    <div className={cx('rounded-2xl bg-surface p-3 ring-1 ring-brand-200/70', className)}>
      <p className="text-xs font-medium text-brand-900/55">{label}</p>
      <p className={cx('font-semibold', big ? 'text-2xl' : 'text-lg', tone || 'text-brand-900')}>{value}</p>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-brand-200/70">
      <h3 className="mb-2 text-[15px] font-semibold tracking-tight text-brand-900">{title}</h3>
      {children}
    </section>
  )
}

function SaleDetail({ sale, products, onClose }) {
  const session = useSession()
  const toast = useToast()
  const [voiding, setVoiding] = useState(false)
  const [reason, setReason] = useState('')

  const doVoid = () => {
    voidSale({ sale, productIds: new Set(products.map((p) => p.id)), session, reason }).catch((err) =>
      toast(`Void failed: ${err.code || err.message}`, 'error'),
    )
    toast(`Sale #${shortId(sale.id)} voided. Stock returned.`)
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={`Sale #${shortId(sale.id)}`}>
      <p className="text-sm text-brand-900/60">
        {fmtDateTime(sale.createdAt)} · {sale.cashierName}
      </p>
      {sale.voided && (
        <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          Voided{sale.voidReason ? `: ${sale.voidReason}` : ''}
        </p>
      )}
      <div className="mt-3 space-y-1 rounded-2xl bg-brand-50 p-4 font-mono text-sm tabular-nums">
        {sale.items.map((i) => (
          <div key={i.productId} className="flex justify-between gap-2">
            <span className="truncate">
              {i.qty}× {i.name} @ {peso(i.price)}
            </span>
            <span>{peso(i.subtotal)}</span>
          </div>
        ))}
        <div className="flex justify-between border-t border-dashed border-brand-300 pt-2 font-semibold">
          <span>TOTAL</span>
          <span>{peso(sale.total)}</span>
        </div>
        <div className="flex justify-between text-emerald-700">
          <span>Profit</span>
          <span>{peso(sale.profit)}</span>
        </div>
        <div className="flex justify-between">
          <span>Cash / change</span>
          <span>
            {peso(sale.cashReceived)} / {peso(sale.change)}
          </span>
        </div>
      </div>

      {!sale.voided &&
        (voiding ? (
          <div className="mt-4 space-y-2">
            <Field label="Reason for voiding">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong item, cancelled" autoFocus />
            </Field>
            <p className="text-xs text-brand-900/60">
              Counted items go back to stock.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setVoiding(false)}>
                Cancel
              </Button>
              <Button variant="danger" className="flex-1" onClick={doVoid}>
                Void sale
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" className="mt-4 w-full text-red-600" onClick={() => setVoiding(true)}>
            <Icon name="x" size={18} /> Void this sale
          </Button>
        ))}
    </Modal>
  )
}
