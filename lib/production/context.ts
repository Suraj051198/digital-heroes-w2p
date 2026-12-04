import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FONT_IDS, type DesignDoc } from "@/lib/design/schema";
import { parseVariableCsv, placeholderKeys } from "@/lib/print/csv-merge";
import { fontPath, loadFont } from "@/lib/print/fonts";
import type { RenderDeps } from "@/lib/print/render-pdf";

/**
 * Everything the proof and print-file steps need to know about one order
 * line, loaded with the service-role client. Callers must have checked that
 * the acting user may touch this order (admin, owner via RPC, or Stripe).
 */
export interface ItemContext {
  itemId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  userId: string;
  paidAt: string | null;
  createdAt: string;
  designId: string | null;
  /** quantity paid for */
  quantity: number;
  /** size/options snapshot taken at checkout */
  config: { widthMm?: number; heightMm?: number };
  csvPath: string | null;
  csvRows: number | null;
  product: { id: string; name: string; slug: string; dpi: number; bleedMm: number };
}

export async function loadItemContext(admin: SupabaseClient, orderItemId: string): Promise<ItemContext> {
  const { data, error } = await admin
    .from("order_items")
    .select(
      "id, design_id, quantity, config, csv_path, csv_rows, orders!inner(id, order_number, status, user_id, paid_at, created_at), products!inner(id, name, slug, dpi, bleed_mm)",
    )
    .eq("id", orderItemId)
    .single();
  if (error || !data) throw new Error("Order item not found.");
  const o = data.orders as unknown as { id: string; order_number: string; status: string; user_id: string; paid_at: string | null; created_at: string };
  const p = data.products as unknown as { id: string; name: string; slug: string; dpi: number; bleed_mm: number };
  return {
    itemId: data.id,
    orderId: o.id,
    orderNumber: o.order_number,
    orderStatus: o.status,
    userId: o.user_id,
    paidAt: o.paid_at,
    createdAt: o.created_at,
    designId: data.design_id,
    quantity: data.quantity,
    config: (data.config ?? {}) as ItemContext["config"],
    csvPath: data.csv_path,
    csvRows: data.csv_rows,
    product: { id: p.id, name: p.name, slug: p.slug, dpi: p.dpi, bleedMm: Number(p.bleed_mm) },
  };
}

/** Render dependencies that read the customer's own uploads, and nobody else's. */
export function storageDeps(admin: SupabaseClient, ownerId: string): RenderDeps {
  return {
    loadFont,
    loadImage: async (src: string) => {
      if (!src.startsWith(`${ownerId}/`)) throw new Error("An artwork file does not belong to this customer.");
      const { data, error } = await admin.storage.from("uploads").download(src);
      if (error || !data) throw new Error(`Could not load artwork file ${src.split("/").pop()}.`);
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}

export const allFontFiles = () => FONT_IDS.map(fontPath);

/** Rows of the order's variable-data CSV (validated when it was attached). */
export async function loadCsvRows(admin: SupabaseClient, ctx: ItemContext, doc: DesignDoc) {
  if (!ctx.csvPath) return null;
  if (!ctx.csvPath.startsWith(`${ctx.userId}/`)) throw new Error("The CSV does not belong to this customer.");
  const { data, error } = await admin.storage.from("uploads").download(ctx.csvPath);
  if (error || !data) throw new Error("Could not load the order's CSV file.");
  const { rows, errors } = parseVariableCsv(await data.text(), placeholderKeys(doc), 100_000);
  if (errors.length) throw new Error(`CSV problem: ${errors[0]}`);
  return rows;
}

export async function uploadBytes(
  admin: SupabaseClient,
  bucket: "previews" | "production",
  path: string,
  bytes: Uint8Array,
  contentType: string,
) {
  const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`Upload failed (${path.split("/").pop()}): ${error.message}`);
}
