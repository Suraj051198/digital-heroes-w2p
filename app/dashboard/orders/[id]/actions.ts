"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/roles";
import { notify } from "@/lib/email/notify";
import { checkoutSession, createOrderAndCheckout } from "@/lib/orders/checkout";
import { reorderQuoteConfig } from "@/lib/orders/reorder";
import { loadItemContext } from "@/lib/production/context";
import { generateProductionFiles } from "@/lib/production/files";
import { assertFitsOrder, currentDesignDoc, renderProofPreview } from "@/lib/production/proofs";
import { QuoteConfigError, quoteForConfig } from "@/lib/pricing/server-quote";
import { PAYMENTS_OFF_MESSAGE, paymentsConfigured } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Customer actions on their own order. Ownership is enforced twice: the
 * order is read through RLS (own rows only), and the proof RPCs re-check
 * auth.uid() inside the database before changing anything.
 */

const isUuid = (s: string) => z.string().uuid().safeParse(s).success;
const back = (orderId: string, q: Record<string, string>) =>
  `/dashboard/orders/${orderId}?${new URLSearchParams(q).toString()}`;

async function ownOrder(orderId: string) {
  if (!isUuid(orderId)) redirect("/dashboard");
  const ctx = await requireUser();
  const { data: order } = await ctx.supabase
    .from("orders")
    .select("id, order_number, status, payment_status, total_paise, order_items(id, product_id, design_id, config, quantity, csv_path, csv_rows)")
    .eq("id", orderId)
    .single();
  if (!order) redirect("/dashboard");
  return { ...ctx, order, item: order.order_items?.[0] };
}

export async function approveProof(orderId: string, proofId: string, formData: FormData) {
  const { supabase, item } = await ownOrder(orderId);
  if (!isUuid(proofId) || !item) redirect(back(orderId, { error: "Proof not found." }));
  if (formData.get("confirm") !== "on") {
    redirect(back(orderId, { error: "Tick the box to confirm you've checked the proof." }));
  }
  const note = String(formData.get("note") ?? "").trim().slice(0, 500) || null;

  const { error } = await supabase.rpc("approve_proof", { p_proof_id: proofId, p_note: note });
  if (error) redirect(back(orderId, { error: error.message }));

  const { data: proof } = await supabase.from("proofs").select("version").eq("id", proofId).single();
  await notify({ type: "proof_approved", orderId, version: proof?.version ?? 0 });

  // the approval gate is open: render the print files now (staff can re-run this)
  try {
    await generateProductionFiles(createAdminClient(), item.id);
  } catch (e) {
    console.error(`[approveProof] file generation failed for ${orderId}:`, e);
  }
  revalidatePath(`/dashboard/orders/${orderId}`);
  redirect(back(orderId, { msg: "Proof approved. Your order is in production." }));
}

export async function requestChanges(orderId: string, proofId: string, formData: FormData) {
  const { supabase } = await ownOrder(orderId);
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);
  if (!note) redirect(back(orderId, { error: "Describe the changes you need." }));
  if (!isUuid(proofId)) redirect(back(orderId, { error: "Proof not found." }));

  const { error } = await supabase.rpc("request_proof_changes", { p_proof_id: proofId, p_note: note });
  if (error) redirect(back(orderId, { error: error.message }));

  const { data: proof } = await supabase.from("proofs").select("version").eq("id", proofId).single();
  await notify({ type: "changes_requested", orderId, version: proof?.version ?? 0, note });
  revalidatePath(`/dashboard/orders/${orderId}`);
  redirect(back(orderId, { msg: "Change request sent. Edit your artwork, then submit the revised proof." }));
}

export type RevisionResult = { ok: true; version: number } | { ok: false; error: string };

/** Render the customer's saved design as the next proof version (v2, v3 …). */
export async function submitRevisionNow(orderId: string): Promise<RevisionResult> {
  if (!isUuid(orderId)) return { ok: false, error: "Order not found." };
  const { supabase } = await requireUser();
  const { data: order } = await supabase.from("orders").select("id, status, order_items(id)").eq("id", orderId).single();
  const item = order?.order_items?.[0];
  if (!order || !item) return { ok: false, error: "Order not found." };
  if (order.status !== "artwork") return { ok: false, error: "This order is not open for artwork changes." };

  let version: number;
  try {
    const admin = createAdminClient();
    const ctx = await loadItemContext(admin, item.id);
    const doc = await currentDesignDoc(admin, ctx);
    await assertFitsOrder(admin, ctx, doc);
    const previewPath = await renderProofPreview(admin, ctx, doc);
    // the RPC re-checks ownership, status and that a change request is open
    const { data, error } = await supabase.rpc("submit_revised_proof", {
      p_order_item_id: item.id,
      p_design_snapshot: doc,
      p_preview_path: previewPath,
    });
    if (error) return { ok: false, error: error.message };
    version = Number(data);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not create the proof." };
  }
  await notify({ type: "proof_ready", orderId, version });
  revalidatePath(`/dashboard/orders/${orderId}`);
  return { ok: true, version };
}

export async function submitRevision(orderId: string) {
  const res = await submitRevisionNow(orderId);
  redirect(back(orderId, res.ok ? { msg: `Proof v${res.version} is ready for your approval.` } : { error: res.error }));
}

/**
 * One-click reorder: same product, size, options, quantity (and CSV) as a
 * past order, priced at today's prices. After payment the previously
 * approved artwork is reused and the job goes straight to production.
 */
export async function reorder(orderId: string) {
  const { supabase, user, order, item } = await ownOrder(orderId);
  if (!item || order.payment_status !== "paid" || !["production", "completed"].includes(order.status)) {
    redirect(back(orderId, { error: "Only orders with approved artwork can be reordered." }));
  }
  if (!paymentsConfigured()) redirect(back(orderId, { error: PAYMENTS_OFF_MESSAGE }));
  const config = reorderQuoteConfig(item); // today's prices, never the old quote

  let priced;
  try {
    priced = await quoteForConfig(supabase, config);
  } catch (e) {
    if (e instanceof QuoteConfigError) redirect(back(orderId, { error: `Can't reorder: ${e.message}` }));
    throw e;
  }

  const url = await createOrderAndCheckout({
    supabase,
    user,
    product: priced.product,
    quote: priced.quote,
    config,
    designId: item.design_id,
    reorderOf: order.id,
    csv: item.csv_path ? { path: item.csv_path, rows: item.csv_rows ?? item.quantity } : null,
    cancelPath: `/dashboard/orders/${orderId}`,
    origin: (await headers()).get("origin"),
  });
  redirect(url);
}

/**
 * An unpaid quote (checkout abandoned): open a fresh Stripe session for it.
 * Orders can be inserted through the API by their owner, so the price is
 * recomputed here and the order is corrected to it before charging.
 */
export async function resumePayment(orderId: string) {
  const { supabase, user, order, item } = await ownOrder(orderId);
  if (order.status !== "quote" || order.payment_status !== "unpaid" || !item) {
    redirect(back(orderId, { error: "This order is already paid." }));
  }
  if (!paymentsConfigured()) redirect(back(orderId, { error: PAYMENTS_OFF_MESSAGE }));
  if (item.csv_path && item.csv_rows !== item.quantity) redirect(back(orderId, { error: "The CSV does not match the quantity. Start a new order." }));
  const cfg = reorderQuoteConfig(item);
  let priced;
  try {
    priced = await quoteForConfig(supabase, cfg);
  } catch (e) {
    if (e instanceof QuoteConfigError) redirect(back(orderId, { error: `Can't take payment: ${e.message}` }));
    throw e;
  }
  const q = priced.quote;
  if (q.totalPaise !== order.total_paise) {
    const admin = createAdminClient();
    await admin
      .from("orders")
      .update({ subtotal_paise: q.subtotalPaise, discount_paise: q.discountPaise, vat_paise: q.vatIncludedPaise, total_paise: q.totalPaise })
      .eq("id", order.id)
      .eq("payment_status", "unpaid");
    await admin
      .from("order_items")
      .update({ unit_price_paise: q.unitPricePaise, line_total_paise: q.totalPaise, config: { ...cfg, productName: priced.product.name, quote: q } })
      .eq("id", item.id);
  }
  const url = await checkoutSession({
    orderId: order.id,
    orderNumber: order.order_number,
    totalPaise: q.totalPaise,
    title: `${priced.product.name} × ${q.quantity}`,
    email: user.email,
    cancelPath: `/dashboard/orders/${orderId}`,
    origin: (await headers()).get("origin"),
  });
  redirect(url);
}
