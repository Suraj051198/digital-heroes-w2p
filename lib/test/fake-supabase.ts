import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * In-memory stand-in for the Supabase client, for unit tests only. It
 * understands the query-builder calls this codebase uses (select / eq / in /
 * order / limit / single / insert / update / delete) plus storage upload,
 * download and remove, and records every write in `log` so a test can prove
 * that something did NOT happen (e.g. no print file written before approval).
 * Select column lists and embeds are ignored: fixtures carry nested objects.
 */

type Row = Record<string, unknown>;
export type LogEntry =
  | { op: "insert" | "update" | "delete"; table: string; rows: Row[] }
  | { op: "upload" | "remove"; bucket: string; paths: string[] };

export function fakeSupabase(tables: Record<string, Row[]>, files: Record<string, Uint8Array | string> = {}) {
  const db = {
    tables: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))])) as Record<string, Row[]>,
    files: new Map(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? new TextEncoder().encode(v) : v])),
    log: [] as LogEntry[],
  };

  class Query implements PromiseLike<{ data: unknown; error: unknown; count?: number }> {
    private filters: ((r: Row) => boolean)[] = [];
    private sort?: { col: string; asc: boolean };
    private max?: number;
    private mode: "select" | "insert" | "update" | "delete" = "select";
    private payload: unknown;
    private one: false | "single" | "maybe" = false;
    private counted = false;

    constructor(private table: string) {}

    select(_cols?: string, opts?: { count?: string; head?: boolean }) {
      if (opts?.count) this.counted = true;
      return this;
    }
    eq(col: string, val: unknown) {
      this.filters.push((r) => r[col] === val);
      return this;
    }
    in(col: string, vals: unknown[]) {
      this.filters.push((r) => vals.includes(r[col]));
      return this;
    }
    is(col: string, val: unknown) {
      this.filters.push((r) => (r[col] ?? null) === val);
      return this;
    }
    order(col: string, opts: { ascending?: boolean } = {}) {
      this.sort = { col, asc: opts.ascending ?? true };
      return this;
    }
    limit(n: number) {
      this.max = n;
      return this;
    }
    insert(v: Row | Row[]) {
      this.mode = "insert";
      this.payload = v;
      return this;
    }
    update(v: Row) {
      this.mode = "update";
      this.payload = v;
      return this;
    }
    delete() {
      this.mode = "delete";
      return this;
    }
    single() {
      this.one = "single";
      return this;
    }
    maybeSingle() {
      this.one = "maybe";
      return this;
    }

    then<A = { data: unknown; error: unknown }, B = never>(
      ok?: ((v: { data: unknown; error: unknown; count?: number }) => A | PromiseLike<A>) | null,
      fail?: ((e: unknown) => B | PromiseLike<B>) | null,
    ): PromiseLike<A | B> {
      return Promise.resolve().then(() => this.run()).then(ok, fail);
    }

    private run() {
      const rows = (db.tables[this.table] ??= []);
      let out: Row[];
      if (this.mode === "insert") {
        out = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((r) => ({ id: crypto.randomUUID(), ...(r as Row) }));
        rows.push(...out);
        db.log.push({ op: "insert", table: this.table, rows: out });
      } else {
        const matched = rows.filter((r) => this.filters.every((f) => f(r)));
        if (this.mode === "update") {
          matched.forEach((r) => Object.assign(r, this.payload));
          db.log.push({ op: "update", table: this.table, rows: matched });
          out = matched;
        } else if (this.mode === "delete") {
          db.tables[this.table] = rows.filter((r) => !matched.includes(r));
          db.log.push({ op: "delete", table: this.table, rows: matched });
          out = matched;
        } else {
          out = [...matched];
          if (this.sort) {
            const { col, asc } = this.sort;
            out.sort((a, b) => ((a[col] as number) > (b[col] as number) ? 1 : -1) * (asc ? 1 : -1));
          }
          if (this.max !== undefined) out = out.slice(0, this.max);
        }
      }
      if (this.one) {
        if (out.length === 0) return { data: null, error: this.one === "single" ? { message: "No rows" } : null };
        return { data: out[0], error: null };
      }
      return { data: out, error: null, ...(this.counted ? { count: out.length } : {}) };
    }
  }

  const storage = {
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array | Blob) => {
        const data = bytes instanceof Blob ? new Uint8Array(await bytes.arrayBuffer()) : bytes;
        db.files.set(`${bucket}/${path}`, data);
        db.log.push({ op: "upload", bucket, paths: [path] });
        return { data: { path }, error: null };
      },
      download: async (path: string) => {
        const b = db.files.get(`${bucket}/${path}`);
        return b ? { data: new Blob([b as BlobPart]), error: null } : { data: null, error: { message: "Object not found" } };
      },
      remove: async (paths: string[]) => {
        paths.forEach((p) => db.files.delete(`${bucket}/${p}`));
        db.log.push({ op: "remove", bucket, paths });
        return { data: paths, error: null };
      },
    }),
  };

  const client = { from: (t: string) => new Query(t), storage } as unknown as SupabaseClient;
  return { client, db };
}
