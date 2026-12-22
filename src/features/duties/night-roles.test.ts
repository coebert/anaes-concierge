import { it, expect } from "vitest";
import { nightReports, type NightDuty, type NightLeave } from "./night-roles";
import { dailyLists, dashboardClock, type DayAssignment } from "./daily-lists";
import { outOfHoursRows } from "@/features/calendar/out-of-hours";

const date = "2026-12-27",
  tomorrow = "2026-12-28";
const sho: NightDuty = {
  session: "night",
  session_date: date,
  staff_id: "a",
  duty_type: "sho_oncall",
};
const spr = { ...sho, staff_id: "b", duty_type: "registrar_oncall" };
const directory = new Map([
  ["a", { full_name: "Alex One", grade: "sas" }],
  ["b", { full_name: "Bob Two", grade: "trainee" }],
  ["c", { full_name: "Chris Three", grade: "trainee" }],
]);
const leave: NightLeave = {
  staff_id: "a",
  start_date: tomorrow,
  end_date: tomorrow,
  status: "approved",
  half_day_end: "am",
};
const report = (duties: NightDuty[], absences: NightLeave[] = []) =>
  nightReports([date], duties, directory, absences)[0];
it("uses the assigned role when a senior covers SHO and deduplicates feed repeats", () => {
  const d = report([sho, sho, spr, spr]);
  expect(d.concerns).toEqual([]);
  expect(d.sho.map((p) => p.name)).toEqual(["Alex One"]);
  expect(d.spr).toHaveLength(1);
});
it("lists every requested start date, including two roles absent on one night", () => {
  const rows = nightReports([date, tomorrow], [sho], directory);
  expect(rows.map((n) => n.missing)).toEqual([["SpR"], ["SHO", "SpR"]]);
  expect(rows[1].concerns).toEqual(["SHO and SpR not listed"]);
});
it("never fills a slot from an adjacent night, an evening, New Hall, ICU or a consultant duty", () => {
  const d = report([
    { ...sho, session_date: tomorrow },
    { ...spr, session: "eve" },
    ...["general_consultant_oncall", "nhh_oncall", "icu_trainee", "icu_ct2_plus"].map(
      (duty_type) => ({ ...sho, duty_type }),
    ),
  ]);
  expect(d.missing).toEqual(["SHO", "SpR"]);
});
it("does not allow a single staff ID to count twice", () => {
  expect(report([sho, { ...spr, staff_id: "a" }]).concerns).toContain("Same doctor in both roles");
});
it("retains multiple names and prompts the coordinator to check them", () => {
  const d = report([sho, spr, { ...sho, staff_id: "c" }]);
  expect(d.sho).toHaveLength(2);
  expect(d.concerns).toContain("Multiple SHO entries");
});
it("shows an unresolved identity instead of claiming a missing or fully staffed role", () => {
  const d = report([sho, { ...spr, staff_id: "unknown" }]);
  expect(d.missing).toEqual([]);
  expect(d.concerns).toContain("Doctor unidentified");
});
it("keeps different ids with matching names separate and asks for identity review", () => {
  const other = new Map(directory);
  other.set("b", { full_name: " ALEX   ONE ", grade: "trainee" });
  const [n] = nightReports([date], [sho, spr], other);
  expect(n.concerns).toEqual(["Matching names – check identities"]);
});
it("checks both halves of a night across Sunday to Monday without double counting", () => {
  const d = report(
    [sho, spr],
    [leave, leave, { ...leave, start_date: date, end_date: date, half_day_end: "pm" }],
  );
  expect(d.sho[0].leaveDates).toEqual([date, tomorrow]);
  expect(d.spr[0].leaveDates).toEqual([]);
  expect(d.leaveConflict).toBe(true);
});
it("excludes pending and cancelled leave, the previous morning and the following afternoon", () => {
  expect(
    report(
      [sho, spr],
      [
        { ...leave, status: "pending" },
        { ...leave, status: "cancelled" },
        { ...leave, half_day_end: "pm" },
        { ...leave, start_date: date, end_date: date },
      ],
    ).concerns,
  ).toEqual([]);
});
it.each([
  ["2026-12-22T08:29:59Z", true],
  ["2026-12-22T08:30:00Z", false],
  ["2026-07-05T07:29:59Z", true],
  ["2026-07-05T07:30:00Z", false],
])("keeps the outgoing night through handover at %s", (now, expected) => {
  expect(dashboardClock(new Date(now))).toMatchObject({ morning: expected, late: false });
});
it("finds SpR and on-call synonyms on the daily rota and the global calendar", () => {
  const duty: DayAssignment = {
    session: "night",
    session_date: date,
    staff_id: "b",
    duty_type: "registrar_oncall",
    role_on_list: "on_call",
    id: "1",
    list: null,
    theatre_session_id: null,
  };
  for (const term of ["SpR", "registrar", "on-call", "oncall"])
    expect(dailyLists([duty], [], date, term).night).toHaveLength(1);
  const night = outOfHoursRows([duty], directory, [date, tomorrow])[1];
  expect(night.cells[0].parts[0]).toContain("SpR");
  expect(night.cells[0].night?.missing).toEqual(["SHO"]);
  expect(night.cells[1].night?.missing).toEqual(["SHO", "SpR"]);
});
