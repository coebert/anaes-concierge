import { it, expect } from "vitest";
import { personalDates, personalOverlaps, type PersonalAssignment } from "./personal-dates";
import { approvedOverlapDays } from "./display";
const today = "2026-12-21";
const night: PersonalAssignment = {
  session_date: "2026-12-27",
  session: "night",
  id: "d1",
  duty_type: "registrar_oncall",
  list: null,
};
const leave = {
  status: "approved",
  start_date: "2026-12-28",
  end_date: "2026-12-28",
  half_day_end: "am",
};
it("links a Sunday night to its start when Monday morning is approved leave", () => {
  expect(personalOverlaps([night], [leave, leave], today)).toEqual([
    { id: "d1", date: "2026-12-27", slot: "Night", dates: ["2026-12-28"] },
  ]);
  expect(approvedOverlapDays(night, [{ ...leave, half_day_end: "pm" }])).toEqual([]);
});
it("does not present a pending request or cancelled leave as an approved clash", () => {
  expect(
    personalOverlaps(
      [night],
      ["cancelled", "pending", "rejected"].map((status) => ({ ...leave, status })),
      today,
    ),
  ).toEqual([]);
});
it("checks actual session halves rather than the full calendar day", () => {
  const daytime = { ...night, session_date: leave.start_date };
  expect(approvedOverlapDays({ ...daytime, session: "am" }, [leave])).toEqual([leave.start_date]);
  for (const session of ["pm", "eve", "night"] as const)
    expect(approvedOverlapDays({ ...daytime, session }, [leave])).toEqual([]);
});
it("keeps both boundary mornings without counting a 15th duty start", () => {
  const previous = { ...night, session_date: "2026-12-20" },
    last = { ...night, id: "last", session_date: "2027-01-03" };
  const duties = [previous, last, { ...night, id: "outside", session_date: "2027-01-04" }];
  const overlaps = personalOverlaps(
    duties,
    [
      { status: "approved", start_date: today, end_date: today },
      { status: "approved", start_date: "2027-01-04", end_date: "2027-01-04" },
    ],
    today,
  );
  expect(overlaps.map((x) => x.dates)).toEqual([[today], ["2027-01-04"]]);
  expect(personalDates(duties, today, true).count).toBe(1);
});
it("keeps all requested dates available in order without repeating handovers", () => {
  const after = { ...night, id: "after", session_date: "2026-12-30" };
  expect(personalDates([after, night], today, true).dates.map((d) => d.date)).toEqual([
    "2026-12-27",
    "2026-12-30",
  ]);
  expect(personalDates([after, night], today).dates).toHaveLength(1);
});
