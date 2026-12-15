import { describe, expect, it } from "vitest";
import { dutyName, entriesForDate, touchesLeave, type Slot } from "./display";
import { canConfirm, confirmableDays } from "./on-call";
import { runSummary } from "@/features/clwrota/run-summary";
import { renderCalendarFeed } from "@/lib/calendar-feed";

const mon = "2026-12-14",
  sun = "2026-12-13";
const day = (id: string, session: Slot, session_date = mon) => ({ id, session_date, session });
const leave = { start_date: mon, end_date: mon };
describe("personal rota and the same leave boundary", () => {
  it("retains every slot and repeated duties, carrying Sunday night into Monday once", () => {
    const duties = [
      day("spa", "am"),
      day("obs", "eve"),
      day("offsite", "pm"),
      day("icu", "am"),
      day("n", "night"),
      day("old", "night", sun),
      day("earlier", "eve", sun),
    ];
    const items = entriesForDate(duties, mon);
    expect(items.map((e) => e.assignment.id)).toEqual(["old", "spa", "icu", "offsite", "obs", "n"]);
    expect(items.map((e) => e.continuation)).toEqual([true, false, false, false, false, false]);
    expect(entriesForDate(duties, "2026-12-15").map((e) => e.assignment.id)).toEqual(["n"]);
  });
  it("names non-theatre work without requiring a theatre session", () => {
    expect(
      ["spa", "icu_trainee", "registrar_oncall", "sho_oncall", "teaching", null].map(dutyName),
    ).toEqual(["SPA", "ICU trainee", "Registrar on call", "SHO on call", "Teaching", "Rota duty"]);
  });
  it("distinguishes an overnight handover from evening work and afternoon leave", () => {
    expect(touchesLeave(leave, day("n", "night", sun))).toBe(true);
    expect(touchesLeave(leave, day("e", "eve", sun))).toBe(false);
    expect(touchesLeave({ ...leave, half_day_start: "pm" }, day("n", "night", sun))).toBe(false);
    expect(touchesLeave({ ...leave, half_day_end: "am" }, day("n", "night", sun))).toBe(true);
    expect(touchesLeave({ ...leave, half_day_end: "am" }, day("n", "night"))).toBe(false);
    expect(touchesLeave({ ...leave, half_day_start: "pm" }, day("n", "night"))).toBe(true);
  });
  it("carries a night over the December boundary without inventing precise times", () => {
    const input = {
      ...day("1", "night", "2026-12-31"),
      duty_type: "registrar_oncall",
      role_on_list: null,
      updated_at: null,
      supervisor_id: null,
      theatre_session_id: null,
    };
    const calendar = renderCalendarFeed({
      calendarName: "Test",
      assignments: [input],
      leave: [],
      theatreSessions: new Map(),
      supervisors: new Map(),
      host: "example.org",
      now: new Date("2026-12-01"),
    });
    expect(calendar).toContain("DTSTART;VALUE=DATE:20261231");
    expect(calendar).toContain("DTEND;VALUE=DATE:20270101");
    expect(calendar).toContain("TRANSP:TRANSPARENT");
    expect(calendar).toContain("SUMMARY:Night into 01/01/2027");
    // Unfold RFC 5545 continuation lines before testing the description.
    expect(calendar.replace(/\r\n[ \t]/g, "")).toContain("Calendar times are indicative");
    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });
});
describe("dated on-call confirmation", () => {
  const trainee = {
    id: "a",
    full_name: "Test doctor",
    grade: "trainee",
    start_date: mon,
    rotation_end_date: "2027-01-01",
  };
  it("builds only the explicitly selected dates, including the last day", () => {
    expect(confirmableDays(trainee, "sho_oncall", mon, "2026-12-15")).toEqual([
      { staff_id: "a", duty_group: "sho_oncall", duty_date: mon },
      { staff_id: "a", duty_group: "sho_oncall", duty_date: "2026-12-15" },
    ]);
  });
  it("does not confirm outside a rotation or reverse the selected dates", () => {
    for (const [start, end] of [
      [sun, mon],
      [mon, sun],
      [mon, "2027-01-02"],
      ["2026-02-30", mon],
    ]) {
      expect(() => confirmableDays(trainee, "registrar_oncall", start, end)).toThrow();
    }
  });
  it("rejects an ineligible grade and limits the bulk change", () => {
    expect(canConfirm({ ...trainee, grade: "sas" }, "sho_oncall", mon)).toBe(false);
    expect(canConfirm({ ...trainee, grade: null }, "registrar_oncall", mon)).toBe(false);
    expect(() =>
      confirmableDays({ ...trainee, rotation_end_date: null }, "sho_oncall", mon, "2027-06-14"),
    ).toThrow();
  });
});
describe("run labels", () => {
  const run = {
    last_sync_at: "2026-12-14T12:00:00Z",
    last_status: "rota_success",
    last_error: null,
  };
  it("never colours unknown, partial or warning states as a successful task", () => {
    for (const last_status of [
      null,
      "failed",
      "rota_success_with_warnings",
      "partial_failure",
      "rota_partial",
      "unsuccessful",
      "successish",
    ]) {
      expect(runSummary({ ...run, last_status }).ok).toBe(false);
    }
    expect(runSummary({ ...run, last_error: "warning" }).ok).toBe(false);
    expect(runSummary({ ...run, last_sync_at: "" }).ok).toBe(false);
    expect(runSummary(run).ok).toBe(true);
  });
});
