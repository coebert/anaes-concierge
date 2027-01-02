import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCoverMatrix } from "./queries";
import { loadCoverEvidence } from "./evidence-queries";
import { loadSpecialtyResilience } from "./resilience-queries";
import { loadTrainingOpportunities } from "../training-opportunities/queries";
import { loadWorkloadEquity } from "../workload-equity/queries";
import type { PagedSelectOptions } from "@/lib/paged-select";

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/paged-select", () => ({ pagedSelect: read }));

type Call = { table: string; columns: string; order: readonly string[]; filters: string[] };
const calls: Call[] = [];
beforeEach(() => {
  calls.length = 0;
  read.mockReset();
  read.mockImplementation(async (table: string, columns: string, opts: PagedSelectOptions) => {
    const filters: string[] = [];
    const q = {
      eq(k: string, v: unknown) {
        filters.push(k + "=" + v);
        return this;
      },
      in(k: string, v: unknown[]) {
        filters.push(k + "=" + v.join(","));
        return this;
      },
      gte(k: string, v: unknown) {
        filters.push(k + ">=" + v);
        return this;
      },
      or(value: string) {
        filters.push(value);
        return this;
      },
      lte(k: string, v: unknown) {
        filters.push(k + "<=" + v);
        return this;
      },
    };
    opts.filter?.(q as never);
    calls.push({ table, columns, order: opts.order, filters });
    return [];
  });
});
const start = "2027-01-04",
  end = "2027-01-10";
describe("read-only cover and resilience queries", () => {
  it("includes prior and next-day commitments and minimal leave fields; stable ordering", async () => {
    await loadCoverMatrix(start, end);
    expect(calls.find((c) => c.table === "rota_assignments")?.filters).toEqual([
      "session_date>=2027-01-02",
      "session_date<=2027-01-11",
    ]);
    expect(calls.find((c) => c.table === "leave_requests")?.filters).toContain(
      "end_date>=2027-01-03",
    );
    expect(calls.find((c) => c.table === "leave_requests")?.columns).not.toMatch(
      /reason|notes|leave_type/,
    );
    expect(calls.find((c) => c.table === "profiles")?.columns).not.toMatch(/email|gmc|token/);
    expect(calls.every((c) => c.order.at(-1) === "id")).toBe(true);
  });
  it("does not read unrelated competencies or prior different roles for ICU duty", async () => {
    const result = await loadCoverEvidence(start, end, "2027-01-01", "icu_consultant_oncall");
    expect(calls.map((c) => c.table)).toEqual(["rota_assignments"]);
    expect(calls[0].filters).toContain("duty_type=icu_consultant_oncall");
    expect(result.historyEnd).toBe("2026-12-30");
  });
  it("loads only dated group confirmations for junior night roles", async () => {
    await loadCoverEvidence(start, end, start, "sho_oncall");
    const group = calls.find((c) => c.table === "rota_group_days")!;
    expect(group.filters).toEqual(["duty_date>=2027-01-03", "duty_date<=2027-01-10"]);
    expect(group.columns).toBe("staff_id,duty_date,duty_group");
    expect(group.order).toEqual(["duty_date", "staff_id", "duty_group"]);
  });
  it("bounds distant future theatre queries to history and target windows separately", async () => {
    await loadCoverEvidence("2027-11-01", "2027-11-07", "2027-01-01", "theatre");
    const windows = calls.filter((c) => c.table === "theatre_sessions");
    expect(windows).toHaveLength(2);
    expect(windows[0].filters).toContain("session_date<=2026-12-30");
    expect(windows[1].filters).toContain("session_date>=2027-10-31");
    expect(
      calls.every(
        (c) =>
          !/notes|reason|surgical_consultant|email|gmc|token/.test(c.columns) &&
          c.order.at(-1) === "id",
      ),
    ).toBe(true);
  });
  it("propagates errors rather than reporting missing cover or a blank dashboard", async () => {
    read.mockRejectedValue(new Error("Page unavailable"));
    await expect(loadCoverMatrix(start, end)).rejects.toThrow("Page unavailable");
    await expect(loadCoverEvidence(start, end, start, "theatre")).rejects.toThrow(
      "Page unavailable",
    );
    await expect(loadSpecialtyResilience(start, end)).rejects.toThrow("Page unavailable");
  });
  it("limits resilience to dated theatre halves with no raw source labels or private notes", async () => {
    await loadSpecialtyResilience(start, end);
    const duty = calls.find((c) => c.table === "rota_assignments")!;
    expect(duty.filters).toContain("duty_type=theatre");
    expect(duty.filters).toContain("session=am,pm");
    expect(
      calls.every((c) => !/notes|reason|surgical_consultant|email|gmc|token/.test(c.columns)),
    ).toBe(true);
    await expect(loadSpecialtyResilience(start, "2027-02-10")).rejects.toThrow(/valid range/);
  });
});

describe("workload evidence reads", () => {
  it("uses bounded read-only minimal fields and deterministic pagination", async () => {
    await loadWorkloadEquity("2026-12-01", "2026-12-28");
    expect(calls.map((c) => c.table)).toEqual([
      "profiles",
      "job_plans",
      "leave_allowances",
      "leave_requests",
      "rota_assignments",
    ]);
    expect(calls.find((c) => c.table === "job_plans")?.filters).toContain(
      "valid_to.is.null,valid_to.gte.2026-12-01",
    );
    expect(calls.find((c) => c.table === "leave_requests")?.filters).toContain("status=approved");
    expect(calls.find((c) => c.table === "rota_assignments")?.filters).toEqual([
      "session_date>=2026-12-01",
      "session_date<=2026-12-28",
    ]);
    expect(
      calls.every(
        (c) =>
          c.order.at(-1) === "id" &&
          !/reason|notes|leave_type|pay|email|gmc|token|on_call_commitment/.test(c.columns),
      ),
    ).toBe(true);
  });
  it("does not interpret a failed query as an empty workload; rejects overlong ranges", async () => {
    read.mockRejectedValue(new Error("Source unavailable"));
    await expect(loadWorkloadEquity(start, end)).rejects.toThrow("Source unavailable");
    read.mockClear();
    await expect(loadWorkloadEquity("2026-01-01", "2027-02-01")).rejects.toThrow(/valid range/);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("training opportunity reads", () => {
  it("separates completed history and future commitments with stable minimal projections", async () => {
    await loadTrainingOpportunities("2026-10-01", "2027-01-04", "2027-01-10");
    const rota = calls.filter((c) => c.table === "rota_assignments");
    expect(rota).toHaveLength(2);
    expect(
      rota.some(
        (c) =>
          c.filters.includes("duty_type=theatre") && c.filters.includes("session_date<=2027-01-03"),
      ),
    ).toBe(true);
    expect(
      rota.some(
        (c) =>
          c.filters.includes("session_date>=2027-01-02") &&
          c.filters.includes("session_date<=2027-01-11"),
      ),
    ).toBe(true);
    expect(
      calls.every(
        (c) =>
          c.order.at(-1) === "id" &&
          !/notes|reason|leave_type|surgical_consultant|email|gmc|token|pay/.test(c.columns),
      ),
    ).toBe(true);
    expect(calls.find((c) => c.table === "trainee_targets")?.columns).toContain(
      "required_supervised",
    );
  });
  it("rejects invalid ranges and read failures instead of returning an empty view", async () => {
    await expect(
      loadTrainingOpportunities("2025-01-01", "2027-01-04", "2027-01-10"),
    ).rejects.toThrow(/valid history/);
    await expect(
      loadTrainingOpportunities("2026-12-01", "2027-01-04", "2027-02-01"),
    ).rejects.toThrow(/valid history/);
    expect(read).not.toHaveBeenCalled();
    read.mockRejectedValue(new Error("Source unavailable"));
    await expect(
      loadTrainingOpportunities("2026-12-01", "2027-01-04", "2027-01-10"),
    ).rejects.toThrow("Source unavailable");
  });
});
