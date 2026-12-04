"use client";

import { useState } from "react";

/**
 * Two small, dependency-free charts for the reports page. Single series, so
 * one hue (the accent) and no legend box: the section title names the data.
 * Thin marks (<=24px, 4px rounded data-end, square at the baseline, 2px gaps),
 * hairline grid, a hover/focus tooltip on every mark, and a table view.
 */

const inrCompact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const rupees = (paise: number) => inr.format(paise / 100);
const rupeesCompact = (paise: number) => inrCompact.format(paise / 100);

/** Clean axis max + ticks (1/2/5 × 10^k). */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

export interface DayPoint {
  day: string; // yyyy-mm-dd
  orders: number;
  revenue_paise: number;
}

const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function RevenueColumns({ data }: { data: DayPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(...data.map((d) => d.revenue_paise), 0));
  const top = ticks[ticks.length - 1] || 1;
  const H = 180;
  const hot = active !== null ? data[active] : null;

  return (
    <div>
      <div className="relative flex" style={{ height: H + 24 }}>
        {/* y axis */}
        <div className="relative w-14 shrink-0 text-right text-[11px] tabular-nums text-steel" style={{ height: H }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2" style={{ top: H - (t / top) * H }}>
              {rupeesCompact(t)}
            </span>
          ))}
        </div>
        <div className="relative flex-1" style={{ height: H }}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 h-px bg-[#ece9e3]" style={{ top: H - (t / top) * H }} aria-hidden />
          ))}
          <div className="absolute inset-0 flex items-end gap-[2px]" role="list" aria-label="Revenue per day, last 30 days">
            {data.map((d, i) => (
              <div
                key={d.day}
                role="listitem"
                tabIndex={0}
                aria-label={`${dayLabel(d.day)}: ${rupees(d.revenue_paise)}, ${d.orders} orders`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="group relative flex h-full flex-1 cursor-default items-end justify-center outline-none"
              >
                {d.revenue_paise > 0 && (
                  <div
                    className={`w-full max-w-[24px] rounded-t-[4px] transition-opacity ${active === null || active === i ? "opacity-100" : "opacity-40"}`}
                    style={{ height: Math.max(2, (d.revenue_paise / top) * H), background: "var(--color-accent)" }}
                  />
                )}
                <span className="absolute inset-x-0 bottom-0 h-0.5 rounded group-focus-visible:bg-ink" aria-hidden />
              </div>
            ))}
          </div>
          {hot && active !== null && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg"
              style={{ left: `${((active + 0.5) / data.length) * 100}%`, top: 0 }}
              role="status"
            >
              <p className="font-semibold">{dayLabel(hot.day)}</p>
              <p className="tabular-nums">{rupees(hot.revenue_paise)}</p>
              <p className="text-steel">
                {hot.orders} order{hot.orders === 1 ? "" : "s"}
              </p>
            </div>
          )}
          <div className="absolute inset-x-0 h-px bg-[#d5d1c8]" style={{ top: H }} aria-hidden />
          <div className="absolute inset-x-0 flex justify-between text-[11px] text-steel" style={{ top: H + 6 }}>
            <span>{data[0] && dayLabel(data[0].day)}</span>
            <span>{data[Math.floor(data.length / 2)] && dayLabel(data[Math.floor(data.length / 2)].day)}</span>
            <span>{data.length > 0 && dayLabel(data[data.length - 1].day)}</span>
          </div>
        </div>
      </div>
      <TableView
        caption="Revenue per day"
        head={["Day", "Orders", "Revenue"]}
        rows={data.filter((d) => d.orders > 0).map((d) => [dayLabel(d.day), String(d.orders), rupees(d.revenue_paise)])}
        empty="No paid orders in the last 30 days."
      />
    </div>
  );
}

export interface DivisionRow {
  division: string;
  orders: number;
  units: number;
  revenue_paise: number;
}

/** Product-family throughput: ranked horizontal bars, value at the tip. */
export function DivisionBars({ rows }: { rows: DivisionRow[] }) {
  const [active, setActive] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) => b.revenue_paise - a.revenue_paise || b.orders - a.orders);
  const max = Math.max(...sorted.map((r) => r.revenue_paise), 1);
  return (
    <div>
      <ul className="space-y-3">
        {sorted.map((r) => (
          <li
            key={r.division}
            tabIndex={0}
            onMouseEnter={() => setActive(r.division)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(r.division)}
            onBlur={() => setActive(null)}
            className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ink"
            aria-label={`${r.division}: ${rupees(r.revenue_paise)}, ${r.orders} orders, ${r.units} units`}
          >
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">{r.division}</span>
              <span className="text-xs text-steel">
                {active === r.division ? `${r.orders} orders · ${r.units.toLocaleString("en-IN")} units` : `${r.orders} orders`}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-4 flex-1">
                {r.revenue_paise > 0 && (
                  <div
                    className="h-4 rounded-r-[4px] transition-opacity"
                    style={{
                      width: `${Math.max(1, (r.revenue_paise / max) * 100)}%`,
                      background: "var(--color-accent)",
                      opacity: active === null || active === r.division ? 1 : 0.4,
                    }}
                  />
                )}
              </div>
              <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums">{rupees(r.revenue_paise)}</span>
            </div>
          </li>
        ))}
      </ul>
      <TableView
        caption="Throughput by product family"
        head={["Product family", "Orders", "Units", "Revenue"]}
        rows={sorted.map((r) => [r.division, String(r.orders), r.units.toLocaleString("en-IN"), rupees(r.revenue_paise)])}
        empty="No paid orders yet."
      />
    </div>
  );
}

function TableView({ caption, head, rows, empty }: { caption: string; head: string[]; rows: string[][]; empty: string }) {
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer text-steel hover:text-ink">Show as table</summary>
      {rows.length === 0 ? (
        <p className="mt-2 text-steel">{empty}</p>
      ) : (
        <table className="mt-2 w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-xs uppercase tracking-wider text-steel">
            <tr>
              {head.map((h, i) => (
                <th key={h} className={`py-1 ${i > 0 ? "text-right" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]} className="border-t border-line">
                {r.map((c, i) => (
                  <td key={i} className={`py-1 ${i > 0 ? "text-right tabular-nums" : ""}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
