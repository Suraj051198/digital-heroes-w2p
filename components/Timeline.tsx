import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";

export interface HistoryRow {
  id: string;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  note: string | null;
  created_at: string;
}

/** Pipeline history, newest first. */
export default function Timeline({ rows }: { rows: HistoryRow[] }) {
  if (rows.length === 0) return <p className="text-sm text-steel">No updates yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-line pl-5">
      {rows.map((h) => (
        <li key={h.id} className="relative">
          <span className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full bg-accent" aria-hidden />
          <p className="text-sm font-semibold">
            {h.from_status ? `${STATUS_LABELS[h.from_status]} → ` : ""}
            {STATUS_LABELS[h.to_status]}
          </p>
          {h.note && <p className="text-sm text-steel">{h.note}</p>}
          <p className="text-xs text-steel">{new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
        </li>
      ))}
    </ol>
  );
}
