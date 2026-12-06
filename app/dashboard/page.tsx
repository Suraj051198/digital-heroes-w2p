import Link from "next/link";
import { redirect } from "next/navigation";
import Notice from "@/components/Notice";
import { ProofBadge } from "@/components/ProofHistory";
import SiteHeader from "@/components/SiteHeader";
import StatusStepper from "@/components/StatusStepper";
import { requireUser } from "@/lib/auth/roles";
import { configSummary, optionLabels } from "@/lib/catalogue/describe";
import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";
import { formatPaise } from "@/lib/utils/money";
import { updateProfile } from "./actions";
import { reorder, resumePayment } from "./orders/[id]/actions";
import SubmitButton from "@/components/SubmitButton";

export const metadata = { title: "My account · Digital Heroes" };

interface ProofLite {
  id: string;
  version: number;
  status: "pending" | "changes_requested" | "approved";
}
interface ItemLite {
  id: string;
  design_id: string | null;
  quantity: number;
  config: unknown;
  products: { name: string } | null;
  proofs: ProofLite[];
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const { msg, error } = await searchParams;
  const { supabase, user, role } = await requireUser();
  if (role === "admin") redirect("/admin");

  const [{ data: profile }, { data: ordersRaw }, { data: designsRaw }] = await Promise.all([
    supabase.from("profiles").select("full_name, email, company, phone, created_at").eq("id", user.id).single(),
    supabase
      .from("orders")
      .select("id, order_number, status, payment_status, total_paise, created_at, order_items(id, design_id, quantity, config, products(name), proofs(id, version, status))")
      .order("created_at", { ascending: false }),
    supabase
      .from("designs")
      .select("id, name, config, source, updated_at, products(name)")
      .order("updated_at", { ascending: false })
      .limit(12),
  ]);

  const orders = (ordersRaw ?? []).map((o) => {
    const item = (o.order_items?.[0] ?? null) as unknown as ItemLite | null;
    const latest = item ? [...item.proofs].sort((a, b) => b.version - a.version)[0] : undefined;
    return { ...o, status: o.status as OrderStatus, item, latest };
  });
  const designs = designsRaw ?? [];
  const labels = await optionLabels(supabase, [...designs.map((d) => d.config), ...orders.map((o) => o.item?.config)]);

  const attention = orders.filter(
    (o) => (o.status === "proof" && o.latest?.status === "pending") || (o.status === "artwork" && o.latest?.status === "changes_requested"),
  );
  // a design's approved artwork lives on the order that approved it: reorder from there
  const approvedOn = new Map<string, { orderId: string; orderNumber: string }>();
  for (const o of [...orders].reverse()) {
    if (o.item?.design_id && o.item.proofs.some((p) => p.status === "approved") && o.payment_status === "paid") {
      approvedOn.set(o.item.design_id, { orderId: o.id, orderNumber: o.order_number });
    }
  }

  const complete = Boolean(profile?.full_name && profile?.phone);
  const field = "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm";

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-steel">My account</p>
        <h1 className="font-display text-4xl">Hi{profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}</h1>
        <Notice msg={msg} error={error} />

        {/* KPI strip */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Orders" value={String(orders.filter((o) => o.payment_status === "paid").length)} />
          <Kpi label="In production" value={String(orders.filter((o) => o.status === "production").length)} />
          <Kpi label="Awaiting you" value={String(attention.length)} hot={attention.length > 0} />
          <Kpi label="Saved designs" value={String(designs.length)} />
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_320px]">
          <div className="min-w-0 space-y-10">
            {/* Active proofs */}
            {attention.length > 0 && (
              <section aria-labelledby="attn-h">
                <h2 id="attn-h" className="font-display text-2xl">
                  Needs your attention
                </h2>
                <ul className="mt-3 space-y-3">
                  {attention.map((o) => (
                    <li key={o.id}>
                      <Link
                        href={`/dashboard/orders/${o.id}`}
                        className="tile flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-accent bg-white p-5"
                      >
                        <div>
                          <p className="font-display text-lg">
                            {o.order_number} · {o.item?.products?.name}
                          </p>
                          <p className="text-sm text-steel">
                            {o.status === "proof"
                              ? `Proof v${o.latest?.version} is ready. Approve it or ask for changes.`
                              : `You asked for changes on v${o.latest?.version}. Edit and resubmit.`}
                          </p>
                        </div>
                        <span className="flex items-center gap-2">
                          {o.latest && <ProofBadge status={o.latest.status} />}
                          <span className="font-semibold text-accent">Open →</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Order history */}
            <section aria-labelledby="orders-h">
              <h2 id="orders-h" className="font-display text-2xl">
                Order history
              </h2>
              <div className="mt-3 space-y-3">
                {orders.map((o) => (
                  <article key={o.id} className="rounded-2xl border border-line bg-white p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <Link href={`/dashboard/orders/${o.id}`} className="font-display text-xl hover:text-accent">
                        {o.order_number}
                      </Link>
                      <span className="font-semibold">{formatPaise(o.total_paise)}</span>
                    </div>
                    <p className="mb-3 mt-1 text-sm text-steel">
                      {o.item?.products?.name} · {o.item ? configSummary(o.item.config, labels, o.item.quantity) : ""} ·{" "}
                      {new Date(o.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                    </p>
                    <StatusStepper status={o.status} />
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                      <Link href={`/dashboard/orders/${o.id}`} className="rounded-full border border-line px-3 py-1.5 font-semibold hover:border-ink">
                        Details
                      </Link>
                      {o.payment_status === "paid" && (
                        <a href={`/api/orders/${o.id}/invoice`} className="rounded-full border border-line px-3 py-1.5 font-semibold hover:border-ink">
                          Invoice PDF
                        </a>
                      )}
                      {o.payment_status === "paid" && (o.status === "production" || o.status === "completed") && (
                        <form action={reorder.bind(null, o.id)}>
                          <SubmitButton pendingText="Opening checkout…" className="rounded-full bg-ink px-3 py-1.5 font-semibold text-paper">Reorder</SubmitButton>
                        </form>
                      )}
                      {o.status === "quote" && o.payment_status === "unpaid" && (
                        <form action={resumePayment.bind(null, o.id)}>
                          <SubmitButton pendingText="Opening checkout…" className="rounded-full bg-accent px-3 py-1.5 font-semibold text-accent-ink">Complete payment</SubmitButton>
                        </form>
                      )}
                      {o.latest && (
                        <span className="ml-auto text-xs text-steel">
                          Proof v{o.latest.version}: {o.latest.status.replace("_", " ")}
                        </span>
                      )}
                    </div>
                  </article>
                ))}
                {orders.length === 0 && (
                  <p className="rounded-2xl border border-dashed border-line p-6 text-steel">
                    No orders yet.{" "}
                    <Link href="/" className="font-semibold text-accent">
                      Start with a product →
                    </Link>
                  </p>
                )}
              </div>
            </section>

            {/* Saved designs */}
            <section aria-labelledby="designs-h">
              <h2 id="designs-h" className="font-display text-2xl">
                Saved designs
              </h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {designs.map((d) => {
                  const approved = approvedOn.get(d.id);
                  return (
                    <li key={d.id} className="flex flex-col justify-between rounded-2xl border border-line bg-white p-5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold">{(d.products as unknown as { name: string } | null)?.name ?? d.name}</p>
                          {approved ? (
                            <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">Approved artwork</span>
                          ) : (
                            <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-semibold text-steel">Draft</span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-steel">{configSummary(d.config, labels)}</p>
                        <p className="mt-1 text-xs text-steel">
                          {d.source === "upload" ? "Uploaded artwork · " : ""}Edited {new Date(d.updated_at).toLocaleDateString("en-IN")}
                        </p>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2 text-sm">
                        <Link href={`/design/${d.id}`} className="rounded-full border border-line px-3 py-1.5 font-semibold hover:border-ink">
                          Edit
                        </Link>
                        <Link href={`/design/${d.id}/checkout`} className="rounded-full border border-line px-3 py-1.5 font-semibold hover:border-ink">
                          Order as new
                        </Link>
                        {approved && (
                          <form action={reorder.bind(null, approved.orderId)}>
                            <SubmitButton pendingText="Opening checkout…" className="rounded-full bg-ink px-3 py-1.5 font-semibold text-paper" title={`Approved on ${approved.orderNumber}`}>
                              Reorder approved
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </li>
                  );
                })}
                {designs.length === 0 && <li className="text-sm text-steel">Designs you start are saved here automatically.</li>}
              </ul>
            </section>
          </div>

          {/* Account & profile */}
          <aside className="space-y-4">
            <section className="rounded-2xl border border-line bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl">Profile</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${complete ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}
                >
                  {complete ? "Complete" : "Add your details"}
                </span>
              </div>
              <p className="mt-2 text-sm">{profile?.email ?? user.email}</p>
              <p className="text-xs text-steel">
                Customer since {profile?.created_at ? new Date(profile.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "today"}
              </p>
              <form action={updateProfile} className="mt-4 space-y-3">
                <label className="block text-sm">
                  Full name
                  <input name="full_name" defaultValue={profile?.full_name ?? ""} maxLength={100} className={field} autoComplete="name" />
                </label>
                <label className="block text-sm">
                  Company <span className="text-steel">(on invoices)</span>
                  <input name="company" defaultValue={profile?.company ?? ""} maxLength={120} className={field} autoComplete="organization" />
                </label>
                <label className="block text-sm">
                  Phone
                  <input name="phone" type="tel" defaultValue={profile?.phone ?? ""} maxLength={20} className={field} autoComplete="tel" />
                </label>
                <SubmitButton pendingText="Saving…" className="w-full rounded-full border border-ink py-2 text-sm font-semibold">Save profile</SubmitButton>
              </form>
            </section>
            <section className="rounded-2xl bg-ink p-5 text-paper">
              <h2 className="font-display text-xl">How it works</h2>
              <ol className="mt-3 space-y-2 text-sm text-paper/80">
                {(["quote", "order", "artwork", "proof", "production", "completed"] as OrderStatus[]).map((s, i) => (
                  <li key={s}>
                    <span className="font-mono text-accent">{String(i + 1).padStart(2, "0")}</span> {STATUS_LABELS[s]}
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs text-paper/60">Nothing is printed until you approve the proof.</p>
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}

function Kpi({ label, value, hot }: { label: string; value: string; hot?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${hot ? "border-accent bg-accent text-accent-ink" : "border-line bg-white"}`}>
      <p className={`text-xs uppercase tracking-wider ${hot ? "text-accent-ink/80" : "text-steel"}`}>{label}</p>
      <p className="mt-1 font-display text-3xl tabular-nums">{value}</p>
    </div>
  );
}
