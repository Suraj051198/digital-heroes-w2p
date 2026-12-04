import { NextResponse } from "next/server";
import { DEFAULT_XERO, xeroCsv, type AccountingOrder } from "@/lib/accounting/xero";
import { configSummary, optionLabels } from "@/lib/catalogue/describe";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/admin/export/xero?from=yyyy-mm-dd&to=yyyy-mm-dd
 * Paid orders as Xero's Sales Invoice CSV import (amounts GST inclusive).
 * Admin only; reads through RLS with the admin's session.
 */
export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Staff only" }, { status: 403 });

  const url = new URL(req.url);
  const isDate = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const from = isDate(url.searchParams.get("from"));
  const to = isDate(url.searchParams.get("to"));

  let q = supabase
    .from("orders")
    .select("order_number, user_id, paid_at, currency, total_paise, vat_paise, order_items(quantity, unit_price_paise, config, products(name, divisions(name)))")
    .eq("payment_status", "paid")
    .order("paid_at");
  if (from) q = q.gte("paid_at", `${from}T00:00:00Z`);
  if (to) q = q.lte("paid_at", `${to}T23:59:59.999Z`);
  const { data: orders, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const userIds = [...new Set((orders ?? []).map((o) => o.user_id))];
  const [{ data: profiles }, labels] = await Promise.all([
    userIds.length ? supabase.from("profiles").select("id, full_name, email, company").in("id", userIds) : Promise.resolve({ data: [] }),
    optionLabels(supabase, (orders ?? []).flatMap((o) => (o.order_items ?? []).map((i) => i.config))),
  ]);
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));

  const rows: AccountingOrder[] = (orders ?? []).map((o) => {
    const p = byId.get(o.user_id);
    return {
      orderNumber: o.order_number,
      paidAt: o.paid_at ?? new Date().toISOString(),
      currency: o.currency,
      customerName: p?.full_name ?? "",
      customerEmail: p?.email ?? "",
      company: p?.company,
      totalPaise: o.total_paise,
      vatPaise: o.vat_paise,
      lines: (o.order_items ?? []).map((i) => {
        const prod = i.products as unknown as { name: string; divisions: { name: string } | null } | null;
        const quote = (i.config as { quote?: { discountPct?: number } }).quote;
        return {
          description: `${prod?.name ?? "Print item"}: ${configSummary(i.config, labels, i.quantity)}`,
          quantity: i.quantity,
          unitPaise: i.unit_price_paise,
          discountPct: quote?.discountPct ?? 0,
          division: prod?.divisions?.name ?? "",
        };
      }),
    };
  });

  const csv = xeroCsv(rows, {
    salesAccountCode: process.env.XERO_SALES_ACCOUNT ?? DEFAULT_XERO.salesAccountCode,
    taxType: process.env.XERO_TAX_TYPE ?? DEFAULT_XERO.taxType,
  });
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="xero-invoices_${from ?? "all"}_${to ?? "now"}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
