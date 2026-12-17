import { analyzeRota } from "../rota-checker/engine.js";
import { HOUR, MAX_SHIFTS } from "../rota-checker/rules.js";
import { addDays, daysBetween, dayNumber, weekendKeys } from "../rota-checker/time.js";
import {
  normalizePlan,
  periodHours,
  blockedReason,
  asImported,
  checkOptions,
  makeShift,
} from "./model.js";
import { validateGenerated } from "./validate.js";
import { requiredSlots, auditCoverage, matchesFixed } from "./coverage.js";
const errors = (report) => report.issues.filter((p) => p.severity === "error");
function quickRest(rows, slot) {
  for (const s of rows) {
    if (s.startMs < slot.endMs && s.endMs > slot.startMs) return false;
    const gap =
      s.endMs <= slot.startMs ? (slot.startMs - s.endMs) / HOUR : (s.startMs - slot.endMs) / HOUR;
    if (gap < 11) return false;
  }
  return true;
}
const weekendCache = new WeakMap();
function dutyWeekends(s) {
  let cached = weekendCache.get(s);
  if (!cached || cached.start !== s.startMs || cached.end !== s.endMs) {
    cached = { start: s.startMs, end: s.endMs, keys: weekendKeys(s.startMs, s.endMs) };
    weekendCache.set(s, cached);
  }
  return cached.keys;
}
function score(plan, p, slot, rows, hours, attempt) {
  const own = rows.get(p.id),
    nights = own.filter((s) => s.code === "N").length,
    longs = own.filter((s) => s.code === "LD").length,
    last = own.filter((s) => s.code === slot.code && s.startMs < slot.startMs).at(-1),
    consecutive = last && daysBetween(last.date, slot.date) === 1;
  const weekends = new Set(own.flatMap(dutyWeekends)),
    sameWeekend = dutyWeekends(slot).some((w) => weekends.has(w));
  const tie =
    ([...p.id].reduce((n, c) => (n * 33 + c.charCodeAt(0)) % 997, attempt * 91) % 101) / 100;
  return (
    ((slot.code === "N" ? nights : longs) / p.fte) * 3 +
    (hours.get(p.id) / Math.max(1, p.targetHours)) * 5 -
    (consecutive ? 8 : 0) -
    (sameWeekend ? 10 : 0) +
    tie
  );
}
export function generateRota(input, limits = {}) {
  const plan = normalizePlan(input),
    slots = requiredSlots(plan),
    started = performance.now(),
    budgetMs = Math.min(22000, limits.budgetMs ?? 20000),
    maxDuties = Math.min(MAX_SHIFTS, limits.maxDuties ?? MAX_SHIFTS),
    maxAttempts = Math.min(6, limits.maxAttempts ?? 3);
  if (slots.length > 800)
    throw Error("The planning period creates too many duty slots; use a shorter period.");
  const initial = validateGenerated(plan, plan.fixed),
    inputErrors = [];
  for (const s of plan.fixed) {
    const reason = blockedReason(plan, plan.people.get(s.personId), s);
    if (reason)
      inputErrors.push({
        personId: s.personId,
        dutyId: s.id,
        message: "A fixed duty conflicts with " + reason + ".",
      });
  }
  for (const p of plan.staff)
    if (
      plan.fixed.filter((s) => s.personId === p.id).reduce((n, s) => n + periodHours(s, plan), 0) >
      p.targetHours + 1e-7
    )
      inputErrors.push({
        personId: p.id,
        message: "Fixed/study work already exceeds this doctor's period work-hour budget.",
      });
  inputErrors.push(...errors(initial).map((p) => ({ personId: p.personId, message: p.message })));
  let best = null,
    evaluated = 0,
    attempts = 0,
    capacityLimited = false,
    limited = false;
  for (let attempt = 0; attempt < maxAttempts && !inputErrors.length; attempt++) {
    if (performance.now() - started > budgetMs) {
      limited = true;
      break;
    }
    attempts++;
    const rows = new Map(
        plan.staff.map((p) => [p.id, plan.fixed.filter((s) => s.personId === p.id)]),
      ),
      hours = new Map(
        plan.staff.map((p) => [p.id, rows.get(p.id).reduce((n, s) => n + periodHours(s, plan), 0)]),
      ),
      assigned = [...plan.fixed],
      unfilled = [];
    const tryAssign = (p, slot, reasons) => {
      const blocked = blockedReason(plan, p, slot);
      if (blocked) {
        if (reasons) reasons[blocked] = (reasons[blocked] ?? 0) + 1;
        return false;
      }
      if (hours.get(p.id) + periodHours(slot, plan) > p.targetHours + 1e-7) {
        if (reasons)
          reasons["Period/LTFT hour budget"] = (reasons["Period/LTFT hour budget"] ?? 0) + 1;
        return false;
      }
      if (!quickRest(rows.get(p.id), slot)) {
        if (reasons)
          reasons["Overlap or less than 11 hours rest"] =
            (reasons["Overlap or less than 11 hours rest"] ?? 0) + 1;
        return false;
      }
      if (performance.now() - started > budgetMs) {
        limited = true;
        return false;
      }
      const shift = { ...slot, personId: p.id, personName: p.name, rotaCohort: p.cohort };
      evaluated++;
      const report = analyzeRota(
          asImported(plan, [...rows.get(p.id), shift], [p]),
          checkOptions(plan, p),
        ),
        found = report.issues.filter(
          (p) =>
            p.severity === "error" ||
            (p.rule === "weekend" && p.severity === "warning") ||
            (p.rule === "average" && p.message.startsWith("The average exceeds")),
        );
      if (found.length) {
        if (reasons)
          for (const rule of new Set(found.map((e) => e.rule)))
            reasons[rule] = (reasons[rule] ?? 0) + 1;
        return false;
      }
      rows.get(p.id).push(shift);
      rows.get(p.id).sort((a, b) => a.startMs - b.startMs);
      hours.set(p.id, hours.get(p.id) + periodHours(shift, plan));
      assigned.push(shift);
      return true;
    };
    for (const slot of slots) {
      if (plan.fixed.some((s) => matchesFixed(slot, s))) continue;
      if (limited) {
        unfilled.push({ ...slot, reasons: { "Time limit reached before assessment": 1 } });
        continue;
      }
      const reasons = {},
        eligible = plan.staff
          .filter((p) => p.cohort === slot.cohort)
          .map((p) => ({ p, rank: score(plan, p, slot, rows, hours, attempt) }))
          .sort((a, b) => a.rank - b.rank)
          .map(({ p }) => p);
      let found = false;
      for (const p of eligible) {
        if (tryAssign(p, slot, reasons)) {
          found = true;
          break;
        }
        if (limited) break;
      }
      if (limited) reasons["Time limit reached during assessment"] = 1;
      if (!found)
        unfilled.push({
          id: slot.id,
          date: slot.date,
          cohort: slot.cohort,
          code: slot.code,
          startMs: slot.startMs,
          endMs: slot.endMs,
          reasons: eligible.length ? reasons : { "No doctors in this rota group": 1 },
        });
    }
    if (plan.fillNormalDays && !limited)
      for (let date = plan.startDate; date <= plan.endDate; date = addDays(date, 1)) {
        if (dayNumber(date) >= 6 || plan.holidays.has(date)) continue;
        for (const p of [...plan.staff].sort(
          (a, b) =>
            hours.get(a.id) / Math.max(1, a.targetHours) -
            hours.get(b.id) / Math.max(1, b.targetHours),
        )) {
          const slot = makeShift(plan, p, {
            id: date + "-normal-" + p.id,
            date,
            code: "D",
            start: plan.normalStart,
            end: plan.normalEnd,
            onCall: false,
            covers: false,
            breakMinutes: 30,
          });
          slot.breakMinutes =
            (slot.endMs - slot.startMs) / HOUR > 9
              ? 60
              : (slot.endMs - slot.startMs) / HOUR > 5
                ? 30
                : 0;
          // Cover and fixed work take priority. Preserve a reviewable partial
          // draft instead of throwing away all work at final validation.
          if (assigned.length >= maxDuties) {
            capacityLimited = true;
            break;
          }
          tryAssign(p, slot, null);
          if (limited) break;
        }
        if (limited || capacityLimited) break;
      }
    const gaps = auditCoverage(plan, assigned),
      deficit = plan.staff.reduce((n, p) => n + Math.max(0, p.targetHours - hours.get(p.id)), 0),
      quality = gaps.reduce((n, g) => n + (g.endMs - g.startMs) / HOUR, 0) * 10000 + deficit;
    if (!best || quality < best.quality) best = { assigned, unfilled, gaps, quality };
    if (!gaps.length || limited || capacityLimited) break;
  }
  if (!best) {
    const blocked = new Set(inputErrors.map((e) => e.dutyId).filter(Boolean));
    const available = plan.fixed.filter((s) => !blocked.has(s.id));
    best = {
      assigned: [...plan.fixed],
      unfilled: slots
        .filter((s) => !available.some((f) => matchesFixed(s, f)))
        .map((s) => ({
          ...s,
          reasons: {
            [inputErrors.length
              ? "Correct fixed duties before generation"
              : "Search stopped before assessment"]: 1,
          },
        })),
      gaps: auditCoverage(plan, available),
    };
  }
  const report = validateGenerated(plan, best.assigned),
    stats = plan.staff.map((p) => {
      const own = best.assigned.filter((s) => s.personId === p.id),
        hours = own.reduce((n, s) => n + periodHours(s, plan), 0);
      return {
        personId: p.id,
        name: p.name,
        cohort: p.cohort,
        fte: p.fte,
        weeklyHours: p.weeklyHours,
        fixedDaysOff: p.daysOff,
        targetHours: Math.round(p.targetHours * 100) / 100,
        hours: Math.round(hours * 100) / 100,
        shortfall: Math.round(Math.max(0, p.targetHours - hours) * 100) / 100,
        nights: own.filter(
          (s) => s.code === "N" && s.endMs > plan.startMs && s.startMs < plan.endMs,
        ).length,
        longDays: own.filter(
          (s) => s.code === "LD" && s.endMs > plan.startMs && s.startMs < plan.endMs,
        ).length,
        weekends: new Set(
          own
            .filter((s) => s.endMs > plan.startMs && s.startMs < plan.endMs)
            .flatMap((s) =>
              weekendKeys(Math.max(s.startMs, plan.startMs), Math.min(s.endMs, plan.endMs)),
            ),
        ).size,
      };
    });
  const declarations = [
    "availabilityConfirmed",
    "boundaryConfirmed",
    "budgetsConfirmed",
    "holidaysConfirmed",
    "referenceConfirmed",
  ].filter((key) => !plan[key]);
  const fullCoverage = !best.gaps.length,
    hardErrors = errors(report).length,
    needsReview =
      !!declarations.length ||
      limited ||
      capacityLimited ||
      report.summary.truncated ||
      !!report.summary.notAssessed ||
      report.summary.warnings > 0 ||
      stats.some((p) => p.shortfall > 0.01) ||
      !plan.fullCycle;
  return {
    status: inputErrors.length
      ? "fixed_constraints_invalid"
      : !fullCoverage
        ? "cover_gaps"
        : hardErrors
          ? "rule_issues"
          : needsReview
            ? "review_required"
            : "assessed_constraints_satisfied",
    shifts: best.assigned.sort(
      (a, b) => a.startMs - b.startMs || a.personName.localeCompare(b.personName),
    ),
    unfilled: best.unfilled,
    gaps: best.gaps,
    report,
    stats,
    inputErrors,
    declarations,
    fullCoverage,
    attempts,
    evaluated,
    searchLimited: limited,
    capacityLimited,
    elapsedMs: Math.round(performance.now() - started),
    period: { start: plan.startDate, end: plan.endDate },
    basis:
      "Draft only. Check fixed duties and any issues shown here before use. A longer search or a different pattern may fill gaps. Review eligibility, rest, average hours, actual breaks and local approval.",
  };
}
