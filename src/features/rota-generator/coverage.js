import { addDays, dayNumber, localMs, unionIntervals } from "../rota-checker/time.js";
import { makeShift } from "./model.js";
export function outOfHoursWindows(plan) {
  const result = [];
  for (let date = plan.startDate; date <= plan.endDate; date = addDays(date, 1)) {
    const start = localMs(date, "00:00"),
      end = localMs(addDays(date, 1), "00:00");
    if (dayNumber(date) >= 6 || plan.holidays.has(date)) result.push({ date, start, end });
    else
      result.push(
        { date, start, end: localMs(date, "08:00") },
        { date, start: localMs(date, "17:00"), end },
      );
  }
  return result;
}
export function requiredSlots(plan) {
  const result = [];
  for (let date = addDays(plan.startDate, -1); date <= plan.endDate; date = addDays(date, 1))
    for (const cohort of ["sho", "registrar"]) {
      const definitions = [
        { code: "N", start: plan.nightStart, end: plan.nightEnd, breakMinutes: 90 },
      ];
      if (date >= plan.startDate)
        definitions.push({ code: "LD", start: plan.dayStart, end: plan.dayEnd, breakMinutes: 60 });
      for (const s of definitions)
        result.push(
          makeShift(plan, null, {
            ...s,
            date,
            cohort,
            onCall: true,
            covers: true,
            id: date + "-" + cohort + "-" + s.code,
          }),
        );
    }
  return result.sort((a, b) => a.startMs - b.startMs || a.cohort.localeCompare(b.cohort));
}
export function auditCoverage(plan, shifts) {
  const gaps = [];
  for (const window of outOfHoursWindows(plan))
    for (const cohort of ["sho", "registrar"]) {
      const intervals = unionIntervals(
        shifts
          .filter(
            (s) =>
              s.covers &&
              plan.people.get(s.personId)?.cohort === cohort &&
              s.startMs < window.end &&
              s.endMs > window.start,
          )
          .map((s) => [Math.max(s.startMs, window.start), Math.min(s.endMs, window.end)]),
      );
      let cursor = window.start;
      for (const [a, b] of intervals) {
        if (a > cursor) gaps.push({ date: window.date, cohort, startMs: cursor, endMs: a });
        cursor = Math.max(cursor, b);
      }
      if (cursor < window.end)
        gaps.push({ date: window.date, cohort, startMs: cursor, endMs: window.end });
    }
  return gaps;
}
export function matchesFixed(slot, fixed) {
  return (
    fixed.covers &&
    fixed.rotaCohort === slot.cohort &&
    fixed.startMs === slot.startMs &&
    fixed.endMs === slot.endMs
  );
}
