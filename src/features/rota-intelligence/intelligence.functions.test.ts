import { describe, expect, it } from "vitest";
import { loadMyIntelligence } from "./intelligence.functions";
const ME = "11111111-1111-1111-1111-111111111111",
  OTHER = "22222222-2222-2222-2222-222222222222";
const now = new Date("2027-01-04T12:00:00Z");
const shared = {
  id: "raw-id",
  staff_id: OTHER,
  supervisor_id: null,
  attending_consultant_ids: [ME, OTHER],
  session_date: "2027-01-04",
  session: "am",
  duty_type: "theatre",
  role_on_list: "supervised",
  theatre_session_id: "raw-list-id",
  list: {
    id: "raw-list-id",
    session_date: "2027-01-04",
    session: "am",
    theatre: { name: "Theatre 1" },
    specialty: { name: "ENT" },
  },
};
function mockDb(rows: unknown[] = [shared], errorTable = "") {
  const calls: { table: string; ops: [string, unknown[]][] }[] = [];
  const db = {
    from(table: string) {
      const call = { table, ops: [] as [string, unknown[]][] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lte", "in", "or", "order"])
        builder[m] = (...a: unknown[]) => {
          call.ops.push([m, a]);
          return builder;
        };
      builder.maybeSingle = async () =>
        table === errorTable
          ? { data: null, error: { message: "denied" } }
          : {
              data: {
                start_date: "2020-01-01",
                rotation_end_date: null,
                grade: "consultant",
                ltft_days_off: [],
              },
              error: null,
            };
      builder.range = async (a: number) =>
        table === errorTable
          ? { data: null, error: { message: "denied" } }
          : { data: a === 0 && table === "rota_assignments" ? rows : [], error: null };
      return builder;
    },
  };
  return { db, calls };
}
describe("personal intelligence server reads", () => {
  it("uses RLS caller, bounded paginated exact relation queries and strips every other staff identifier", async () => {
    const { db, calls } = mockDb();
    const result = await loadMyIntelligence(db as never, ME, now);
    const rota = calls.find((c) => c.table === "rota_assignments")!;
    expect(rota.ops).toContainEqual([
      "or",
      [`staff_id.eq.${ME},attending_consultant_ids.cs.{${ME}},supervisor_id.eq.${ME}`],
    ]);
    expect(rota.ops).toContainEqual(["gte", ["session_date", "2027-01-03"]]);
    expect(rota.ops).toContainEqual(["lte", ["session_date", "2027-01-31"]]);
    expect(rota.ops).toContainEqual(["order", ["id", { ascending: true }]]);
    const leaves = calls.find((c) => c.table === "leave_requests")!;
    expect(leaves.ops).toContainEqual(["eq", ["staff_id", ME]]);
    expect(leaves.ops).toContainEqual(["lte", ["start_date", "2027-02-01"]]);
    expect(
      calls.every(
        (c) =>
          !c.ops.some(
            ([m, a]) =>
              m === "select" && /notes|reason|email|gmc|surgical_consultant|pay/.test(String(a[0])),
          ),
      ),
    ).toBe(true);
    expect(result.days[0].slots.am[0].relationship).toBe("Named attending");
    expect(JSON.stringify(result)).not.toMatch(/22222222|raw-id|raw-list-id/);
  });
  it("rejects unrelated rows, errors and invalid identity", async () => {
    await expect(
      loadMyIntelligence(
        mockDb([{ ...shared, attending_consultant_ids: [] }]).db as never,
        ME,
        now,
      ),
    ).rejects.toThrow(/unrelated/);
    await expect(
      loadMyIntelligence(mockDb([], "leave_requests").db as never, ME, now),
    ).rejects.toThrow();
    await expect(loadMyIntelligence(mockDb([], "profiles").db as never, ME, now)).rejects.toThrow(
      /working-pattern/,
    );
    await expect(loadMyIntelligence(mockDb().db as never, "not-a-uuid", now)).rejects.toThrow(
      /Forbidden/,
    );
  });
});
