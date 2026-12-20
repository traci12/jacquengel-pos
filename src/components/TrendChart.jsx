import { useEffect, useRef, useState } from 'react'
import { peso } from '../lib/format'
import { cx } from './ui'

/* Two series on one peso axis. Colours checked for colour-blind separation and
   3:1 contrast on the dark card (#1b1c21); expenses also use a dashed line. */
export const SALES_COLOR = 'var(--color-series-sales)'
export const EXPENSE_COLOR = 'var(--color-series-expenses)'

const short = (n) => {
  const a = Math.abs(n)
  if (a >= 1e6) return `₱${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`
  if (a >= 1e3) return `₱${(n / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`
  return `₱${Math.round(n)}`
}
const niceMax = (v) => {
  if (v <= 0) return 100
  const p = 10 ** Math.floor(Math.log10(v))
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
  return steps.map((s) => s * p).find((s) => s >= v) || 10 * p
}

/** buckets: [{ key, label, long, sales, expenses }] */
export default function TrendChart({ buckets }) {
  const wrap = useRef(null)
  const [w, setW] = useState(640)
  const [hover, setHover] = useState(null)
  const [table, setTable] = useState(false)
  useEffect(() => {
    if (!wrap.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [])

  const H = 240
  const pad = { l: 48, r: 74, t: 14, b: 28 }
  const iw = w - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const n = buckets.length
  const max = niceMax(Math.max(0, ...buckets.map((b) => Math.max(b.sales, b.expenses))))
  const x = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw)
  const y = (v) => pad.t + ih - (v / max) * ih
  const path = (k) => buckets.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(b[k]).toFixed(1)}`).join('')
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))))

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * w
    const i = n === 1 ? 0 : Math.round(((px - pad.l) / iw) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  // End labels: keep them apart when the two lines finish close together.
  const last = buckets[n - 1] || { sales: 0, expenses: 0 }
  let ys = y(last.sales)
  let ye = y(last.expenses)
  if (Math.abs(ys - ye) < 16) {
    const mid = (ys + ye) / 2
    const up = last.sales >= last.expenses
    ys = mid + (up ? -8 : 8)
    ye = mid + (up ? 8 : -8)
  }
  const hb = hover != null ? buckets[hover] : null

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-brand-900/75">
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden="true"><path d="M1 4h20" style={{ stroke: SALES_COLOR }} strokeWidth="2" strokeLinecap="round" /></svg>
          Sales
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden="true"><path d="M1 4h20" style={{ stroke: EXPENSE_COLOR }} strokeWidth="2" strokeDasharray="5 3" strokeLinecap="round" /></svg>
          Expenses
        </span>
        <button onClick={() => setTable((t) => !t)} className="-mr-2 ml-auto flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-100">
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>

      {table ? (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="sticky top-0 bg-surface">
              <tr className="text-left text-xs text-brand-900/50">
                <th className="pb-1 font-medium">Period</th>
                <th className="pb-1 text-right font-medium">Sales</th>
                <th className="pb-1 text-right font-medium">Expenses</th>
                <th className="pb-1 text-right font-medium">Net</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-200/60">
              {[...buckets].reverse().map((b) => (
                <tr key={b.key}>
                  <td className="py-1.5">{b.long}</td>
                  <td className="py-1.5 text-right">{peso(b.sales)}</td>
                  <td className="py-1.5 text-right">{peso(b.expenses)}</td>
                  <td className={cx('py-1.5 text-right font-semibold', b.sales - b.expenses < 0 && 'text-red-700')}>{peso(b.sales - b.expenses)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={wrap} className="relative">
          <svg
            width="100%"
            viewBox={`0 0 ${w} ${H}`}
            className="block touch-pan-y select-none"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
            role="img"
            aria-label={`Sales and expenses trend over ${n} periods`}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="stroke-brand-200" strokeWidth="1" />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" className="fill-brand-500">
                  {short(t)}
                </text>
              </g>
            ))}
            {buckets.map((b, i) =>
              i % every === 0 || i === n - 1 ? (
                <text key={b.key} x={x(i)} y={H - 8} textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize="11" className="fill-brand-500">
                  {(i === n - 1 && i % every !== 0 && n > 2) ? '' : b.label}
                </text>
              ) : null,
            )}
            {hb && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="stroke-brand-400" strokeWidth="1" />}
            <path d={path('expenses')} fill="none" style={{ stroke: EXPENSE_COLOR }} strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" />
            <path d={path('sales')} fill="none" style={{ stroke: SALES_COLOR }} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {n === 1 && (
              <>
                <circle cx={x(0)} cy={y(last.sales)} r="4" style={{ fill: SALES_COLOR }} className="stroke-surface" strokeWidth="2" />
                <circle cx={x(0)} cy={y(last.expenses)} r="4" style={{ fill: EXPENSE_COLOR }} className="stroke-surface" strokeWidth="2" />
              </>
            )}
            {hb && (
              <>
                <circle cx={x(hover)} cy={y(hb.expenses)} r="5" style={{ fill: EXPENSE_COLOR }} className="stroke-surface" strokeWidth="2" />
                <circle cx={x(hover)} cy={y(hb.sales)} r="5" style={{ fill: SALES_COLOR }} className="stroke-surface" strokeWidth="2" />
              </>
            )}
            <text x={x(n - 1) + 8} y={ys + 4} fontSize="12" fontWeight="600" className="fill-brand-900">Sales</text>
            <text x={x(n - 1) + 8} y={ye + 4} fontSize="12" fontWeight="600" className="fill-brand-900">Expenses</text>
          </svg>
          {hb && (
            <div
              className="pointer-events-none absolute top-1 z-10 w-44 rounded-xl bg-toast px-3 py-2 text-xs shadow-lg ring-1 ring-white/10"
              style={{
                left: `${Math.min(Math.max(((x(hover) / w) * 100), 0), 100)}%`,
                transform: x(hover) > w / 2 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)',
              }}
            >
              <p className="mb-1 font-semibold text-white">{hb.long}</p>
              <p className="flex items-center justify-between gap-2 text-white/85">
                <span className="flex items-center gap-1.5"><i className="h-0.5 w-3 rounded" style={{ background: SALES_COLOR }} />Sales</span>
                <b className="tabular-nums text-white">{peso(hb.sales)}</b>
              </p>
              <p className="flex items-center justify-between gap-2 text-white/85">
                <span className="flex items-center gap-1.5"><i className="h-0.5 w-3 rounded" style={{ background: EXPENSE_COLOR }} />Expenses</span>
                <b className="tabular-nums text-white">{peso(hb.expenses)}</b>
              </p>
              <p className="mt-1 flex justify-between border-t border-white/10 pt-1 text-white/85">
                <span>Net</span>
                <b className="tabular-nums text-white">{peso(hb.sales - hb.expenses)}</b>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
