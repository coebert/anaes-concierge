import { describe, expect, it } from "vitest";
import { specialtyResilience, topShare, type ResiliencePerson } from "./resilience";
import type { CoverSession } from "./cover-evidence";
import type { MatrixDuty } from "./matrix";
const date = "2027-01-04";
const session = (id: string, specialty: string | null = "x", theatre = "t"): CoverSession => ({
  id,
  specialty_id: specialty,
  theatre_id: theatre,
  session_date: date,
  session: "am",
});
const duty = (
  id: string,
  person: string,
  sessionId: string | null,
  extras: Partial<MatrixDuty> = {},
): MatrixDuty => ({
  id,
  staff_id: person,
  session_date: date,
  session: "am",
  duty_type: "theatre",
  theatre_session_id: sessionId,
  ...extras,
});
const person = (id: string, grade = "consultant", active = true): ResiliencePerson => ({
  id,
  grade,
  full_name: "Synthetic " + id,
  active,
  start_date: null,
  left_at: null,
});
const base = {
  sessions: [
    session("1"),
    session("2"),
    session("3"),
    session("4"),
    session("5", null),
    session("6", "x", "inactive"),
  ],
  specialties: [{ id: "x", name: "Synthetic specialty" }],
  theatres: [
    { id: "t", active: true },
    { id: "inactive", active: false },
  ],
  people: [
    person("a"),
    person("b", "sas"),
    person("trainee", "trainee"),
    person("departed", "consultant", false),
  ],
  duties: [
    duty("d1", "a", "1", { attending_consultant_ids: ["a", "b", "b"] }),
    duty("d2", "a", "1"),
    duty("d3", "a", "2"),
    duty("d4", "trainee", "3"),
    duty("d5", "departed", "4"),
    duty("d6", "b", "5", { session: "pm" }),
    duty("d7", "b", null),
  ],
  verify: () => false,
};
describe("specialty participation concentration", () => {
  it("counts distinct lists and people; shares use named session denominator, not total rows", () => {
    const result = specialtyResilience(base);
    const row = result.rows.find((r) => r.id === "x")!;
    expect(row).toMatchObject({
      sessions: 4,
      named: 2,
      single: 1,
      noNamed: 2,
      unmapped: 1,
      verifyCount: 0,
    });
    expect(row.participants).toEqual([
      { id: "a", name: "Synthetic a", sessions: 2, onlyNamed: 1 },
      { id: "b", name: "Synthetic b", sessions: 1, onlyNamed: 0 },
    ]);
    expect(topShare(row)).toBe(100);
    expect(result.excludedTheatres).toBe(1);
  });
  it("does not infer specialty or staff from an unlinked/mismatched row and reports unclassified sessions", () => {
    const result = specialtyResilience(base);
    expect(result.mismatchedLinks).toBe(1);
    const unclassified = result.rows.find((r) => r.id === "unclassified")!;
    expect(unclassified).toMatchObject({ sessions: 1, named: 0, noNamed: 1 });
    expect(topShare(unclassified)).toBeNull();
  });
  it("marks all affected session records provisional and excludes staff after departure/start dates", () => {
    const result = specialtyResilience({
      ...base,
      verify: () => true,
      people: base.people.map((p) =>
        p.id === "a"
          ? { ...p, left_at: "2027-01-03T12:00:00Z" }
          : p.id === "b"
            ? { ...p, start_date: "2027-01-05" }
            : p,
      ),
    });
    const row = result.rows.find((r) => r.id === "x")!;
    expect(row).toMatchObject({ named: 0, noNamed: 4, verifyCount: 4, unmapped: 3 });
    expect(topShare(row)).toBeNull();
  });
  it("does not count a supervisory reference or non-theatre duty as participation", () => {
    const result = specialtyResilience({
      ...base,
      sessions: [session("1")],
      duties: [
        duty("x", "trainee", "1", { supervisor_id: "a" }),
        duty("y", "b", "1", { duty_type: "spa" }),
      ],
    });
    expect(result.rows[0]).toMatchObject({ named: 0, noNamed: 1, participants: [] });
  });
});
