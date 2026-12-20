import { useMemo, useState } from 'react'
import { collection, orderBy, query, where } from 'firebase/firestore'
import { db } from '../firebase'
import { useLive, useSession } from '../lib/data'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, categoryLabel, deleteExpense, saveExpense } from '../lib/expenses'
import { RANGES, inRange, resolveRange } from '../lib/ranges'
import { dayKey, fmtDay, peso, r2 } from '../lib/format'
import { Button, Empty, Field, Icon, Input, Modal, SearchBox, Select, cx, useConfirm, useToast } from '../components/ui'

const EXPENSE_RANGES = RANGES.filter((r) => ['today', '7d', 'month', 'lastMonth', 'year', 'all'].includes(r.id))

export default function Expenses() {
  const [rangeId, setRangeId] = useState('month')
  const range = resolveRange(rangeId)
  const [cat, setCat] = useState('all')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null) // {} for new, or an expense

  const q = useLive(
    query(collection(db, 'expenses'), where('day', '>=', range.startKey), orderBy('day', 'desc')),
    [range.startKey],
  )
  const inPeriod = useMemo(
    () => (q.data || []).filter((x) => inRange(x.day, range.startKey, range.endKey)),
    [q.data, range.startKey, range.endKey],
  )
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    return inPeriod
      .filter((x) => cat === 'all' || x.category === cat)
      .filter((x) => !s || `${x.note} ${x.paidTo} ${categoryLabel(x.category)}`.toLowerCase().includes(s))
      .sort((a, b) => b.day.localeCompare(a.day) || (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
  }, [inPeriod, cat, search])

  const total = r2(inPeriod.reduce((s, x) => s + (x.amount || 0), 0))
  const byCat = EXPENSE_CATEGORIES.map((c) => ({
    ...c,
    amount: r2(inPeriod.filter((x) => x.category === c.id).reduce((s, x) => s + (x.amount || 0), 0)),
  }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)
  const shownTotal = r2(shown.reduce((s, x) => s + (x.amount || 0), 0))

  const days = useMemo(() => {
    const m = new Map()
    for (const x of shown) m.set(x.day, [...(m.get(x.day) || []), x])
    return [...m.entries()]
  }, [shown])

  return (
    <div className="space-y-4 px-4 pt-3 lg:mx-auto lg:max-w-4xl lg:px-6 lg:pt-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Expenses</h2>
          <p className="text-sm text-brand-900/55">Ingredients, services, loans and other spending</p>
        </div>
        <Button onClick={() => setEditing({})}>
          <Icon name="plus" /> Add expense
        </Button>
      </div>

      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {EXPENSE_RANGES.map((r) => (
          <button key={r.id} onClick={() => setRangeId(r.id)} aria-pressed={rangeId === r.id} className="chip">
            {r.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-surface p-4 ring-1 ring-brand-200/70">
        <p className="text-xs font-medium text-brand-900/55">Total spent · {range.label}</p>
        <p className="text-3xl font-semibold tabular-nums">{peso(total)}</p>
        {byCat.length > 0 && (
          <div className="mt-3 space-y-1.5">
            {byCat.map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(cat === c.id ? 'all' : c.id)}
                className={cx('flex w-full items-center gap-2 rounded-lg text-left text-sm', cat === c.id && 'bg-tint-100')}
              >
                <span className="w-40 shrink-0 truncate text-brand-900/70">{c.label}</span>
                <span className="h-5 flex-1 overflow-hidden rounded-md bg-brand-100">
                  <span className="block h-full rounded-md bg-[#e07a3f]" style={{ width: `${(c.amount / byCat[0].amount) * 100}%` }} />
                </span>
                <span className="w-24 shrink-0 text-right font-semibold tabular-nums">{peso(c.amount)}</span>
                <span className="w-10 shrink-0 text-right text-xs tabular-nums text-brand-900/50">
                  {total ? Math.round((c.amount / total) * 100) : 0}%
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <SearchBox value={search} onChange={setSearch} placeholder="Search notes or who was paid…" />
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          <button className="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>
            All kinds
          </button>
          {EXPENSE_CATEGORIES.map((c) => (
            <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {q.error ? (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">Could not load expenses: {q.error.code || q.error.message}</p>
      ) : q.loading && !q.data ? (
        <p className="py-6 text-center text-brand-900/50">Loading…</p>
      ) : shown.length === 0 ? (
        <Empty icon="cash" title={inPeriod.length ? 'No match' : 'No expenses in this period'}>
          {inPeriod.length ? 'Try another kind or search.' : 'Tap “Add expense” to record what you spent.'}
        </Empty>
      ) : (
        <div className="space-y-3 pb-4">
          {(cat !== 'all' || search) && (
            <p className="text-sm text-brand-900/60">
              {shown.length} shown · {peso(shownTotal)}
            </p>
          )}
          {days.map(([day, items]) => (
            <section key={day} className="rounded-2xl bg-surface ring-1 ring-brand-200/70">
              <div className="flex items-center justify-between px-4 pb-1 pt-3 text-sm">
                <span className="font-semibold">{day === dayKey() ? 'Today' : fmtDay(day)}</span>
                <span className="tabular-nums text-brand-900/60">{peso(items.reduce((s, x) => s + (x.amount || 0), 0))}</span>
              </div>
              <div className="divide-y divide-brand-200/60">
                {items.map((x) => (
                  <button
                    key={x.id}
                    onClick={() => setEditing(x)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{x.note || categoryLabel(x.category)}</p>
                      <p className="truncate text-xs text-brand-900/50">
                        {categoryLabel(x.category)}
                        {x.paidTo ? ` · ${x.paidTo}` : ''} · {x.method || 'Cash'}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums">{peso(x.amount)}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <ExpenseForm expense={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

export function ExpenseForm({ expense, onClose }) {
  const session = useSession()
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const isNew = expense && !expense.id
  const [form, setForm] = useState(null)
  const [lastKey, setLastKey] = useState(null)
  const key = expense ? expense.id || 'new' : null
  if (key !== lastKey) {
    setLastKey(key)
    setForm(
      expense
        ? {
            day: expense.day || dayKey(),
            category: expense.category || 'ingredients',
            amount: expense.amount != null ? String(expense.amount) : '',
            note: expense.note || '',
            paidTo: expense.paidTo || '',
            method: expense.method || 'Cash',
          }
        : null,
    )
  }
  if (!expense || !form) return confirmDialog
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const amount = Number(form.amount)
  const problem =
    !(amount > 0) ? 'Enter how much was spent.' : !/^\d{4}-\d{2}-\d{2}$/.test(form.day) ? 'Pick the date.' : form.day > dayKey() ? 'The date is in the future.' : ''
  const cat = EXPENSE_CATEGORIES.find((c) => c.id === form.category)

  const save = () => {
    if (problem) return
    saveExpense({ id: expense.id, data: form, session }).catch((e) => toast(`Expense failed to save: ${e.code || e.message}`, 'error'))
    toast(isNew ? `Added ${peso(amount)} · ${categoryLabel(form.category)}` : 'Expense updated')
    onClose()
  }
  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this expense?',
      message: `${peso(expense.amount)} · ${expense.note || categoryLabel(expense.category)} (${fmtDay(expense.day)}). This can't be undone.`,
      confirmText: 'Delete',
      danger: true,
    })
    if (!ok) return
    deleteExpense(expense.id).catch((e) => toast(`Delete failed: ${e.code || e.message}`, 'error'))
    toast('Expense deleted')
    onClose()
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={isNew ? 'Add expense' : 'Edit expense'}
        footer={
          <div className="flex gap-2 pb-2">
            {!isNew && (
              <Button variant="outline" onClick={remove} aria-label="Delete expense">
                <Icon name="trash" size={18} className="text-red-600" />
              </Button>
            )}
            <Button variant="outline" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button className="flex-1" disabled={!!problem} onClick={save}>
              {isNew ? 'Add expense' : 'Save'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-sm font-medium text-brand-900/70">Kind of expense</span>
            <div className="grid grid-cols-2 gap-2">
              {EXPENSE_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, category: c.id }))}
                  className={cx(
                    'rounded-xl px-3 py-2.5 text-left text-sm font-semibold ring-1 transition-colors',
                    form.category === c.id ? 'bg-tint-100 text-brand-700 ring-brand-700' : 'bg-surface text-brand-900 ring-brand-200 hover:bg-brand-100',
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
            {cat && <p className="mt-1.5 text-xs text-brand-900/50">e.g. {cat.hint}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount">
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-semibold text-brand-900/40">₱</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  className="field pl-8 font-semibold tabular-nums"
                  placeholder="0.00"
                  value={form.amount}
                  onChange={set('amount')}
                  autoFocus={isNew}
                />
              </div>
            </Field>
            <Field label="Date">
              <Input type="date" max={dayKey()} value={form.day} onChange={set('day')} />
            </Field>
          </div>
          <Field label="What was it for?">
            <Input maxLength={200} placeholder="e.g. 5L fresh milk, electric bill (Nov)" value={form.note} onChange={set('note')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Paid to (optional)">
              <Input maxLength={80} placeholder="Store, supplier or person" value={form.paidTo} onChange={set('paidTo')} />
            </Field>
            <Field label="Paid with">
              <Select value={form.method} onChange={set('method')}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </Field>
          </div>
          {form.amount !== '' && problem && <p className="text-sm text-red-700">{problem}</p>}
          {!isNew && expense.byName && (
            <p className="text-xs text-brand-900/45">Recorded by {expense.byName}</p>
          )}
        </div>
      </Modal>
      {confirmDialog}
    </>
  )
}
