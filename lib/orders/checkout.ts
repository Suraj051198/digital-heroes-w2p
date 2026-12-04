import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { QuoteResult } from "@/lib/pricing/engine";
import { getStripe, siteUrl } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * One way to create a paid order, used by first orders and one-click
 * reorders. Prices always come from a server-side quote; the order and line
 * are inserted as the customer (RLS: own, status quote, unpaid) and only the
 * Stripe session id is linked with the service role.
 */

export interface CsvAttachment {
  path: string;
  rows: number;
  name?: string;
}

export interface NewOrder {
  supabase: SupabaseClient;
  user: { id: string; email?: string | null };
  product: { id: string; name: string };
  quote: QuoteResult;
  /** snapshot stored on the order line: size, options, csv (the quote is added here) */
  config: object;
  designId: string | null;
  reorderOf?: string | null;
  csv?: CsvAttachment | null;
  cancelPath: string;
  origin: string | null;
}

export async function createOrderAndCheckout(input: NewOrder): Promise<string> {
  const { supabase, user, product, quote: q } = input;
  if (input.csv && !input.csv.path.startsWith(`${user.id}/`)) throw new Error("CSV file does not belong to you.");

  const { data: order, error: orderErr } = await supabase
    .from("orders")
    .insert({
      user_id: user.id,
      status: "quote",
      payment_status: "unpaid",
      subtotal_paise: q.subtotalPaise,
      discount_paise: q.discountPaise,
      vat_paise: q.vatIncludedPaise,
      total_paise: q.totalPaise,
      reorder_of: input.reorderOf ?? null,
    })
    .select("id, order_number")
    .single();
  if (orderErr || !order) throw new Error(orderErr?.message ?? "Could not create order");

  const { error: itemErr } = await supabase.from("order_items").insert({
    order_id: order.id,
    product_id: product.id,
    design_id: input.designId,
    config: { ...input.config, productName: product.name, quote: q },
    quantity: q.quantity,
    unit_price_paise: q.unitPricePaise,
    line_total_paise: q.totalPaise,
    csv_path: input.csv?.path ?? null,
    csv_rows: input.csv?.rows ?? null,
  });
  if (itemErr) throw new Error(itemErr.message);

  return checkoutSession({
    orderId: order.id,
    orderNumber: order.order_number,
    totalPaise: q.totalPaise,
    title: `${product.name} × ${q.quantity}`,
    email: user.email,
    cancelPath: input.cancelPath,
    origin: input.origin,
  });
}

/** Stripe Checkout for an existing unpaid order (also used to resume payment). */
export async function checkoutSession(o: {
  orderId: string;
  orderNumber: string;
  totalPaise: number;
  title: string;
  email?: string | null;
  cancelPath: string;
  origin: string | null;
}): Promise<string> {
  const base = siteUrl(o.origin);
  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    customer_email: o.email ?? undefined,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "inr",
          unit_amount: o.totalPaise, // paise, GST inclusive
          product_data: { name: o.title, description: `Order ${o.orderNumber} · prices include GST` },
        },
      },
    ],
    metadata: { order_id: o.orderId },
    success_url: `${base}/checkout/success?order=${o.orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}${o.cancelPath}`,
  });

  // customers cannot update orders (RLS): link the session with the service role
  await createAdminClient().from("orders").update({ stripe_session_id: session.id }).eq("id", o.orderId).eq("payment_status", "unpaid");
  if (!session.url) throw new Error("Stripe did not return a checkout URL");
  return session.url;
}
