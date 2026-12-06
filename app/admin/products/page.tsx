import Notice from "@/components/Notice";
import { requireAdmin } from "@/lib/auth/roles";
import { formatPaise } from "@/lib/utils/money";
import { addDivision, duplicateProduct, updatePrintArea, updateProduct } from "./actions";
import SubmitButton from "@/components/SubmitButton";

interface Product {
  id: string;
  division_id: string;
  slug: string;
  name: string;
  description: string | null;
  pricing_model: "area" | "unit";
  base_price_paise: number;
  price_per_cm2_paise: number;
  min_width_mm: number;
  max_width_mm: number;
  min_height_mm: number;
  max_height_mm: number;
  default_width_mm: number;
  default_height_mm: number;
  min_qty: number;
  bleed_mm: number;
  dpi: number;
  supports_csv: boolean;
  is_active: boolean;
  templates: { id: string; name: string; width_mm: number; height_mm: number; print_area: { x: number; y: number; w: number; h: number } }[];
  option_groups: { key: string; label: string; option_values: { label: string }[] }[];
}

const field = "mt-1 w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm";

/** Manage products & templates: one parameter-driven product per offering, no SKU per size. */
export default async function Products({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const { msg, error } = await searchParams;
  const { supabase } = await requireAdmin();
  const [{ data: divisions }, { data: products }] = await Promise.all([
    supabase.from("divisions").select("id, slug, name, tagline").order("sort_order"),
    supabase
      .from("products")
      .select("*, templates(id, name, width_mm, height_mm, print_area), option_groups(key, label, option_values(label))")
      .order("name"),
  ]);
  const list = (products ?? []) as Product[];

  return (
    <main>
      <h1 className="font-display text-4xl">Products &amp; templates</h1>
      <p className="mt-1 max-w-2xl text-sm text-steel">
        Each product is parameter-driven: sizes are a range, materials and finishes are options, volume tiers apply automatically. One product
        here replaces dozens of SKUs.
      </p>
      <Notice msg={msg} error={error} />

      <div className="mt-6 space-y-8">
        {(divisions ?? []).map((d) => {
          const own = list.filter((p) => p.division_id === d.id);
          return (
            <section key={d.id}>
              <h2 className="font-display text-2xl">{d.name}</h2>
              <p className="text-sm text-steel">
                /{d.slug} · {d.tagline}
              </p>
              <div className="mt-3 space-y-3">
                {own.map((p) => (
                  <details key={p.id} className="rounded-2xl border border-line bg-white">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
                      <span>
                        <span className="font-semibold">{p.name}</span>{" "}
                        <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${p.is_active ? "bg-green-100 text-green-800" : "bg-paper text-steel"}`}>
                          {p.is_active ? "Active" : "Inactive"}
                        </span>
                      </span>
                      <span className="text-sm text-steel">
                        {p.pricing_model === "area" ? `${formatPaise(p.base_price_paise)} + ${p.price_per_cm2_paise} paise/cm²` : `${formatPaise(p.base_price_paise)} each`} ·{" "}
                        {p.min_width_mm}–{p.max_width_mm} × {p.min_height_mm}–{p.max_height_mm} mm · min {p.min_qty}
                      </span>
                    </summary>
                    <div className="grid gap-6 border-t border-line p-4 lg:grid-cols-[2fr_1fr]">
                      <form action={updateProduct.bind(null, p.id)} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <label className="col-span-2 text-xs">
                          Name
                          <input name="name" defaultValue={p.name} className={field} required />
                        </label>
                        <label className="col-span-2 text-xs">
                          Description
                          <input name="description" defaultValue={p.description ?? ""} className={field} />
                        </label>
                        <label className="text-xs">
                          Base price (₹)
                          <input name="base_price_rupees" type="number" step="0.01" min={0} defaultValue={p.base_price_paise / 100} className={field} />
                        </label>
                        <label className="text-xs">
                          Rate (paise/cm²)
                          <input name="price_per_cm2_paise" type="number" step="0.01" min={0} defaultValue={Number(p.price_per_cm2_paise)} className={field} disabled={p.pricing_model === "unit"} />
                          {p.pricing_model === "unit" && <input type="hidden" name="price_per_cm2_paise" value="0" />}
                        </label>
                        <label className="text-xs">
                          Min qty
                          <input name="min_qty" type="number" min={1} defaultValue={p.min_qty} className={field} />
                        </label>
                        <label className="text-xs">
                          Bleed (mm) / DPI
                          <span className="flex gap-1">
                            <input name="bleed_mm" type="number" step="0.5" min={0} max={10} defaultValue={Number(p.bleed_mm)} className={field} />
                            <input name="dpi" type="number" min={72} max={1200} defaultValue={p.dpi} className={field} />
                          </span>
                        </label>
                        {(
                          [
                            ["min_width_mm", "Min W"],
                            ["default_width_mm", "Default W"],
                            ["max_width_mm", "Max W"],
                            ["min_height_mm", "Min H"],
                            ["default_height_mm", "Default H"],
                            ["max_height_mm", "Max H"],
                          ] as const
                        ).map(([k, l]) => (
                          <label key={k} className="text-xs">
                            {l} (mm)
                            <input name={k} type="number" min={1} defaultValue={p[k]} className={field} />
                          </label>
                        ))}
                        <div className="col-span-2 flex flex-wrap items-center gap-4 text-sm sm:col-span-4">
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="is_active" defaultChecked={p.is_active} /> Active
                          </label>
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="supports_csv" defaultChecked={p.supports_csv} /> Accepts CSV (variable data)
                          </label>
                          <SubmitButton className="ml-auto rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">Save product</SubmitButton>
                        </div>
                        <p className="col-span-2 text-xs text-steel sm:col-span-4">
                          Options: {p.option_groups.map((g) => `${g.label} (${g.option_values.map((v) => v.label).join(", ")})`).join(" · ") || "none"}
                        </p>
                      </form>

                      <div className="space-y-4">
                        {p.templates.map((t) => (
                          <form key={t.id} action={updatePrintArea.bind(null, t.id)} className="rounded-xl bg-paper p-3">
                            <p className="text-sm font-semibold">Template: {t.name}</p>
                            <p className="text-xs text-steel">
                              Authored at {Number(t.width_mm)} × {Number(t.height_mm)} mm. Print area in mm from the trim&apos;s top-left:
                            </p>
                            <div className="mt-2 grid grid-cols-4 gap-1">
                              {(["x", "y", "w", "h"] as const).map((k) => (
                                <label key={k} className="text-xs">
                                  {k}
                                  <input name={k} type="number" step="0.5" min={0} defaultValue={t.print_area[k]} className={field} />
                                </label>
                              ))}
                            </div>
                            <SubmitButton className="mt-2 text-xs font-semibold text-accent">Save print area</SubmitButton>
                          </form>
                        ))}
                        <form action={duplicateProduct.bind(null, p.id)} className="rounded-xl border border-dashed border-line p-3">
                          <p className="text-sm font-semibold">Duplicate as a new product</p>
                          <select name="division_id" defaultValue={d.id} className={field} aria-label="Division">
                            {(divisions ?? []).map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </select>
                          <input name="name" placeholder="New product name" required className={field} />
                          <input name="slug" placeholder="new-product-slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" className={field} />
                          <SubmitButton className="mt-2 text-xs font-semibold text-accent">Duplicate (created inactive)</SubmitButton>
                        </form>
                      </div>
                    </div>
                  </details>
                ))}
                {own.length === 0 && <p className="text-sm text-steel">No products yet. Duplicate one into this division.</p>}
              </div>
            </section>
          );
        })}
      </div>

      <form action={addDivision} className="mt-10 grid gap-3 rounded-2xl border border-line bg-white p-5 sm:grid-cols-[1fr_1fr_2fr_auto]">
        <p className="font-display text-xl sm:col-span-4">Add a division</p>
        <input name="name" placeholder="Name, e.g. Signage" required className={field} />
        <input name="slug" placeholder="signage" required pattern="[a-z0-9]+(-[a-z0-9]+)*" className={field} />
        <input name="tagline" placeholder="One-line tagline" className={field} />
        <SubmitButton className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">Add</SubmitButton>
      </form>
    </main>
  );
}
