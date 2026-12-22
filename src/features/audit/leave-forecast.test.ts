import { expect, it } from "vitest";
import {
  forecastDays,
  forecastTotals,
  forecastWindow,
  monthGrid,
  shiftMonth,
  type ForecastRow,
  type StaffMini,
} from "./leave-forecast";
const start = "2026-12-21",
  end = "2026-12-27";
function row(attrs: Partial<ForecastRow> = {}): ForecastRow {
  return {
    id: "one",
    staff_id: "a",
    type: "annual",
    start_date: start,
    end_date: start,
    half_day_start: null,
    half_day_end: null,
    status: "approved",
    ...attrs,
  };
}
const staff = new Map<string, StaffMini>([
  ["a", { id: "a", grade: "consultant", full_name: "Alex Test" }],
  ["b", { id: "b", grade: "trainee", full_name: "Alex Test" }],
]);
function forecast(rows: ForecastRow[], includePending = true, grade = "all") {
  const days = forecastDays({ rows, staff }, start, end, { includePending, grade });
  return { day: days.get(start)!, days, stats: forecastTotals(days, start, end) };
}
it("counts each half once regardless of duplicate or pending record order", () => {
  const am = row({ half_day_end: "am" }),
    other = row({ id: "two", status: "pending" });
  for (const list of [
    [am, other, am],
    [other, am, am],
  ]) {
    const { day, stats } = forecast(list);
    expect(day).toMatchObject({ people: 1, am: 1, pm: 1, total: 1, approved: 0.5, pending: 0.5 });
    expect(day.items).toHaveLength(3);
    expect(stats).toMatchObject({
      approved: 0.5,
      pending: 0.5,
      peak: 1,
      byGrade: { consultant: 1 },
    });
  }
});
it("distinguishes two people with the same name and counts the peak per session", () => {
  const rows = [
    row({ half_day_start: "pm" }),
    row({ staff_id: "b", id: "two", half_day_end: "am", status: "pending" }),
  ];
  expect(forecast(rows).day).toMatchObject({
    people: 2,
    am: 1,
    pm: 1,
    byGrade: { consultant: 0.5, trainee: 0.5 },
  });
  expect(forecast(rows).stats.peak).toBe(1);
  expect(forecast(rows, false).day).toMatchObject({
    people: 1,
    total: 0.5,
    pending: 0,
    am: 0,
    pm: 1,
  });
  expect(forecast(rows, true, "trainee").day).toMatchObject({
    people: 1,
    total: 0.5,
    pending: 0.5,
    am: 1,
    pm: 0,
  });
});
it("clips to the visible period, keeping weekend leave in the calendar only", () => {
  const { days, stats } = forecast([
    row({
      start_date: "2026-12-20",
      half_day_start: "pm",
      end_date: "2026-12-26",
      half_day_end: "am",
    }),
  ]);
  expect(days.get("2026-12-20")).toBeUndefined();
  expect(days.get("2026-12-26")?.am).toBe(1);
  expect(days.get("2026-12-26")?.total).toBe(0.5);
  expect(stats.approved).toBe(5);
});
it("flags incompatible boundary markers and keeps zero weeks out of the ranking", () => {
  const { day, stats } = forecast([
    row({ half_day_start: "pm", half_day_end: "am" }),
    row({ status: "cancelled" }),
    row({ status: "rejected" }),
  ]);
  expect(day).toMatchObject({ ambiguous: 1, people: 0, total: 0 });
  expect(stats.busiest).toEqual([]);
  expect(stats.ambiguous).toBe(1);
});
it("keeps a real staff member in counts when their name is unavailable", () => {
  const { day } = forecast([row({ staff_id: "former" })]);
  expect(day.byGrade).toEqual({ other: 1 });
  expect(day.items[0].name).toBe("Name unavailable");
});
it("uses 16 Monday-based weeks across New Year and the UK clock change", () => {
  const w = forecastWindow("2026-12-22", 0);
  expect(w).toMatchObject({ start, end: "2027-04-11" });
  expect(forecastWindow("2026-12-22", 16).start).toBe("2027-04-12");
  const days = forecastDays({ rows: [], staff }, w.fetchStart, w.fetchEnd, {
    grade: "all",
    includePending: true,
  });
  const stats = forecastTotals(days, w.start, w.end);
  expect(stats.weeks).toHaveLength(16);
  expect(stats.weeks.flatMap((w) => w.days)).toHaveLength(80);
  expect(shiftMonth("2026-12-31", 1)).toBe("2027-01-01");
  expect(monthGrid("2028-02-11")).toEqual({
    first: "2028-02-01",
    start: "2028-01-31",
    end: "2028-03-05",
  });
});
it("does not silently report zero when a required day or date is invalid", () => {
  expect(() => forecastTotals(new Map(), start, end)).toThrow();
  expect(() => forecast([row({ start_date: "2026-02-29" })])).toThrow();
});
