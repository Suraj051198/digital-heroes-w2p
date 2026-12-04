"use client";

import { useActionState } from "react";
import { attachCsv, type CsvState } from "./actions";

/** Upload form for the variable-data CSV; errors come back from the server check. */
export default function CsvAttach({ designId, keys }: { designId: string; keys: string[] }) {
  const [state, action, pending] = useActionState<CsvState, FormData>(attachCsv.bind(null, designId), {});
  return (
    <form action={action} className="mt-4 space-y-3">
      <label className="block text-sm">
        CSV file <span className="text-steel">(columns: {keys.join(", ")})</span>
        <input
          type="file"
          name="csv"
          accept=".csv,text/csv"
          required
          className="mt-1 block w-full rounded-lg border border-line bg-white px-3 py-2 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-3 file:py-1 file:text-paper"
        />
      </label>
      <button disabled={pending} className="rounded-full border border-ink px-4 py-2 text-sm font-semibold disabled:opacity-50">
        {pending ? "Checking every row…" : "Attach CSV"}
      </button>
      {state.errors && (
        <ul role="alert" className="space-y-1 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {state.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {state.ok && (
        <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {state.ok}
        </p>
      )}
    </form>
  );
}
