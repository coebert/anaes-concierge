import { daysBetween, plainDate } from "../rota-checker/time.js";

export function planningPeriod(from, to) {
  if (!from || !to)
    throw Error("Choose both planning dates before loading data or generating a draft.");
  let startDate, endDate;
  try {
    startDate = plainDate(from);
    endDate = plainDate(to);
  } catch {
    throw Error("Use valid planning dates between 2000 and 2100.");
  }
  const days = daysBetween(startDate, endDate) + 1;
  if (days < 1) throw Error("Choose an end date on or after the start date.");
  if (days > 182) throw Error("Choose a planning period of 1–182 days (up to 26 weeks).");
  return { startDate, endDate, days };
}

export function periodProblem(from, to) {
  try {
    planningPeriod(from, to);
    return "";
  } catch (error) {
    return error.message;
  }
}

export function requestSummary(rows, startDate, endDate) {
  if (!rows.length || periodProblem(startDate, endDate)) return "";
  const inside = rows.filter(
    (a) => a.from && a.from <= endDate && (a.to || a.from) >= startDate,
  ).length;
  const outside = rows.filter(
    (a) => a.from && (a.from > endDate || (a.to || a.from) < startDate),
  ).length;
  if (inside + outside !== rows.length || !outside) return "";
  return (
    inside +
    " overlap the selected period. " +
    outside +
    " fall outside it. Adjacent dates help check rest before and after the rota."
  );
}
