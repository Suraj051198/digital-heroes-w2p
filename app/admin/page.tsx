import Link from "next/link";
import { requireAdmin } from "@/lib/auth/roles";
import { ORDER_STATUSES, STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";
import { formatPaise } from "@/lib/utils/money";

interface Job {
  id: string;
  order_number: string;
  status: OrderStatus;
  payment_status: string;
  total_paise: number;
  created_at: string;
  reorder_of: string | null;
  customer_name: string | null;
  customer_email: string | null;
  product_name: string | null;
  division_name: string | null;
  quantity: number | null;
  has_csv: boolean;
  proof_version: number | null;
  proof_status: "pending" | "changes_requested" | "approved" | null;
  files_unlocked: boolean;
  file_count: number;
}

type Search = { q?: string; status?: string; division?: string; from?: string; to?: string; ready?: string; archived?: string };

const isDate = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

/** Searchable job database: filter by status, customer, date and product type. */
export default async function Jobs({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const status = ORDER_STATUSES.includes(sp.status as OrderStatus) ? (sp.status as OrderStatus) : null;

  const { data: divisionRows } = await supabase.from("divisions").select("slug, name").order("sort_order");
  const divisions = divisionRows ?? [];
  const [{ data, error }, { data: counts }] = await Promise.all([
    supabase.rpc("admin_search_orders", {
      p_q: sp.q?.trim().slice(0, 80) || null,
      p_status: status,
      p_division: divisions.some((d) => d.slug === sp.division) ? sp.division : null,
      p_from: isDate(sp.from),
      p_to: isDate(sp.to),
      p_archived: sp.archived === "1",
      p_ready_only: sp.ready === "1",
      p_limit: 200,
    }),
    supabase.from("orders").select("status").eq("archived", false),
  ]);
  const jobs = (data ?? []) as Job[];
  const byStatus = new Map<string, number>();
  for (const o of counts ?? []) byStatus.set(o.status, (byStatus.get(o.status) ?? 0) + 1);

  const field = "rounded-lg border border-line bg-white px-3 py-2 text-sm";
  const qs = (patch: Partial<Search>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/admin?${p.toString()}`;
  };

  return (
    <main>
      <h1 className="font-display text-4xl">Jobs</h1>

      {/* pipeline strip: each stage is a filter */}
      <ol className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Pipeline">
        {ORDER_STATUSES.map((s, i) => (
          <li key={s}>
            <Link
              href={status === s ? qs({ status: undefined }) : qs({ status: s })}
              aria-current={status === s ? "true" : undefined}
              className={`tile block rounded-xl border p-3 ${status === s ? "border-accent bg-accent text-accent-ink" : "border-line bg-white hover:border-ink"}`}
            >
              <span className={`font-mono text-[10px] ${status === s ? "text-accent-ink/80" : "text-steel"}`}>
                {String(i + 1).padStart(2, "0")} · {STATUS_LABELS[s].toUpperCase()}
              </span>
              <span className="mt-1 block font-display text-2xl tabular-nums">{byStatus.get(s) ?? 0}</span>
            </Link>
          </li>
        ))}
      </ol>

      <form className="mt-5 grid gap-2 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]" role="search">
        <input name="q" defaultValue={sp.q} placeholder="Order no., customer, email or product" className={field} aria-label="Search" />
        <select name="status" defaultValue={status ?? ""} className={field} aria-label="Status">
          <option value="">Any status</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select name="division" defaultValue={sp.division ?? ""} className={field} aria-label="Product type">
          <option value="">All products</option>
          {divisions.map((d) => (
            <option key={d.slug} value={d.slug}>
              {d.name}
            </option>
          ))}
        </select>
        <input type="date" name="from" defaultValue={sp.from} className={field} aria-label="From date" />
        <input type="date" name="to" defaultValue={sp.to} className={field} aria-label="To date" />
        <button className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper">Filter</button>
        <div className="flex flex-wrap gap-4 text-sm sm:col-span-2 lg:col-span-6">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="ready" value="1" defaultChecked={sp.ready === "1"} /> Files unlocked only
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="archived" value="1" defaultChecked={sp.archived === "1"} /> Archive
          </label>
          <Link href="/admin" className="ml-auto text-steel hover:text-ink">
            Clear
          </Link>
        </div>
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">
          Search failed: {error.message}. Has supabase/migrations/0002_ops.sql been run?
        </p>
      )}

      <p className="mt-6 text-sm text-steel">
        {jobs.length} job{jobs.length === 1 ? "" : "s"}
        {sp.archived === "1" ? " in the archive" : ""}
      </p>
      <div className="mt-2 overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wider text-steel">
            <tr>
              <th className="p-3">Order</th>
              <th className="p-3">Customer</th>
              <th className="p-3">Product</th>
              <th className="p-3">Stage</th>
              <th className="p-3">Proof</th>
              <th className="p-3">Files</th>
              <th className="p-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id} className="border-b border-line last:border-0 hover:bg-paper">
                <td className="p-3">
                  <Link href={`/admin/orders/${j.id}`} className="font-semibold hover:text-accent">
                    {j.order_number}
                  </Link>
                  <p className="text-xs text-steel">
                    {new Date(j.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                    {j.reorder_of ? " · repeat" : ""}
                  </p>
                </td>
                <td className="p-3">
                  <p>{j.customer_name || "—"}</p>
                  <p className="text-xs text-steel">{j.customer_email}</p>
                </td>
                <td className="p-3">
                  <p>{j.product_name}</p>
                  <p className="text-xs text-steel">
                    {j.quantity} pcs{j.has_csv ? " · CSV" : ""}
                  </p>
                </td>
                <td className="p-3">
                  <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold">{STATUS_LABELS[j.status]}</span>
                  {j.payment_status !== "paid" && <p className="mt-1 text-xs text-steel">{j.payment_status}</p>}
                </td>
                <td className="p-3 text-xs">{j.proof_version ? `v${j.proof_version} · ${j.proof_status?.replace("_", " ")}` : "—"}</td>
                <td className="p-3">
                  {j.files_unlocked ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">
                      ● Ready{j.file_count ? ` · ${j.file_count}` : " · generate"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-steel" title="Locked until the customer approves a proof">
                      ○ Locked
                    </span>
                  )}
                </td>
                <td className="p-3 text-right font-semibold tabular-nums">{formatPaise(j.total_paise)}</td>
              </tr>
            ))}
            {jobs.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-steel">
                  No jobs match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
