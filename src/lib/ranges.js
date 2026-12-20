import { dayKey, startOfManilaDay } from './format'

/** Date ranges as Manila day keys (YYYY-MM-DD). `end` is exclusive; none = up to now. */
const daysAgo = (n) => dayKey(startOfManilaDay(n))
const monthStart = (offset = 0) => {
  const k = dayKey()
  let y = Number(k.slice(0, 4))
  let m = Number(k.slice(5, 7)) - 1 + offset
  y += Math.floor(m / 12)
  m = ((m % 12) + 12) % 12
  return `${y}-${String(m + 1).padStart(2, '0')}-01`
}

export const RANGES = [
  { id: 'today', label: 'Today', start: () => daysAgo(0) },
  { id: 'yesterday', label: 'Yesterday', start: () => daysAgo(1), end: () => daysAgo(0) },
  { id: '7d', label: '7 days', start: () => daysAgo(6) },
  { id: '30d', label: '30 days', start: () => daysAgo(29) },
  { id: 'month', label: 'This month', start: () => monthStart(0) },
  { id: 'lastMonth', label: 'Last month', start: () => monthStart(-1), end: () => monthStart(0) },
  { id: 'year', label: 'This year', start: () => `${dayKey().slice(0, 4)}-01-01` },
  { id: 'all', label: 'All time', start: () => '2020-01-01' },
]

export const resolveRange = (id) => {
  const r = RANGES.find((x) => x.id === id) || RANGES[0]
  return { ...r, startKey: r.start(), endKey: r.end?.() || null }
}

export const keyToDate = (key) => new Date(`${key}T00:00:00+08:00`)
export const inRange = (key, startKey, endKey) => key >= startKey && (!endKey || key < endKey)

/** Every day key from `from` to `to` inclusive. */
export function dayKeysBetween(from, to) {
  const out = []
  let t = keyToDate(from).getTime() + 12 * 3600000
  const last = keyToDate(to).getTime() + 12 * 3600000
  while (t <= last && out.length < 4000) {
    out.push(dayKey(new Date(t)))
    t += 86400000
  }
  return out
}

/** Every month key (YYYY-MM) from `from` to `to` inclusive. */
export function monthKeysBetween(from, to) {
  const out = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  const ty = Number(to.slice(0, 4))
  const tm = Number(to.slice(5, 7))
  while ((y < ty || (y === ty && m <= tm)) && out.length < 600) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}
