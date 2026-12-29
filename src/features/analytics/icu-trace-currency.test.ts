import { describe, expect, it } from "vitest";
import { isTraceSuperseded } from "./icu-trace-currency";
import { latestRunByWindow } from "./icu-run-record";
import { dutiesToConfirm } from "@/features/duties/confirmation-needed";

const run = {
  window_start: "2031-01-13",
  window_end: "2031-01-15",
  created_at: "2031-01-20T10:05:00Z",
  duration_ms: 5000,
};
const trace = (session_date: string, detected_at: string) => ({ session_date, detected_at });

describe("old ICU source records", () => {
  it("are superseded only by a later verified check of that date", () => {
    expect(isTraceSuperseded(trace("2031-01-14", "2031-01-01T00:00:00Z"), [run])).toBe(true);
    expect(isTraceSuperseded(trace("2031-01-14", "2031-01-20T10:04:57Z"), [run])).toBe(false);
    expect(isTraceSuperseded(trace("2031-01-16", "2031-01-01T00:00:00Z"), [run])).toBe(false);
  });

  it("a newer unverified run reopens a window an older one had closed", () => {
    const row = (ok: boolean, created_at: string) => ({
      window_start: "2031-01-13",
      diverged: false,
      ok,
      created_at,
    });
    const latest = latestRunByWindow([
      row(true, "2031-01-01T00:00:00Z"),
      row(false, "2031-01-02T00:00:00Z"),
    ]);
    expect(latest.get("2031-01-13")?.diverged).toBe(true);
  });
});

describe("coordinator confirmation list", () => {
  it("lists only today-or-later duties of inactive or departed people", () => {
    const people = [
      { id: "a", full_name: "Synthetic A", active: false, left_at: null },
      { id: "b", full_name: "Synthetic B", active: true, left_at: "2031-01-31" },
    ];
    const duty = (id: string, staff_id: string, session_date: string) => ({
      id,
      staff_id,
      session_date,
      session: "am",
      duty_type: "theatre",
    });
    const listed = dutiesToConfirm(
      people,
      [
        duty("past", "a", "2031-01-01"),
        duty("today", "a", "2031-01-10"),
        duty("before-leaving", "b", "2031-01-31"),
        duty("after-leaving", "b", "2031-02-01"),
      ],
      "2031-01-10",
    );
    expect(listed.map((d) => d.id)).toEqual(["today", "after-leaving"]);
  });
});
