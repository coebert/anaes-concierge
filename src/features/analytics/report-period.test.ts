import { describe, expect, it } from "vitest";
import { clipToPeriod, reportPeriod } from "./report-period";
import { computeShortNotice, computeSicknessSeasonality } from "./analyses";
import { rangeIssue, reportShortcuts } from "@/lib/report-dates";
import { londonDateISO } from "@/lib/utils";

describe("inclusive report windows", () => {
  it("includes today once and excludes future rota days", () => {
    expect(reportPeriod("2026-03-31", "ninetyDays")).toMatchObject({
      start: "2026-01-01",
      end: "2026-03-31",
      from: "2026-01-01T00:00:00.000Z",
      until: "2026-03-31T23:00:00.000Z",
    });
    expect(reportPeriod("2026-03-25", "twelveWeeks").start).toBe("2026-01-01");
  });
  it("uses hospital midnight during both UK clock changes", () => {
    expect(reportPeriod("2026-03-29", "year").until).toBe("2026-03-29T23:00:00.000Z");
    expect(reportPeriod("2026-10-25", "year").until).toBe("2026-10-26T00:00:00.000Z");
    expect(londonDateISO(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
  });
  it("uses anniversaries across leap years", () => {
    expect(reportPeriod("2024-02-29", "year").start).toBe("2023-03-01");
    expect(reportPeriod("2025-12-31", "twoYears").start).toBe("2024-01-01");
    expect(() => reportPeriod("2026-02-29", "year")).toThrow();
  });
  it("keeps only the half-day markers on retained boundaries", () => {
    const rows = clipToPeriod(
      [
        {
          start_date: "2025-12-28",
          end_date: "2026-01-02",
          half_day_start: "pm",
          half_day_end: "am",
        },
        { start_date: "2026-02-03", end_date: "2026-02-04" },
      ],
      { start: "2026-01-01", end: "2026-01-31" },
    );
    expect(rows).toEqual([
      {
        start_date: "2026-01-01",
        end_date: "2026-01-02",
        half_day_start: null,
        half_day_end: "am",
      },
    ]);
  });
  it("deduplicates sickness per person, keeps half days and splits at the month boundary", () => {
    const span = {
      staff_id: "1",
      start_date: "2026-01-31",
      end_date: "2026-02-01",
      half_day_start: "pm",
      half_day_end: "am",
    };
    const report = computeSicknessSeasonality({
      sickRows: [span, span, { staff_id: "2", start_date: "2026-02-01", end_date: "2026-02-01" }],
      rotaRows: [],
    });
    expect(report.cells.map((c) => [c.month, c.absenceDays])).toEqual([
      ["2026-01", 0.5],
      ["2026-02", 1.5],
    ]);
  });
  it("does not treat retrospective corrections or unavailable timings as advance notice", () => {
    const rows = [null, NaN, -1, 0, 48, 49].map((hours_before_session) => ({
      staff_id: "test",
      action: "insert",
      hours_before_session,
      changed_at: "2026-01-01",
    }));
    expect(computeShortNotice(rows)[0]).toMatchObject({
      totalShortNotice: 2,
      medianHoursBefore: 24,
    });
  });
  it("checks inclusive length, reversed and impossible dates", () => {
    expect(rangeIssue("2026-10-01", "2026-12-31", 92)).toBeNull();
    expect(rangeIssue("2026-09-30", "2026-12-31", 92)).toContain("92");
    expect(rangeIssue("2026-02-30", "2026-03-01")).toBeTruthy();
    expect(rangeIssue("2026-10-02", "2026-10-01")).toBeTruthy();
    expect(rangeIssue("", "")).toBeTruthy();
  });
  it("spans the real calendar quarter and counts preset days once", () => {
    const d = reportShortcuts("2026-12-22");
    expect(d.quarter).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    expect(d.last30.from).toBe("2026-11-23");
    expect(d.next30.to).toBe("2027-01-20");
    expect(reportShortcuts("2024-02-29").quarter).toMatchObject({
      from: "2024-01-01",
      to: "2024-03-31",
    });
  });
});
