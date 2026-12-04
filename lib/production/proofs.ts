import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validatePrintArea } from "@/lib/design/constraints";
import { DesignDocSchema, type DesignDoc } from "@/lib/design/schema";
import { renderDesignPdf } from "@/lib/print/render-pdf";
import { renderDesignPng } from "@/lib/print/render-png";
import { allFontFiles, loadCsvRows, loadItemContext, storageDeps, uploadBytes, type ItemContext } from "./context";

/**
 * Proofs: a frozen copy of the artwork (design_snapshot) plus a preview the
 * customer approves. Print files are later rendered from the APPROVED
 * snapshot, never from the live design, so approved = printed.
 */

/** Keep previews light: about 1600 px across, never above 150 DPI. */
export function previewDpi(doc: DesignDoc): number {
  const inches = (doc.widthMm + 2 * doc.bleedMm) / 25.4;
  return Math.max(36, Math.min(150, Math.floor(1600 / inches)));
}

export function checkDoc(raw: unknown): DesignDoc {
  const parsed = DesignDocSchema.safeParse(raw);
  if (!parsed.success) throw new Error("The artwork is not a valid design.");
  const violations = validatePrintArea(parsed.data);
  if (violations.length) throw new Error(violations[0].message);
  return parsed.data;
}

/**
 * Render the customer-facing preview: a PNG with trim (red) and print-area
 * (blue) guides, or, for uploaded PDF artwork, the proof PDF itself.
 * CSV jobs preview row 1. Stored under the customer's folder so their own
 * session can open it (storage policy: previews/{user_id}/...).
 */
export async function renderProofPreview(admin: SupabaseClient, ctx: ItemContext, doc: DesignDoc): Promise<string> {
  const deps = storageDeps(admin, ctx.userId);
  const rows = await loadCsvRows(admin, ctx, doc);
  const variables = rows?.[0] ?? {};
  const base = `${ctx.userId}/${ctx.orderNumber}/proof-${crypto.randomUUID().slice(0, 8)}`;

  if (doc.artwork) {
    const { bytes } = await renderDesignPdf(doc, deps, variables);
    await uploadBytes(admin, "previews", `${base}.pdf`, bytes, "application/pdf");
    return `${base}.pdf`;
  }
  const { bytes } = await renderDesignPng(doc, deps, {
    dpi: previewDpi(doc),
    fontFiles: allFontFiles(),
    variables,
    showGuides: true,
  });
  await uploadBytes(admin, "previews", `${base}.png`, bytes, "image/png");
  return `${base}.png`;
}

/**
 * The artwork must be the size that was paid for. (A design's bleed and
 * printable area are frozen by a DB trigger and re-checked by the revised-proof
 * RPC; every element is checked against the print area by checkDoc.)
 */
export async function assertFitsOrder(_admin: SupabaseClient, ctx: ItemContext, doc: DesignDoc) {
  const { widthMm, heightMm } = ctx.config;
  if (doc.widthMm !== widthMm || doc.heightMm !== heightMm) {
    throw new Error(`Artwork is ${doc.widthMm} × ${doc.heightMm} mm but the order is for ${widthMm} × ${heightMm} mm.`);
  }
}

/** The artwork currently saved on the order's design (owner-checked). */
export async function currentDesignDoc(admin: SupabaseClient, ctx: ItemContext): Promise<DesignDoc> {
  if (!ctx.designId) throw new Error("This order has no design attached.");
  const { data: design } = await admin.from("designs").select("user_id, design_doc").eq("id", ctx.designId).single();
  if (!design || design.user_id !== ctx.userId) throw new Error("The design for this order was not found.");
  return checkDoc(design.design_doc);
}

/**
 * Create the next proof version for an order line (staff or system path).
 * `preapproved` is for repeat orders whose artwork was approved before.
 */
export async function issueProof(
  admin: SupabaseClient,
  opts: { orderItemId: string; actorId: string | null; snapshot?: DesignDoc; preapproved?: boolean; note?: string },
): Promise<{ proofId: string; version: number }> {
  const ctx = await loadItemContext(admin, opts.orderItemId);
  const doc = opts.snapshot ? checkDoc(opts.snapshot) : await currentDesignDoc(admin, ctx);
  await assertFitsOrder(admin, ctx, doc);
  const previewPath = await renderProofPreview(admin, ctx, doc);

  const { data: last } = await admin
    .from("proofs")
    .select("version")
    .eq("order_item_id", ctx.itemId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  const version = (last?.version ?? 0) + 1;

  const { data: proof, error } = await admin
    .from("proofs")
    .insert({
      order_item_id: ctx.itemId,
      version,
      design_snapshot: doc,
      preview_path: previewPath,
      status: opts.preapproved ? "approved" : "pending",
      created_by: opts.actorId,
    })
    .select("id")
    .single();
  if (error || !proof) throw new Error(`Could not save proof v${version}: ${error?.message ?? "unknown error"}`);

  await admin.from("approval_logs").insert({
    proof_id: proof.id,
    action: opts.preapproved ? "reorder_preapproved" : "submitted",
    actor_id: opts.actorId,
    note: opts.note ?? null,
  });
  return { proofId: proof.id, version };
}

/** Latest approved artwork of one of the customer's own past orders (for reorder). */
export async function approvedSnapshotOf(admin: SupabaseClient, orderId: string, userId: string) {
  const { data: order } = await admin
    .from("orders")
    .select("id, order_number, user_id, order_items(id)")
    .eq("id", orderId)
    .single();
  if (!order || order.user_id !== userId) return null;
  const itemIds = (order.order_items ?? []).map((i: { id: string }) => i.id);
  if (itemIds.length === 0) return null;
  const { data: proof } = await admin
    .from("proofs")
    .select("version, design_snapshot")
    .in("order_item_id", itemIds)
    .eq("status", "approved")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!proof) return null;
  return { orderNumber: order.order_number as string, version: proof.version as number, doc: checkDoc(proof.design_snapshot) };
}
