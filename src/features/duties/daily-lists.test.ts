import { describe, it, expect } from "vitest";
import { dailyLists, dashboardClock, type DayAssignment } from "./daily-lists";
import {
  leaveOnDay,
  unlistedStaff,
  soloLists,
  type ApprovedLeave,
  type CoordinatorProfile,
} from "./daily-summary";
const monday = "2026-12-14";
const sunday = "2026-12-13";
const sam: CoordinatorProfile = {
  id: "s",
  grade: "trainee",
  training_level: "CT2",
  full_name: "Sam Example",
  start_date: null,
  rotation_end_date: null,
  ltft_days_off: [],
};
const jo: CoordinatorProfile = {
  ...sam,
  id: "j",
  grade: "sas",
  training_level: null,
  full_name: "Jo Example",
};
const row: DayAssignment = {
  id: "1",
  staff_id: sam.id,
  session: "night",
  session_date: sunday,
  duty_type: "sho_oncall",
  list: null,
  role_on_list: "on_call",
  theatre_session_id: null,
};
const leave: ApprovedLeave = {
  id: "l",
  type: "annual",
  staff_id: jo.id,
  profiles: jo,
  start_date: monday,
  end_date: monday,
  half_day_start: null,
  half_day_end: "am",
};

describe("Dashboard sessions", () => {
  it("uses the Salisbury date and local time even around British Summer Time", () => {
    expect(dashboardClock(new Date("2026-07-04T23:10Z"))).toEqual({
      today: "2026-07-05",
      late: true,
      morning: true,
    });
    expect(dashboardClock(new Date("2026-07-05T07:00Z")).late).toBe(false);
    expect(dashboardClock(new Date("2026-07-05T16:00Z")).late).toBe(true);
    expect(dashboardClock(new Date("2026-12-14T16:59Z")).late).toBe(false);
    expect(dashboardClock(new Date("2026-12-14T17:00Z")).late).toBe(true);
  });
  it("keeps the previous night's SHO separate from a new night or evening, even across weeks", () => {
    const lists = dailyLists(
      [
        row,
        { ...row, session_date: monday, duty_type: "registrar_oncall", staff_id: "missing" },
        { ...row, session: "eve" },
        { ...row, session_date: monday, session: "eve", duty_type: "icu_trainee" },
      ],
      [sam],
      monday,
      "",
    );
    expect(lists.handover).toMatchObject([{ id: "s", duties: ["SHO on call"] }]);
    expect(lists.eve).toMatchObject([{ duties: ["ICU trainee"] }]);
    expect(lists.night).toMatchObject([{ name: null, duties: ["Registrar on call"] }]);
    expect(lists.am).toEqual([]);
  });
  it("preserves New Hall work separately for the same person and handles duplicate labels", () => {
    const theatre: DayAssignment = {
      ...row,
      session_date: monday,
      session: "am",
      duty_type: "theatre",
      list: { theatre: { name: "Theatre 2" } },
    };
    const rows: DayAssignment[] = [
      theatre,
      { ...theatre, id: "2" },
      { ...theatre, list: { theatre: { name: "New Hall 1" } } },
      { ...theatre, duty_type: "admin" },
      { ...theatre, session: "pm", duty_type: "nhh_oncall", list: null },
    ];
    const all = dailyLists(rows, [sam], monday, "");
    expect(all.am.map((e) => e.duties)).toEqual([["Theatre 2"], ["New Hall 1"]]);
    expect(all.pm[0].newHall).toBe(true);
    expect(dailyLists(rows, [sam], monday, "nhH EXAMPLE").am).toMatchObject([{ newHall: true }]);
    expect(dailyLists(rows, [sam], monday, "trainee 2 theatre").am).toMatchObject([
      { newHall: false },
    ]);
  });
  it("matches the exact theatre number, ignoring the trainee grade and longer numbers", () => {
    const rows: DayAssignment[] = ["Theatre 02", "Theatre 12", "Theatre 21"].map((name, i) => ({
      ...row,
      id: String(i),
      session: "pm",
      duty_type: "theatre",
      list: { theatre: { name } },
    }));
    expect(dailyLists(rows, [sam], sunday, "Theatre 2").pm).toMatchObject([
      { duties: ["Theatre 02"] },
    ]);
    expect(dailyLists(rows, [sam], sunday, "CT2").pm[0].duties).toHaveLength(3);
  });
  it("matches a role and a name on the same assignment only", () => {
    const rows: DayAssignment[] = [row, { ...row, staff_id: jo.id, duty_type: "registrar_oncall" }];
    expect(dailyLists(rows, [sam, jo], monday, "sho Jo").handover).toEqual([]);
    expect(dailyLists(rows, [sam, jo], monday, "SHO on-call sam").handover).toMatchObject([
      { name: sam.full_name },
    ]);
  });
});

describe("Coordinator counts", () => {
  it("excludes night handovers from missing entries without excluding yesterday's evening shift", () => {
    expect(unlistedStaff(monday, [sam], [row], []).trainees).toHaveLength(0);
    expect(unlistedStaff(monday, [sam], [{ ...row, session: "eve" }], []).trainees).toHaveLength(1);
    expect(
      unlistedStaff(
        monday,
        [sam],
        [{ ...row, session_date: monday, duty_type: "spa", session: "am" }],
        [],
      ).trainees,
    ).toHaveLength(0);
  });
  it("respects start and end dates, LTFT days off and approved leave", () => {
    const profiles = [
      { ...sam, start_date: "2026-12-15" },
      { ...sam, id: "a", rotation_end_date: sunday },
      { ...sam, id: "b", ltft_days_off: [0] },
      jo,
      { ...sam, id: "c", start_date: monday, rotation_end_date: monday },
    ];
    expect(unlistedStaff(monday, profiles, [], [leave])).toEqual({
      trainees: [{ id: "c", name: "Sam Example", trainingLevel: "CT2" }],
      sas: [],
      consultants: [],
    });
  });
  it("counts a person once per half and displays both leave types including SAS", () => {
    const result = leaveOnDay(
      [
        leave,
        { ...leave, id: "duplicate" },
        { ...leave, type: "study", half_day_start: "pm", half_day_end: null },
        { ...leave, staff_id: sam.id, profiles: sam, start_date: sunday },
      ],
      monday,
    );
    expect(result).toMatchObject({ total: 2, am: 2, pm: 1 });
    expect(result.people.find((p) => p.id === jo.id)).toMatchObject({
      grade: "sas",
      detail: "AM · annual / PM · study",
    });
  });
  it("keeps unknown names and full-day rows visible without guessing a grade", () => {
    const result = leaveOnDay([{ ...leave, profiles: null, half_day_end: null }], monday);
    expect(result).toMatchObject({
      total: 1,
      am: 1,
      pm: 1,
      people: [{ name: "Name unavailable", grade: null, detail: "All day · annual" }],
    });
  });
  it("only suppresses the trainee list with a senior on that same session", () => {
    const item = {
      ...row,
      session: "am" as const,
      role_on_list: "solo" as const,
      profiles: sam,
      theatre_session_id: "t1",
    };
    expect(soloLists([item, { ...item, profiles: jo }])).toHaveLength(0);
    expect(soloLists([item, { ...item, profiles: jo, theatre_session_id: "t2" }])).toMatchObject([
      { name: sam.full_name, session: "am" },
    ]);
  });
});
