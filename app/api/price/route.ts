import { NextResponse } from "next/server";
import { z } from "zod";
import { QuoteConfigError, quoteForConfig } from "@/lib/pricing/server-quote";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/price — server-side quote. The configurator shows the same
 * engine's result instantly; checkout re-runs it so client prices are never trusted.
 */
const Body = z.object({
  productId: z.string().uuid(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  quantity: z.number().int().positive(),
  /** option_values.id per option group key, e.g. { material: "<uuid>" } */
  options: z.record(z.string(), z.string().uuid()).default({}),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid request", issues: parsed.error.issues }, { status: 400 });
  }
  try {
    const { quote } = await quoteForConfig(await createClient(), parsed.data);
    return NextResponse.json({ ok: true, quote });
  } catch (e) {
    if (e instanceof QuoteConfigError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    throw e;
  }
}
