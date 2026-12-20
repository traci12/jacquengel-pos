import { peso } from '../lib/format'
import { cx } from './ui'

/** Spending by kind: name, amount and share on one line, a full-width bar below.
    Stacked so it fits a 320px phone. With `onPick`, rows act as filter toggles. */
export default function KindBars({ rows, total, active, onPick }) {
  const max = rows[0]?.amount || 1
  return (
    <div className="space-y-1">
      {rows.map((c) => {
        const on = active === c.id
        const inner = (
          <>
            <span className="flex items-baseline gap-2 text-sm">
              <span className={cx('min-w-0 flex-1 truncate', on ? 'font-semibold text-brand-900' : 'text-brand-900/75')}>{c.label}</span>
              <span className="font-semibold tabular-nums text-brand-900">{peso(c.amount)}</span>
              <span className="w-9 text-right text-xs tabular-nums text-brand-900/60">
                {total ? Math.round((c.amount / total) * 100) : 0}%
              </span>
            </span>
            <span className="mt-1 block h-2 overflow-hidden rounded-full bg-brand-100">
              <span className="block h-full rounded-full bg-series-expenses" style={{ width: `${(c.amount / max) * 100}%` }} />
            </span>
          </>
        )
        return onPick ? (
          <button
            key={c.id}
            onClick={() => onPick(c.id)}
            aria-pressed={on}
            className={cx('block w-full rounded-xl px-2 py-2 text-left', on ? 'bg-tint-100 ring-1 ring-tint-200' : 'hover:bg-brand-100')}
          >
            {inner}
          </button>
        ) : (
          <div key={c.id} className="px-2 py-1.5">
            {inner}
          </div>
        )
      })}
    </div>
  )
}
