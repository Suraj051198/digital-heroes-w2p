import Notice from "@/components/Notice";
import { requireAdmin } from "@/lib/auth/roles";
import { formatPaise } from "@/lib/utils/money";
import { setRole } from "./actions";
import SubmitButton from "@/components/SubmitButton";

/** User management: everyone with an account, their role and what they've ordered. */
export default async function Users({ searchParams }: { searchParams: Promise<{ q?: string; msg?: string; error?: string }> }) {
  const { q = "", msg, error } = await searchParams;
  const { supabase, user } = await requireAdmin();

  let query = supabase.from("profiles").select("id, full_name, email, company, phone, role, created_at").order("created_at", { ascending: false }).limit(200);
  const term = q.trim().replace(/[,()]/g, " ").slice(0, 80);
  if (term) query = query.or(`email.ilike.%${term}%,full_name.ilike.%${term}%,company.ilike.%${term}%`);
  const [{ data: profiles }, { data: orders }] = await Promise.all([
    query,
    supabase.from("orders").select("user_id, total_paise, payment_status, created_at").eq("payment_status", "paid"),
  ]);

  const stats = new Map<string, { n: number; spent: number; last: string }>();
  for (const o of orders ?? []) {
    const s = stats.get(o.user_id) ?? { n: 0, spent: 0, last: "" };
    s.n += 1;
    s.spent += o.total_paise;
    if (o.created_at > s.last) s.last = o.created_at;
    stats.set(o.user_id, s);
  }

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl">Users</h1>
        <form className="flex gap-2" role="search">
          <input name="q" defaultValue={q} placeholder="Name, email or company" aria-label="Search users" className="w-64 rounded-lg border border-line bg-white px-3 py-2 text-sm" />
          <SubmitButton className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">Search</SubmitButton>
        </form>
      </div>
      <Notice msg={msg} error={error} />
      <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wider text-steel">
            <tr>
              <th className="p-3">User</th>
              <th className="p-3">Company / phone</th>
              <th className="p-3 text-right">Paid orders</th>
              <th className="p-3 text-right">Spent</th>
              <th className="p-3">Role</th>
            </tr>
          </thead>
          <tbody>
            {(profiles ?? []).map((p) => {
              const s = stats.get(p.id);
              const isMe = p.id === user.id;
              return (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className="p-3">
                    <p className="font-semibold">{p.full_name || "—"}</p>
                    <p className="text-xs text-steel">
                      {p.email} · joined {new Date(p.created_at).toLocaleDateString("en-IN")}
                    </p>
                  </td>
                  <td className="p-3 text-steel">
                    {p.company || "—"}
                    {p.phone ? ` · ${p.phone}` : ""}
                  </td>
                  <td className="p-3 text-right tabular-nums">{s?.n ?? 0}</td>
                  <td className="p-3 text-right tabular-nums">{formatPaise(s?.spent ?? 0)}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.role === "admin" ? "bg-ink text-paper" : "bg-paper"}`}>
                        {p.role === "admin" ? "Staff" : "Customer"}
                      </span>
                      {!isMe && (
                        <form action={setRole.bind(null, p.id, p.role === "admin" ? "customer" : "admin")}>
                          <SubmitButton className="text-xs font-semibold text-accent hover:underline">{p.role === "admin" ? "Make customer" : "Make staff"}</SubmitButton>
                        </form>
                      )}
                      {isMe && <span className="text-xs text-steel">(you)</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
