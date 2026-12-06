import Link from "next/link";
import { notFound } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { requireUser } from "@/lib/auth/roles";
import { DesignDocSchema } from "@/lib/design/schema";
import type { CsvAttachment } from "@/lib/orders/checkout";
import { parseVariableCsv, placeholderKeys } from "@/lib/print/csv-merge";
import { QuoteConfigError, quoteForConfig, type QuoteConfig } from "@/lib/pricing/server-quote";
import { paymentsConfigured } from "@/lib/stripe";
import { formatPaise } from "@/lib/utils/money";
import { createCheckout, removeCsv } from "./actions";
import CsvAttach from "./CsvAttach";
import SubmitButton from "@/components/SubmitButton";

export const metadata = { title: "Checkout · Digital Heroes" };

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const { supabase } = await requireUser();
  const { data: design } = await supabase.from("designs").select("id, name, config, design_doc, product_id").eq("id", id).single();
  const doc = DesignDocSchema.safeParse(design?.design_doc);
  if (!design || !doc.success) notFound();

  const config = design.config as QuoteConfig & { csv?: CsvAttachment };
  let result: Awaited<ReturnType<typeof quoteForConfig>> | null = null;
  let priceError = error ?? "";
  try {
    result = await quoteForConfig(supabase, config);
  } catch (e) {
    if (e instanceof QuoteConfigError) priceError = e.message;
    else throw e;
  }
  const q = result?.quote;
  const supportsCsv = Boolean(result?.product.supports_csv);
  const keys = placeholderKeys(doc.data);

  // first rows of an attached CSV, read back from the customer's own storage
  let preview: Record<string, string>[] = [];
  if (config.csv) {
    const { data: file } = await supabase.storage.from("uploads").download(config.csv.path);
    if (file) preview = parseVariableCsv(await file.text(), keys, 100_000).rows.slice(0, 5);
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-2xl px-4 pb-16">
        <Link href={`/design/${id}`} className="text-sm text-steel hover:text-ink">
          ← Back to designer
        </Link>
        <h1 className="mt-3 font-display text-3xl">Review &amp; pay</h1>

        <section className="mt-6 rounded-2xl border border-line bg-white p-6">
          <h2 className="font-display text-xl">{result?.product.name ?? design.name}</h2>
          <p className="text-sm text-steel">
            {config.widthMm} × {config.heightMm} mm
            {q ? ` · ${q.quantity} pcs` : ""}
            {doc.data.artwork ? ` · uploaded artwork (${doc.data.artwork.name})` : ""}
          </p>
          {q && (
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-steel">
                  {q.quantity} × {formatPaise(q.unitPricePaise)}
                </dt>
                <dd>{formatPaise(q.subtotalPaise)}</dd>
              </div>
              {q.discountPct > 0 && (
                <div className="flex justify-between text-green-700">
                  <dt>Volume discount {q.discountPct}%</dt>
                  <dd>−{formatPaise(q.discountPaise)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-line pt-3 text-lg font-semibold">
                <dt>Total</dt>
                <dd>{formatPaise(q.totalPaise)}</dd>
              </div>
              <p className="text-xs text-steel">
                Includes {formatPaise(q.vatIncludedPaise)} GST. This is the final price: no shipping or fees added at payment.
              </p>
            </dl>
          )}
          {priceError && (
            <p role="alert" className="mt-4 text-sm text-red-600">
              {priceError}
            </p>
          )}
        </section>

        {supportsCsv && keys.length > 0 && (
          <section className="mt-6 rounded-2xl border border-line bg-white p-6">
            <h2 className="font-display text-xl">Personalise every piece (optional)</h2>
            <p className="mt-1 text-sm text-steel">
              Upload a CSV with one row per piece. We generate one print file per row on our servers, and each
              value is fitted to its box automatically. The quantity becomes the number of rows.
            </p>
            {config.csv ? (
              <div className="mt-4">
                <p className="text-sm">
                  <strong>{config.csv.name ?? "CSV"}</strong> · {config.csv.rows} rows
                </p>
                {preview.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-steel">
                        <tr>
                          {keys.map((k) => (
                            <th key={k} className="py-1 pr-4 font-semibold">
                              {k}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.map((r, i) => (
                          <tr key={i} className="border-t border-line">
                            {keys.map((k) => (
                              <td key={k} className="py-1 pr-4">
                                {r[k]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {config.csv.rows > preview.length && (
                      <p className="mt-1 text-xs text-steel">…and {config.csv.rows - preview.length} more</p>
                    )}
                  </div>
                )}
                <form action={removeCsv.bind(null, id)} className="mt-3">
                  <SubmitButton className="text-sm font-semibold text-red-600 hover:underline">Remove CSV</SubmitButton>
                </form>
              </div>
            ) : (
              <CsvAttach designId={id} keys={keys} />
            )}
            <p className="mt-3 text-xs text-steel">
              Sample: <a href="/sample-race-numbers.csv" className="underline">sample-race-numbers.csv</a>
            </p>
          </section>
        )}

        {!paymentsConfigured() && (
          <p role="alert" className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Payments aren&apos;t set up on this server yet (no Stripe test key). Everything else works; the Pay button is disabled.
          </p>
        )}
        <form action={createCheckout.bind(null, id)} className="mt-6">
          <SubmitButton pendingText="Opening secure checkout…" disabled={!q || !paymentsConfigured()} className="w-full rounded-full bg-accent py-3 font-semibold text-accent-ink disabled:opacity-50">
            Pay {q ? formatPaise(q.totalPaise) : ""} securely with Stripe →
          </SubmitButton>
          <p className="mt-2 text-center text-xs text-steel">
            Test mode: use card 4242 4242 4242 4242, any future date, any CVC.
          </p>
        </form>
      </main>
    </>
  );
}
