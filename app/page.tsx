import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { DIVISIONS } from "@/lib/catalogue/divisions";
import { renderSample } from "@/lib/gallery/samples";
import { createPublicClient } from "@/lib/supabase/public";
import { formatPaise } from "@/lib/utils/money";

interface Tile {
  slug: string;
  name: string;
  tagline: string;
  fromPaise: number | null;
}

/** Divisions, "from" prices, global volume tiers and a hero sample, read anonymously. */
async function loadHome() {
  const db = createPublicClient();
  if (!db) return { tiles: DIVISIONS.map((d) => ({ ...d, fromPaise: null })) as Tile[], tiers: [], hero: null };
  const [{ data: divisions }, { data: tiers }, { data: bib }] = await Promise.all([
    db.from("divisions").select("slug, name, tagline, products(base_price_paise, is_active)").order("sort_order"),
    db.from("quantity_tiers").select("min_qty, discount_pct").is("product_id", null).order("min_qty"),
    db
      .from("templates")
      .select("width_mm, height_mm, print_area, placeholders, products!inner(slug)")
      .eq("products.slug", "race-bibs")
      .limit(1)
      .maybeSingle(),
  ]);
  const tiles: Tile[] = (divisions ?? []).map((d) => {
    const prices = ((d.products ?? []) as { base_price_paise: number; is_active: boolean }[]).filter((p) => p.is_active).map((p) => p.base_price_paise);
    return { slug: d.slug, name: d.name, tagline: d.tagline ?? "", fromPaise: prices.length ? Math.min(...prices) : null };
  });
  let hero: string | null = null;
  if (bib) {
    try {
      hero = await renderSample("race-numbers", bib);
    } catch {
      hero = null;
    }
  }
  return { tiles, tiers: tiers ?? [], hero };
}

const STEPS = [
  ["Configure", "Pick size, material and quantity. The price updates as you type, volume discounts included."],
  ["Design", "Edit a template in the browser or upload a finished file. Nothing can leave the printable area."],
  ["Approve", "Check a versioned proof. Ask for changes as often as you need; we print only what you approve."],
  ["We print", "Print-ready files are generated the moment you approve. Track the job and reorder in one click."],
] as const;

export default async function Home() {
  const { tiles, tiers, hero } = await loadHome();
  return (
    <>
      <SiteHeader />
      <main>
        {/* hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-6 sm:px-6 lg:grid-cols-[1.25fr_1fr] lg:pt-12">
          <div className="fade-in">
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-accent">Six divisions · one print floor</p>
            <h1 className="mt-4 font-display text-5xl leading-[0.95] sm:text-7xl">
              Configure it.
              <br />
              Design it.
              <br />
              <span className="text-accent">Approve it.</span> We print it.
            </h1>
            <p className="mt-6 max-w-xl text-lg text-steel">
              Labels, race numbers, MTB boards, stamps, trophies and laser-cut work, priced live by size and quantity, proofed online, produced from
              print-ready files.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#products" className="rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink shadow-[0_8px_24px_-8px_var(--color-accent)] transition-transform hover:-translate-y-0.5">
                Get an instant price
              </a>
              <Link href="/gallery" className="rounded-full border border-ink px-6 py-3 font-semibold transition-colors hover:bg-ink hover:text-paper">
                See real work
              </Link>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md" aria-hidden={!hero}>
            <div className="crop-marks relative rotate-[-4deg] rounded-sm bg-white p-3 shadow-2xl transition-transform duration-500 hover:rotate-0">
              {hero ? (
                <div className="[&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: hero }} />
              ) : (
                <div className="flex aspect-[210/148] flex-col items-center justify-center bg-[#fde047] font-display">
                  <span className="text-8xl leading-none">1042</span>
                  <span className="mt-2 text-2xl">ASHA PATIL</span>
                </div>
              )}
            </div>
            <p className="mt-6 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-steel">Rendered live by our print engine · 210 × 148 mm + 3 mm bleed</p>
          </div>
        </section>

        {/* product hub: equal-weight tiles are the navigation */}
        <section id="products" aria-labelledby="hub-h" className="mx-auto max-w-6xl scroll-mt-6 px-4 sm:px-6">
          <div className="flex items-end justify-between border-b border-line pb-3">
            <h2 id="hub-h" className="font-display text-3xl">
              Choose a division
            </h2>
            <span className="font-mono text-xs text-steel">{String(tiles.length).padStart(2, "0")} RANGES</span>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((d, i) => (
              <Link
                key={d.slug}
                href={`/products/${d.slug}`}
                className="tile group relative flex min-h-48 flex-col justify-between overflow-hidden rounded-2xl border border-line bg-white p-6 hover:border-ink"
              >
                <span className="flex items-center justify-between font-mono text-xs text-steel">
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {d.fromPaise !== null && <span>from {formatPaise(d.fromPaise)}</span>}
                </span>
                <div>
                  <h3 className="font-display text-3xl leading-tight">{d.name}</h3>
                  <p className="mt-1 text-sm text-steel">{d.tagline}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-accent">
                    Configure &amp; price <span className="transition-transform group-hover:translate-x-1">→</span>
                  </span>
                </div>
                <span className="absolute inset-x-0 bottom-0 h-1 origin-left scale-x-0 bg-accent transition-transform duration-300 group-hover:scale-x-100" aria-hidden />
              </Link>
            ))}
          </div>
        </section>

        {/* how it works */}
        <section aria-labelledby="how-h" className="mx-auto mt-20 max-w-6xl px-4 sm:px-6">
          <h2 id="how-h" className="font-display text-3xl">
            From idea to press in four steps
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="rounded-2xl border border-line bg-white p-5">
                <span className="font-mono text-sm text-accent">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-2 font-display text-xl">{title}</h3>
                <p className="mt-2 text-sm text-steel">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* pricing promise */}
        <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6">
          <div className="grid gap-8 rounded-3xl bg-ink p-8 text-paper sm:p-12 lg:grid-cols-2">
            <div>
              <h2 className="font-display text-4xl">The price you see is the price you pay.</h2>
              <p className="mt-4 text-paper/70">
                Every total includes GST. No quote forms, no setup fees, no subscription. Bigger runs get cheaper automatically.
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-3 self-center">
              {(tiers.length ? tiers : [{ min_qty: 100, discount_pct: 10 }, { min_qty: 250, discount_pct: 15 }, { min_qty: 500, discount_pct: 20 }]).map((t) => (
                <div key={t.min_qty} className="rounded-2xl border border-paper/15 p-4 text-center">
                  <dt className="font-mono text-xs text-paper/60">{t.min_qty}+ units</dt>
                  <dd className="mt-1 font-display text-4xl text-accent">−{Number(t.discount_pct)}%</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <footer className="mx-auto mt-20 flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-line px-4 py-8 text-sm text-steel sm:px-6">
          <span className="font-display tracking-wide text-ink">DIGITAL HEROES</span>
          <nav className="flex gap-5">
            <Link href="/gallery" className="hover:text-ink">
              Gallery
            </Link>
            <a href="#products" className="hover:text-ink">
              Products
            </a>
            <Link href="/dashboard" className="hover:text-ink">
              My orders
            </Link>
          </nav>
        </footer>
      </main>
    </>
  );
}
