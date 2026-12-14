import { describe, expect, it } from "vitest";
import { planAssignmentWrites, type StoredAssignment } from "./assignment-write-plan";

const window = { from: "2026-12-11", to: "2026-12-28" };
const dates = new Set(["2026-12-14", "2026-12-15"]);
const slot = (id: string, staff: string, date = "2026-12-14") => ({
  clwrota_external_id: id,
  session_date: date,
  staff_id: staff,
  session: "am",
});
const stored = (id: string, staff: string, date?: string): StoredAssignment => ({
  ...slot(id, staff, date),
  id: "row-" + id,
  locally_modified: false,
  source: "clwrota",
});
describe("rota assignment write planning", () => {
  it("preserves both slots when an external ID still belongs to another import window", () => {
    const result = planAssignmentWrites(
      [slot("reused", "new"), slot("ok", "safe")],
      [stored("reused", "old", "2026-12-04"), stored("current", "new")],
      window,
      dates,
    );
    expect([...result.outside]).toEqual(["reused"]);
    expect([...result.blocked]).toEqual(["reused"]);
    expect(result.staleIds.size).toBe(0);
  });
  it("keeps an existing duty from an unobserved date in the requested range", () => {
    const plan = planAssignmentWrites(
      [slot("id", "staff")],
      [stored("id", "staff", "2026-12-17")],
      window,
      dates,
    );
    expect(plan.blocked.has("id")).toBe(true);
    expect(plan.staleIds.size).toBe(0);
  });
  it("blocks a cascade into an edited slot before selecting any stale rows", () => {
    const plan = planAssignmentWrites(
      [slot("one", "b"), slot("two", "c"), slot("three", "a")],
      [stored("one", "a"), stored("two", "b"), { ...stored("three", "c"), locally_modified: true }],
      window,
      dates,
    );
    expect(plan.blocked.size).toBe(3);
    expect(plan.staleIds.size).toBe(0);
  });
  it("never converts manual data or unverified locks to feed-owned rows", () => {
    const plan = planAssignmentWrites(
      [slot("x", "a"), slot("y", "b")],
      [
        { ...stored("x", "a"), source: "manual" },
        { ...stored("previous", "b"), locally_modified: null },
      ],
      window,
      dates,
    );
    expect(plan.blocked.size).toBe(2);
    expect(plan.staleIds.size).toBe(0);
  });
  it("allows same-slot replacements and stable updates on observed dates", () => {
    const plan = planAssignmentWrites(
      [slot("same", "a"), slot("new", "b")],
      [stored("same", "a"), stored("old", "b")],
      window,
      dates,
    );
    expect([...plan.staleIds]).toEqual(["row-old"]);
    expect([...plan.preExisting]).toEqual(["same"]);
    expect(plan.blocked.size).toBe(0);
  });
  it("permits normal in-window moves including a swap", () => {
    const plan = planAssignmentWrites(
      [slot("id1", "a", "2026-12-15"), slot("id2", "a")],
      [stored("id1", "a"), stored("id2", "a", "2026-12-15")],
      window,
      dates,
    );
    expect(plan.blocked.size).toBe(0);
    expect(plan.staleIds.size).toBe(2);
    expect(plan.preExisting.size).toBe(0);
  });
});
