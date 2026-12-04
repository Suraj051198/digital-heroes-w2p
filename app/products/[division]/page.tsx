import Link from "next/link";
import { notFound } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import { formatPaise } from "@/lib/utils/money";

export default async function DivisionPage({ params }: { params: Promise<{ division: string }> }) {
  const { division } = await params;
  const supabase = await createClient();
  const { data: div } = await supabase.from("divisions").select("id, name, tagline").eq("slug", division).single();
  if (!div) notFound();
  const { data: products } = await supabase
    .from("products")
    .select("slug, name, description, base_price_paise, pricing_model, min_qty")
    .eq("division_id", div.id)
    .eq("is_active", true)
    .order("name");

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <Link href="/" className="text-sm text-steel hover:text-ink">
          ← All divisions
        </Link>
        <h1 className="mt-3 font-display text-4xl">{div.name}</h1>
        <p className="mt-1 text-steel">{div.tagline}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(products ?? []).map((p) => (
            <Link
              key={p.slug}
              href={`/products/${division}/${p.slug}`}
              className="tile rounded-2xl border border-line bg-white p-6 hover:border-accent"
            >
              <h2 className="font-display text-2xl">{p.name}</h2>
              <p className="mt-1 text-sm text-steel">{p.description}</p>
              <p className="mt-4 text-sm">
                From <strong>{formatPaise(p.base_price_paise)}</strong> · min {p.min_qty}
              </p>
              <span className="mt-3 inline-block text-sm font-semibold text-accent">Configure &amp; price →</span>
            </Link>
          ))}
          {(products ?? []).length === 0 && <p className="text-steel">No products yet.</p>}
        </div>
      </main>
    </>
  );
}
