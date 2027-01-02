import { describe, expect, it } from "vitest";
import { leaveWindows } from "./leave-windows";
import { classifyRisk } from "./cover-rules";
import type { DayCapacity, HalfDayCapacity } from "./robustness";
import type { ForecastDay } from "./leave-forecast";
import { addDaysIso } from "@/features/leave/leave-count";

const start = "2027-01-04",
  end = "2027-01-15";
const half = (headroom = 4, required = 2): HalfDayCapacity => ({
  required,
  headroom,
  headroomWithSpa: headroom + 1,
  soloCapable: headroom + 1,
  consultantsAvailable: 2,
  seniorTraineesAvailable: headroom - 1,
  juniorTraineesAvailable: 1,
  sasAvailable: 1,
  consultantsOnSpa: 1,
  onLeave: 1,
  onOtherDuty: 1,
  unfilled: 1,
  risk: classifyRisk(headroom, headroom + 1),
});
const dates = Array.from({ length: 12 }, (_, i) => addDaysIso(start, i)).filter(
  (date) => ![0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay()),
);
const capacity: DayCapacity[] = dates.map((date) => ({
  date,
  dow: new Date(date + "T00:00:00Z").getUTCDay(),
  am: half(),
  pm: half(),
}));
const forecast = new Map<string, ForecastDay>(
  dates.map((date) => [
    date,
    {
      date,
      items: [],
      people: 0,
      am: 0,
      pm: 0,
      approved: 0,
      pending: 0,
      total: 0,
      ambiguous: 0,
      byGrade: {},
    },
  ]),
);
const args = { start, end, length: 2, capacity, forecast, verify: () => false };
describe("leave window evidence ranking", () => {
  it("searches only contiguous weekdays within one week, never weekends", () => {
    const result = leaveWindows(args);
    expect(result.considered).toBe(8);
    expect(result.windows).toHaveLength(8);
    expect(result.windows.map((w) => w.start)).not.toContain("2027-01-08");
    expect(leaveWindows({ ...args, length: 5 }).windows).toHaveLength(2);
  });
  it("requires every half to have a higher baseline margin; SPA does not rescue a tight block", () => {
    const result = leaveWindows({
      ...args,
      capacity: capacity.map((d) =>
        d.date === "2027-01-05" ? { ...d, pm: { ...half(1), headroomWithSpa: 20 } } : d,
      ),
    });
    expect(result.tight).toBe(2);
    expect(result.windows.some((w) => w.start <= "2027-01-05" && w.end >= "2027-01-05")).toBe(
      false,
    );
  });
  it("excludes unverified prior-day evidence and target days", () => {
    expect(leaveWindows({ ...args, verify: (d) => d === "2027-01-03" }).unverified).toBe(1);
    expect(leaveWindows({ ...args, verify: () => true }).windows).toHaveLength(0);
    expect(leaveWindows({ ...args, verify: () => true }).unverified).toBe(8);
  });
  it("does not rank blank planned demand, missing capacity or ambiguous leave", () => {
    const badForecast = new Map(forecast);
    badForecast.set("2027-01-11", { ...forecast.get("2027-01-11")!, ambiguous: 1 });
    const result = leaveWindows({
      ...args,
      forecast: badForecast,
      capacity: capacity
        .filter((d) => d.date !== "2027-01-06")
        .map((d) => (d.date === "2027-01-13" ? { ...d, am: half(9, 0) } : d)),
    });
    expect(result.ambiguous).toBe(1);
    expect(result.missingDemand).toBe(4);
    expect(result.windows).toHaveLength(3);
  });
  it("sorts by weakest half, then pending staff-days; does not count pending as approved", () => {
    const newForecast = new Map(forecast);
    newForecast.set(start, { ...forecast.get(start)!, pending: 2.5 });
    const result = leaveWindows({
      ...args,
      forecast: newForecast,
      length: 1,
      capacity: capacity.map((d) => (d.date === "2027-01-05" ? { ...d, pm: half(2) } : d)),
    });
    expect(result.windows[0].start).toBe("2027-01-06");
    expect(result.windows.at(-1)).toMatchObject({
      start: "2027-01-05",
      limitingHalf: "pm",
      lowestHeadroom: 2,
    });
    expect(result.windows.find((w) => w.start === start)).toMatchObject({
      lowestHeadroom: 4,
      pendingStaffDays: 2.5,
    });
  });
  it("rejects out-of-bounds scan lengths and dates", () => {
    expect(() => leaveWindows({ ...args, length: 6 })).toThrow();
    expect(() => leaveWindows({ ...args, end: addDaysIso(start, 28) })).toThrow();
  });
});
