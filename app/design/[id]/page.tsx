import Link from "next/link";
import { notFound } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import DesignerLoader from "@/components/designer/DesignerLoader";
import { requireUser } from "@/lib/auth/roles";
import { DesignDocSchema } from "@/lib/design/schema";

export const metadata = { title: "Designer · Digital Heroes" };
// submitting a revised proof renders a preview on the server
export const maxDuration = 60;

export default async function DesignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ order?: string }>;
}) {
  const { id } = await params;
  const { order: orderId } = await searchParams;
  const { supabase, user } = await requireUser();
  const { data: design } = await supabase.from("designs").select("id, name, design_doc").eq("id", id).single();
  const doc = DesignDocSchema.safeParse(design?.design_doc);
  if (!design || !doc.success) notFound();

  // Revision mode: only when this design belongs to an order waiting for changes.
  let revision: { orderId: string; orderNumber: string; note: string | null } | undefined;
  if (orderId && /^[0-9a-f-]{36}$/i.test(orderId)) {
    const { data: order } = await supabase
      .from("orders")
      .select("id, order_number, status, order_items(design_id, proofs(version, status, customer_note))")
      .eq("id", orderId)
      .maybeSingle();
    const item = order?.order_items?.find((i) => i.design_id === id);
    const latest = item ? [...(item.proofs ?? [])].sort((a, b) => b.version - a.version)[0] : undefined;
    if (order && order.status === "artwork" && latest?.status === "changes_requested") {
      revision = { orderId: order.id, orderNumber: order.order_number, note: latest.customer_note };
    }
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 pb-12 sm:px-6">
        {revision && (
          <div className="mb-4 rounded-2xl border-2 border-accent bg-white p-4 text-sm">
            <p className="font-semibold">
              Revising artwork for {revision.orderNumber}.{" "}
              <Link href={`/dashboard/orders/${revision.orderId}`} className="text-accent underline">
                Back to order
              </Link>
            </p>
            {revision.note && <p className="mt-1 text-steel">Your change request: &ldquo;{revision.note}&rdquo;</p>}
          </div>
        )}
        <h1 className="mb-4 font-display text-3xl">{design.name}</h1>
        <DesignerLoader
          designId={design.id}
          userId={user.id}
          initialDoc={doc.data}
          revision={revision ? { orderId: revision.orderId, orderNumber: revision.orderNumber } : undefined}
        />
      </main>
    </>
  );
}
