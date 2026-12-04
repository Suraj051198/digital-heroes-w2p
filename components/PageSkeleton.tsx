/** Loading placeholder shaped like a page: title, a strip of tiles, then cards. */
export default function PageSkeleton({ label }: { label: string }) {
  return (
    <main className="mx-auto max-w-6xl animate-pulse px-4 py-6 sm:px-6" aria-busy="true" aria-label={label}>
      <div className="h-4 w-32 rounded bg-line" />
      <div className="mt-3 h-10 w-64 rounded bg-line" />
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-2xl bg-white" />
        ))}
      </div>
      <div className="mt-8 space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-white" />
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </main>
  );
}
