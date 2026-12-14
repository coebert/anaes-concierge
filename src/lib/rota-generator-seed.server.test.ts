import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { loadLiveGeneratorSeed } from "./rota-generator-seed.server";
const doctor = {
  id: "doctor-1",
  full_name: "Synthetic trainee",
  grade: "trainee",
  active: true,
  left_at: null,
  start_date: "2026-08-01",
  rotation_end_date: "2027-08-01",
  ltft_days_off: [3],
};
const window = { from: "2026-12-14", to: "2027-01-10" };
function fixture({ allowances = 1, failPage = false, people = 1 } = {}) {
  const calls: Array<{ table: string; fields: string; from: number; to: number }> = [],
    tables: Record<string, Array<Record<string, unknown>>> = {
      profiles: Array.from({ length: people }, (_, n) => ({ ...doctor, id: "doctor-" + (n + 1) })),
      leave_allowances: Array.from({ length: allowances }, (_, n) => ({
        id: String(n).padStart(5, "0"),
        staff_id: "doctor-1",
        leave_year_start: "2026-01-01",
        ltft_fraction: 0.8,
      })),
      rota_planning_requests: [],
      leave_requests: [
        {
          id: "leave-1",
          staff_id: "doctor-1",
          type: "annual",
          status: "approved",
          start_date: "2026-12-21",
          end_date: "2026-12-22",
        },
      ],
    };
  const client = {
    from(table: string) {
      let fields = "";
      const query = {
        select(value: string) {
          fields = value;
          return query;
        },
        eq() {
          return query;
        },
        is() {
          return query;
        },
        in() {
          return query;
        },
        lte() {
          return query;
        },
        gte() {
          return query;
        },
        order(key: string) {
          expect(key).toBe("id");
          return query;
        },
        range(from: number, to: number) {
          calls.push({ table, fields, from, to });
          if (failPage && table === "leave_allowances" && from > 0)
            return Promise.resolve({ data: null, error: { message: "Synthetic page failure" } });
          return Promise.resolve({ data: tables[table].slice(from, to + 1), error: null });
        },
      };
      return query;
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, calls };
}
describe("live generator seed", () => {
  it("denies ordinary members before reading service-role data", async () => {
    const f = fixture();
    await expect(loadLiveGeneratorSeed(f.client, new Set(["staff"]), window)).rejects.toThrow(
      "coordinator",
    );
    expect(f.calls).toHaveLength(0);
  });
  it("loads live trainee availability without contacts, notes, automatic rota groups or inferred work budgets", async () => {
    const f = fixture();
    const result = await loadLiveGeneratorSeed(f.client, new Set(["rota_coordinator"]), window);
    expect(result.snapshot).toBe(false);
    expect(result.staff[0]).toMatchObject({
      name: "Synthetic trainee",
      cohort: "",
      fte: 0.8,
      weeklyHours: "",
      daysOff: "4",
    });
    expect(result.absences).toHaveLength(1);
    expect(result.warning).not.toContain("12 December");
    for (const call of f.calls) expect(call.fields).not.toMatch(/email|gmc|reason|notes|password/);
    expect(result.fixed).toEqual([]);
  });
  it("pages beyond the database's first 1,000 rows", async () => {
    const f = fixture({ allowances: 1001 });
    await loadLiveGeneratorSeed(f.client, new Set(["admin"]), window);
    expect(f.calls.some((c) => c.table === "leave_allowances" && c.from === 1000)).toBe(true);
  });
  it("rejects a later-page failure rather than returning a partial planning seed", async () => {
    const f = fixture({ allowances: 1001, failPage: true });
    await expect(loadLiveGeneratorSeed(f.client, new Set(["admin"]), window)).rejects.toThrow(
      "failed to load",
    );
  });
  it("rejects more than 200 trainee records instead of silently dropping doctors", async () => {
    const f = fixture({ people: 201 });
    await expect(loadLiveGeneratorSeed(f.client, new Set(["admin"]), window)).rejects.toThrow(
      "incomplete",
    );
  });
});
