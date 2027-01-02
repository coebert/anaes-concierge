import { describe, expect, it } from "vitest";
import { workloadEquity, adjustedRate, type Person, type Plan, type WorkloadDuty } from "./model";
import { onCallPattern } from "./on-call-pattern";

const window = { start: "2026-12-01", end: "2026-12-28" };
const person: Person = {
  id: "a",
  full_name: "Synthetic Doctor",
  grade: "consultant",
  training_level: null,
  active: true,
  start_date: "2026-01-01",
  left_at: null,
  rotation_end_date: null,
};
const plan: Plan = {
  id: "p",
  staff_id: "a",
  valid_from: "2026-01-01",
  valid_to: null,
  total_pas: 5,
  dcc_pas: 4,
  spa_pas: 1,
  ltft: true,
  ltft_percentage: 50,
};
let next = 0;
const duty = (date: string, overrides: Partial<WorkloadDuty> = {}): WorkloadDuty => ({
  id: "d" + next++,
  staff_id: "a",
  session_date: date,
  session: "night",
  duty_type: "general_consultant_oncall",
  role_on_list: null,
  extra_type: null,
  is_non_sag: false,
  theatre_session_id: null,
  attending_consultant_ids: null,
  theatre_sessions: null,
  ...overrides,
});
function report(
  duties: WorkloadDuty[],
  overrides: Partial<Parameters<typeof workloadEquity>[0]> = {},
) {
  return workloadEquity({
    window,
    people: [person],
    plans: [plan],
    allowances: [],
    leave: [],
    duties,
    verify: () => false,
    ...overrides,
  });
}
describe("on-call distribution", () => {
  it("deduplicates both halves, linked attending IDs and same-day roles, separating additional work", () => {
    const result = report([
      duty("2026-12-04", { session: "eve", attending_consultant_ids: ["a", "a"] }),
      duty("2026-12-04"),
      duty("2026-12-04", { duty_type: "icu_consultant_oncall" }),
      duty("2026-12-05", { duty_type: "icu_consultant_oncall" }),
      duty("2026-12-06", { duty_type: "icu_consultant_oncall", extra_type: "locum" }),
      duty("2026-12-07", { extra_type: "extra", session: "am" }), // not on-call half
      duty("2026-12-07", { extra_type: "extra", duty_type: "theatre" }), // not explicit consultant call
      duty("2026-12-15", { duty_type: "nhh_oncall" }),
    ]);
    const row = result.rows[0];
    const p = onCallPattern(row, result.invalidRows, () => false);
    expect(p).toMatchObject({
      planned: 3,
      general: 1,
      icu: 2,
      other: 1,
      additional: 1,
      total: 4,
      weekend: 2,
      peakSeven: 3,
      shortestGap: 1,
      latest: "2026-12-15",
      rate: 6,
      provisional: false,
    });
    expect(p.rate).toEqual(adjustedRate(row, "onCall"));
    expect(p.weeks[0]).toMatchObject({
      start: "2026-11-30",
      from: window.start,
      to: "2026-12-06",
      planned: 2,
      additional: 1,
      distinct: 3,
      verify: false,
    });
    expect(p.weeks.at(-1)).toMatchObject({
      start: "2026-12-28",
      from: "2026-12-28",
      to: "2026-12-28",
    });
  });
  it("counts an additional and job-planned start on the same date only once in combined metrics", () => {
    const row = report([
      duty("2026-12-05", { session: "eve" }),
      duty("2026-12-05", { extra_type: "locum", duty_type: "icu_consultant_oncall" }),
    ]).rows[0];
    expect(onCallPattern(row, 0, () => false)).toMatchObject({
      planned: 1,
      additional: 1,
      total: 1,
      weekend: 1,
      peakSeven: 1,
      shortestGap: null,
    });
  });
  it("rolling seven days crosses week boundaries and excludes the eighth day", () => {
    const row = report([
      duty("2026-12-05"),
      duty("2026-12-07"),
      duty("2026-12-11"),
      duty("2026-12-12"),
    ]).rows[0];
    const p = onCallPattern(row, 0, () => false);
    expect(p.peakSeven).toBe(3);
    expect(p.weeks[0].distinct).toBe(1);
    expect(p.weeks[1].distinct).toBe(3);
    const boundary = report([duty("2026-12-05"), duty("2026-12-12")]).rows[0];
    expect(onCallPattern(boundary, 0, () => false).peakSeven).toBe(1);
  });
  it("withholds the rate and flags provisional source dates, including weeks with no entries", () => {
    const bad = (d: string) => d === "2026-12-20";
    const row = report([duty("2026-12-04")], { verify: bad }).rows[0];
    const pattern = onCallPattern(row, 0, bad);
    expect(pattern).toMatchObject({ planned: 1, provisional: true, rate: null });
    expect(pattern.weeks.find((w) => w.start === "2026-12-14")).toMatchObject({
      distinct: 0,
      verify: true,
    });
    expect(onCallPattern(row, 1, () => false).rate).toBeNull();
  });
  it("does not treat no data as zero workload; does not invent a contract basis", () => {
    const empty = report([]).rows[0];
    expect(onCallPattern(empty, 0, () => false)).toMatchObject({
      hasRecords: false,
      provisional: true,
      rate: null,
      peakSeven: null,
    });
    const missing = report([duty("2026-12-04")], { plans: [] }).rows[0];
    expect(onCallPattern(missing, 0, () => false)).toMatchObject({ planned: 1, rate: null });
  });
  it("mixed planned/extra and ambiguous slots are not promoted into on-call counts or adjustment", () => {
    const row = report([
      duty("2026-12-03"),
      duty("2026-12-03", { extra_type: "WLI" }),
      duty("2026-12-04", { duty_type: "theatre" }),
      duty("2026-12-05"),
    ]).rows[0];
    expect(onCallPattern(row, 0, () => false)).toMatchObject({
      planned: 1,
      additional: 0,
      provisional: true,
      rate: null,
    });
  });
  it("limits week cells to in-post dates rather than treating time before a new starter as free", () => {
    const row = report([duty("2026-12-09")], { people: [{ ...person, start_date: "2026-12-09" }] })
      .rows[0];
    const p = onCallPattern(row, 0, () => false);
    expect(p.weeks[0]).toMatchObject({ start: "2026-12-07", from: "2026-12-09" });
    expect(p.weeks.some((w) => w.start < "2026-12-07")).toBe(false);
  });
});
