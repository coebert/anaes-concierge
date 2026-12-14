import { describe, it, expect, vi, afterEach } from "vitest";
import { inbox, submit, withdraw } from "./service.server";
import { parseList, problem, submission } from "./model";
import { generatorSeed } from "@/features/rota-generator/source-model.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const actor = { userId: "a", roles: new Set(["staff"]) },
  writer = { userId: "c", roles: new Set(["rota_coordinator"]) };
const batch = parseList(
  "AL,15/02/2030,17/02/2030\nSL\t18/02/2030\t18/02/2030\t09:00\t17:00\nNOC,21/02/2030",
);
const profile = { id: "a", grade: "trainee", active: true, left_at: null, full_name: "Example A" };
type Row = Record<string, unknown>;
function fixture(fail = false) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2030-01-01T12:00Z"));
  const rows: Row[] = [{ id: "r", ...batch[2], staff_id: "b", withdrawn_at: null }];
  const tables: Record<string, Row[]> = {
    profiles: [profile, { ...profile, id: "b", full_name: "Example B" }],
    rota_planning_requests: rows,
  };
  const client = {
    from(name: string) {
      let set = tables[name],
        patch: Row = {};
      const q = {
        select(fields: string) {
          expect(fields).not.toMatch(/reason|note|email|phone|submitted_by/);
          return q;
        },
        eq(k: string, v: unknown) {
          set = set.filter((e) => e[k] === v);
          return q;
        },
        is(k: string, v: unknown) {
          return q.eq(k, v);
        },
        in(k: string, vs: string[]) {
          set = set.filter((e) => vs.includes(e[k] as string));
          return q;
        },
        gte(k: string, v: string) {
          set = set.filter((e) => String(e[k]) >= v);
          return q;
        },
        order(k: string) {
          expect(k).toBe("id");
          return q;
        },
        async range(i: number, j: number) {
          return fail && name === "rota_planning_requests"
            ? { data: null, error: { message: "unavailable" } }
            : { data: set.slice(i, j + 1), error: null };
        },
        async insert(entries: Row[]) {
          entries.forEach((e, i) => rows.push({ ...e, id: "new" + i, withdrawn_at: null }));
          return { error: null };
        },
        update(values: Row) {
          patch = values;
          return q;
        },
        async maybeSingle() {
          for (const entry of set) Object.assign(entry, patch);
          return { data: set[0], error: null };
        },
      };
      return q;
    },
  };
  return { db: client as unknown as SupabaseClient<Database>, rows };
}
afterEach(() => {
  vi.useRealTimers();
});
describe("planning requests", () => {
  it("parses a mixed Excel list and rejects impossible or ambiguous entries", () => {
    expect(batch.map((e) => e.kind)).toEqual(["annual_leave", "study_leave", "not_on_call"]);
    expect(batch[2].end_date).toBe("2030-02-21");
    expect(batch[1].study_start).toBe("09:00");
    expect(() => parseList("AL,31/02/2030")).toThrow("row 1");
    expect(() => parseList("sickness,01/01/2030")).toThrow();
    expect(problem(batch, "2030-01-01")).toBe("");
    expect(problem(batch, "2031-01-01")).toContain("future");
    expect(problem([...batch, batch[0]], "2030-01-01")).toContain("Row 4");
    expect(problem([{ ...batch[1], study_end: null }], "2030-01-01")).toContain("study times");
    expect(
      submission.safeParse({
        staffId: "30000000-0000-4000-8000-000000000000",
        entries: [{ ...batch[0], submitted_by: "b" }],
      }).success,
    ).toBe(false);
  });
  it("restricts self-service reads, submissions and withdrawals even with forged IDs", async () => {
    const { db, rows } = fixture();
    expect((await inbox(db, actor)).rows).toEqual([]);
    await expect(submit(db, actor, { staffId: "b", entries: batch })).rejects.toThrow("Forbidden");
    await expect(withdraw(db, actor, { id: "r", staffId: "a" })).rejects.toThrow("unavailable");
    await expect(inbox(db, { ...actor, userId: "inactive" })).rejects.toThrow("active trainee");
    expect(rows[0].withdrawn_at).toBeNull();
  });
  it("sends a single list to the writer and excludes withdrawn requests", async () => {
    const { db, rows } = fixture();
    expect((await submit(db, actor, { staffId: "a", entries: batch })).problem).toBe("");
    expect((await inbox(db, writer)).rows).toHaveLength(4);
    expect((await inbox(db, actor)).rows).toHaveLength(3);
    expect((await submit(db, actor, { staffId: "a", entries: batch })).problem).toContain(
      "Overlaps",
    );
    expect(rows).toHaveLength(4);
    await withdraw(db, actor, { staffId: "a", id: "new0" });
    expect((await inbox(db, writer)).rows).toHaveLength(3);
    await submit(db, writer, { staffId: "b", entries: [batch[0]] });
    expect(rows.at(-1)?.submitted_by).toBe("c");
  });
  it("stops writes and inbox on query failure", async () => {
    const { db, rows } = fixture(true);
    await expect(inbox(db, actor)).rejects.toThrow("failed to load");
    await expect(submit(db, actor, { staffId: "a", entries: batch })).rejects.toThrow();
    expect(rows).toHaveLength(1);
  });
  it("combines formal and pending requests without duplicating study attendance or clearing NOC", () => {
    const formal = [
      {
        staff_id: "a",
        start_date: "2030-02-17",
        end_date: "2030-02-19",
        type: "study",
        status: "approved",
      },
    ];
    const plans = [
      ...batch.map((e) => ({ ...e, staff_id: "a" })),
      { ...batch[0], staff_id: "b" },
      { ...batch[2], staff_id: "a", withdrawn_at: "2029-12-31" },
    ];
    const seed = generatorSeed([profile], [], formal, "2030-02-01", "2030-02-28", false, plans);
    expect(seed.absences).toHaveLength(5);
    expect(seed.absences).toContainEqual(
      expect.objectContaining({
        type: "study_leave",
        from: "2030-02-18",
        to: "2030-02-18",
        status: "approved",
        start: "09:00",
        end: "17:00",
      }),
    );
    expect(seed.absences).toContainEqual(
      expect.objectContaining({ type: "not_on_call", status: "pending" }),
    );
    expect(seed.staff[0].leaveCredit).toBe("");
  });
});
