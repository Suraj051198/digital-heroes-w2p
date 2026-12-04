export interface ProofRow {
  id: string;
  version: number;
  status: "pending" | "changes_requested" | "approved";
  customer_note: string | null;
  created_at: string;
  approval_logs: { id: string; action: string; actor_id: string | null; note: string | null; created_at: string }[];
}

const BADGE: Record<ProofRow["status"], { label: string; cls: string }> = {
  pending: { label: "Awaiting approval", cls: "bg-amber-100 text-amber-900" },
  changes_requested: { label: "Changes requested", cls: "bg-red-100 text-red-800" },
  approved: { label: "Approved", cls: "bg-green-100 text-green-800" },
};

const ACTION: Record<string, string> = {
  submitted: "Proof issued",
  approved: "Approved",
  changes_requested: "Changes requested",
  reorder_preapproved: "Pre-approved (repeat order)",
};

export function ProofBadge({ status }: { status: ProofRow["status"] }) {
  const b = BADGE[status];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.cls}`}>{b.label}</span>;
}

/**
 * Every proof version and its approval log: who did what to which version,
 * and when. `who` maps an actor id to a display name for the viewer.
 */
export default function ProofHistory({ proofs, who }: { proofs: ProofRow[]; who: (actorId: string | null) => string }) {
  if (proofs.length === 0) return <p className="text-sm text-steel">No proofs yet.</p>;
  return (
    <ul className="space-y-3">
      {[...proofs]
        .sort((a, b) => b.version - a.version)
        .map((p) => (
          <li key={p.id} className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-lg">v{p.version}</span>
              <ProofBadge status={p.status} />
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {[...p.approval_logs]
                .sort((a, b) => a.created_at.localeCompare(b.created_at))
                .map((l) => (
                  <li key={l.id} className="text-steel">
                    <span className="font-semibold text-ink">{ACTION[l.action] ?? l.action}</span> by {who(l.actor_id)} ·{" "}
                    {new Date(l.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                    {l.note && <span className="block italic">&ldquo;{l.note}&rdquo;</span>}
                  </li>
                ))}
            </ul>
          </li>
        ))}
    </ul>
  );
}
