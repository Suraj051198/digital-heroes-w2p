import { NextResponse } from "next/server";
import { z } from "zod";
import { optionLabels } from "@/lib/catalogue/describe";
import { invoiceFromOrder, type InvoiceOrder } from "@/lib/invoice/from-order";
import { invoiceNumber, renderInvoicePdf } from "@/lib/invoice/render";
import { loadFont } from "@/lib/print/fonts";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * GET /api/orders/:id/invoice — PDF tax invoice / receipt for a paid order.
 * Read through RLS: customers get only their own orders, staff get any.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const { data: order } = await supabase
    .from("orders")
    .select("order_number, user_id, payment_status, currency, subtotal_paise, discount_paise, vat_paise, total_paise, paid_at, created_at, order_items(quantity, unit_price_paise, line_total_paise, config, products(name))")
    .eq("id", id)
    .single();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (order.payment_status !== "paid") return NextResponse.json({ error: "The invoice is available once the order is paid." }, { status: 409 });

  const [{ data: profile }, { data: vat }, labels] = await Promise.all([
    supabase.from("profiles").select("full_name, email, company, phone").eq("id", order.user_id).single(),
    supabase.from("app_settings").select("value").eq("key", "vat_rate_pct").single(),
    optionLabels(supabase, (order.order_items ?? []).map((i) => i.config)),
  ]);

  const data = invoiceFromOrder(
    order as unknown as InvoiceOrder,
    { ...profile, email: profile?.email ?? (user.id === order.user_id ? (user.email ?? "") : "") },
    labels,
    Number(vat?.value ?? 18),
  );
  const bytes = await renderInvoicePdf(data, {
    regular: await loadFont("Inter-Regular"),
    bold: await loadFont("Inter-Bold"),
    display: await loadFont("Oswald-Bold"),
  });

  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${invoiceNumber(order.order_number)}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
