import "server-only";
import Stripe from "stripe";

export { siteUrl } from "@/lib/utils/site";

let client: Stripe | null = null;

/** True once a real Stripe test/live secret key is set (not the .env.example placeholder). */
export function paymentsConfigured(): boolean {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  return /^sk_(test|live)_[A-Za-z0-9]{16,}/.test(key);
}

export const PAYMENTS_OFF_MESSAGE = "Payments aren't set up yet: add your Stripe test keys to .env.local (STRIPE_SECRET_KEY) and restart.";

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(key);
  return client;
}
