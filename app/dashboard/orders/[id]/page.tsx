import Link from "next/link";
import { notFound } from "next/navigation";
import Notice from "@/components/Notice";
import ProofHistory, { ProofBadge, type ProofRow } from "@/components/ProofHistory";
import ProofPreview from "@/components/ProofPreview";
import SiteHeader from "@/components/SiteHeader";
import StatusStepper from "@/components/StatusStepper";
import Timeline, { type HistoryRow } from "@/components/Timeline";
import { requireUser } from "@/lib/auth/roles";
import { configSummary, optionLabels } from "@/lib/catalogue/describe";
import type { OrderStatus } from "@/lib/orders/pipeline";
import { signedUrl } from "@/lib/storage/signed";
import { formatPaise } from "@/lib/utils/money";
import { approveProof, reorder, requestChanges, resumePayment, submitRevision } from "./actions";
import SubmitButton from "@/components/SubmitButton";

// approving a proof renders the print files (CSV jobs can take a while)
export const maxDuration = 300;

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; msg?: string; error?: string }>;
}) {
  const { id } = await params;
  const { paid, msg, error } = await searchParams;
  const { supabase, user, role } = await requireUser();

  const { data: order } = await supabase
    .from("orders")
    .select(
      "id, order_number, status, payment_status, subtotal_paise, discount_paise, vat_paise, total_paise, created_at, paid_at, reorder_of, order_items(id, quantity, unit_price_paise, line_total_paise, config, design_id, csv_rows, products(name))",
    )
    .eq("id", id)
    .single();
  if (!order) notFound();

  const item = order.order_items?.[0];
  const [{ data: proofs }, { data: history }, labels, { data: original }] = await Promise.all([
    item
      ? supabase
          .from("proofs")
          .select("id, version, status, customer_note, created_at, preview_path, approval_logs(id, action, actor_id, note, created_at)")
          .eq("order_item_id", item.id)
          .order("version", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    supabase.from("order_status_history").select("id, from_status, to_status, note, created_at").eq("order_id", id).order("created_at", { ascending: false }),
    optionLabels(supabase, item ? [item.config] : []),
    order.reorder_of
      ? supabase.from("orders").select("id, order_number").eq("id", order.reorder_of).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const latest = proofs?.[0] as (ProofRow & { preview_path: string | null }) | undefined;
  const previewUrl = await signedUrl(supabase, "previews", latest?.preview_path);
  const status = order.status as OrderStatus;
  const awaitingApproval = status === "proof" && latest?.status === "pending";
  const revising = status === "artwork" && latest?.status === "changes_requested";
  const canReorder = order.payment_status === "paid" && (status === "production" || status === "completed");
  const productName = (item?.products as unknown as { name: string } | null)?.name ?? (item?.config as { productName?: string })?.productName;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
        <Link href={role === "admin" ? `/admin/orders/${id}` : "/dashboard"} className="text-sm text-steel hover:text-ink">
          ← {role === "admin" ? "Staff view" : "My orders"}
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-steel">Order</p>
            <h1 className="font-display text-4xl">{order.order_number}</h1>
            <p className="text-sm text-steel">
              Placed {new Date(order.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
              {original && (
                <>
                  {" "}· repeat of{" "}
                  <Link href={`/dashboard/orders/${original.id}`} className="underline">
                    {original.order_number}
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {order.payment_status === "paid" && (
              <a href={`/api/orders/${id}/invoice`} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-ink">
                Download invoice
              </a>
            )}
            {canReorder && (
              <form action={reorder.bind(null, id)}>
                <SubmitButton pendingText="Opening checkout…" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">Reorder in one click</SubmitButton>
              </form>
            )}
            {status === "quote" && order.payment_status === "unpaid" && (
              <form action={resumePayment.bind(null, id)}>
                <SubmitButton pendingText="Opening checkout…" className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink">Complete payment</SubmitButton>
              </form>
            )}
          </div>
        </div>

        {paid && order.payment_status === "paid" && !msg && (
          <Notice msg={status === "proof" ? "Payment received. Your proof is ready below." : "Payment received. Thank you!"} />
        )}
        <Notice msg={msg} error={error} />

        <div className="mt-6">
          <StatusStepper status={status} />
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            {latest ? (
              <section className="rounded-2xl border border-line bg-white p-6" aria-labelledby="proof-h">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 id="proof-h" className="font-display text-2xl">
                    Proof v{latest.version}
                  </h2>
                  <ProofBadge status={latest.status} />
                </div>
                <ProofPreview url={previewUrl} path={latest.preview_path} version={latest.version} />

                {awaitingApproval && (
                  <div className="mt-6 grid gap-4 sm:grid-cols-2">
                    <form action={approveProof.bind(null, id, latest.id)} className="space-y-3 rounded-xl bg-paper p-4">
                      <h3 className="font-semibold">Approve for print</h3>
                      <label className="flex items-start gap-2 text-sm">
                        <input type="checkbox" name="confirm" required className="mt-1 accent-[var(--color-accent)]" />
                        I&apos;ve checked spelling, layout and colours. Print exactly this.
                      </label>
                      <input name="note" maxLength={500} placeholder="Note (optional)" className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm" />
                      <SubmitButton pendingText="Approving · preparing print files…" className="w-full rounded-full bg-accent py-2.5 font-semibold text-accent-ink">Approve v{latest.version}</SubmitButton>
                    </form>
                    <form action={requestChanges.bind(null, id, latest.id)} className="space-y-3 rounded-xl border border-line p-4">
                      <h3 className="font-semibold">Need changes?</h3>
                      <textarea
                        name="note"
                        required
                        maxLength={1000}
                        rows={3}
                        placeholder="e.g. Make the logo bigger and change the date to 14 March"
                        className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm"
                      />
                      <SubmitButton pendingText="Sending…" className="w-full rounded-full border border-ink py-2.5 font-semibold">Request changes</SubmitButton>
                    </form>
                  </div>
                )}

                {revising && (
                  <div className="mt-6 rounded-xl bg-paper p-4">
                    <h3 className="font-semibold">You asked for changes on v{latest.version}</h3>
                    {latest.customer_note && <p className="mt-1 text-sm italic text-steel">&ldquo;{latest.customer_note}&rdquo;</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {item?.design_id && (
                        <Link href={`/design/${item.design_id}?order=${id}`} className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink">
                          Edit artwork
                        </Link>
                      )}
                      <form action={submitRevision.bind(null, id)}>
                        <SubmitButton pendingText="Creating proof…" className="rounded-full border border-ink px-4 py-2 text-sm font-semibold">
                          Submit saved design as v{latest.version + 1}
                        </SubmitButton>
                      </form>
                    </div>
                  </div>
                )}

                {latest.status === "approved" && (
                  <p className="mt-4 text-sm text-steel">
                    Approved artwork is saved to your account. Print files are produced from exactly this version.
                  </p>
                )}
              </section>
            ) : (
              <section className="rounded-2xl border border-dashed border-line p-6 text-sm text-steel">
                {order.payment_status === "paid"
                  ? "Your proof is being prepared. We'll email you when it's ready."
                  : "Your proof is created as soon as payment is complete."}
              </section>
            )}

            <section className="rounded-2xl border border-line bg-white p-6">
              <h2 className="mb-4 font-display text-xl">Proof versions</h2>
              <ProofHistory proofs={(proofs ?? []) as ProofRow[]} who={(a) => (a === user.id ? "you" : a ? "Digital Heroes studio" : "the system")} />
            </section>
          </div>

          <aside className="space-y-6">
            <section className="rounded-2xl border border-line bg-white p-6">
              <h2 className="font-display text-xl">{productName ?? "Item"}</h2>
              {item && <p className="mt-1 text-sm text-steel">{configSummary(item.config, labels, item.quantity)}</p>}
              {item?.csv_rows && <p className="mt-1 text-sm text-steel">Personalised from CSV: {item.csv_rows} rows</p>}
              {item?.design_id && status !== "artwork" && (
                <Link href={`/design/${item.design_id}`} className="mt-2 inline-block text-xs font-semibold text-accent">
                  Open saved design
                </Link>
              )}
              <dl className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
                <div className="flex justify-between text-steel">
                  <dt>Subtotal</dt>
                  <dd>{formatPaise(order.subtotal_paise)}</dd>
                </div>
                {order.discount_paise > 0 && (
                  <div className="flex justify-between text-green-700">
                    <dt>Volume discount</dt>
                    <dd>−{formatPaise(order.discount_paise)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-lg font-semibold">
                  <dt>Total</dt>
                  <dd>{formatPaise(order.total_paise)}</dd>
                </div>
                <p className="text-xs text-steel">
                  Includes {formatPaise(order.vat_paise)} GST · {order.payment_status}
                </p>
              </dl>
            </section>

            <section className="rounded-2xl border border-line bg-white p-6">
              <h2 className="mb-4 font-display text-xl">Updates</h2>
              <Timeline rows={(history ?? []) as HistoryRow[]} />
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}
