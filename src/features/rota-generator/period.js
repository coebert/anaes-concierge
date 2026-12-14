import { planningPeriod as validatePeriod } from "./planning-period.js";
export function planningPeriod(from, to) {
  try {
    return validatePeriod({ startDate: from, endDate: to });
  } catch (error) {
    if (error.message.includes("182")) throw Error("Choose up to 26 weeks (182 days).");
    if (error.message.includes("end date") || error.message.includes("both planning")) throw error;
    throw Error("Choose valid dates between 2000 and 2100.");
  }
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
