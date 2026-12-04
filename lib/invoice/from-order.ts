import { configSummary } from "@/lib/catalogue/describe";
import type { InvoiceData } from "./render";

/** The order record as the invoice route reads it (amounts as stored at checkout, from the server quote). */
export interface InvoiceOrder {
  order_number: string;
  payment_status: string;
  currency: string;
  subtotal_paise: number;
  discount_paise: number;
  vat_paise: number;
  total_paise: number;
  paid_at: string | null;
  created_at: string;
  order_items: { quantity: number; unit_price_paise: number; line_total_paise: number; config: unknown; products: { name: string } | null }[];
}

export interface InvoiceCustomer {
  full_name?: string | null;
  email?: string | null;
  company?: string | null;
  phone?: string | null;
}

/**
 * Invoice figures come straight from the order, which holds the server
 * quote taken at checkout. Nothing is recalculated here, so the invoice
 * always shows exactly what Stripe charged.
 */
export function invoiceFromOrder(order: InvoiceOrder, customer: InvoiceCustomer, labels: Map<string, string>, vatRatePct: number): InvoiceData {
  return {
    orderNumber: order.order_number,
    invoiceDate: new Date(order.paid_at ?? order.created_at),
    paymentStatus: order.payment_status,
    seller: { name: "Digital Heroes", lines: ["Web-to-print studio", "digitalheroes.co.in"] },
    billTo: { name: customer.full_name ?? "", email: customer.email ?? "", company: customer.company, phone: customer.phone },
    lines: order.order_items.map((i) => ({
      description: i.products?.name ?? "Print item",
      detail: configSummary(i.config, labels, i.quantity),
      quantity: i.quantity,
      unitPaise: i.unit_price_paise,
      amountPaise: i.line_total_paise,
    })),
    subtotalPaise: order.subtotal_paise,
    discountPaise: order.discount_paise,
    totalPaise: order.total_paise,
    vatPaise: order.vat_paise,
    vatRatePct,
    currency: order.currency,
  };
}
