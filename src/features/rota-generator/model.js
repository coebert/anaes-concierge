import {
  plainDate,
  clock,
  shiftTimes,
  addDays,
  daysBetween,
  datesTouched,
  dayNumber,
  localMs,
  nightHours,
} from "../rota-checker/time.js";
import { planningPeriod } from "./planning-period.js";
import { HOUR } from "../rota-checker/rules.js";
export const truth = (v) =>
  v === true || ["true", "yes", "1"].includes(String(v).trim().toLowerCase());
const empty = (v) => v === undefined || v === null || String(v).trim() === "";
const number = (v, label, min, max, optional = false) => {
  if (optional && empty(v)) return null;
  const n = Number(v);
  if (empty(v) || !Number.isFinite(n) || n < min || n > max)
    throw Error(label + " must be between " + min + " and " + max + ".");
  return n;
};
const list = (v) =>
  String(v ?? "")
    .split(/[,; ]+/)
    .map((p) => p.trim())
    .filter(Boolean);
export function group(value) {
  const label = String(value ?? "")
    .trim()
    .toLowerCase();
  if (label === "sho") return "sho";
  return label === "registrar" || label === "reg" ? "registrar" : null;
}
export function periodHours(shift, plan) {
  return (
    Math.max(0, Math.min(shift.endMs, plan.endMs) - Math.max(shift.startMs, plan.startMs)) / HOUR
  );
}
export function normalizePlan(input) {
  const { startDate, endDate, days } = planningPeriod(input);
  if (input.fullCycle && days % 7 !== 0)
    throw Error("A declared full cycle must contain a whole number of weeks.");
  if (input.referenceConfirmed && !input.fullCycle)
    throw Error("Reference averaging needs a declared complete rota cycle.");
  const plan = {
    ...input,
    startDate,
    endDate,
    days,
    startMs: localMs(startDate, "00:00"),
    endMs: localMs(addDays(endDate, 1), "00:00"),
    fullTimeWeeklyHours: number(input.fullTimeWeeklyHours, "Full-time hours/week", 1, 48),
  };
  for (const key of ["dayStart", "dayEnd", "nightStart", "nightEnd", "normalStart", "normalEnd"])
    plan[key] = clock(input[key]);
  for (const [start, end, label] of [
    [plan.dayStart, plan.dayEnd, "Long day"],
    [plan.nightStart, plan.nightEnd, "Night"],
    [plan.normalStart, plan.normalEnd, "Normal day"],
  ]) {
    // Check the nominal pattern, independently of whether the first night
    // happens to cross a clock change. Each actual duty is still assessed
    // by elapsed time, including the longer autumn night.
    const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const duration = minutes(end) - minutes(start);
    if ((duration > 0 ? duration : duration + 1440) > 13 * 60)
      throw Error(label + " exceeds the 13-hour resident-shift limit.");
  }
  if (!Array.isArray(input.staff) || !input.staff.length || input.staff.length > 200)
    throw Error("Add 1–200 doctors.");
  if ((input.absences?.length ?? 0) > 2000 || (input.fixed?.length ?? 0) > 3000)
    throw Error("Use no more than 2,000 requests and 3,000 fixed/context duties.");
  const ids = new Set();
  plan.staff = input.staff.map((p, i) => {
    const id = String(p.id ?? "").trim(),
      name = String(p.name ?? "").trim(),
      cohort = group(p.cohort);
    const identity = id.replace(/\s+/g, " ").toLocaleLowerCase("en-GB");
    if (!id || !name || id.length > 100 || name.length > 150 || ids.has(identity))
      throw Error("Each doctor needs a unique ID and name (row " + (i + 1) + ").");
    if (!cohort) throw Error(name + " needs an explicit SHO or registrar rota group.");
    ids.add(identity);
    const fte = number(p.fte, "FTE for " + name, 0.01, 1),
      weeklyHours = empty(p.weeklyHours)
        ? Number((plan.fullTimeWeeklyHours * fte).toFixed(8))
        : number(p.weeklyHours, "Actual weekly hours for " + name, 0, 48),
      leaveCredit = number(p.leaveCredit, "Annual leave credit for " + name, 0, 24 * days, true),
      periodBudget = number(
        p.periodHours,
        "Period work-hour budget for " + name,
        0,
        weeklyHours * Math.ceil(days / 7),
        true,
      );
    if (fte < 1 && weeklyHours > 40)
      throw Error("Enter agreed LTFT weekly hours of no more than 40 for " + name + ".");
    const referenceLeaveDays = number(
      p.referenceLeaveDays,
      "Prospective leave adjustment days for " + name,
      0,
      days,
      true,
    );
    if (
      input.referenceConfirmed &&
      (referenceLeaveDays === null || days / 7 - referenceLeaveDays / 5 <= 0)
    )
      throw Error("Supply a valid prospective leave adjustment for " + name + ".");
    const daysOff = list(p.daysOff).map(Number);
    if (daysOff.some((d) => !Number.isInteger(d) || d < 1 || d > 7))
      throw Error("Fixed days off use Monday=1 through Sunday=7.");
    const codes = list(p.codes).map((c) => c.toUpperCase());
    if (codes.some((c) => !["D", "LD", "N"].includes(c)))
      throw Error("Eligible codes are D, LD and N.");
    return {
      ...p,
      id,
      name,
      cohort,
      rotaCohort: cohort,
      fte,
      weeklyHours,
      leaveCredit,
      periodBudget,
      referenceLeaveDays,
      daysOff,
      codes,
      from: empty(p.from) ? null : plainDate(p.from),
      to: empty(p.to) ? null : plainDate(p.to),
    };
  });
  const people = new Map(plan.staff.map((p) => [p.id, p]));
  plan.absences = (input.absences ?? [])
    .filter((p) => Object.values(p).some((v) => !empty(v)))
    .map((a, i) => {
      if (!people.has(String(a.personId)))
        throw Error("Request " + (i + 1) + " has an unknown doctor ID.");
      const type = String(a.type ?? "")
          .trim()
          .toLowerCase(),
        status = String(a.status || "pending")
          .trim()
          .toLowerCase(),
        from = plainDate(a.from),
        to = plainDate(a.to || a.from);
      if (
        !["annual_leave", "study_leave", "not_on_call", "unavailable"].includes(type) ||
        !["approved", "pending", "rejected", "cancelled"].includes(status) ||
        to < from ||
        daysBetween(from, to) > 366
      )
        throw Error("Request " + (i + 1) + " has an invalid type, status or date range.");
      const active = ["approved", "pending"].includes(status);
      if (active && type === "study_leave" && (empty(a.start) || empty(a.end)))
        throw Error(
          "Supply actual study start/finish times for request " +
            (i + 1) +
            ". Study attendance is working time.",
        );
      return {
        ...a,
        id: "request-" + i,
        personId: String(a.personId),
        type,
        status,
        from,
        to,
        active,
        start: active && type === "study_leave" ? clock(a.start) : null,
        end: active && type === "study_leave" ? clock(a.end) : null,
      };
    });
  for (const p of plan.staff) {
    const hasAnnual = plan.absences.some(
      (a) =>
        a.personId === p.id &&
        a.active &&
        a.type === "annual_leave" &&
        a.from <= endDate &&
        a.to >= startDate,
    );
    if (hasAnnual && p.leaveCredit === null && p.periodBudget === null)
      throw Error(
        "Enter annual leave credit hours or an adjusted period work-hour budget for " +
          p.name +
          " so annual leave is not made up on other days.",
      );
    if (p.from && p.to && p.from > p.to)
      throw Error("Availability dates are reversed for " + p.name + ".");
    const activeFrom = p.from && p.from > startDate ? p.from : startDate,
      activeTo = p.to && p.to < endDate ? p.to : endDate,
      activeDays = activeTo < activeFrom ? 0 : daysBetween(activeFrom, activeTo) + 1;
    if (
      p.periodBudget !== null &&
      p.periodBudget > p.weeklyHours * Math.ceil(activeDays / 7) + 1e-7
    )
      throw Error("Period budget exceeds available rotation time for " + p.name + ".");
    p.targetHours =
      p.periodBudget ?? Math.max(0, (p.weeklyHours * activeDays) / 7 - (p.leaveCredit ?? 0));
    p.activeFrom = activeFrom;
    p.activeTo = activeTo;
  }
  plan.holidays = new Set(
    (input.holidays ?? []).flatMap((p, index) => {
      if (empty(p.date) && empty(p.name)) return [];
      if (empty(p.date)) throw Error("Enter a date for bank holiday " + (index + 1) + ".");
      return [plainDate(p.date)];
    }),
  );
  plan.people = people;
  const fixed = (input.fixed ?? [])
    .filter((p) => Object.values(p).some((v) => !empty(v)))
    .map((s, i) => {
      const p = people.get(String(s.personId));
      if (!p) throw Error("Fixed duty " + (i + 1) + " has an unknown doctor ID.");
      const date = plainDate(s.date);
      if (date < addDays(startDate, -14) || date > addDays(endDate, 3))
        throw Error("Context duties must be within 14 days before or 3 days after this period.");
      return makeShift(plan, p, {
        ...s,
        date,
        code: String(s.code || "FIXED").toUpperCase(),
        onCall: truth(s.onCall),
        covers: truth(s.covers),
        breakMinutes: number(s.breakMinutes, "Paid break minutes", 0, 240),
        fixed: true,
        id: "fixed-" + i,
      });
    });
  for (const a of plan.absences.filter((a) => a.active && a.type === "study_leave"))
    for (
      let date = [a.from, addDays(startDate, -14)].sort().at(-1);
      date <= a.to && date <= addDays(endDate, 3);
      date = addDays(date, 1)
    ) {
      if (fixed.length >= 3000) throw Error("Expanded study/context duties exceed 3,000 rows.");
      fixed.push(
        makeShift(plan, people.get(a.personId), {
          id: a.id + "-" + date,
          date,
          start: a.start,
          end: a.end,
          code: "STUDY",
          onCall: false,
          covers: false,
          breakMinutes: 60,
          fixed: true,
          requestId: a.id,
        }),
      );
    }
  plan.fixed = fixed;
  return plan;
}
export function isOnCallDuty(plan, times) {
  if (times.onCall === true || times.kind === "nroc" || nightHours(times.startMs, times.endMs) >= 3)
    return true;
  return (
    times.covers === true &&
    datesTouched(times.startMs, times.endMs).some(
      (date) =>
        dayNumber(date) >= 6 ||
        plan.holidays.has(date) ||
        times.startMs < localMs(date, "08:00") ||
        times.endMs > localMs(date, "17:00"),
    )
  );
}
export function makeShift(plan, person, s) {
  const times = shiftTimes({ date: s.date, start: s.start, end: s.end });
  return {
    ...s,
    ...times,
    personId: person?.id ?? null,
    personName: person?.name ?? "",
    rotaCohort: person?.cohort ?? s.cohort,
    kind: "resident",
    refs: [],
    onCall: isOnCallDuty(plan, { ...times, onCall: s.onCall, covers: s.covers }),
    breakMinutes: s.breakMinutes ?? (nightHours(times.startMs, times.endMs) >= 3 ? 90 : 60),
  };
}
export function blockedReason(plan, person, shift) {
  if (shift.cohort && shift.cohort !== person.cohort) return "Different rota group";
  if (!shift.fixed && person.codes.length && !person.codes.includes(shift.code))
    return "Not eligible for this duty code";
  for (const date of datesTouched(shift.startMs, shift.endMs)) {
    if (
      (!shift.fixed || (date >= plan.startDate && date <= plan.endDate)) &&
      ((person.from && date < person.from) || (person.to && date > person.to))
    )
      return "Outside availability/rotation";
    if (
      (!shift.fixed || (date >= plan.startDate && date <= plan.endDate)) &&
      person.daysOff.includes(dayNumber(date))
    )
      return "Fixed LTFT/non-working day";
    for (const a of plan.absences)
      if (
        a.personId === person.id &&
        a.active &&
        date >= a.from &&
        date <= a.to &&
        a.id !== shift.requestId
      ) {
        if (a.type !== "not_on_call" || shift.onCall) return a.type + " (" + a.status + ")";
      }
  }
  return null;
}
// Reuse the builder's date and eligibility tests when a draft is edited or
// swapped in the checker. Fixed weekdays are assessed by its own rule.
export function draftRestriction(person, shift) {
  const plan = person?.draftRestrictions;
  if (!plan) return null;
  return blockedReason(
    plan,
    {
      id: person.id,
      cohort: person.rotaCohort,
      from: plan.from,
      to: plan.to,
      codes: plan.codes,
      daysOff: [],
    },
    { ...shift, fixed: shift.plannedFixed },
  );
}
export function asImported(plan, shifts, staff = plan.staff) {
  return {
    people: staff.map((p) => ({
      id: p.id,
      name: p.name,
      rotaCohort: p.cohort,
      fte: p.fte,
      contractedHours: p.weeklyHours,
      fixedDaysOff: p.daysOff,
    })),
    shifts,
    issues: [],
    unknownCells: [],
    unavailable: [],
    off: [],
    firstDate: plan.boundaryConfirmed
      ? addDays(plan.startDate, -14)
      : [plan.startDate, ...shifts.map((s) => s.date)].sort()[0],
    lastDate: plan.boundaryConfirmed
      ? addDays(plan.endDate, 3)
      : [plan.endDate, ...shifts.map((s) => s.date)].sort().at(-1),
  };
}
export function checkOptions(plan, person) {
  return {
    referenceConfirmed: plan.referenceConfirmed === true && !!person,
    averagingMode: "generic",
    leaveAdjustmentDays: person?.referenceLeaveDays,
    windowStart:
      person && person.activeFrom <= person.activeTo ? person.activeFrom : plan.startDate,
    windowEnd: person && person.activeFrom <= person.activeTo ? person.activeTo : plan.endDate,
    completeWindow: plan.availabilityConfirmed === true,
    fullCycle: plan.fullCycle === true,
    repeats: false,
    profiles: Object.fromEntries(
      plan.staff.map((p) => [p.id, { ltft: p.fte < 1, contractedHours: p.weeklyHours }]),
    ),
  };
}
