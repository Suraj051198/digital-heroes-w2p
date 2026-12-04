import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { DIVISIONS } from "@/lib/catalogue/divisions";
import { renderSample } from "@/lib/gallery/samples";
import { createPublicClient } from "@/lib/supabase/public";

export const metadata = { title: "Work gallery · Digital Heroes" };
export const revalidate = 300; // public + cookie-less: cached, refreshed every 5 minutes

interface Family {
  slug: string;
  name: string;
  tagline: string;
  photos: { url: string; name: string }[];
  sample: string | null;
}

async function loadFamilies(): Promise<Family[]> {
  const db = createPublicClient();
  if (!db) return DIVISIONS.map((d) => ({ ...d, photos: [], sample: null }));
  const { data: divisions } = await db
    .from("divisions")
    .select("slug, name, tagline, products(is_active, templates(width_mm, height_mm, print_area, placeholders, is_default))")
    .order("sort_order");
  return Promise.all(
    (divisions ?? []).map(async (d) => {
      const { data: files } = await db.storage.from("gallery").list(d.slug, { limit: 24, sortBy: { column: "created_at", order: "desc" } });
      const photos = (files ?? [])
        .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name))
        .map((f) => ({ name: f.name, url: db.storage.from("gallery").getPublicUrl(`${d.slug}/${f.name}`).data.publicUrl }));
      const products = (d.products ?? []) as unknown as { is_active: boolean; templates: { is_default: boolean; width_mm: number; height_mm: number; print_area: { x: number; y: number; w: number; h: number }; placeholders: unknown }[] }[];
      const tpl = products.filter((p) => p.is_active).flatMap((p) => p.templates).sort((a, b) => Number(b.is_default) - Number(a.is_default))[0];
      let sample: string | null = null;
      if (tpl) {
        try {
          sample = await renderSample(d.slug, tpl);
        } catch {
          sample = null;
        }
      }
      return { slug: d.slug, name: d.name, tagline: d.tagline ?? "", photos, sample };
    }),
  );
}

/** Gallery of real work, organised by product family. */
export default async function Gallery() {
  const families = await loadFamilies();
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent">Work gallery</p>
        <h1 className="mt-2 max-w-3xl font-display text-4xl leading-tight sm:text-5xl">Made here. Every family, every finish.</h1>
        <p className="mt-3 max-w-2xl text-steel">
          Photos from the shop floor, next to live samples drawn by the same engine that writes your print files.
        </p>

        <nav aria-label="Product families" className="sticky top-0 z-10 -mx-4 mt-6 flex gap-2 overflow-x-auto bg-paper/90 px-4 py-3 backdrop-blur sm:mx-0 sm:px-0">
          {families.map((f) => (
            <a key={f.slug} href={`#${f.slug}`} className="whitespace-nowrap rounded-full border border-line bg-white px-4 py-1.5 text-sm font-semibold hover:border-ink">
              {f.name}
            </a>
          ))}
        </nav>

        <div className="mt-6 space-y-14">
          {families.map((f, i) => (
            <section key={f.slug} id={f.slug} className="scroll-mt-20" aria-labelledby={`${f.slug}-h`}>
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
                <div>
                  <span className="font-mono text-xs text-steel">{String(i + 1).padStart(2, "0")}</span>
                  <h2 id={`${f.slug}-h`} className="font-display text-3xl">
                    {f.name}
                  </h2>
                  <p className="text-sm text-steel">{f.tagline}</p>
                </div>
                <Link href={`/products/${f.slug}`} className="text-sm font-semibold text-accent">
                  Configure &amp; price →
                </Link>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                {f.sample && (
                  <figure className="col-span-2 flex flex-col rounded-2xl border border-line bg-[#e9e7e1] p-4 md:col-span-1">
                    <div className="flex flex-1 items-center justify-center">
                      <div
                        className="w-full max-w-[260px] shadow-lg [&>svg]:h-auto [&>svg]:w-full"
                        // our own engine output; template text is escaped in buildSvg
                        dangerouslySetInnerHTML={{ __html: f.sample }}
                      />
                    </div>
                    <figcaption className="mt-3 text-xs text-steel">Live sample · drawn by our print engine</figcaption>
                  </figure>
                )}
                {f.photos.map((p) => (
                  <figure key={p.url} className="overflow-hidden rounded-2xl border border-line bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element -- public storage images of unknown size */}
                    <img src={p.url} alt={`${f.name} print job`} loading="lazy" className="aspect-square w-full object-cover transition-transform duration-300 hover:scale-[1.03]" />
                  </figure>
                ))}
                {f.photos.length === 0 && !f.sample && <p className="col-span-full text-sm text-steel">Photos coming soon.</p>}
              </div>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
