import Notice from "@/components/Notice";
import { requireAdmin } from "@/lib/auth/roles";
import { deletePhoto, uploadPhoto } from "./actions";
import SubmitButton from "@/components/SubmitButton";

/** Manage the public work gallery, one folder per product family. */
export default async function AdminGallery({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const { msg, error } = await searchParams;
  const { supabase } = await requireAdmin();
  const { data: divisions } = await supabase.from("divisions").select("slug, name").order("sort_order");
  const folders = await Promise.all(
    (divisions ?? []).map(async (d) => {
      const { data } = await supabase.storage.from("gallery").list(d.slug, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
      return {
        ...d,
        files: (data ?? []).filter((f) => f.id).map((f) => ({ path: `${d.slug}/${f.name}`, url: supabase.storage.from("gallery").getPublicUrl(`${d.slug}/${f.name}`).data.publicUrl })),
      };
    }),
  );

  return (
    <main>
      <h1 className="font-display text-4xl">Gallery</h1>
      <p className="mt-1 text-sm text-steel">Photos appear on the public gallery under their product family, next to the live engine sample.</p>
      <Notice msg={msg} error={error} />
      <form action={uploadPhoto} className="mt-6 flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-white p-4">
        <label className="text-sm">
          Product family
          <select name="division" required className="mt-1 block rounded-lg border border-line px-3 py-2 text-sm">
            {(divisions ?? []).map((d) => (
              <option key={d.slug} value={d.slug}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Photo (JPG, PNG or WebP, max 5 MB)
          <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required className="mt-1 block text-sm" />
        </label>
        <SubmitButton className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">Upload</SubmitButton>
      </form>
      <div className="mt-8 space-y-8">
        {folders.map((f) => (
          <section key={f.slug}>
            <h2 className="font-display text-xl">
              {f.name} <span className="text-sm text-steel">({f.files.length})</span>
            </h2>
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {f.files.map((p) => (
                <li key={p.path} className="overflow-hidden rounded-xl border border-line bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element -- public storage image */}
                  <img src={p.url} alt="" className="aspect-square w-full object-cover" />
                  <form action={deletePhoto.bind(null, p.path)} className="p-2 text-right">
                    <SubmitButton className="text-xs font-semibold text-red-600 hover:underline">Remove</SubmitButton>
                  </form>
                </li>
              ))}
              {f.files.length === 0 && <li className="col-span-full text-sm text-steel">No photos yet.</li>}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
