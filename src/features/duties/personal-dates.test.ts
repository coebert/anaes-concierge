import { describe, it, expect } from "vitest";
import { personalDates, type PersonalAssignment } from "./personal-dates";

const monday = "2026-12-14";
const night: PersonalAssignment = {
  id: "a",
  session_date: "2026-12-13",
  session: "night",
  duty_type: "sho_oncall",
  list: null,
};
describe("The My rota shortcut", () => {
  it("keeps a handover visible but only counts starts in the 14-day window", () => {
    const next = { ...night, session_date: "2026-12-21" };
    expect(personalDates([next, night], monday)).toEqual({
      count: 1,
      dates: [
        { date: monday, today: true, slots: ["Night ending · SHO on call"] },
        { date: "2026-12-21", today: false, slots: ["Night · SHO on call"] },
      ],
    });
  });
  it("shows the nearest later date in slot order and includes all kinds of duty", () => {
    const date = "2026-12-15";
    const summary = personalDates(
      [
        { ...night, session_date: "2026-12-18" },
        { ...night, session_date: date, session: "pm", duty_type: "spa" },
        {
          ...night,
          session_date: date,
          session: "am",
          duty_type: "theatre",
          list: { theatre: { name: "Day surgery 4" } },
        },
      ],
      monday,
    );
    expect(summary.dates).toEqual([
      { date, today: false, slots: ["AM · Day surgery 4", "PM · SPA"] },
    ]);
  });
  it("does not repeat tonight's night on tomorrow's list or include a 15th day", () => {
    const data = personalDates(
      [
        { ...night, session_date: monday },
        { ...night, session_date: "2026-12-15", session: "pm", duty_type: "teaching" },
        { ...night, session_date: "2026-12-28" },
      ],
      monday,
    );
    expect(data.dates[1].slots).toEqual(["PM · Teaching"]);
    expect(data.count).toBe(2);
  });
  it("does not carry a previous evening into today", () => {
    expect(personalDates([{ ...night, session: "eve" }], monday)).toEqual({ dates: [], count: 0 });
  });
});
