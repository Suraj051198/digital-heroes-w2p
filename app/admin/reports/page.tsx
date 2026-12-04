import { DivisionBars, RevenueColumns, type DayPoint, type DivisionRow } from "@/components/admin/Charts";
import { requireAdmin } from "@/lib/auth/roles";
import { ORDER_STATUSES, STATUS_LABELS } from "@/lib/orders/pipeline";
import { formatPaise } from "@/lib/utils/money";

interface Report {
  paid_orders: number;
  revenue_paise: number;
  avg_order_paise: number;
  gst_paise: number;
  discount_paise: number;
  open_jobs: number;
  awaiting_proof: number;
  completed_orders: number;
  reorders: number;
  unpaid_quotes: number;
  by_status: Record<string, number>;
  by_division: DivisionRow[];
  daily: DayPoint[];
}

/** Reports & analytics: totals for orders, revenue and product-family throughput. */
export default async function Reports() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("admin_report");
  if (error || !data) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
        Report failed: {error?.message ?? "no data"}. Has supabase/migrations/0002_ops.sql been run?
      </p>
    );
  }
  const r = data as Report;
  const last30 = r.daily.reduce((s, d) => s + Number(d.revenue_paise), 0);
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;

  return (
    <main className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Reports</h1>
          <p className="text-sm text-steel">Paid orders only. Amounts include GST.</p>
        </div>
        <form action="/api/admin/export/xero" className="flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3 text-sm">
          <label>
            <span className="block text-xs text-steel">From</span>
            <input type="date" name="from" defaultValue={monthStart} className="rounded-lg border border-line px-2 py-1.5" />
          </label>
          <label>
            <span className="block text-xs text-steel">To</span>
            <input type="date" name="to" defaultValue={today} className="rounded-lg border border-line px-2 py-1.5" />
          </label>
          <button className="rounded-full bg-ink px-4 py-2 font-semibold text-paper">Export for Xero (CSV)</button>
        </form>
      </div>

      <section className="grid gap-4 lg:grid-cols-[1.2fr_2fr]">
        <div className="rounded-2xl border border-line bg-white p-6">
          <p className="text-sm text-steel">Revenue</p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">{formatPaise(r.revenue_paise)}</p>
          <p className="mt-2 text-sm text-steel">
            {formatPaise(last30)} in the last 30 days · {formatPaise(r.gst_paise)} GST collected
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Paid orders" value={r.paid_orders.toLocaleString("en-IN")} />
          <Tile label="Average order" value={formatPaise(r.avg_order_paise)} />
          <Tile label="Open jobs" value={String(r.open_jobs)} />
          <Tile label="Awaiting proof approval" value={String(r.awaiting_proof)} />
          <Tile label="Completed" value={String(r.completed_orders)} />
          <Tile label="Repeat orders" value={String(r.reorders)} />
          <Tile label="Volume discounts given" value={formatPaise(r.discount_paise)} />
          <Tile label="Unpaid quotes" value={String(r.unpaid_quotes)} />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-white p-6">
          <h2 className="font-display text-xl">Revenue per day</h2>
          <p className="mb-4 text-sm text-steel">Last 30 days</p>
          <RevenueColumns data={r.daily.map((d) => ({ ...d, orders: Number(d.orders), revenue_paise: Number(d.revenue_paise) }))} />
        </section>
        <section className="rounded-2xl border border-line bg-white p-6">
          <h2 className="font-display text-xl">Product-family throughput</h2>
          <p className="mb-4 text-sm text-steel">Revenue by division, all time</p>
          <DivisionBars
            rows={r.by_division.map((d) => ({ ...d, orders: Number(d.orders), units: Number(d.units), revenue_paise: Number(d.revenue_paise) }))}
          />
        </section>
      </div>

      <section className="rounded-2xl border border-line bg-white p-6">
        <h2 className="font-display text-xl">Orders by stage</h2>
        <dl className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
          {ORDER_STATUSES.map((s) => (
            <div key={s} className="rounded-xl bg-paper p-3">
              <dt className="text-xs text-steel">{STATUS_LABELS[s]}</dt>
              <dd className="mt-1 text-2xl font-semibold">{r.by_status[s] ?? 0}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs text-steel">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
}
