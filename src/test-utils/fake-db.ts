// A small in-memory stand-in for the database client, for tests that run the
// real import / comparison code on synthetic rows. It records every write and
// enforces the one-duty-per-person-per-half rule the real table has.

export type Row = Record<string, unknown>;
type DbError = { message: string; code?: string } | null;
type Result = { data: unknown; error: DbError; count?: number | null };

export interface Write {
  table: string;
  op: "insert" | "upsert" | "update" | "delete";
  rows: Row[];
}

export function createFakeDb(initial: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(initial)) tables[name] = rows.map((r) => ({ ...r }));
  const writes: Write[] = [];
  /** "table:op" (op also "select") → error message to return. */
  const failures: Record<string, string> = {};
  let nextId = 1;

  const table = (name: string) => (tables[name] ??= []);

  function slotClash(name: string, row: Row, self: Row | undefined) {
    if (name !== "rota_assignments") return false;
    return table(name).some(
      (r) =>
        r !== self &&
        r["staff_id"] === row["staff_id"] &&
        r["session_date"] === row["session_date"] &&
        r["session"] === row["session"],
    );
  }

  function from(name: string) {
    let op: Write["op"] | "select" = "select";
    let payload: Row[] = [];
    let conflict: string[] = [];
    const filters: Array<(r: Row) => boolean> = [];
    const orders: Array<{ col: string; asc: boolean }> = [];
    let window: [number, number] | null = null;
    let head = false;
    let single: "one" | "maybe" | null = null;

    const compare = (a: unknown, b: unknown) => {
      if (a === b) return 0;
      if (a == null) return -1;
      if (b == null) return 1;
      return (a as string) < (b as string) ? -1 : 1;
    };

    function run(): Result {
      const failure = failures[`${name}:${op}`];
      if (failure) return { data: null, error: { message: failure }, count: null };
      const matches = () => table(name).filter((r) => filters.every((f) => f(r)));
      let out: Row[] = [];
      if (op === "insert" || op === "upsert") {
        for (const row of payload) {
          const prior =
            op === "upsert" && conflict.length
              ? table(name).find((r) => conflict.every((c) => r[c] === row[c]))
              : undefined;
          const next = prior ? { ...prior, ...row } : { id: `gen-${nextId++}`, ...row };
          if (slotClash(name, next, prior)) {
            return { data: null, error: { message: "duplicate staff slot", code: "23505" } };
          }
          if (prior) Object.assign(prior, row);
          else table(name).push(next);
          out.push(prior ?? next);
        }
        writes.push({ table: name, op, rows: payload.map((r) => ({ ...r })) });
      } else if (op === "update") {
        out = matches();
        const patch = payload[0] ?? {};
        for (const row of out) Object.assign(row, patch);
        if (out.length) writes.push({ table: name, op, rows: out.map((r) => ({ ...r })) });
      } else if (op === "delete") {
        out = matches();
        tables[name] = table(name).filter((r) => !out.includes(r));
        if (out.length) writes.push({ table: name, op, rows: out });
      } else {
        out = matches().sort((a, b) => {
          for (const o of orders) {
            const c = compare(a[o.col], b[o.col]);
            if (c) return o.asc ? c : -c;
          }
          return 0;
        });
      }
      const count = out.length;
      if (window) out = out.slice(window[0], window[1] + 1);
      else if (op === "select") out = out.slice(0, 1000); // the real API's cap
      const copies = out.map((r) => ({ ...r }));
      if (single) {
        return {
          data: copies[0] ?? null,
          error: single === "one" && !copies[0] ? { message: "no rows" } : null,
          count,
        };
      }
      return { data: head ? null : copies, error: null, count };
    }

    const q = {
      select(_cols?: string, opts?: { head?: boolean }) {
        head = !!opts?.head;
        return q;
      },
      insert(rows: Row | Row[]) {
        op = "insert";
        payload = Array.isArray(rows) ? rows : [rows];
        return q;
      },
      upsert(rows: Row | Row[], opts?: { onConflict?: string }) {
        op = "upsert";
        payload = Array.isArray(rows) ? rows : [rows];
        conflict = (opts?.onConflict ?? "id").split(",");
        return q;
      },
      update(patch: Row) {
        op = "update";
        payload = [patch];
        return q;
      },
      delete() {
        op = "delete";
        return q;
      },
      eq(c: string, v: unknown) {
        filters.push((r) => r[c] === v);
        return q;
      },
      neq(c: string, v: unknown) {
        filters.push((r) => r[c] !== v);
        return q;
      },
      in(c: string, v: readonly unknown[]) {
        filters.push((r) => v.includes(r[c]));
        return q;
      },
      gte(c: string, v: unknown) {
        filters.push((r) => compare(r[c], v) >= 0);
        return q;
      },
      lte(c: string, v: unknown) {
        filters.push((r) => compare(r[c], v) <= 0);
        return q;
      },
      gt(c: string, v: unknown) {
        filters.push((r) => compare(r[c], v) > 0);
        return q;
      },
      lt(c: string, v: unknown) {
        filters.push((r) => compare(r[c], v) < 0);
        return q;
      },
      not() {
        return q;
      },
      or() {
        return q;
      },
      order(col: string, o?: { ascending?: boolean }) {
        orders.push({ col, asc: o?.ascending !== false });
        return q;
      },
      range(a: number, b: number) {
        window = [a, b];
        return q;
      },
      limit(n: number) {
        window = [0, n - 1];
        return q;
      },
      returns() {
        return q;
      },
      single() {
        single = "one";
        return q;
      },
      maybeSingle() {
        single = "maybe";
        return q;
      },
      then<T>(ok: (v: Result) => T, fail?: (e: unknown) => T) {
        return Promise.resolve().then(run).then(ok, fail);
      },
    };
    return q;
  }

  return {
    from,
    rpc: async () => ({ data: null, error: null }),
    rows: (name: string) => table(name),
    writes,
    failures,
  };
}

export type FakeDb = ReturnType<typeof createFakeDb>;
