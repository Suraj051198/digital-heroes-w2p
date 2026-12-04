import { ORDER_STATUSES, STATUS_LABELS, type OrderStatus } from "@/lib/orders/pipeline";

/** QUOTE → ORDER → ARTWORK → PROOF → PRODUCTION → COMPLETED, current step highlighted. */
export default function StatusStepper({ status }: { status: OrderStatus }) {
  const current = ORDER_STATUSES.indexOf(status);
  return (
    <ol className="flex flex-wrap gap-2 text-xs font-semibold" aria-label="Order progress">
      {ORDER_STATUSES.map((st, i) => (
        <li
          key={st}
          aria-current={i === current ? "step" : undefined}
          className={`rounded-full px-3 py-1 ${
            i < current ? "bg-ink text-paper" : i === current ? "bg-accent text-accent-ink" : "border border-line text-steel"
          }`}
        >
          {STATUS_LABELS[st]}
        </li>
      ))}
    </ol>
  );
}
