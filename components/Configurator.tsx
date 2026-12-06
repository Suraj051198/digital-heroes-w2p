"use client";

import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { startDesign } from "@/app/products/actions";
import { PricingError, quote, type QuantityTier } from "@/lib/pricing/engine";
import { formatPaise } from "@/lib/utils/money";
import SubmitButton from "@/components/SubmitButton";

export interface ConfigProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  pricingModel: "area" | "unit";
  basePricePaise: number;
  pricePerCm2Paise: number;
  minWidthMm: number;
  maxWidthMm: number;
  minHeightMm: number;
  maxHeightMm: number;
  defaultWidthMm: number;
  defaultHeightMm: number;
  minQty: number;
}
export interface ConfigGroup {
  key: string;
  label: string;
  required: boolean;
  values: { id: string; label: string; modifierType: "multiplier" | "flat"; modifierValue: number; isDefault: boolean }[];
}

interface Props {
  product: ConfigProduct;
  groups: ConfigGroup[];
  tiers: QuantityTier[];
  vatRatePct: number;
}

const input = "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2";

export default function Configurator({ product, groups, tiers, vatRatePct }: Props) {
  const pathname = usePathname();
  const [w, setW] = useState(product.defaultWidthMm);
  const [h, setH] = useState(product.defaultHeightMm);
  const [qty, setQty] = useState(Math.max(product.minQty, 1));
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(groups.map((g) => [g.key, (g.values.find((v) => v.isDefault) ?? g.values[0])?.id ?? ""])),
  );

  // Same engine the server uses → instant, and /api/price + checkout re-check it.
  const result = useMemo(() => {
    try {
      const options = groups.flatMap((g) => {
        const v = g.values.find((x) => x.id === chosen[g.key]);
        return v ? [{ groupKey: g.key, label: v.label, modifierType: v.modifierType, modifierValue: v.modifierValue }] : [];
      });
      return { q: quote({ product, options, widthMm: w, heightMm: h, quantity: qty, tiers, vatRatePct }), error: "" };
    } catch (e) {
      if (e instanceof PricingError) return { q: null, error: e.message };
      throw e;
    }
  }, [product, groups, chosen, w, h, qty, tiers, vatRatePct]);

  const config = JSON.stringify({ productId: product.id, widthMm: w, heightMm: h, quantity: qty, options: chosen });

  return (
    <div className="mt-4 grid gap-8 lg:grid-cols-[1fr_380px]">
      <section>
        <h1 className="font-display text-4xl">{product.name}</h1>
        <p className="mt-2 max-w-xl text-steel">{product.description}</p>

        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {product.pricingModel === "area" && (
            <>
              <label className="text-sm">
                Width (mm)
                <input
                  type="number"
                  className={input}
                  value={w}
                  min={product.minWidthMm}
                  max={product.maxWidthMm}
                  onChange={(e) => setW(Number(e.target.value))}
                />
                <span className="text-xs text-steel">
                  {product.minWidthMm}–{product.maxWidthMm} mm
                </span>
              </label>
              <label className="text-sm">
                Height (mm)
                <input
                  type="number"
                  className={input}
                  value={h}
                  min={product.minHeightMm}
                  max={product.maxHeightMm}
                  onChange={(e) => setH(Number(e.target.value))}
                />
                <span className="text-xs text-steel">
                  {product.minHeightMm}–{product.maxHeightMm} mm
                </span>
              </label>
            </>
          )}

          {groups.map((g) => (
            <label key={g.key} className="text-sm">
              {g.label}
              <select
                className={input}
                value={chosen[g.key]}
                onChange={(e) => setChosen((c) => ({ ...c, [g.key]: e.target.value }))}
              >
                {g.values.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          ))}

          <label className="text-sm">
            Quantity
            <input
              type="number"
              className={input}
              value={qty}
              min={product.minQty}
              onChange={(e) => setQty(Math.floor(Number(e.target.value)))}
            />
            <span className="text-xs text-steel">Minimum {product.minQty}</span>
          </label>
        </div>
      </section>

      <aside className="h-fit rounded-2xl border border-line bg-white p-6 lg:sticky lg:top-6" aria-live="polite">
        <h2 className="font-display text-xl">Your price</h2>
        {result.q ? (
          <dl className="mt-4 space-y-2 text-sm">
            <Row label="Per unit" value={formatPaise(result.q.unitPricePaise)} />
            <Row label={`Subtotal (${result.q.quantity})`} value={formatPaise(result.q.subtotalPaise)} />
            {result.q.discountPct > 0 && (
              <Row label={`Volume discount ${result.q.discountPct}%`} value={`−${formatPaise(result.q.discountPaise)}`} accent />
            )}
            <div className="border-t border-line pt-3">
              <Row label="Total" value={formatPaise(result.q.totalPaise)} big />
              <p className="mt-1 text-xs text-steel">
                Includes {formatPaise(result.q.vatIncludedPaise)} GST ({vatRatePct}%) · {formatPaise(result.q.effectiveUnitPaise)} each
              </p>
            </div>
            {result.q.nextTier && (
              <p className="rounded-lg bg-paper p-3 text-xs">
                Order {result.q.nextTier.unitsToGo} more to get <strong>{result.q.nextTier.discountPct}% off</strong>.
              </p>
            )}
          </dl>
        ) : (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {result.error}
          </p>
        )}

        <form action={startDesign} className="mt-6">
          <input type="hidden" name="config" value={config} />
          <input type="hidden" name="returnTo" value={pathname} />
          <SubmitButton pendingText="Opening designer…"
            disabled={!result.q}
            className="w-full rounded-full bg-accent py-3 font-semibold text-accent-ink disabled:opacity-50"
          >
            Customize design →
          </SubmitButton>
        </form>
      </aside>
    </div>
  );
}

function Row({ label, value, big, accent }: { label: string; value: string; big?: boolean; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className={big ? "font-semibold" : "text-steel"}>{label}</dt>
      <dd className={`${big ? "font-display text-2xl" : ""} ${accent ? "text-green-700" : ""}`}>{value}</dd>
    </div>
  );
}
