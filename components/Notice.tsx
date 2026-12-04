/** Success / error banner driven by ?msg= and ?error= after a form action. */
export default function Notice({ msg, error }: { msg?: string; error?: string }) {
  if (!msg && !error) return null;
  return error ? (
    <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      {error}
    </p>
  ) : (
    <p role="status" className="fade-in mt-4 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
      {msg}
    </p>
  );
}
