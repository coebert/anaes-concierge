import { describe, expect, it } from "vitest";
import { searchCoverDuties } from "./duty-cover-search";
import type { MatrixDuty, MatrixPerson } from "./matrix";

const person: MatrixPerson = {
  id: "a",
  full_name: "Synthetic Doctor",
  grade: "consultant",
  ltft_days_off: [],
  start_date: null,
  rotation_end_date: null,
};
const start = "2027-01-04",
  end = "2027-01-10";
const duty = (id: string, overrides: Partial<MatrixDuty> = {}): MatrixDuty => ({
  id,
  staff_id: "a",
  session_date: start,
  session: "night",
  duty_type: "icu_consultant_oncall",
  ...overrides,
});
const filter = { role: "all", date: "", slot: "all", person: "" };
const rows = [
  duty("prior-night", { session_date: "2027-01-03" }),
  duty("prior-am", { session_date: "2027-01-03", session: "am" }),
  duty("general", { duty_type: "general_consultant_oncall" }),
  duty("icu"),
  duty("unknown", { staff_id: "unknown" }),
  duty("later", { session_date: "2027-01-11" }),
  duty("morning", { session: "am", duty_type: "theatre" }),
];
describe("duty-first cover search", () => {
  it("keeps carry-in night once; excludes other out of range entries", () => {
    const results = searchCoverDuties(rows, [person], start, end, filter);
    expect(results.map((r) => r.duty.id)).toEqual([
      "prior-night",
      "morning",
      "unknown",
      "general",
      "icu",
    ]);
    expect(results.find((r) => r.duty.id === "unknown")?.original).toBeUndefined();
  });
  it("distinguishes ICU and general on-call, filters by exact role, date, slot and assignee", () => {
    const results = searchCoverDuties(rows, [person], start, end, {
      ...filter,
      role: "icu_consultant_oncall",
      date: start,
      slot: "night",
      person: "doctor",
    });
    expect(results.map((r) => r.duty.id)).toEqual(["prior-night", "icu"]);
    expect(
      searchCoverDuties(rows, [person], start, end, {
        ...filter,
        role: "general_consultant_oncall",
      }).map((r) => r.duty.id),
    ).toEqual(["general"]);
  });
  it("finds ongoing night on the following day without inventing another duty", () => {
    expect(
      searchCoverDuties(rows, [person], start, end, {
        ...filter,
        role: "icu_consultant_oncall",
        date: "2027-01-05",
        person: "doctor",
      }).map((r) => r.duty.id),
    ).toEqual(["icu"]);
  });
});
