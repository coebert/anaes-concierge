import { draftRestriction } from "../rota-generator/model.js";
import { RULESET, RULES, HOUR, MAX_SHIFTS, MAX_PEOPLE, agreementValid } from "./rules.js";
import {
  plainDate,
  addDays,
  daysBetween,
  localMs,
  localDate,
  localTime,
  datesTouched,
  nightHours,
  weekendKeys,
  unionIntervals,
  dayNumber,
  formatTime,
} from "./time.js";
const round = (n) => Math.round(n * 100) / 100,
  unique = (values) => [...new Set(values)],
  hour = (a, b) => (b - a) / HOUR;
function integral(intervals) {
  const list = unionIntervals(intervals),
    prefix = [0];
  for (const [a, b] of list) prefix.push(prefix.at(-1) + b - a);
  return (t) => {
    let lo = 0,
      hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid][1] <= t) lo = mid + 1;
      else hi = mid;
    }
    return prefix[lo] + (lo < list.length ? Math.max(0, t - list[lo][0]) : 0);
  };
}
export function peakRollingHours(shifts, startMs = -Infinity, endMs = Infinity, onPeriod) {
  const resident = shifts.filter((s) => s.kind !== "nroc"),
    onCall = shifts.filter((s) => s.kind === "nroc" && Number.isFinite(s.expectedWorkHours)),
    intervals = unionIntervals(resident.map((s) => [s.startMs, s.endMs])),
    f = integral(intervals),
    width = 168 * HOUR;
  // A larger peak wholly in surrounding context must not hide an in-period
  // breach. Keep adjacent hours, but consider only windows containing a
  // duty that touches the checked period.
  const selected = shifts.filter((s) => s.endMs > startMs && s.startMs < endMs);
  const inside =
    selected.length === shifts.length ? null : integral(selected.map((s) => [s.startMs, s.endMs]));
  // The rolling total is piecewise linear. Either edge of the window
  // crossing either end of a duty can start or end a period above 72h.
  // Keep the worst window of each continuous excess, plus the overall
  // maximum used by the hours table. Repeated samples are not extra flags.
  const edges = [...intervals, ...onCall.map((s) => [s.startMs, s.endMs])];
  const starts = new Set(edges.map(([a]) => a));
  const points = unique(edges.flatMap(([a, b]) => [a, b, a - width, b - width])).sort(
    (a, b) => a - b,
  );
  const evidence = (p) => ({
    ...p,
    shiftIds: shifts.filter((s) => s.startMs < p.endMs && s.endMs > p.startMs).map((s) => s.id),
  });
  const higher = (value, prior) =>
    !prior ||
    value.hours > prior.hours ||
    (value.hours === prior.hours && starts.has(value.startMs) && !starts.has(prior.startMs));
  let best = null,
    period = null;
  function flush() {
    if (period && onPeriod) onPeriod(evidence(period));
    period = null;
  }
  for (const t of points) {
    if (inside && inside(t + width) <= inside(t)) {
      flush();
      continue;
    }
    const nroc = onCall.filter((s) => s.startMs >= t && s.endMs <= t + width);
    const total = (f(t + width) - f(t)) / HOUR + nroc.reduce((n, s) => n + s.expectedWorkHours, 0);
    const value = { hours: total, startMs: t, endMs: t + width };
    if (higher(value, best)) best = value;
    if (total <= 72 + 1e-7) flush();
    else if (higher(value, period)) period = value;
  }
  flush();
  return best ? evidence(best) : { hours: 0, startMs: 0, endMs: width, shiftIds: [] };
}
const timingCache = new WeakMap();
function enrich(s) {
  let cached = timingCache.get(s);
  if (!cached || cached.start !== s.startMs || cached.end !== s.endMs || cached.kind !== s.kind) {
    const hours = hour(s.startMs, s.endMs),
      nights = s.kind === "nroc" ? null : nightHours(s.startMs, s.endMs);
    cached = {
      start: s.startMs,
      end: s.endMs,
      kind: s.kind,
      value: {
        hours,
        nightHours: nights,
        isNight: nights !== null && nights >= 3,
        isLong: s.kind !== "nroc" && hours > 10,
        date: localDate(s.startMs),
        days: datesTouched(s.startMs, s.endMs),
      },
    };
    timingCache.set(s, cached);
  }
  return {
    ...s,
    ...cached.value,
    days: [...cached.value.days],
    originalIds: s.originalIds ?? [s.id],
    refs: s.refs ?? [],
  };
}
function mergeExplicitGroups(shifts, addIssue) {
  const groups = new Map(),
    out = [];
  for (const s of shifts) {
    if (!s.group || s.kind === "nroc") {
      out.push(s);
      continue;
    }
    const k = s.personId + "|" + s.group;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  for (const rows of groups.values()) {
    rows.sort((a, b) => a.startMs - b.startMs);
    if (rows.some((s, i) => i > 0 && s.startMs !== rows[i - 1].endMs)) {
      addIssue(
        "import",
        "error",
        "A continuous-duty ID contains a gap or overlap. Correct its times or use different duty IDs.",
        rows,
      );
      out.push(...rows);
      continue;
    }
    const first = rows[0];
    out.push({
      ...first,
      endMs: rows.at(-1).endMs,
      originalIds: rows.flatMap((s) => [s.id]),
      refs: rows.flatMap((s) => s.refs ?? []),
      locked: rows.some((s) => s.locked || s.studyAttendance),
      breakMinutes: rows.every((s) => Number.isFinite(s.breakMinutes))
        ? rows.reduce((n, s) => n + s.breakMinutes, 0)
        : null,
    });
  }
  return out.map(enrich);
}
export function analyzeRota(imported, options = {}) {
  if (
    !imported ||
    !Array.isArray(imported.shifts) ||
    imported.shifts.length > MAX_SHIFTS ||
    (imported.people?.length ?? 0) > MAX_PEOPLE
  )
    throw Error("The rota exceeds its analysis limits.");
  const issues = [...(imported.issues ?? [])].map((p) => ({
      ...p,
      source: RULES[p.rule]?.reference ?? "Spreadsheet integrity",
    })),
    coverage = [],
    stats = [],
    people = imported.people ?? [];
  if (!imported.firstDate && !options.windowStart)
    return {
      ruleset: RULESET,
      settings: options,
      window: null,
      overall: "insufficient_data",
      summary: {
        doctors: people.length,
        duties: 0,
        errors: issues.filter((p) => p.severity === "error").length,
        warnings: issues.filter((p) => p.severity === "warning").length,
        notAssessed: 1,
        unknownCells: imported.unknownCells?.length ?? 0,
        truncated: false,
      },
      issues,
      coverage: [],
      stats: [],
      people,
      shifts: [],
      unknownCells: imported.unknownCells ?? [],
      basis: "No valid dated work duties were imported.",
    };
  const startDate = plainDate(options.windowStart ?? imported.firstDate),
    endDate = plainDate(options.windowEnd ?? imported.lastDate);
  if (endDate < startDate || daysBetween(startDate, endDate) > 366)
    throw Error("Choose an analysis period of no more than one year.");
  const startMs = localMs(startDate, "00:00"),
    endMs = localMs(addDays(endDate, 1), "00:00"),
    cycleDays = daysBetween(startDate, endDate) + 1;
  const inputComplete =
    options.completeWindow === true && !imported.issues?.length && !imported.unknownCells?.length;
  const settings = { ...options, windowStart: startDate, windowEnd: endDate };
  let reportTruncated = false;
  const addIssue = (rule, severity, message, rows = [], extra = {}) => {
    if (rows.length && !rows.some((s) => s.startMs < endMs && s.endMs > startMs)) return;
    if (issues.length >= 5000) {
      reportTruncated = true;
      return;
    }
    const originals = unique(rows.flatMap((s) => s.originalIds ?? [s.id])),
      personId = rows[0]?.personId ?? extra.personId ?? null,
      refs = rows.flatMap((s) => s.refs ?? []);
    issues.push({
      id: rule + "|" + personId + "|" + originals.sort().join(",") + "|" + issues.length,
      rule,
      severity,
      message,
      personId,
      shiftIds: originals,
      refs,
      source: RULES[rule]?.reference ?? "Spreadsheet integrity",
      ...extra,
    });
  };
  let shifts = mergeExplicitGroups(imported.shifts, addIssue);
  if (options.repeats) {
    if (!options.fullCycle || !inputComplete || cycleDays % 7 !== 0)
      throw Error(
        "Repeating-cycle checks need a complete, confirmed cycle covering a whole number of weeks.",
      );
    if (shifts.some((s) => s.date < startDate || s.date > endDate))
      throw Error(
        "Use either actual adjacent duties or a repeating full cycle; do not mix outside-cycle rows with generated context.",
      );
    const copies = [];
    for (const s of shifts)
      for (const offset of [-cycleDays, cycleDays])
        copies.push(
          enrich({
            ...s,
            id: s.id + "@" + offset,
            startMs: localMs(addDays(localDate(s.startMs), offset), localTime(s.startMs)),
            endMs: localMs(addDays(localDate(s.endMs), offset), localTime(s.endMs)),
            virtual: true,
          }),
        );
    shifts = [...shifts, ...copies];
  }
  const grouped = new Map();
  for (const s of shifts) {
    if (!Number.isFinite(s.startMs) || !Number.isFinite(s.endMs) || s.endMs <= s.startMs)
      throw Error("A duty has invalid start/finish times.");
    if (!grouped.has(s.personId)) grouped.set(s.personId, []);
    grouped.get(s.personId).push(s);
  }
  for (const person of people) {
    const all = (grouped.get(person.id) ?? []).sort(
        (a, b) => a.startMs - b.startMs || a.endMs - b.endMs,
      ),
      central = all.filter((s) => !s.virtual && s.endMs > startMs && s.startMs < endMs),
      relevant = all.filter(
        (s) => s.endMs > startMs - 14 * 24 * HOUR && s.startMs < endMs + 7 * 24 * HOUR,
      );
    const setCoverage = (rule, status, detail, recoveryWindow) =>
      coverage.push({
        personId: person.id,
        personName: person.name,
        rule,
        status,
        detail,
        ...(recoveryWindow ? { recoveryWindow } : {}),
        source: RULES[rule]?.reference ?? "Spreadsheet integrity",
      });
    const checked = (rule, detail) =>
      setCoverage(
        rule,
        issues.some((p) => p.personId === person.id && p.rule === rule && p.severity === "error")
          ? "issues_found"
          : "checked",
        detail,
      );
    const unknown = (rule, detail) => setCoverage(rule, "not_assessed", detail);
    const profile = {
        ...(Number.isFinite(person.fte) ? { ltft: person.fte < 1 } : {}),
        ...(Number.isFinite(person.contractedHours)
          ? { contractedHours: person.contractedHours }
          : {}),
        ...options.profiles?.[person.id],
      },
      hasNroc = relevant.some((s) => s.kind === "nroc"),
      longLimit = agreementValid(options.fiveLongAgreement, endDate, startDate) ? 5 : 4,
      dayLimit = agreementValid(options.eightDaysAgreement, endDate, startDate) ? 8 : 7;
    if (!central.length) {
      unknown("boundaries", "No work duties overlap the analysis period.");
      // Keep the same roster in the table and the export. No recorded shifts
      // cannot establish a zero-hour average or a safe maximum.
      stats.push({
        personId: person.id,
        name: person.name,
        grade: person.grade,
        shifts: 0,
        totalHours: null,
        observedAverage: null,
        adjustedAverage: null,
        peak168: null,
        workedWeekends: null,
      });
      continue;
    }
    const duplicates = new Map();
    for (const s of relevant) {
      const k = s.startMs + "|" + s.endMs;
      if (!duplicates.has(k)) duplicates.set(k, []);
      duplicates.get(k).push(s);
    }
    for (const rows of duplicates.values())
      if (rows.length > 1)
        addIssue(
          "duplicate",
          "error",
          "The same doctor is recorded more than once for the same duty times.",
          rows,
        );
    const distinct = [...duplicates.values()]
        .map((rows) => rows[0])
        .sort((a, b) => a.startMs - b.startMs),
      residents = distinct.filter((s) => s.kind !== "nroc");
    let furthest = null;
    for (const s of distinct) {
      if (furthest && s.startMs < furthest.endMs)
        addIssue(
          "overlap",
          "error",
          "Duties overlap from " +
            formatTime(s.startMs) +
            " to " +
            formatTime(Math.min(s.endMs, furthest.endMs)) +
            ".",
          [furthest, s],
          { actualHours: round(hour(s.startMs, Math.min(s.endMs, furthest.endMs))) },
        );
      if (!furthest || s.endMs > furthest.endMs) furthest = s;
    }
    checked(
      "duplicate",
      "Exact duplicate times are checked separately and are not double-counted as working hours.",
    );
    checked("overlap", "All supplied duty periods are checked, including NROC availability.");
    for (const s of central) {
      const leave = (imported.unavailable ?? []).filter(
        (p) =>
          p.personId === person.id &&
          s.days.includes(p.date) &&
          !(s.studyAttendance && p.kind === "study_leave"),
      );
      const request =
        (s.onCall || s.kind === "nroc" || s.isNight) &&
        imported.notOnCall?.find((p) => p.personId === person.id && s.days.includes(p.date));
      if (request)
        addIssue(
          "not_on_call",
          "warning",
          "An on-call duty overlaps a request not to be on call on " +
            request.date +
            ". Confirm the request with the trainee.",
          [s],
          { refs: [...s.refs, ...request.refs] },
        );
      const restricted = draftRestriction(person, s);
      if (
        (leave.length || restricted) &&
        !issues.some((p) => p.rule === "leave_conflict" && p.shiftIds?.includes(s.id))
      )
        addIssue(
          "leave_conflict",
          "error",
          restricted
            ? "Duty conflicts with the draft plan. " + restricted.replaceAll("_", " ") + "."
            : "Work overlaps a recorded leave or unavailability day.",
          [s],
        );
    }
    checked(
      "leave_conflict",
      person.draftRestrictions
        ? "Includes approved and pending requests, availability dates and eligibility in the draft workbook."
        : "Checks supplied leave/unavailability only. No live leave database is accessed.",
    );
    if (imported.notOnCall?.some((p) => p.personId === person.id))
      setCoverage(
        "not_on_call",
        issues.some((p) => p.personId === person.id && p.rule === "not_on_call")
          ? "issues_found"
          : "checked",
        "Checked requests against night shifts and identified on-call duties, including duties starting the previous evening.",
      );
    const declaredFixedDays = profile.fixedDaysOff ?? person.fixedDaysOff,
      fixedDays = declaredFixedDays ?? [];
    for (const s of central)
      if (s.days.some((date) => fixedDays.includes(dayNumber(date))))
        addIssue("fixed_days", "error", "Work touches a recorded fixed non-working weekday.", [s]);
    if (Array.isArray(declaredFixedDays))
      checked(
        "fixed_days",
        fixedDays.length
          ? "The recorded weekdays are checked on every date touched by an overnight duty."
          : "No fixed non-working weekdays were declared.",
      );
    else
      unknown(
        "fixed_days",
        "No fixed non-working weekdays were supplied; individual work-pattern restrictions need confirmation.",
      );
    for (const s of residents)
      if (s.hours > 13 + 1e-7)
        addIssue(
          "shift_length",
          "error",
          "Resident duty lasts " + round(s.hours) + " hours; the maximum is 13.",
          [s],
          { actualHours: round(s.hours), limitHours: 13 },
        );
    checked(
      "shift_length",
      "Elapsed duty time includes handover and paid breaks; London clock changes are included.",
    );
    for (let i = 1; i < distinct.length; i++) {
      const before = distinct[i - 1],
        after = distinct[i],
        gap = hour(before.endMs, after.startMs);
      if (before.kind !== "nroc" && after.kind !== "nroc" && gap >= 0 && gap < 11 - 1e-7)
        addIssue(
          "daily_rest",
          "error",
          "Only " +
            round(gap) +
            " hours of rest separate these resident duties; at least 11 are required.",
          [before, after],
          {
            actualHours: round(gap),
            requiredHours: 11,
            earliestStartMs: before.endMs + 11 * HOUR,
            targetShiftId: after.originalIds[0],
            targetStartMs: after.startMs,
          },
        );
    }
    checked("daily_rest", "NROC duty periods use their separate rest rules.");
    const peak = peakRollingHours(distinct, startMs, endMs, (period) => {
      const ids = new Set(period.shiftIds);
      addIssue(
        "rolling_hours",
        "error",
        round(period.hours) + " known working hours fall in a 168-hour window, exceeding 72.",
        distinct.filter((s) => ids.has(s.id)),
        {
          actualHours: period.hours,
          limitHours: 72,
          windowStartMs: period.startMs,
          windowEndMs: period.endMs,
        },
      );
    });
    if (hasNroc)
      unknown(
        "rolling_hours",
        "Known resident hours and fully contained NROC expected hours are screened. The exact rolling maximum needs timed on-call work intervals.",
      );
    else
      checked(
        "rolling_hours",
        "Each separate period above 72 hours is shown once, using its busiest 168 hours.",
      );
    function recovery(rule, anchor, requiredHours, rows) {
      const index = distinct.findIndex((s) => s.id === anchor.id),
        next = distinct[index + 1],
        gap = next ? Math.max(0, hour(anchor.endMs, next.startMs)) : null;
      if (next && gap < requiredHours - 1e-7)
        addIssue(
          rule,
          "error",
          "Only " +
            round(gap) +
            " hours of rest follow this run; " +
            requiredHours +
            " are required.",
          [...rows, next],
          {
            actualHours: round(gap),
            requiredHours,
            earliestStartMs: anchor.endMs + requiredHours * HOUR,
            targetShiftId: next.originalIds[0],
            targetStartMs: next.startMs,
          },
        );
      else if (
        !next &&
        !options.repeats &&
        (!inputComplete ||
          localMs(addDays(imported.lastDate, 1), "00:00") < anchor.endMs + requiredHours * HOUR) &&
        anchor.endMs > startMs &&
        anchor.startMs < endMs
      )
        setCoverage(
          rule,
          "not_assessed",
          "Check for any other duties during the " +
            requiredHours +
            " hours after the last recorded duty in this run.",
          formatTime(anchor.endMs) + " to " + formatTime(anchor.endMs + requiredHours * HOUR),
        );
    }
    let nights = [];
    const flushNights = () => {
      if (!nights.length) return;
      if (nights.length > 4)
        addIssue(
          "night_run",
          "error",
          nights.length + " consecutive night shifts are recorded; the maximum is four.",
          nights,
          { runLength: nights.length, limit: 4 },
        );
      recovery("night_rest", nights.at(-1), 46, nights);
      nights = [];
    };
    for (const s of distinct) {
      if (s.isNight) {
        if (nights.length && daysBetween(nights.at(-1).date, s.date) !== 1) flushNights();
        nights.push(s);
      } else flushNights();
    }
    flushNights();
    checked("night_run", "A night shift has at least three hours of work between 23:00 and 06:00.");
    if (!coverage.some((p) => p.personId === person.id && p.rule === "night_rest"))
      checked(
        "night_rest",
        "46 hours are required after a single resident night or any run, not only after three/four nights.",
      );
    let longs = [];
    const flushLongs = () => {
      if (!longs.length) return;
      if (longs.length > longLimit)
        addIssue(
          "long_run",
          "error",
          longs.length +
            " consecutive shifts longer than 10 hours exceed the " +
            longLimit +
            "-shift limit.",
          longs,
          { runLength: longs.length, limit: longLimit },
        );
      if (longs.length >= longLimit)
        recovery("long_rest", longs[longLimit - 1], 48, longs.slice(0, longLimit));
      longs = [];
    };
    for (const s of distinct) {
      if (s.isLong && !s.isNight) {
        if (longs.length && daysBetween(longs.at(-1).date, s.date) !== 1) flushLongs();
        longs.push(s);
      } else flushLongs();
    }
    flushLongs();
    checked(
      "long_run",
      "Exactly 10 hours is not a long shift. A five-shift extension needs the declared, current local agreement.",
    );
    if (!coverage.some((p) => p.personId === person.id && p.rule === "long_rest"))
      checked("long_rest", "Recovery is checked after the applicable maximum long-shift run.");
    let evenings = [];
    const flushEvenings = () => {
      if (!evenings.length) return;
      if (evenings.length > 4)
        addIssue(
          "late_long_run",
          "error",
          "More than four consecutive long late/evening shifts are recorded. The five-long-shift agreement does not extend this separate limit.",
          evenings,
          { runLength: evenings.length, limit: 4 },
        );
      if (evenings.length >= 4) recovery("late_long_rest", evenings[3], 48, evenings.slice(0, 4));
      evenings = [];
    };
    for (const s of distinct) {
      const late =
        s.isLong && !s.isNight && (localDate(s.endMs) > s.date || localTime(s.endMs) > "23:00");
      if (late) {
        if (evenings.length && daysBetween(evenings.at(-1).date, s.date) !== 1) flushEvenings();
        evenings.push(s);
      } else flushEvenings();
    }
    flushEvenings();
    checked(
      "late_long_run",
      "This separate four-shift limit is not extended by a five-long-day agreement. Night shifts use their own rule.",
    );
    if (!coverage.some((p) => p.personId === person.id && p.rule === "late_long_rest"))
      checked("late_long_rest", "48-hour recovery after four long late/evening shifts is checked.");
    const byDay = new Map();
    for (const s of distinct)
      for (const date of s.days) {
        if (!byDay.has(date)) byDay.set(date, []);
        byDay.get(date).push(s);
      }
    const workedDays = [...byDay.keys()].sort();
    let run = [];
    const flushDays = () => {
      if (!run.length) return;
      const rows = unique(run.flatMap((date) => byDay.get(date).map((s) => s.id))).map((id) =>
        distinct.find((s) => s.id === id),
      );
      const nrocWeekend = rows.filter(
        (s) => s.kind === "nroc" && s.days.some((d) => [6, 7].includes(dayNumber(d))),
      );
      const lowIntensityKnown = false,
        possibleLowIntensity = nrocWeekend.length > 0;
      const limit = dayLimit;
      if (possibleLowIntensity) {
        unknown(
          "working_days",
          "Weekend NROC may qualify for the 12-day low-intensity exception. Per-calendar-day work and episode evidence must be reviewed; whole-period totals cannot prove eligibility.",
        );
        if (run.length > 12)
          addIssue(
            "working_days",
            "error",
            run.length + " consecutive worked days exceed even the 12-day low-intensity maximum.",
            rows,
            { runLength: run.length, limit: 12 },
          );
      } else if (Math.max(run.length, rows.length) > limit)
        addIssue(
          "working_days",
          "error",
          run.length +
            " consecutive worked calendar days / " +
            rows.length +
            " duties exceed the applicable " +
            limit +
            " limit.",
          rows,
          { runLength: run.length, dutyCount: rows.length, limit },
        );
      if (
        !lowIntensityKnown &&
        !possibleLowIntensity &&
        (run.length >= limit || rows.length >= limit)
      ) {
        const dayAnchor =
            run.length >= limit
              ? [...byDay.get(run[limit - 1])].sort((a, b) => b.endMs - a.endMs)[0]
              : null,
          shiftAnchor =
            rows.length >= limit
              ? [...rows].sort((a, b) => a.startMs - b.startMs)[limit - 1]
              : null,
          anchor = [dayAnchor, shiftAnchor].filter(Boolean).sort((a, b) => a.endMs - b.endMs)[0];
        recovery(
          "run_rest",
          anchor,
          48,
          rows.filter((s) => s.startMs <= anchor.startMs),
        );
      }
      run = [];
    };
    for (const date of workedDays) {
      if (run.length && daysBetween(run.at(-1), date) !== 1) flushDays();
      run.push(date);
    }
    flushDays();
    if (!coverage.some((p) => p.personId === person.id && p.rule === "working_days"))
      checked(
        "working_days",
        "Work crossing midnight counts on both calendar days. Leave/off days are not invented as work.",
      );
    if (!coverage.some((p) => p.personId === person.id && p.rule === "run_rest"))
      checked("run_rest", "48-hour recovery after the applicable maximum run is checked.");
    const nroc = distinct.filter((s) => s.kind === "nroc");
    for (const s of nroc) {
      const extension =
        Number.isFinite(s.handoverMinutes) && s.handoverMinutes >= 15 && s.handoverMinutes <= 60
          ? s.handoverMinutes / 60
          : 0;
      if (s.hours > 24 + extension + 1e-7)
        addIssue(
          "nroc_length",
          "error",
          "NROC availability lasts " +
            round(s.hours) +
            " hours; 24 hours plus a declared 15–60 minute handover extension is the maximum.",
          [s],
          { actualHours: round(s.hours), limitHours: 24 + extension },
        );
      if (s.expectedWorkHours == null || s.unpredictableHours == null)
        unknown(
          "nroc_work",
          "Enter expected working time and the unpredictable-work component; availability time is not assumed to be working time.",
        );
      else if (s.unpredictableHours < 0.25 || s.unpredictableHours > s.expectedWorkHours)
        addIssue(
          "nroc_work",
          "error",
          "The unpredictable-work estimate must be at least 15 minutes and no larger than the total expected work.",
          [s],
        );
      if (s.totalRestHours == null || s.continuousNightRestHours == null)
        unknown(
          "nroc_rest",
          "Expected total rest and continuous rest between 22:00–07:00 are not both supplied.",
        );
      else if (s.totalRestHours < 8 || s.continuousNightRestHours < 5)
        addIssue(
          "nroc_rest",
          "warning",
          "Expected NROC rest is below 8 total / 5 continuous overnight hours; plan recovery and review next-day work.",
          [s],
        );
      const next = distinct.find((p) => p.startMs >= s.endMs && p.id !== s.id),
        disrupted =
          (s.totalRestHours != null && s.totalRestHours < 8) ||
          (s.continuousNightRestHours != null && s.continuousNightRestHours < 5),
        limit = disrupted ? 5 : 10;
      if (
        next &&
        localDate(next.startMs) <= addDays(localDate(s.endMs - 1), 1) &&
        next.kind !== "nroc" &&
        next.hours > limit + 1e-7
      )
        addIssue(
          "nroc_following",
          "error",
          "Work following this NROC period lasts " +
            round(next.hours) +
            " hours; the applicable next-day limit is " +
            limit +
            ".",
          [s, next],
          { actualHours: round(next.hours), limitHours: limit, targetShiftId: next.originalIds[0] },
        );
      if (s.totalRestHours == null || s.continuousNightRestHours == null)
        unknown(
          "nroc_following",
          "The 10-hour default is screened; missing rest expectations prevent confirming whether the stricter 5-hour limit applies.",
        );
    }
    let consecutiveNroc = [];
    for (const s of nroc) {
      if (consecutiveNroc.length && daysBetween(consecutiveNroc.at(-1).date, s.date) !== 1)
        consecutiveNroc = [];
      consecutiveNroc.push(s);
      if (consecutiveNroc.length === 8)
        addIssue(
          "nroc_run",
          "error",
          "Eight consecutive NROC periods exceed the seven-day maximum even with a local agreement.",
          consecutiveNroc,
          { limit: 7, runLength: 8 },
        );
    }
    for (let i = 1; i < nroc.length; i++) {
      const a = nroc[i - 1],
        b = nroc[i];
      if (
        daysBetween(a.date, b.date) === 1 &&
        !(dayNumber(a.date) === 6 && dayNumber(b.date) === 7) &&
        !agreementValid(options.nrocAgreement, endDate, startDate)
      )
        addIssue(
          "nroc_run",
          "error",
          "Consecutive NROC periods outside a Saturday/Sunday pair need a documented local agreement.",
          [a, b],
        );
    }
    for (const s of nroc) {
      const window = nroc.filter(
        (p) => p.startMs >= s.startMs && p.startMs < s.startMs + 168 * HOUR,
      );
      if (window.length > 3 && !agreementValid(options.nrocAgreement, endDate, startDate)) {
        addIssue(
          "nroc_frequency",
          "error",
          window.length + " NROC periods start within seven days; the default maximum is three.",
          window,
          { limit: 3, runLength: window.length },
        );
        break;
      }
    }
    for (const rule of [
      "nroc_length",
      "nroc_run",
      "nroc_frequency",
      "nroc_following",
      "nroc_rest",
      "nroc_work",
    ])
      if (!coverage.some((p) => p.personId === person.id && p.rule === rule)) {
        if (nroc.length)
          checked(
            rule,
            "Screened against supplied NROC data; actual disturbances and compensatory rest still need review.",
          );
        else setCoverage(rule, "not_applicable", "No NROC duty periods were supplied.");
      }
    let missingBreaks = false;
    for (const s of central.filter((p) => p.kind !== "nroc")) {
      const payableNight =
          s.hours >= 12 && localTime(s.startMs) >= "20:00" && localTime(s.startMs) <= "23:59",
        required = (s.hours > 5 ? 30 : 0) + (s.hours > 9 ? 30 : 0) + (payableNight ? 30 : 0);
      if (s.breakMinutes == null && required) missingBreaks = true;
      else if (s.breakMinutes != null && s.breakMinutes < required)
        addIssue(
          "breaks",
          "error",
          s.breakMinutes +
            " paid break minutes are recorded; this duty needs at least " +
            required +
            ".",
          [s],
          { actualMinutes: s.breakMinutes, requiredMinutes: required },
        );
      if (s.isNight && s.hours >= 12 && !payableNight)
        unknown(
          "breaks",
          "A long night starting before 20:00 needs a rostering-guidance review of break entitlement.",
        );
    }
    if (missingBreaks)
      unknown(
        "breaks",
        "Break totals are not supplied for every qualifying duty. Actual receipt, timing and spacing cannot be confirmed from totals.",
      );
    else if (!coverage.some((p) => p.personId === person.id && p.rule === "breaks"))
      checked(
        "breaks",
        "Supplied break totals are checked; break timing and actual receipt require separate review.",
      );
    const uniqueCentral = distinct.filter((s) =>
      options.repeats
        ? !s.virtual && s.date >= startDate && s.date <= endDate
        : !s.virtual && s.endMs > startMs && s.startMs < endMs,
    );
    const totalHours =
        unionIntervals(
          uniqueCentral
            .filter((s) => s.kind !== "nroc")
            .map((s) =>
              options.repeats
                ? [s.startMs, s.endMs]
                : [Math.max(s.startMs, startMs), Math.min(s.endMs, endMs)],
            ),
        ).reduce((n, [a, b]) => n + hour(a, b), 0) +
        uniqueCentral
          .filter((s) => s.kind === "nroc" && s.expectedWorkHours != null)
          .reduce((n, s) => n + s.expectedWorkHours, 0),
      observedAverage = totalHours / (cycleDays / 7);
    const fullReference =
        options.fullCycle === true &&
        inputComplete &&
        options.referenceConfirmed === true &&
        options.averagingMode === "generic" &&
        cycleDays <= 182 &&
        Number.isFinite(options.leaveAdjustmentDays) &&
        options.leaveAdjustmentDays >= 0,
      denominator = cycleDays / 7 - (options.leaveAdjustmentDays ?? 0) / 5;
    let average = null;
    if (
      fullReference &&
      denominator > 0 &&
      !central.some(
        (s) =>
          s.kind === "nroc" &&
          (s.expectedWorkHours == null || s.startMs < startMs || s.endMs > endMs),
      )
    ) {
      average = totalHours / denominator;
      const cap = profile.ltft === true ? 40 : 48;
      if (average > cap + 1e-7)
        addIssue(
          "average",
          "error",
          "Adjusted generic work-schedule average is " +
            round(average) +
            " hours/week, above " +
            cap +
            ".",
          central,
          { actualHours: round(average), limitHours: cap, referenceWeeks: round(denominator) },
        );
      if (profile.ltft !== true && average < 40 - 1e-7)
        addIssue(
          "average",
          "warning",
          "The declared full-time generic schedule averages below 40 hours. Check the reference period, leave adjustment and LTFT status.",
          central,
        );
      if (Number.isFinite(profile.contractedHours) && average > profile.contractedHours + 1e-7)
        addIssue(
          "average",
          "warning",
          "The average exceeds the entered personal contracted-hours target of " +
            profile.contractedHours +
            ".",
          central,
        );
      checked(
        "average",
        "Generic averaging uses the complete declared reference period, no longer than 26 weeks, with leave days divided by five. Opt-outs do not automatically change generic work-schedule limits.",
      );
    } else
      unknown(
        "average",
        "The displayed observed average is descriptive. A contractual average needs a complete generic reference period, confirmation of all work and the prospective leave adjustment.",
      );
    const weekends = unique(
      relevant
        .filter((s) => s.startMs < endMs && s.endMs > startMs)
        .flatMap((s) => weekendKeys(Math.max(s.startMs, startMs), Math.min(s.endMs, endMs))),
    );
    if (options.fullCycle && inputComplete && cycleDays % 7 === 0) {
      const fraction = weekends.length / (cycleDays / 7);
      if (fraction > 0.5 + 1e-7)
        addIssue(
          "weekend",
          "error",
          weekends.length +
            " worked weekends in " +
            cycleDays / 7 +
            " cycle weeks exceeds the absolute one-in-two limit.",
          central.filter((s) => weekendKeys(s.startMs, s.endMs).length),
          { workedWeekends: weekends.length, cycleWeeks: cycleDays / 7 },
        );
      else if (
        fraction > 1 / 3 + 1e-7 &&
        !agreementValid(options.weekendAgreement, endDate, startDate)
      )
        addIssue(
          "weekend",
          "warning",
          "This cycle exceeds one weekend in three. Confirm the required clinical-director, guardian, affected-doctor and resident-doctor-forum approval.",
          central.filter((s) => weekendKeys(s.startMs, s.endMs).length),
          { workedWeekends: weekends.length, cycleWeeks: cycleDays / 7 },
        );
      checked(
        "weekend",
        "Frequency is measured over the declared whole cycle; Friday nights can count as weekend work. Pay weekend definitions are different.",
      );
    } else
      unknown(
        "weekend",
        "Weekend frequency is a whole-cycle measure; a partial upload cannot establish it.",
      );
    const priorDays = imported.firstDate ? daysBetween(imported.firstDate, startDate) : 0,
      afterDays = imported.lastDate ? daysBetween(endDate, imported.lastDate) : 0;
    if (options.repeats)
      setCoverage(
        "boundaries",
        "checked",
        "The complete declared cycle is repeated before and after the displayed cycle to screen its joins.",
      );
    else if (!inputComplete || priorDays < 14 || afterDays < 7)
      unknown(
        "boundaries",
        "Include all duties, at least 14 days before and 7 after the checked period, or confirm a repeating complete cycle. Boundary compliance cannot otherwise be established.",
      );
    else
      checked("boundaries", "The supplied file includes the declared complete adjacent context.");
    setCoverage(
      "external",
      "manual_review",
      "Competence, minimum service cover, grade eligibility, local agreements, other-employer completeness, individual restrictions, actual breaks and actual work/rest need responsible local review.",
    );
    stats.push({
      personId: person.id,
      name: person.name,
      grade: person.grade,
      shifts: uniqueCentral.length,
      totalHours: round(totalHours),
      observedAverage: round(observedAverage),
      adjustedAverage: average == null ? null : round(average),
      peak168: round(peak.hours),
      workedWeekends: weekends.length,
    });
  }
  // Multiple rest rules can constrain the same next duty. Retain each finding
  // but show one safe lower bound in advice, on screen and in exported reports.
  // Include the actual occurrence time so repeated cycles remain distinct.
  const restLimits = new Map();
  for (const issue of issues) {
    if (!issue.earliestStartMs || !issue.targetShiftId) continue;
    const key = JSON.stringify([issue.personId, issue.targetShiftId, issue.targetStartMs]);
    const group = restLimits.get(key) ?? [];
    group.push(issue);
    restLimits.set(key, group);
  }
  for (const group of restLimits.values()) {
    if (group.length < 2) continue;
    const latest = Math.max(...group.map((row) => row.earliestStartMs));
    for (const issue of group) issue.earliestStartMs = latest;
  }
  const errorCount = issues.filter((p) => p.severity === "error").length,
    warningCount = issues.filter((p) => p.severity === "warning").length,
    notAssessed = coverage.filter((p) => p.status === "not_assessed").length;
  return {
    ruleset: RULESET,
    settings,
    window: { start: startDate, end: endDate },
    overall: !imported.shifts.length
      ? "insufficient_data"
      : errorCount
        ? "issues_found"
        : warningCount || notAssessed || imported.unknownCells?.length
          ? "review_needed"
          : "no_issues_in_checked_rules",
    summary: {
      doctors: people.length,
      duties: imported.shifts.length,
      errors: errorCount,
      warnings: warningCount,
      notAssessed,
      unknownCells: imported.unknownCells?.length ?? 0,
      truncated: reportTruncated,
    },
    issues,
    coverage,
    stats,
    people,
    unknownCells: imported.unknownCells ?? [],
    shifts: shifts.filter((s) => !s.virtual),
    basis: "Screening uses the supplied duty times and declared working arrangements.",
  };
}
