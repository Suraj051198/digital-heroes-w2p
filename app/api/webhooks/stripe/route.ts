import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { markOrderPaid } from "@/lib/orders/mark-paid";
import { getStripe } from "@/lib/stripe";

export const runtime = "nodejs";
// payment follow-up renders proof v1 (or, for a reorder, the print files)
export const maxDuration = 300;

/** Stripe → POST here. Signature-verified; the middleware skips /api/webhooks (no session). */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sig = req.headers.get("stripe-signature");
  if (!secret || !sig) return NextResponse.json({ error: "Webhook not configured" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(await req.text(), sig, secret);
  } catch {
    return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await markOrderPaid(event.data.object as Stripe.Checkout.Session);
  }
  return NextResponse.json({ received: true });
}
