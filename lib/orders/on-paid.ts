import "server-only";
import { notify } from "@/lib/email/notify";
import { generateProductionFiles } from "@/lib/production/files";
import { approvedSnapshotOf, issueProof } from "@/lib/production/proofs";
import { createAdminClient } from "@/lib/supabase/admin";
import { moveOrder } from "./status";

/**
 * Runs once, right after an order flips to paid (see mark-paid.ts).
 *  - new artwork:   ORDER → ARTWORK → PROOF, proof v1 rendered from the design
 *  - repeat order:  the artwork approved on the original order is reused and
 *                   pre-approved, so the job goes straight to PRODUCTION and
 *                   print files are generated immediately
 * If anything fails the order simply waits at its current stage; staff can
 * issue the proof / regenerate files from the admin order page.
 */
export async function onOrderPaid(orderId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("id, order_number, user_id, status, reorder_of, order_items(id)")
    .eq("id", orderId)
    .single();
  if (!order || order.status !== "order") return;
  const item = (order.order_items ?? [])[0] as { id: string } | undefined;
  if (!item) return;

  try {
    // reorder_of is customer-supplied: approvedSnapshotOf checks it is their own order
    const original = order.reorder_of ? await approvedSnapshotOf(admin, order.reorder_of, order.user_id) : null;

    if (original) {
      await moveOrder(admin, orderId, "order", "artwork", null, `Artwork reused from ${original.orderNumber} (v${original.version})`);
      await issueProof(admin, {
        orderItemId: item.id,
        actorId: null,
        snapshot: original.doc,
        preapproved: true,
        note: `Approved on ${original.orderNumber} v${original.version}`,
      });
      await moveOrder(admin, orderId, "artwork", "proof", null, "Proof v1 created from previously approved artwork");
      await moveOrder(admin, orderId, "proof", "production", null, `Repeat order: artwork pre-approved on ${original.orderNumber}`);
      await notify({ type: "repeat_in_production", orderId, fromOrder: original.orderNumber });
      await generateProductionFiles(admin, item.id);
      return;
    }

    await moveOrder(admin, orderId, "order", "artwork", null, "Artwork received from the online designer");
    await notify({ type: "order_confirmed", orderId });
    const { version } = await issueProof(admin, { orderItemId: item.id, actorId: null });
    await moveOrder(admin, orderId, "artwork", "proof", null, `Proof v${version} ready for approval`);
    await notify({ type: "proof_ready", orderId, version });
  } catch (e) {
    console.error(`[onOrderPaid] ${order.order_number}:`, e);
  }
}
