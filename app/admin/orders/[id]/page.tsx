import Link from "next/link";
import { notFound } from "next/navigation";
import Notice from "@/components/Notice";
import ProofHistory, { ProofBadge, type ProofRow } from "@/components/ProofHistory";
import ProofPreview from "@/components/ProofPreview";
import StatusStepper from "@/components/StatusStepper";
import Timeline, { type HistoryRow } from "@/components/Timeline";
import { requireAdmin } from "@/lib/auth/roles";
import { configSummary, optionLabels } from "@/lib/catalogue/describe";
import { DesignDocSchema } from "@/lib/design/schema";
import { STAFF_MOVES, STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";
import { signedUrl } from "@/lib/storage/signed";
import { formatPaise } from "@/lib/utils/money";
import { advance, createFirstProof, regenerateFiles, setArchived } from "./actions";
import SubmitButton from "@/components/SubmitButton";

// generating print files for big CSV jobs can take a while
export const maxDuration = 300;

const MOVE_LABEL: Record<string, string> = {
  "order>artwork": "Start artwork",
  "artwork>proof": "Send new proof (from the current design)",
  "proof>artwork": "Withdraw proof for rework",
  "production>completed": "Mark completed",
};

export default async function AdminOrder({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; error?: string }>;
}) {
  const { id } = await params;
  const { msg, error } = await searchParams;
  const { supabase } = await requireAdmin();

  const { data: order } = await supabase
    .from("orders")
    .select(
      "id, order_number, user_id, status, payment_status, archived, subtotal_paise, discount_paise, vat_paise, total_paise, created_at, paid_at, completed_at, reorder_of, stripe_session_id, order_items(id, quantity, unit_price_paise, config, design_id, csv_path, csv_rows, products(name, dpi, bleed_mm, divisions(name)))",
    )
    .eq("id", id)
    .single();
  if (!order) notFound();
  const item = order.order_items?.[0];
  const product = item?.products as unknown as { name: string; dpi: number; bleed_mm: number; divisions: { name: string } | null } | null;

  const [{ data: customer }, { data: proofs }, { data: files }, { data: history }, labels, { data: original }] = await Promise.all([
    supabase.from("profiles").select("full_name, email, company, phone").eq("id", order.user_id).single(),
    item
      ? supabase
          .from("proofs")
          .select("id, version, status, customer_note, created_at, preview_path, design_snapshot, approval_logs(id, action, actor_id, note, created_at)")
          .eq("order_item_id", item.id)
          .order("version", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    item
      ? supabase.from("production_files").select("id, kind, storage_path, created_at").eq("order_item_id", item.id).order("kind")
      : Promise.resolve({ data: [] as never[] }),
    supabase.from("order_status_history").select("id, from_status, to_status, note, created_at, changed_by").eq("order_id", id).order("created_at", { ascending: false }),
    optionLabels(supabase, item ? [item.config] : []),
    order.reorder_of ? supabase.from("orders").select("id, order_number").eq("id", order.reorder_of).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  // names for the approval log ("who approved which version")
  const actorIds = [...new Set((proofs ?? []).flatMap((p) => (p.approval_logs ?? []).map((l: { actor_id: string | null }) => l.actor_id)).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length ? await supabase.from("profiles").select("id, email, role").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, `${a.email ?? a.id.slice(0, 8)}${a.role === "admin" ? " (staff)" : ""}`]));

  const latest = proofs?.[0];
  const previewUrl = await signedUrl(supabase, "previews", latest?.preview_path);
  const csvUrl = await signedUrl(supabase, "uploads", item?.csv_path, 600, `${order.order_number}-variable-data.csv`);
  const snapshot = DesignDocSchema.safeParse(latest?.design_snapshot);
  const status = order.status as OrderStatus;
  const unlocked = latest?.status === "approved";
  const moves = STAFF_MOVES.filter(([from]) => from === status);
  const needsFirstProof = order.payment_status === "paid" && !latest && (status === "order" || status === "artwork");

  return (
    <main>
      <Link href="/admin" className="text-sm text-steel hover:text-ink">
        ← Jobs
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">{order.order_number}</h1>
          <p className="text-sm text-steel">
            {product?.divisions?.name} · placed {new Date(order.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
            {order.paid_at && ` · paid ${new Date(order.paid_at).toLocaleDateString("en-IN")}`}
            {original && (
              <>
                {" "}· repeat of{" "}
                <Link href={`/admin/orders/${original.id}`} className="underline">
                  {original.order_number}
                </Link>
              </>
            )}
            {order.archived && " · archived"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {order.payment_status === "paid" && (
            <a href={`/api/orders/${id}/invoice`} className="rounded-full border border-line bg-white px-4 py-2 font-semibold hover:border-ink">
              Invoice
            </a>
          )}
          <Link href={`/dashboard/orders/${id}`} className="rounded-full border border-line bg-white px-4 py-2 font-semibold hover:border-ink">
            Customer view
          </Link>
        </div>
      </div>
      <Notice msg={msg} error={error} />

      <section className="mt-6 rounded-2xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatusStepper status={status} />
          {unlocked ? (
            <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800">● Ready for production: files unlocked</span>
          ) : (
            <span className="rounded-full bg-paper px-3 py-1 text-xs font-semibold text-steel">○ Files locked until the customer approves</span>
          )}
        </div>
        {(moves.length > 0 || needsFirstProof) && (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
            {needsFirstProof ? (
              <form action={createFirstProof.bind(null, id)}>
                <SubmitButton pendingText="Rendering proof…" className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink">Send proof v1 to customer</SubmitButton>
              </form>
            ) : (
              moves.map(([from, to]) => (
                <form key={to} action={advance.bind(null, id, to)} className="flex flex-wrap items-center gap-2">
                  <input name="note" maxLength={500} placeholder="Note to customer (optional)" className="w-64 rounded-lg border border-line px-3 py-2 text-sm" />
                  <SubmitButton pendingText="Updating job…" className={`rounded-full px-4 py-2 text-sm font-semibold ${to === "completed" || to === "proof" ? "bg-accent text-accent-ink" : "border border-ink"}`}>
                    {MOVE_LABEL[`${from}>${to}`] ?? `Move to ${STATUS_LABELS[to]}`}
                  </SubmitButton>
                </form>
              ))
            )}
          </div>
        )}
        {status === "proof" && <p className="mt-3 text-xs text-steel">Waiting for the customer: only they can approve a proof.</p>}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          <section className="rounded-2xl border border-line bg-white p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl">Production files</h2>
              {unlocked && (
                <form action={regenerateFiles.bind(null, id)}>
                  <SubmitButton pendingText="Rendering print files…" className="rounded-full border border-ink px-4 py-2 text-sm font-semibold">{files?.length ? "Regenerate" : "Generate files"}</SubmitButton>
                </form>
              )}
            </div>
            {!unlocked ? (
              <p className="text-sm text-steel">Locked. Print-ready files are created the moment the customer approves a proof.</p>
            ) : files?.length ? (
              <ul className="divide-y divide-line">
                {files.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="min-w-0">
                      <span className="mr-2 rounded bg-ink px-1.5 py-0.5 font-mono text-[10px] uppercase text-paper">{f.kind}</span>
                      <span className="break-all font-mono text-xs">{f.storage_path}</span>
                    </span>
                    <a href={`/api/admin/files/${f.id}`} className="text-sm font-semibold text-accent">
                      Download
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-steel">Approved, but no files yet. Generate them.</p>
            )}
            {product && (
              <p className="mt-3 text-xs text-steel">
                Spec: {product.dpi} DPI · {Number(product.bleed_mm)} mm bleed · PDF with TrimBox/BleedBox · fonts embedded
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-white p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl">{latest ? `Proof v${latest.version}` : "Proof"}</h2>
              {latest && <ProofBadge status={latest.status} />}
            </div>
            {latest ? (
              <ProofPreview url={previewUrl} path={latest.preview_path} version={latest.version} />
            ) : (
              <p className="text-sm text-steel">No proof yet.</p>
            )}
            {snapshot.success && snapshot.data.artwork && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Uploaded PDF artwork ({snapshot.data.artwork.name}): pre-press check the bleed and fonts.
              </p>
            )}
            <h3 className="mb-3 mt-6 font-semibold">Approval log</h3>
            <ProofHistory proofs={(proofs ?? []) as ProofRow[]} who={(a) => (a ? actorName.get(a) ?? "customer" : "system")} />
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-2xl border border-line bg-white p-6">
            <h2 className="font-display text-xl">Customer</h2>
            <p className="mt-2 font-semibold">{customer?.full_name || "—"}</p>
            {customer?.company && <p className="text-sm">{customer.company}</p>}
            <p className="text-sm text-steel">{customer?.email}</p>
            {customer?.phone && <p className="text-sm text-steel">{customer.phone}</p>}
          </section>

          <section className="rounded-2xl border border-line bg-white p-6">
            <h2 className="font-display text-xl">{product?.name ?? "Item"}</h2>
            {item && <p className="mt-1 text-sm text-steel">{configSummary(item.config, labels, item.quantity)}</p>}
            {item?.csv_rows && (
              <p className="mt-2 text-sm">
                Variable data: {item.csv_rows} rows{" "}
                {csvUrl && (
                  <a href={csvUrl} className="font-semibold text-accent">
                    CSV ↓
                  </a>
                )}
              </p>
            )}
            <dl className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between text-steel">
                <dt>Subtotal</dt>
                <dd>{formatPaise(order.subtotal_paise)}</dd>
              </div>
              {order.discount_paise > 0 && (
                <div className="flex justify-between text-green-700">
                  <dt>Discount</dt>
                  <dd>−{formatPaise(order.discount_paise)}</dd>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <dt>Total ({order.payment_status})</dt>
                <dd>{formatPaise(order.total_paise)}</dd>
              </div>
              <p className="text-xs text-steel">GST included: {formatPaise(order.vat_paise)}</p>
            </dl>
          </section>

          <section className="rounded-2xl border border-line bg-white p-6">
            <h2 className="mb-4 font-display text-xl">History</h2>
            <Timeline rows={(history ?? []) as HistoryRow[]} />
          </section>

          {(status === "completed" || order.archived) && (
            <form action={setArchived.bind(null, id, !order.archived)}>
              <SubmitButton pendingText="Saving…" className="w-full rounded-full border border-line bg-white py-2.5 text-sm font-semibold hover:border-ink">
                {order.archived ? "Restore from archive" : "Move to archive"}
              </SubmitButton>
            </form>
          )}
        </aside>
      </div>
    </main>
  );
}
