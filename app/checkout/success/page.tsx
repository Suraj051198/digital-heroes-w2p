import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/roles";
import { markOrderPaid } from "@/lib/orders/mark-paid";
import { getStripe } from "@/lib/stripe";

// confirming payment renders proof v1 (or, for a reorder, the print files)
export const maxDuration = 300;

/**
 * Stripe sends the customer here after paying. We confirm with Stripe directly
 * (so the order updates even if the webhook is slow or not set up yet), then
 * show the order. The webhook and this page are both idempotent.
 */
export default async function Success({ searchParams }: { searchParams: Promise<{ order?: string; session_id?: string }> }) {
  const { order, session_id } = await searchParams;
  const { supabase } = await requireUser();
  if (!order || !session_id) redirect("/dashboard");

  const { data: owned } = await supabase.from("orders").select("id").eq("id", order).single(); // RLS: must be the customer's own
  if (!owned) redirect("/dashboard");

  const session = await getStripe().checkout.sessions.retrieve(session_id);
  if (session.metadata?.order_id === order) await markOrderPaid(session);

  redirect(`/dashboard/orders/${order}?paid=1`);
}
