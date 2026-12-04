import "server-only";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { onOrderPaid } from "./on-paid";

/**
 * Marks an order paid after Stripe confirms it. Called from the webhook AND the
 * success page (so it still works locally without the Stripe CLI). Idempotent:
 * only an `unpaid` order is ever updated, so a double call changes nothing,
 * and only the call that flipped it runs the follow-up (proof v1 / reorder).
 */
export async function markOrderPaid(session: Stripe.Checkout.Session): Promise<{ orderId: string; updated: boolean } | null> {
  if (session.payment_status !== "paid") return null;
  const orderId = session.metadata?.order_id;
  if (!orderId) return null;

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("id, total_paise, stripe_session_id, payment_status")
    .eq("id", orderId)
    .single();
  // The session must be the one we created for this order, for exactly this amount.
  if (!order || order.stripe_session_id !== session.id || order.total_paise !== session.amount_total) return null;

  const { data: updated } = await admin
    .from("orders")
    .update({ payment_status: "paid", status: "order", paid_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("payment_status", "unpaid")
    .select("id");

  const didUpdate = (updated?.length ?? 0) > 0;
  if (didUpdate) {
    await admin
      .from("order_status_history")
      .insert({ order_id: orderId, from_status: "quote", to_status: "order", note: "Payment received (Stripe)" });
    await onOrderPaid(orderId);
  }
  return { orderId, updated: didUpdate };
}
