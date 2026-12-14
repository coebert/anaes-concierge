import { daysBetween, plainDate } from "../rota-checker/time.js";

export function planningPeriod({ startDate: from, endDate: to } = {}) {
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
  if (days < 1) throw Error("The end date must be on or after the start date.");
  if (days > 182) throw Error("Choose a planning period of 1–182 days (26 weeks).");
  return { startDate, endDate, days };
}

export function periodProblem(from, to) {
  try {
    planningPeriod({ startDate: from, endDate: to });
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

// Keep requests and locked duties attached to the same person on an ID edit.
// Reject ambiguous edits before they can reassign someone else's data.
export function editDoctorId(plan, index, value) {
  const previous = String(plan.staff[index].id ?? "");
  const id = String(value).trim();
  if (!id || id.length > 100) throw Error("Enter a doctor ID of 1–100 characters.");
  if (id === previous) return plan;
  if (plan.staff.some((row, n) => n !== index && String(row.id).trim() === id))
    throw Error("This doctor ID is already in use.");
  if (previous && plan.staff.some((row, n) => n !== index && String(row.id) === previous))
    throw Error("This ID belongs to more than one row. Correct the duplicate IDs in the workbook.");
  const relink = (row) =>
    previous && String(row.personId) === previous ? { ...row, personId: id } : row;
  return {
    ...plan,
    staff: plan.staff.map((row, n) => (n === index ? { ...row, id } : row)),
    fixed: plan.fixed.map(relink),
    absences: plan.absences.map(relink),
    availabilityConfirmed: false,
    boundaryConfirmed: false,
    budgetsConfirmed: false,
    referenceConfirmed: false,
  };
}
