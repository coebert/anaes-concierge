import { describe, expect, it } from "vitest";
import {
  adjustedRate,
  planBasis,
  validWindow,
  workloadEquity,
  type Person,
  type Plan,
  type WorkloadDuty,
} from "./model";
import type { MatrixLeave } from "@/features/cover-planning/matrix";

const window = { start: "2026-12-01", end: "2026-12-28" };
const person = (p: Partial<Person> = {}): Person => ({
  id: "a",
  full_name: "Example A",
  grade: "consultant",
  training_level: null,
  active: true,
  start_date: "2026-01-01",
  left_at: null,
  rotation_end_date: null,
  ...p,
});
const plan = (p: Partial<Plan> = {}): Plan => ({
  id: "plan",
  staff_id: "a",
  valid_from: "2026-01-01",
  valid_to: null,
  total_pas: 10,
  dcc_pas: 8,
  spa_pas: 2,
  ltft: false,
  ltft_percentage: null,
  ...p,
});
const duty = (p: Partial<WorkloadDuty> = {}): WorkloadDuty => ({
  id: "duty",
  staff_id: "a",
  session_date: "2026-12-04",
  session: "am",
  duty_type: "theatre",
  role_on_list: "solo",
  extra_type: null,
  is_non_sag: false,
  theatre_session_id: "main-list",
  attending_consultant_ids: null,
  theatre_sessions: { is_non_sag: false, theatres: { kind: "main" } },
  ...p,
});
const report = (overrides: Partial<Parameters<typeof workloadEquity>[0]> = {}) =>
  workloadEquity({
    window,
    people: [person()],
    plans: [plan()],
    allowances: [],
    leave: [],
    duties: [duty()],
    verify: () => false,
    ...overrides,
  });
const leave = (p: Partial<MatrixLeave> = {}): MatrixLeave => ({
  id: "leave",
  staff_id: "a",
  start_date: "2026-12-05",
  end_date: "2026-12-05",
  half_day_start: "pm",
  half_day_end: null,
  status: "approved",
  ...p,
});
describe("workload equity: evidence before comparison", () => {
  it("counts distinct roster slots and credits named attending staff without duplicates", () => {
    const d = duty({ attending_consultant_ids: ["a", "b", "b"] });
    const result = report({
      people: [person(), person({ id: "b", full_name: "Example B" })],
      duties: [d, { ...d, id: "import-duplicate" }, duty({ id: "pm", session: "pm" })],
    });
    expect(result.rows.map((r) => [r.person.id, r.slots, r.raw.clinical])).toEqual([
      ["a", 2, 2],
      ["b", 1, 1],
    ]);
    expect(result.rows[0].multiDuty).toBe(0);
  });
  it("separates routine work, extras, uncertain and mixed slots; private non-SAG counts", () => {
    const privateList = { is_non_sag: false, theatres: { kind: "private" } };
    const r = report({
      duties: [
        duty(),
        duty({ id: "spa", duty_type: "spa" }), // same slot: mixed
        duty({ session: "pm", theatre_session_id: null, theatre_sessions: null }),
        duty({ session_date: "2026-12-05", theatre_sessions: privateList }),
        duty({
          session_date: "2026-12-05",
          session: "pm",
          theatre_sessions: privateList,
          is_non_sag: true,
        }),
        duty({ session_date: "2026-12-06", extra_type: "WLI" }),
        duty({ session_date: "2026-12-07", extra_type: "locum" }),
        duty({ session_date: "2026-12-08", extra_type: "extra" }),
        duty({ session_date: "2026-12-09", duty_type: "spa" }),
        duty({ session_date: "2026-12-10", duty_type: "teaching" }),
      ],
    }).rows[0];
    expect(r.raw).toEqual({ clinical: 1, spa: 1, onCall: 0, nights: 0, weekends: 1, extra: 4 });
    expect(r.extras).toEqual({ sag: 1, wli: 1, locum: 1, extra: 1 });
    expect([r.mixed, r.uncertain, r.other, r.multiDuty]).toEqual([1, 1, 1, 1]);
    expect(adjustedRate(r, "clinical")).toBeNull();
  });
  it("does not double count on-call evening/night and counts weekend start dates only", () => {
    const call = (date: string, session: string) =>
      duty({ session_date: date, session, duty_type: "general_consultant_oncall" });
    const r = report({
      duties: [
        call("2026-12-04", "eve"),
        call("2026-12-04", "night"),
        call("2026-12-05", "eve"),
        call("2026-12-05", "night"),
        duty({ session_date: "2026-12-05", session: "am" }),
        duty({ session_date: "2026-12-06", session: "eve", duty_type: "admin" }),
      ],
    }).rows[0];
    expect([r.raw.onCall, r.raw.nights, r.raw.weekends, r.ooh]).toEqual([2, 2, 2, 2]);
  });
  it("weights a change from 10 to 5 PA across actual dates, without double applying LTFT", () => {
    const plans = [
      plan({ valid_to: "2026-12-14" }),
      plan({
        id: "p2",
        valid_from: "2026-12-15",
        total_pas: 5,
        dcc_pas: 4,
        spa_pas: 1,
        ltft: true,
        ltft_percentage: 50,
      }),
    ];
    const r = report({
      plans,
      duties: [duty(), duty({ session: "pm" }), duty({ session_date: "2026-12-15" })],
    }).rows[0];
    expect(r.basis.equivalentDays).toBe(21);
    expect(r.basis.meanPa).toBe(7.5);
    expect(r.basis.meanDcc).toBe(6);
    expect(adjustedRate(r, "clinical")).toBe(4);
  });
  it("uses explicit trainee FTE rather than PAs, never an allowance default", () => {
    const trainee = person({ grade: "trainee", training_level: "CT2" });
    const allowance = { staff_id: "a", leave_year_start: "2026-08-01", ltft_fraction: 1 };
    const r = report({
      people: [trainee],
      plans: [plan({ total_pas: 0, dcc_pas: 0, spa_pas: 0, ltft: true, ltft_percentage: 60 })],
      allowances: [allowance],
    }).rows[0];
    expect(r.basis.equivalentDays).toBeCloseTo(16.8);
    expect(r.basis.allowanceFte).toBe(1);
    expect(adjustedRate(r, "clinical")).toBeCloseTo(1 / 0.6);
    const missing = report({ people: [trainee], plans: [], allowances: [allowance] }).rows[0];
    expect(missing.basis.status).toBe("gap");
    expect(adjustedRate(missing, "clinical")).toBeNull();
    expect(
      planBasis(trainee, [plan({ ltft: true, ltft_percentage: null })], [], window, true).status,
    ).toBe("invalid");
  });
  it.each([
    [[plan({ valid_to: "2026-12-10" })], "gap"],
    [[plan(), plan({ id: "overlap" })], "overlap"],
    [[plan({ total_pas: 5, dcc_pas: 8 })], "invalid"],
    [[plan({ valid_from: "2026-02-30" })], "invalid"],
  ] as const)(
    "withholds adjustment for invalid, incomplete and overlapping plans",
    (plans, status) => {
      const row = report({ plans }).rows[0];
      expect(row.basis.status).toBe(status);
      expect(adjustedRate(row, "clinical")).toBeNull();
      expect(row.raw.clinical).toBe(1);
    },
  );
  it("clips trainee rotation and recorded start dates; excludes inactive/outside cohort references", () => {
    const trainee = person({
      grade: "trainee",
      start_date: "2026-12-05",
      rotation_end_date: "2026-12-15",
    });
    const r = report({
      people: [trainee, person({ id: "b", active: false })],
      duties: [
        duty(),
        duty({ session_date: "2026-12-05" }),
        duty({ session_date: "2026-12-16" }),
        duty({ staff_id: "b" }),
      ],
      verify: (d) => d < "2026-12-05" || d > "2026-12-15",
    });
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].basis.days).toBe(11);
    expect(r.rows[0].raw.clinical).toBe(1);
    expect(r.rows[0].sourceDaysToCheck).toBe(0);
    expect(r.outsideReferences).toBe(3);
    const unknown = report({ people: [person({ start_date: null })] }).rows[0];
    expect(unknown.basis.status).toBe("dates-unknown");
    expect(adjustedRate(unknown, "clinical")).toBeNull();
  });
  it("uses unique approved leave halves as context, not a denominator deduction", () => {
    const r = report({
      leave: [
        leave(),
        leave({ id: "duplicate" }),
        leave({
          id: "full",
          start_date: "2026-12-06",
          end_date: "2026-12-06",
          half_day_start: null,
        }),
        leave({
          id: "pending",
          status: "pending",
          start_date: "2026-12-09",
          end_date: "2026-12-09",
        }),
      ],
    }).rows[0];
    expect(r.leaveDays).toBe(1.5);
    expect(r.basis.equivalentDays).toBe(28);
    expect(adjustedRate(r, "clinical")).toBe(1);
    expect(() => report({ leave: [leave({ start_date: "2026-02-30" })] })).toThrow(/invalid dates/);
  });
  it("withholds rates on any unverified date, lack of records or invalid source rows", () => {
    const r = report({ verify: (d) => d === "2026-12-28" }).rows[0];
    expect(r.raw.clinical).toBe(1);
    expect(r.sourceDaysToCheck).toBe(1);
    expect(adjustedRate(r, "clinical")).toBeNull();
    const empty = report({ duties: [] }).rows[0];
    expect(empty.slots).toBe(0);
    expect(adjustedRate(empty, "clinical")).toBeNull();
    const invalid = report({ duties: [duty(), duty({ session: "unknown" })] });
    expect(invalid.invalidRows).toBe(1);
    expect(adjustedRate(invalid.rows[0], "clinical", invalid.invalidRows)).toBeNull();
  });
  it("bounds calendar analysis to 366 days and rejects malformed or reversed dates", () => {
    expect(validWindow("2026-01-01", "2027-01-01")).toBe(true);
    expect(validWindow("2026-01-01", "2027-01-02")).toBe(false);
    expect(validWindow("2026-02-30", "2026-03-01")).toBe(false);
    expect(validWindow(window.end, window.start)).toBe(false);
  });
});
