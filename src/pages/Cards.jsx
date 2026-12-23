import { useMemo, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import { collection, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase'
import { useLive, useSession } from '../lib/data'
import { cleanRewardCode, formatRewardCode, generateRewardCards, saveRewardCardDetails, setRewardCardActive } from '../lib/ops'
import { fmtDateTime, peso } from '../lib/format'
import { Badge, Button, Empty, Field, Icon, Input, Modal, SearchBox, cx, useConfirm, useToast } from '../components/ui'

/** A Code 128 barcode of the card code (no dashes) as SVG markup. */
function barcodeSvg(code) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  JsBarcode(svg, code, { format: 'CODE128', displayValue: false, height: 56, width: 2, margin: 0, background: '#ffffff' })
  return svg.outerHTML
}

/** Opens a printable sheet of cards, each with its code and a barcode for the Sell scanner. */
function printCards(codes, toast) {
  const w = window.open('', '_blank')
  if (!w) return toast('Allow pop-ups to print the cards.', 'error')
  const esc = (t) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])
  w.document.write(`<!doctype html><title>JacqueNgel reward cards</title>
<style>
body{font-family:system-ui,sans-serif;margin:16px;color:#2f1b0b}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
.card{border:1px dashed #8a6a52;border-radius:10px;padding:14px;break-inside:avoid}
.t{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#582318;font-weight:700}
.b{margin:8px 0 2px;background:#fff;padding:4px 10px}
.b svg{display:block;width:100%;height:56px}
.c{font:700 20px ui-monospace,monospace;letter-spacing:.06em;margin:4px 0 6px;text-align:center}
.s{font-size:12px;color:#6b5848}
</style>
<div class="grid">${codes
    .map(
      (code) =>
        `<div class="card"><div class="t">JacqueNgel Rewards</div><div class="b">${barcodeSvg(code)}</div><div class="c">${esc(formatRewardCode(code))}</div><div class="s">Every ₱100 earns 1 point · 1 point = ₱1 off</div></div>`,
    )
    .join('')}</div>`)
  w.document.close()
  w.focus()
  w.print()
}

const FILTERS = [
  ['all', 'All'],
  ['active', 'Active'],
  ['inactive', 'Inactive'],
]

const PER_PAGE = 20

/** Owner page: generate reward cards to hand out, and turn cards on or off. */
export default function Cards() {
  const cardsQ = useLive(query(collection(db, 'rewards'), orderBy('createdAt', 'asc')), [])
  const cards = cardsQ.data || []
  const notesQ = useLive(collection(db, 'rewardNotes'), [])
  const notes = useMemo(() => new Map((notesQ.data || []).map((n) => [n.id, n.note])), [notesQ.data])
  const [managing, setManaging] = useState(null) // card code
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const listTop = useRef(null)
  const [genOpen, setGenOpen] = useState(false)
  const [newCodes, setNewCodes] = useState(null)
  const toast = useToast()
  const [confirm, dialog] = useConfirm()

  const activeCount = cards.filter((c) => c.active !== false).length
  const totalPoints = cards.reduce((s, c) => s + (c.points || 0), 0)

  const shown = useMemo(() => {
    const q = cleanRewardCode(search)
    const words = search.trim().toLowerCase()
    return cards.filter((c) => {
      if (filter === 'active' && c.active === false) return false
      if (filter === 'inactive' && c.active !== false) return false
      if (!words) return true
      return (q && c.id.includes(q)) || `${c.label || ''} ${notes.get(c.id) || ''}`.toLowerCase().includes(words)
    })
  }, [cards, notes, search, filter])

  // Clamped, so a shorter list never leaves the owner on an empty page.
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE))
  const current = Math.min(page, pages)
  const from = (current - 1) * PER_PAGE
  const visible = shown.slice(from, from + PER_PAGE)
  const goTo = (n) => {
    setPage(n)
    listTop.current?.scrollIntoView({ block: 'start' })
  }

  const toggle = async (card) => {
    const turnOff = card.active !== false
    if (
      turnOff &&
      !(await confirm({
        title: `Deactivate ${formatRewardCode(card.id)}?`,
        message: `This card can't be used at checkout until you turn it back on. Its ${card.points || 0} points are kept.`,
        confirmText: 'Deactivate',
        danger: true,
      }))
    )
      return
    setRewardCardActive({ code: card.id, active: !turnOff })
      .then(() => toast(`Card ${formatRewardCode(card.id)} is now ${turnOff ? 'inactive' : 'active'}.`))
      .catch((e) => toast(`Could not update the card: ${e.code || e.message}`, 'error'))
  }

  return (
    <div className="space-y-3 px-4 pb-28 pt-3 lg:mx-auto lg:max-w-4xl lg:px-6 lg:pt-5">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Cards" value={cards.length} />
        <Stat label="Active" value={activeCount} />
        <Stat label="Points held" value={totalPoints} />
      </div>

      <SearchBox
        value={search}
        onChange={(v) => {
          setSearch(v)
          setPage(1)
        }}
        placeholder="Search code, batch or note…"
      />

      <div ref={listTop} className="flex scroll-mt-20 flex-wrap items-center gap-2 lg:scroll-mt-4">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setFilter(id)
              setPage(1)
            }}
            className={cx(
              'rounded-full px-3 py-1.5 text-sm font-semibold ring-1',
              filter === id ? 'bg-brand-700 text-on-accent ring-brand-700' : 'bg-surface text-brand-800 ring-brand-200',
            )}
          >
            {label}
          </button>
        ))}
        {shown.length > 0 && (
          <button
            onClick={() => printCards(shown.map((c) => c.id), toast)}
            className="ml-auto rounded-full bg-surface px-3 py-1.5 text-sm font-semibold text-brand-800 ring-1 ring-brand-200"
          >
            Print {shown.length === 1 ? 'this card' : `all ${shown.length}`}
          </button>
        )}
      </div>

      {cardsQ.loading && !cardsQ.data ? (
        <p className="p-6 text-center text-brand-900/50">Loading cards…</p>
      ) : shown.length === 0 ? (
        <Empty icon="wallet" title={cards.length ? 'No cards match' : 'No reward cards yet'}>
          {cards.length
            ? 'Try another search or filter.'
            : 'Tap “Generate cards” to make cards. Only cards made here can earn or use points at checkout.'}
        </Empty>
      ) : (
        <ul className="divide-y divide-brand-100 overflow-hidden rounded-2xl bg-surface ring-1 ring-brand-200/70">
          {visible.map((c) => {
            const active = c.active !== false
            return (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cx('font-mono font-semibold tracking-wide', !active && 'text-brand-900/60')}>
                      {formatRewardCode(c.id)}
                    </span>
                    <Badge tone={active ? 'ok' : 'out'}>{active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="truncate text-xs text-brand-900/60">
                    {c.label ? `${c.label} · ` : ''}
                    {c.visits ? `${c.visits} ${c.visits === 1 ? 'visit' : 'visits'} · ${peso(c.totalSpent || 0)} spent` : 'Not used yet'}
                    {c.createdAt ? ` · made ${fmtDateTime(c.createdAt)}` : ''}
                  </p>
                  {notes.get(c.id) && <p className="mt-0.5 line-clamp-2 text-sm text-brand-900/75">{notes.get(c.id)}</p>}
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold leading-tight text-brand-900">{c.points || 0}</p>
                  <p className="text-xs text-brand-900/60">+{peso(c.carry || 0)}</p>
                </div>
                <Button variant="outline" size="sm" className="min-h-10" onClick={() => setManaging(c.id)} aria-label={`Manage card ${formatRewardCode(c.id)}`}>
                  Manage
                </Button>
                <Button className="max-sm:hidden" variant="ghost" size="sm" onClick={() => printCards([c.id], toast)} aria-label={`Print card ${formatRewardCode(c.id)}`}>
                  Print
                </Button>
                <Button className="max-sm:hidden" variant={active ? 'outline' : 'secondary'} size="sm" onClick={() => toggle(c)}>
                  {active ? 'Deactivate' : 'Activate'}
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="Card pages" className="flex items-center justify-between gap-3">
          <Button variant="outline" size="sm" className="min-h-11" disabled={current === 1} onClick={() => goTo(current - 1)}>
            Previous
          </Button>
          <p className="text-center text-sm tabular-nums text-brand-900/70" aria-live="polite">
            Page {current} of {pages}
            <span className="block text-xs text-brand-900/60">
              {from + 1}–{from + visible.length} of {shown.length} cards
            </span>
          </p>
          <Button variant="outline" size="sm" className="min-h-11" disabled={current === pages} onClick={() => goTo(current + 1)}>
            Next
          </Button>
        </nav>
      )}

      <div className="h-16" />
      <div className="fixed bottom-[84px] right-4 z-30 sm:right-[calc(50%-23rem)] lg:bottom-6 lg:right-8">
        <Button size="lg" className="rounded-full ring-4 ring-brand-50" onClick={() => setGenOpen(true)}>
          <Icon name="plus" /> Generate cards
        </Button>
      </div>

      {managing && cards.some((c) => c.id === managing) && (
        <ManageCardModal
          key={managing}
          card={cards.find((c) => c.id === managing)}
          note={notes.get(managing) || ''}
          notesReady={!!notesQ.data}
          batches={[...new Set(cards.map((c) => c.label).filter(Boolean))]}
          onClose={() => setManaging(null)}
          onToggle={toggle}
        />
      )}
      <GenerateModal
        open={genOpen}
        onClose={() => setGenOpen(false)}
        existing={new Set(cards.map((c) => c.id))}
        onDone={(codes, label) => {
          setGenOpen(false)
          setNewCodes({ codes, label })
        }}
      />
      <NewCodesModal data={newCodes} onClose={() => setNewCodes(null)} />
      {dialog}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div className="rounded-2xl bg-surface p-3 ring-1 ring-brand-200/70">
      <p className="text-xs text-brand-900/60">{label}</p>
      <p className="text-xl font-semibold text-brand-900">{value}</p>
    </div>
  )
}

/** Change one card's batch name and private note; print it or turn it on or off. */
function ManageCardModal({ card, note, notesReady, batches, onClose, onToggle }) {
  const session = useSession()
  const toast = useToast()
  const [label, setLabel] = useState(card.label || '')
  const [draft, setDraft] = useState(null) // null until edited, so a late-loading note still shows
  const text = draft ?? note
  const active = card.active !== false
  const dirty = label.trim() !== (card.label || '') || text.trim() !== note

  const save = () => {
    saveRewardCardDetails({ code: card.id, label, note: text, session })
      .catch((e) => toast(`Could not save the card: ${e.code || e.message}`, 'error'))
    toast(`Card ${formatRewardCode(card.id)} updated.`)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={formatRewardCode(card.id)}
      footer={
        <div className="flex gap-2 pb-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={!dirty || !notesReady}
            onClick={() => {
              save()
              onClose()
            }}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="flex items-center gap-2 text-sm text-brand-900/70">
          <Badge tone={active ? 'ok' : 'out'}>{active ? 'Active' : 'Inactive'}</Badge>
          {card.points || 0} points · {peso(card.totalSpent || 0)} spent
        </p>
        <Field label="Batch name" hint="Changes this card only.">
          <Input value={label} maxLength={60} list="batch-list" onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Opening week" />
          <datalist id="batch-list">
            {batches.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </Field>
        <Field label="Note" hint="Only you (the owner) can see this.">
          <textarea
            className="field min-h-24 resize-y"
            maxLength={300}
            value={text}
            disabled={!notesReady}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={notesReady ? 'e.g. Given to Maria, regular customer' : 'Loading…'}
          />
        </Field>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => printCards([card.id], toast)}>
            Print card
          </Button>
          <Button
            variant={active ? 'outline' : 'secondary'}
            className="flex-1"
            onClick={() => {
              if (dirty && notesReady) save()
              onClose()
              onToggle(card)
            }}
          >
            {active ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function GenerateModal({ open, onClose, existing, onDone }) {
  const session = useSession()
  const toast = useToast()
  const [count, setCount] = useState('10')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const n = Math.floor(Number(count) || 0)
  const ok = n >= 1 && n <= 200

  const generate = async () => {
    setBusy(true)
    try {
      const codes = await generateRewardCards({ count: n, label, existing, session })
      onDone(codes, label.trim())
      setLabel('')
    } catch (e) {
      toast(`Could not make cards: ${e.code || e.message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generate reward cards"
      footer={
        <div className="pb-2">
          <Button size="lg" className="w-full" disabled={!ok || busy} onClick={generate}>
            {busy ? 'Generating…' : `Generate ${ok ? n : ''} ${n === 1 ? 'card' : 'cards'}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="How many cards" hint="Up to 200 at a time.">
          <Input type="number" inputMode="numeric" min="1" max="200" value={count} onChange={(e) => setCount(e.target.value)} />
        </Field>
        <Field label="Batch name (optional)" hint="Helps you find them later, e.g. “Opening week”.">
          <Input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <p className="text-sm text-brand-900/70">
          New cards start active with 0 points. Each gets a random code like <b>JN7K-Q4M2-XPAV</b> to print on the card. Every code starts with <b>JN</b> for JacqueNgel, and its last character catches typos.
        </p>
      </div>
    </Modal>
  )
}

function NewCodesModal({ data, onClose }) {
  const toast = useToast()
  if (!data) return null
  const pretty = data.codes.map(formatRewardCode)

  const copy = () =>
    navigator.clipboard
      .writeText(pretty.join('\n'))
      .then(() => toast('Codes copied.'))
      .catch(() => toast('Could not copy. Select the codes and copy them instead.', 'error'))

  const print = () => printCards(data.codes, toast)

  return (
    <Modal
      open
      onClose={onClose}
      title={`${pretty.length} new ${pretty.length === 1 ? 'card' : 'cards'}`}
      footer={
        <div className="flex gap-2 pb-2">
          <Button variant="outline" className="flex-1" onClick={copy}>
            Copy codes
          </Button>
          <Button className="flex-1" onClick={print}>
            Print cards
          </Button>
        </div>
      }
    >
      {data.label && <p className="mb-2 text-sm text-brand-900/60">Batch: {data.label}</p>}
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm font-semibold">
        {pretty.map((c) => (
          <li key={c} className="rounded-lg bg-brand-50 px-3 py-2 text-center ring-1 ring-brand-200">
            {c}
          </li>
        ))}
      </ul>
    </Modal>
  )
}
