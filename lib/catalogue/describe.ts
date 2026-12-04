import type { SupabaseClient } from "@supabase/supabase-js";

/** Configs store option *ids*; this resolves them to labels for display. */
export async function optionLabels(db: SupabaseClient, configs: unknown[]): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      configs.flatMap((c) => Object.values(((c as { options?: Record<string, string> })?.options ?? {}) as Record<string, string>)),
    ),
  ];
  if (ids.length === 0) return new Map();
  const { data } = await db.from("option_values").select("id, label").in("id", ids);
  return new Map((data ?? []).map((v) => [v.id as string, v.label as string]));
}

export interface ConfigLike {
  widthMm?: number;
  heightMm?: number;
  quantity?: number;
  options?: Record<string, string>;
  csv?: { rows: number; name?: string };
}

/** "50 × 50 mm · White vinyl · Gloss · 100 pcs" */
export function configSummary(raw: unknown, labels: Map<string, string>, quantity?: number): string {
  const c = (raw ?? {}) as ConfigLike;
  const parts: string[] = [];
  if (c.widthMm && c.heightMm) parts.push(`${c.widthMm} × ${c.heightMm} mm`);
  for (const id of Object.values(c.options ?? {})) {
    const l = labels.get(id);
    if (l) parts.push(l);
  }
  const qty = quantity ?? c.quantity;
  if (qty) parts.push(`${qty} pcs`);
  if (c.csv) parts.push(`CSV ${c.csv.rows} rows`);
  return parts.join(" · ");
}
