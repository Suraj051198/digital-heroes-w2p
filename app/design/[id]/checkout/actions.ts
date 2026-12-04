"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/roles";
import { validatePrintArea } from "@/lib/design/constraints";
import { DesignDocSchema } from "@/lib/design/schema";
import { createOrderAndCheckout, type CsvAttachment } from "@/lib/orders/checkout";
import { parseVariableCsv, placeholderKeys } from "@/lib/print/csv-merge";
import { loadFont } from "@/lib/print/fonts";
import { layoutText } from "@/lib/print/measure";
import { loadMetrics } from "@/lib/print/render-pdf";
import { QuoteConfigError, quoteForConfig, type QuoteConfig } from "@/lib/pricing/server-quote";
import { PAYMENTS_OFF_MESSAGE, paymentsConfigured } from "@/lib/stripe";

const MAX_CSV_BYTES = 1024 * 1024;
const isUuid = (s: string) => z.string().uuid().safeParse(s).success;

/**
 * Creates the order from the saved design and sends the customer to Stripe.
 * The price is recomputed here from the database; nothing from the browser is trusted.
 */
export async function createCheckout(designId: string) {
  if (!isUuid(designId)) redirect("/dashboard");
  const { supabase, user } = await requireUser();

  const { data: design } = await supabase.from("designs").select("id, config, design_doc, product_id").eq("id", designId).single();
  const doc = DesignDocSchema.safeParse(design?.design_doc);
  if (!design || !doc.success) redirect("/dashboard");
  if (validatePrintArea(doc.data).length > 0) redirect(`/design/${designId}`);

  const config = design.config as QuoteConfig & { csv?: CsvAttachment };
  const back = `/design/${designId}/checkout`;
  if (!paymentsConfigured()) redirect(`${back}?error=${encodeURIComponent(PAYMENTS_OFF_MESSAGE)}`);
  if (config.csv && placeholderKeys(doc.data).length === 0) {
    redirect(`${back}?error=${encodeURIComponent("Your design no longer has variable fields for the CSV. Remove the CSV or restore the fields.")}`);
  }

  if (config.csv) {
    // designs are editable over the API: re-count the rows instead of trusting config
    const { data: file } = await supabase.storage.from("uploads").download(config.csv.path);
    const rows = file ? parseVariableCsv(await file.text(), placeholderKeys(doc.data), 100_000).rows.length : -1;
    if (!config.csv.path.startsWith(`${user.id}/`) || rows !== config.quantity || rows !== config.csv.rows) {
      redirect(`${back}?error=${encodeURIComponent("The CSV no longer matches the quantity. Remove it and attach it again.")}`);
    }
  }

  let priced;
  try {
    priced = await quoteForConfig(supabase, config);
  } catch (e) {
    if (e instanceof QuoteConfigError) redirect(`${back}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }

  const url = await createOrderAndCheckout({
    supabase,
    user,
    product: priced.product,
    quote: priced.quote,
    config,
    designId: design.id,
    csv: config.csv ?? null,
    cancelPath: back,
    origin: (await headers()).get("origin"),
  });
  redirect(url);
}

export interface CsvState {
  errors?: string[];
  ok?: string;
}

/**
 * Variable-data CSV (race bibs, MTB boards). Validated on the server:
 * headers must match the design's placeholders, every row must fit its box
 * (fit rules applied with the real font metrics), and the order quantity
 * becomes the number of rows, re-priced before payment.
 */
export async function attachCsv(designId: string, _prev: CsvState, formData: FormData): Promise<CsvState> {
  if (!isUuid(designId)) return { errors: ["Bad design id."] };
  const { supabase, user } = await requireUser();

  const file = formData.get("csv");
  if (!(file instanceof File) || file.size === 0) return { errors: ["Choose a CSV file."] };
  if (file.size > MAX_CSV_BYTES) return { errors: ["The CSV is larger than 1 MB."] };
  if (!/\.csv$/i.test(file.name)) return { errors: ["The file must be a .csv (save your spreadsheet as CSV UTF-8)."] };

  const { data: design } = await supabase.from("designs").select("config, design_doc, product_id").eq("id", designId).single();
  const doc = DesignDocSchema.safeParse(design?.design_doc);
  if (!design || !doc.success) return { errors: ["Design not found."] };

  const [{ data: product }, { data: setting }] = await Promise.all([
    supabase.from("products").select("supports_csv, min_qty").eq("id", design.product_id).single(),
    supabase.from("app_settings").select("value").eq("key", "csv_max_rows").single(),
  ]);
  if (!product?.supports_csv) return { errors: ["This product does not take a CSV."] };

  const keys = placeholderKeys(doc.data);
  const { rows, errors } = parseVariableCsv(await file.text(), keys, Number(setting?.value ?? 500));
  if (errors.length) return { errors: errors.slice(0, 8) };
  if (rows.length < product.min_qty) {
    return { errors: [`This product has a minimum of ${product.min_qty}; your CSV has ${rows.length} row(s).`] };
  }

  // every row must fit its placeholder box even after shrink-to-fit
  const { metrics } = await loadMetrics(doc.data, loadFont);
  const tooLong: string[] = [];
  rows.forEach((row, i) => {
    for (const l of layoutText(doc.data, (el) => metrics.get(el.font)!, row)) {
      if (l.overflow && l.el.placeholderKey) tooLong.push(`Row ${i + 2}: "${l.text}" is too long for ${l.el.placeholderKey}.`);
    }
  });
  if (tooLong.length) return { errors: [...tooLong.slice(0, 6), "Shorten these values or widen the box in the designer."] };

  const path = `${user.id}/csv/${designId}-${crypto.randomUUID().slice(0, 8)}.csv`;
  const { error: upErr } = await supabase.storage.from("uploads").upload(path, file, { contentType: "text/csv" });
  if (upErr) return { errors: ["Upload failed. Try again."] };

  const config = { ...(design.config as QuoteConfig), quantity: rows.length, csv: { path, rows: rows.length, name: file.name.slice(0, 80) } };
  try {
    await quoteForConfig(supabase, config);
  } catch (e) {
    if (e instanceof QuoteConfigError) return { errors: [e.message] };
    throw e;
  }
  const { error } = await supabase.from("designs").update({ config }).eq("id", designId);
  if (error) return { errors: ["Could not save. Try again."] };

  revalidatePath(`/design/${designId}/checkout`);
  return { ok: `${rows.length} rows attached. Quantity set to ${rows.length}.` };
}

export async function removeCsv(designId: string) {
  if (!isUuid(designId)) redirect("/dashboard");
  const { supabase } = await requireUser();
  const { data: design } = await supabase.from("designs").select("config").eq("id", designId).single();
  if (design) {
    const { csv: _csv, ...rest } = design.config as Record<string, unknown>;
    void _csv;
    await supabase.from("designs").update({ config: rest }).eq("id", designId);
  }
  revalidatePath(`/design/${designId}/checkout`);
}
