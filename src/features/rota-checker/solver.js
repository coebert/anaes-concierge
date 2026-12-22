import { durationLabel, displayDate } from "./findings.js";
import { draftRestriction } from "../rota-generator/model.js";
import { analyzeRota } from "./engine.js";
import { datesTouched, formatTime, dayNumber, nightHours } from "./time.js";
const hardKey = (p) =>
  p.rule + "|" + p.personId + "|" + [...(p.shiftIds ?? [])].sort().join(",") + "|" + p.severity;
const knownCohort = (value) => (["sho", "registrar"].includes(value) ? value : null);
export const doctorCohort = (person, options = {}) =>
  knownCohort(person.rotaCohort || options.profiles?.[person.id]?.rotaCohort);
export function canSwapDoctors(a, b, options = {}) {
  const first = doctorCohort(a, options),
    second = doctorCohort(b, options);
  return a.id !== b.id && first !== null && second !== null && first === second;
}
function unavailable(imported, personId, rows, options) {
  const fixed =
    options.profiles?.[personId]?.fixedDaysOff ??
    imported.people.find((p) => p.id === personId)?.fixedDaysOff ??
    [];
  return rows.some((s) =>
    datesTouched(s.startMs, s.endMs).some(
      (date) =>
        fixed.includes(dayNumber(date)) ||
        (imported.notOnCall?.some((n) => n.personId === personId && n.date === date) &&
          (s.onCall || s.kind === "nroc" || nightHours(s.startMs, s.endMs) >= 3)) ||
        (imported.unavailable ?? []).some((u) => u.personId === personId && u.date === date),
    ),
  );
}
function groupFor(shifts, row) {
  return row.group
    ? shifts.filter((s) => s.personId === row.personId && s.group === row.group)
    : [row];
}
export function applyCandidate(imported, changes) {
  const map = new Map(changes.map((p) => [p.shiftId, p.toPersonId])),
    people = new Map(imported.people.map((p) => [p.id, p]));
  return {
    ...imported,
    issues: (imported.issues ?? []).filter((p) => p.rule !== "leave_conflict"),
    shifts: imported.shifts.map((s) => {
      const id = map.get(s.id);
      if (!id) return s;
      const p = people.get(id);
      if (!p) throw Error("A proposed doctor is unknown.");
      return { ...s, personId: p.id, personName: p.name, grade: p.grade, rotaCohort: p.rotaCohort };
    }),
  };
}
export function slotCoverageSignature(imported, options = {}) {
  const people = new Map(imported.people.map((p) => [p.id, p]));
  return imported.shifts
    .map((s) =>
      [
        s.id,
        s.startMs,
        s.endMs,
        s.kind,
        s.code,
        doctorCohort(people.get(s.personId), options),
      ].join("|"),
    )
    .sort()
    .join("\n");
}
export function checkCandidate(imported, report, changes, options = {}) {
  const people = new Map(imported.people.map((p) => [p.id, p]));
  if (
    report.summary?.truncated ||
    !changes.length ||
    new Set(changes.map((p) => p.shiftId)).size !== changes.length
  )
    return null;
  for (const c of changes) {
    const source = imported.shifts.find((s) => s.id === c.shiftId),
      from = people.get(c.fromPersonId),
      to = people.get(c.toPersonId);
    if (
      !source ||
      source.locked ||
      source.studyAttendance ||
      source.personId !== c.fromPersonId ||
      !from ||
      !to ||
      !canSwapDoctors(from, to, options) ||
      draftRestriction(to, source) ||
      unavailable(imported, to.id, [source], options)
    )
      return null;
  }
  const candidate = applyCandidate(imported, changes);
  if (slotCoverageSignature(imported, options) !== slotCoverageSignature(candidate, options))
    return null;
  const affected = new Set(changes.flatMap((c) => [c.fromPersonId, c.toPersonId])),
    reduced = {
      ...candidate,
      people: candidate.people.filter((p) => affected.has(p.id)),
      shifts: candidate.shifts.filter((s) => affected.has(s.personId)),
      issues: [],
      unknownCells: [],
    };
  const next = analyzeRota(reduced, options),
    before = report.issues.filter((p) => affected.has(p.personId)),
    baselineKeys = new Set(before.map(hardKey)),
    afterKeys = new Set(next.issues.map(hardKey));
  if (next.summary.truncated || next.issues.some((p) => !baselineKeys.has(hardKey(p)))) return null;
  const beforeErrors = before.filter((p) => p.severity === "error").length,
    afterErrors = next.issues.filter((p) => p.severity === "error").length;
  if (afterErrors >= beforeErrors) return null;
  // A reciprocal swap can move a new clash into the supplied boundary/context days.
  // Compare the full supplied date range as well as the requested reporting period.
  if (
    !options.repeats &&
    imported.firstDate &&
    imported.lastDate &&
    (next.window?.start !== imported.firstDate || next.window?.end !== imported.lastDate)
  ) {
    const contextOptions = {
      ...options,
      windowStart: imported.firstDate,
      windowEnd: imported.lastDate,
      fullCycle: false,
      repeats: false,
      referenceConfirmed: false,
    };
    const baseline = analyzeRota(
        {
          ...imported,
          people: imported.people.filter((p) => affected.has(p.id)),
          shifts: imported.shifts.filter((s) => affected.has(s.personId)),
          issues: [],
          unknownCells: [],
        },
        contextOptions,
      ),
      context = analyzeRota(reduced, contextOptions),
      known = new Set(baseline.issues.map(hardKey));
    if (context.issues.some((p) => !known.has(hardKey(p)))) return null;
  }
  const previousUnknown = new Set(
    report.coverage
      .filter((p) => affected.has(p.personId) && p.status === "not_assessed")
      .map((p) => p.personId + "|" + p.rule),
  );
  if (
    next.coverage.some(
      (p) => p.status === "not_assessed" && !previousUnknown.has(p.personId + "|" + p.rule),
    )
  )
    return null;
  return {
    changes,
    timingChecked: true,
    coveragePreserved: true,
    resolved: before.filter((p) => !afterKeys.has(hardKey(p))).map((p) => p.id),
    errorsRemoved: beforeErrors - afterErrors,
    review:
      "SHO/registrar duty-slot cover is preserved. Confirm individual competence, availability, fixed patterns, consent and any unresolved boundary or working-time data before making the change.",
  };
}
export function practicalRemedy(issue, report) {
  const person = report.people.find((p) => p.id === issue.personId)?.name ?? "the doctor",
    target = report.shifts.find((s) =>
      (s.originalIds ?? [s.id]).includes(issue.targetShiftId ?? issue.shiftIds?.at(-1)),
    ),
    cell =
      target?.refs?.map((p) => p.sheet + "!" + p.address).join(", ") ??
      issue.refs?.map((p) => p.sheet + "!" + p.address).join(", ") ??
      "the highlighted duty";
  let description;
  if (issue.rule === "night_cover")
    description =
      displayDate(issue.date) +
      " · " +
      issue.message +
      " Verify both sheets, assign separate eligible night staff and recheck the rota.";
  else if (issue.rule === "service_cover")
    description =
      issue.message +
      " Check the preceding night and any omitted sheets. Arrange eligible " +
      issue.group +
      " cover and recheck rest, hours and availability.";
  else if (target?.locked || target?.studyAttendance)
    description =
      "Preserve " +
      person +
      "’s fixed/study duty at " +
      cell +
      ". Reassign the conflicting clinical/on-call work within the same confirmed rota group and recheck the required recovery.";
  else if (issue.rule === "import") description = "Correct " + cell + ": " + issue.message;
  else if (issue.earliestStartMs)
    description =
      "Reassign or move " +
      person +
      "’s duty at " +
      cell +
      ". Their next duty must start no earlier than " +
      formatTime(issue.earliestStartMs) +
      ".";
  else if (issue.rule === "shift_length")
    description =
      "Shorten or split the duty at " +
      cell +
      " to no more than 13 hours including handover, with another eligible doctor covering the remainder.";
  else if (issue.rule === "rolling_hours")
    description =
      person +
      " · " +
      formatTime(issue.windowStartMs) +
      " to " +
      formatTime(issue.windowEndMs) +
      ". Reassign at least " +
      durationLabel(issue.actualHours - issue.limitHours) +
      " of work within the same confirmed rota group. Recheck both schedules and cover.";
  else if (issue.rule === "night_run")
    description =
      "Break " +
      person +
      "’s night run after at most four nights and roster at least 46 hours of recovery before any next duty.";
  else if (["long_run", "late_long_run"].includes(issue.rule))
    description =
      "Break the highlighted long-shift run at the applicable limit and roster 48 hours of recovery; do not use a five-long-day agreement to extend night or late/evening limits.";
  else if (issue.rule === "working_days")
    description =
      person +
      " · " +
      cell +
      ". Break the run of duties and check the required 48-hour rest. Count both dates of overnight duties.";
  else if (issue.rule === "weekend")
    description =
      "Redistribute worked weekends within the same confirmed rota group. Keep within one in three unless the required current exception is documented, and never exceed one in two.";
  else if (issue.rule === "breaks")
    description =
      "Roster at least " +
      issue.requiredMinutes +
      " paid break minutes for " +
      cell +
      ", with agreed cover and appropriate spacing.";
  else if (issue.rule === "duplicate")
    description =
      "Check the source workbook and remove the accidental duplicate if it is one duty. If the entries represent separate duties, correct their times.";
  else if (issue.rule === "leave_conflict")
    description =
      "Move this duty to an eligible doctor in the same confirmed rota group who is available; do not cancel approved leave as an automatic fix.";
  else if (issue.rule === "average")
    description =
      "Review the full reference period, prospective leave adjustment and personal work schedule, then redistribute excess hours rather than hiding or deleting work.";
  else
    description =
      "Review " +
      cell +
      " with the rota coordinator and guardian using the quoted rule; amend the duty/rest arrangement and rerun the full check.";
  return {
    id: "advice:" + issue.id,
    type: "manual",
    description,
    timingChecked: false,
    coveragePreserved: false,
    issueIds: [issue.id],
    review:
      "This is a corrective action to plan, not a validated staffing solution. Maintain service cover and recheck every affected doctor.",
  };
}
export function suggestRotaChanges(imported, report, options = {}, limits = {}) {
  const maxCandidates = Math.min(200, limits.maxCandidates ?? 100),
    maxSuggestions = Math.min(12, limits.maxSuggestions ?? 6),
    budgetMs = Math.min(10000, limits.budgetMs ?? 5000),
    started = performance.now(),
    suggestions = [],
    seen = new Set(),
    people = new Map(imported.people.map((p) => [p.id, p]));
  let considered = 0;
  const complete =
    options.completeWindow === true &&
    !report.summary?.truncated &&
    !imported.unknownCells?.length &&
    !(imported.issues ?? []).some(
      (p) => p.needsReview || (p.severity === "error" && p.rule !== "leave_conflict"),
    );
  const targetIds = [
    ...new Set(
      report.issues
        .filter((p) => p.severity === "error" && p.rule !== "import")
        .flatMap((p) => (p.targetShiftId ? [p.targetShiftId] : (p.shiftIds?.slice(-3) ?? []))),
    ),
  ];
  if (complete)
    outer: for (const id of targetIds) {
      const row = imported.shifts.find((s) => s.id === id),
        person = row && people.get(row.personId);
      if (!row || !person || !doctorCohort(person, options)) continue;
      const group = groupFor(imported.shifts, row),
        targets = imported.people.filter((p) => canSwapDoctors(person, p, options));
      for (const other of targets) {
        const sets = [
          null,
          ...imported.shifts
            .filter(
              (s) => s.personId === other.id && Math.abs(s.startMs - row.startMs) <= 14 * 86400000,
            )
            .slice(0, 12),
        ];
        for (const replacement of sets) {
          if (
            considered >= maxCandidates ||
            suggestions.length >= maxSuggestions ||
            performance.now() - started > budgetMs
          )
            break outer;
          const second = replacement ? groupFor(imported.shifts, replacement) : [],
            changes = [
              ...group.map((s) => ({
                shiftId: s.id,
                fromPersonId: person.id,
                toPersonId: other.id,
              })),
              ...second.map((s) => ({
                shiftId: s.id,
                fromPersonId: other.id,
                toPersonId: person.id,
              })),
            ],
            signature = changes
              .map((p) => p.shiftId + ":" + p.toPersonId)
              .sort()
              .join("|");
          if (seen.has(signature)) continue;
          seen.add(signature);
          considered++;
          let checked;
          try {
            checked = checkCandidate(imported, report, changes, options);
          } catch {
            continue;
          }
          if (!checked) continue;
          const firstLabel = row.code + " starting " + formatTime(row.startMs),
            secondLabel = replacement
              ? replacement.code + " starting " + formatTime(replacement.startMs)
              : null;
          suggestions.push({
            ...checked,
            id: "proposal:" + suggestions.length,
            type: replacement ? "swap" : "reassign",
            cohort: doctorCohort(person, options),
            description: replacement
              ? "Swap " +
                person.name +
                "’s " +
                firstLabel +
                " with " +
                other.name +
                "’s " +
                secondLabel +
                "."
              : "Reassign " + person.name + "’s " + firstLabel + " to " + other.name + ".",
            issueIds: checked.resolved,
          });
        }
      }
    }
  const covered = new Set(suggestions.flatMap((p) => p.resolved ?? [])),
    advice = report.issues
      .filter((p) => p.severity === "error" && !covered.has(p.id))
      .slice(0, 20)
      .map((p) => practicalRemedy(p, report));
  const manual = new Map();
  for (const action of advice) {
    const existing = manual.get(action.description);
    if (existing && !action.timingChecked) existing.issueIds.push(...action.issueIds);
    else manual.set(action.description, action);
  }
  return {
    suggestions: [...suggestions, ...manual.values()],
    considered,
    searchLimited: considered >= maxCandidates || performance.now() - started > budgetMs,
    missingCohorts: imported.people.filter((p) => !doctorCohort(p, options)).map((p) => p.id),
    requiresCompleteInput: !complete,
  };
}
