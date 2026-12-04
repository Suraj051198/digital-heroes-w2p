import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrderStatus } from "./pipeline";

/**
 * Move an order between pipeline stages and log it in order_status_history.
 * Optimistic: only succeeds if the order is still in `from`, so two staff
 * clicking at once (or a webhook racing the success page) cannot double-move.
 */
export async function moveOrder(
  db: SupabaseClient,
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  actorId: string | null,
  note: string,
): Promise<boolean> {
  const patch: Record<string, unknown> = { status: to };
  if (to === "completed") patch.completed_at = new Date().toISOString();
  const { data, error } = await db.from("orders").update(patch).eq("id", orderId).eq("status", from).select("id");
  if (error) throw new Error(`Could not update order status: ${error.message}`);
  if (!data?.length) return false;
  await db.from("order_status_history").insert({
    order_id: orderId,
    from_status: from,
    to_status: to,
    changed_by: actorId,
    note,
  });
  return true;
}
