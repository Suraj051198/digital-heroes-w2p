/** A proof preview: PNG with trim/print-area guides, or the proof PDF for uploaded PDF artwork. */
export default function ProofPreview({ url, path, version }: { url: string | null; path: string | null; version: number }) {
  if (!url || !path) {
    return <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-steel">Preview unavailable.</p>;
  }
  if (path.endsWith(".pdf")) {
    return (
      <div className="space-y-2">
        <object data={url} type="application/pdf" className="h-[480px] w-full rounded-xl border border-line bg-white" aria-label={`Proof v${version} PDF`}>
          <p className="p-6 text-sm">Your browser can&apos;t show PDFs inline.</p>
        </object>
        <a href={url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-accent">
          Open proof v{version} PDF ↗
        </a>
      </div>
    );
  }
  return (
    <figure>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL */}
      <img src={url} alt={`Proof version ${version}`} className="checker mx-auto max-h-[520px] w-auto rounded-xl border border-line" />
      <figcaption className="mt-2 text-center text-xs text-steel">
        <span className="text-red-600">Red line</span> = trim (cut) · <span className="text-blue-600">blue dashes</span> = safe print area ·
        colour outside the red line is bleed
      </figcaption>
    </figure>
  );
}
