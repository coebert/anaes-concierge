import { describe, expect, it } from "vitest";
import {
  historicalExposure,
  upcomingOpportunities,
  exposureFor,
  targetFor,
  type TrainingTheatre,
} from "./model";
import type { MatrixPerson, MatrixDuty, MatrixLeave } from "@/features/cover-planning/matrix";
import type { CoverSession } from "@/features/cover-planning/cover-evidence";

const prior = "2026-12-28",
  today = "2027-01-04",
  end = "2027-01-10";
const trainee: MatrixPerson = {
  id: "a",
  full_name: "Example Trainee",
  grade: "trainee",
  training_level: "ST4",
  ltft_days_off: [],
  start_date: "2026-08-01",
  rotation_end_date: "2027-02-01",
  left_at: null,
};
const senior: MatrixPerson = {
  ...trainee,
  id: "s",
  full_name: "Example Senior",
  grade: "consultant",
  training_level: null,
  rotation_end_date: null,
  start_date: "2020-01-01",
};
const trainee2: MatrixPerson = { ...trainee, id: "b", full_name: "Second Trainee" };
const historical: CoverSession = {
  id: "past",
  session_date: prior,
  session: "am",
  specialty_id: "ent",
  theatre_id: "t",
};
const upcoming: CoverSession = { ...historical, id: "future", session_date: today };
const theatre: TrainingTheatre = { id: "t", name: "Theatre 1", active: true, kind: "main" };
const duty = (p: Partial<MatrixDuty> = {}): MatrixDuty => ({
  id: "d",
  staff_id: "a",
  session_date: prior,
  session: "am",
  duty_type: "theatre",
  role_on_list: "supervised",
  theatre_session_id: "past",
  ...p,
});
const seniorDuty = duty({
  id: "senior",
  staff_id: "s",
  session_date: today,
  theatre_session_id: "future",
  role_on_list: "solo",
});
const leave = (p: Partial<MatrixLeave> = {}): MatrixLeave => ({
  id: "l",
  staff_id: "a",
  start_date: today,
  end_date: today,
  half_day_start: "am",
  half_day_end: "am",
  status: "approved",
  ...p,
});
type Inputs = Parameters<typeof historicalExposure>[0];
const input = (overrides: Partial<Inputs> = {}): Inputs => ({
  people: [trainee, senior],
  history: [duty()],
  duties: [seniorDuty],
  leave: [],
  pastSessions: [historical],
  upcoming: [upcoming],
  specialties: [
    { id: "ent", name: "ENT" },
    { id: "ortho", name: "Orthopaedics" },
  ],
  theatres: [theatre],
  targets: [],
  ...overrides,
});
const history = (overrides: Partial<Inputs> = {}, verify: (d: string) => boolean = () => false) =>
  historicalExposure(input(overrides), "2026-12-01", "2027-01-03", verify)[0];
const list = (
  overrides: Partial<Inputs> = {},
  p = trainee,
  verify: (d: string) => boolean = () => false,
) => upcomingOpportunities(input(overrides), p, today, end, verify);
describe("training exposure evidence", () => {
  it("counts only unique primary trainee linked slots and recorded role, not references alone", () => {
    const r = history({
      history: [
        duty({ supervisor_id: "s" }),
        duty({ id: "duplicate", supervisor_id: "s" }),
        duty({ id: "other-person", staff_id: "s", attending_consultant_ids: ["a"] }),
      ],
    });
    expect(r.slots).toHaveLength(1);
    expect(exposureFor(r, "ent")).toMatchObject({
      count: 1,
      supervised: 1,
      solo: 0,
      namedSenior: 1,
      last: prior,
      provisional: false,
    });
  });
  it("keeps a supervised role separate from a mapped senior reference", () => {
    expect(exposureFor(history(), "ent")).toMatchObject({ supervised: 1, namedSenior: 0 });
    const r = history({
      history: [
        duty({ role_on_list: "solo" }),
        duty({ id: "conflict", role_on_list: "supervised" }),
      ],
    });
    expect(exposureFor(r, "ent")).toMatchObject({ count: 1, supervised: 0, solo: 0 });
  });
  it("never counts unlinked, wrong date or conflicting lists within the same half", () => {
    const second = { ...historical, id: "second", specialty_id: "ortho" };
    const r = history({
      pastSessions: [historical, second],
      history: [
        duty(),
        duty({ id: "other-list", theatre_session_id: "second" }),
        duty({ id: "wrong-date", session_date: "2026-12-29" }),
        duty({ id: "unlinked", session_date: "2026-12-30", theatre_session_id: null }),
      ],
    });
    expect(r.slots).toHaveLength(0);
    expect(r.unresolved).toBe(3);
    expect(exposureFor(r, "ent").provisional).toBe(true);
  });
  it("does not credit unclassified specialties or non-theatre duty references", () => {
    const r = history({
      pastSessions: [{ ...historical, specialty_id: "unknown" }],
      history: [duty(), duty({ id: "icu", duty_type: "icu_trainee" })],
    });
    expect(r.slots).toHaveLength(0);
    expect(r.unresolved).toBe(1);
  });
  it("clips placement dates and flags omitted/outside references", () => {
    const p = { ...trainee, start_date: "2026-12-29" };
    const r = history({ people: [p, senior] });
    expect(r.start).toBe("2026-12-29");
    expect(r.excludedOutside).toBe(1);
    expect(r.slots).toHaveLength(0);
    expect(exposureFor(r, "ent").provisional).toBe(true);
  });
  it("marks unverified dates and unknown placement dates without fabricating counts", () => {
    const r = history({}, (d) => d === prior);
    expect(r.sourceDays).toBe(1);
    expect(r.slots[0].verify).toBe(true);
    expect(exposureFor(r, "ortho")).toMatchObject({ count: 0, provisional: true });
    expect(history({ people: [{ ...trainee, rotation_end_date: null }, senior] }).datesKnown).toBe(
      false,
    );
  });
  it("targets are only exact stored level/specialty references and duplicates/invalid values fail closed", () => {
    const t = {
      id: "target",
      training_level: "ST4",
      specialty_id: "ent",
      required_sessions: 10,
      required_supervised: 5,
      required_solo: 2,
    };
    expect(targetFor([t], trainee, "ent")).toEqual(t);
    expect(targetFor([t], { ...trainee, training_level: "ST3" }, "ent")).toBeNull();
    expect(targetFor([t, { ...t, id: "other" }], trainee, "ent")).toBeNull();
    expect(targetFor([{ ...t, required_sessions: -1 }], trainee, "ent")).toBeNull();
  });
});
describe("future training discussion screen", () => {
  it("a verified named senior and blank trainee slot is a discussion prompt only", () => {
    expect(list()[0]).toMatchObject({
      state: "discuss",
      seniors: ["Example Senior"],
      otherTrainees: [],
    });
    expect(list()[0].reasons.join(" ")).toContain("confirm availability");
  });
  it("keeps already-rostered lists visible with conflicts and never reoffers them", () => {
    const own = duty({ id: "own", session_date: today, theatre_session_id: "future" });
    const r = list({ duties: [seniorDuty, own], leave: [leave()] })[0];
    expect(r.state).toBe("rostered");
    expect(r.reasons.join(" ")).toContain("approved leave overlaps");
  });
  it("checks exact half-day leave, pending leave and LTFT pattern", () => {
    expect(list({ leave: [leave()] })[0].state).toBe("conflict");
    expect(list({ leave: [leave({ half_day_start: "pm", half_day_end: "pm" })] })[0].state).toBe(
      "discuss",
    );
    expect(list({ leave: [leave({ status: "pending" })] })[0].state).toBe("check");
    expect(list({}, { ...trainee, ltft_days_off: [0] })[0].state).toBe("conflict");
  });
  it("checks shared/supervisory commitments and other same-day work, previous night and night later", () => {
    const conflicting = duty({
      staff_id: "s",
      id: "other",
      session_date: today,
      theatre_session_id: "unknown",
      attending_consultant_ids: ["a"],
    });
    expect(list({ duties: [seniorDuty, conflicting] })[0].state).toBe("conflict");
    for (const d of [
      duty({ session_date: today, session: "pm", duty_type: "spa", theatre_session_id: null }),
      duty({
        session_date: "2027-01-03",
        session: "night",
        duty_type: "sho_oncall",
        theatre_session_id: null,
      }),
      duty({
        session_date: today,
        session: "night",
        duty_type: "sho_oncall",
        theatre_session_id: null,
      }),
    ])
      expect(list({ duties: [seniorDuty, d] })[0].state).toBe("check");
  });
  it("checks incomplete placement, end-of-rotation and independently unverified adjacent dates", () => {
    expect(list({}, { ...trainee, rotation_end_date: "2027-01-03" })[0].state).toBe("conflict");
    expect(list({}, { ...trainee, start_date: null })[0].state).toBe("check");
    for (const date of ["2027-01-03", today, "2027-01-05"])
      expect(list({}, trainee, (d) => d === date)[0].state).toBe("check");
  });
  it("never assumes empty or supervisor-only references establish senior participation", () => {
    expect(list({ duties: [] })[0].state).toBe("check");
    const other = duty({
      id: "other",
      staff_id: "b",
      session_date: today,
      theatre_session_id: "future",
      supervisor_id: "s",
    });
    const r = list({ people: [trainee, trainee2, senior], duties: [other] })[0];
    expect(r.seniors).toEqual([]);
    expect(r.state).toBe("check");
  });
  it("checks other trainees and senior conflicts, including leave and another list", () => {
    const other = duty({ staff_id: "b", session_date: today, theatre_session_id: "future" });
    expect(
      list({ people: [trainee, trainee2, senior], duties: [seniorDuty, other] })[0].state,
    ).toBe("check");
    expect(list({ leave: [leave({ staff_id: "s" })] })[0].state).toBe("check");
    const second = { ...upcoming, id: "second" };
    expect(
      list({
        upcoming: [upcoming, second],
        duties: [seniorDuty, { ...seniorDuty, id: "x", theatre_session_id: "second" }],
      })[0].state,
    ).toBe("check");
  });
  it("checks unplaced and unknown staff; exact date/half is required", () => {
    expect(list({ duties: [{ ...seniorDuty, session: "pm" }] })[0].state).toBe("check");
    expect(
      list({ duties: [seniorDuty, { ...seniorDuty, id: "u", staff_id: "unmapped" }] })[0].state,
    ).toBe("check");
    expect(
      list({
        duties: [
          seniorDuty,
          { ...seniorDuty, id: "u", staff_id: "unmapped", theatre_session_id: null },
        ],
      })[0].state,
    ).toBe("check");
  });
  it("excludes private, inactive and unclassified lists, and does not infer eligibility", () => {
    expect(list({ theatres: [{ ...theatre, kind: "private" }] })).toEqual([]);
    expect(list({ theatres: [{ ...theatre, active: false }] })).toEqual([]);
    expect(list({ upcoming: [{ ...upcoming, specialty_id: null }] })).toEqual([]);
  });
});
