import { describe, expect, it } from "vitest";
import { leaveDates } from "./leave-dates";

describe("leave boundaries in personal, department and approval views", () => {
  const day = { start_date: "2026-12-31", end_date: "2026-12-31" };
  it("gives a single date for full days and either half day", () => {
    expect(leaveDates(day)).toBe("31/12/2026");
    expect(leaveDates({ ...day, half_day_start: "pm" })).toBe("31/12/2026 (PM only)");
    expect(leaveDates({ ...day, half_day_end: "am" })).toBe("31/12/2026 (AM only)");
  });
  it("does not reverse the first half or lose the second", () => {
    expect(
      leaveDates({ ...day, end_date: "2027-01-01", half_day_start: "pm", half_day_end: "am" }),
    ).toBe("31/12/2026 (PM only) → 01/01/2027 (AM only)");
    expect(leaveDates({ ...day, half_day_start: "pm", half_day_end: "am" })).toContain(
      "check half days",
    );
  });
});
