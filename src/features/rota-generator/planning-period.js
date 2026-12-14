import { daysBetween, plainDate } from "../rota-checker/time.js";

export function planningPeriod({ startDate, endDate }) {
  if (!startDate || !endDate) throw Error("Choose both planning dates first.");
  const start = plainDate(startDate),
    end = plainDate(endDate),
    days = daysBetween(start, end) + 1;
  if (days < 1) throw Error("The end date must be on or after the start date.");
  if (days > 182) throw Error("Choose a planning period of 1–182 days (26 weeks).");
  return { startDate: start, endDate: end, days };
}

export function changeSetting(input, key, value) {
  if (input[key] === value) return input;
  const next = { ...input, [key]: value };
  if (key === "startDate" || key === "endDate") {
    next.fullCycle = false;
    next.holidaysConfirmed = false;
    next.availabilityConfirmed = false;
    next.boundaryConfirmed = false;
  }
  // A new work pattern must never inherit a declaration about an old one.
  next.referenceConfirmed = false;
  next.budgetsConfirmed = false;
  return next;
}

export function holidayRows(period, feed) {
  const { startDate, endDate } = planningPeriod(period);
  for (const year of new Set([startDate.slice(0, 4), endDate.slice(0, 4)]))
    if (!feed.years.includes(year))
      throw Error(
        "The GOV.UK feed does not cover every planning year. Enter and verify bank holidays manually.",
      );
  return feed.holidays.filter((item) => item.date >= startDate && item.date <= endDate);
}
