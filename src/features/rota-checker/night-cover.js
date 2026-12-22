import { draftRestriction } from "../rota-generator/model.js";
import {
  addDays,
  datesTouched,
  dayNumber,
  daysBetween,
  localMs,
  localTime,
  nightHours,
  unionIntervals,
} from "./time.js";
import { doctorCohort } from "./solver.js";
import { RULES } from "./rules.js";

const roles = { sho: "SHO", registrar: "SpR" };
const rule = "night_cover";
const source = RULES[rule].reference;

function gaps(rows, start, end) {
  const intervals = unionIntervals(
    rows.map((s) => [Math.max(start, s.startMs), Math.min(end, s.endMs)]),
  );
  const missing = [];
  let cursor = start;
  for (const [a, b] of intervals) {
    if (a > cursor) missing.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < end) missing.push([cursor, end]);
  return missing.map(([a, b]) => localTime(a) + "–" + localTime(b));
}

function blocked(s, person, options, unavailable) {
  const fixed = options.profiles?.[person.id]?.fixedDaysOff ?? person.fixedDaysOff ?? [];
  return (
    draftRestriction(person, s) ||
    datesTouched(s.startMs, s.endMs).some(
      (d) => fixed.includes(dayNumber(d)) || unavailable.get(person.id)?.has(d),
    )
  );
}

// This check is independent of the optional, wider out-of-hours audit, the
// holiday declaration and the completeness gate for personal working hours.
export function reviewNights(imported, report, options = {}) {
  const first = imported.draftPeriod?.start ?? imported.firstDate ?? report.window?.start;
  const last = imported.draftPeriod?.end ?? imported.lastDate ?? report.window?.end;
  const start = [first, report.window?.start].filter(Boolean).sort()[0];
  const end = [last, report.window?.end].filter(Boolean).sort().at(-1);
  const rows = [];
  if (!start || !end || daysBetween(start, end) > 366) {
    const detail =
      "Night cover could not be checked. Verify the dates and use a rota of up to one year.";
    return {
      ...report,
      overall: "insufficient_data",
      nightCover: { rows, detail },
      summary: { ...report.summary, notAssessed: report.summary.notAssessed + 1 },
      coverage: [
        { rule, source, personId: null, personName: "Department", status: "not_assessed", detail },
        ...report.coverage,
      ],
    };
  }
  const people = new Map(imported.people.map((p) => [p.id, p]));
  const unavailable = new Map();
  for (const u of imported.unavailable ?? []) {
    if (!unavailable.has(u.personId)) unavailable.set(u.personId, new Set());
    unavailable.get(u.personId).add(u.date);
  }
  const conflicted = new Set(
    report.issues
      .filter((i) => ["overlap", "leave_conflict", "fixed_days", "not_on_call"].includes(i.rule))
      .flatMap((i) => i.shiftIds ?? []),
  );
  const ambiguous = new Set(
    report.issues
      .filter((i) => /^cohort-conflict:|^identity-conflict:/.test(i.id))
      .map((i) => i.personId),
  );
  const candidates = [];
  for (const s of imported.shifts) {
    if (
      s.kind !== "resident" ||
      s.covers === false ||
      s.studyAttendance ||
      /shadow|education/i.test(s.code)
    )
      continue;
    // Exclude the edges of daytime duties at handover. A night can be
    // covered by successive resident shifts, but even a minute's gap matters.
    if (!nightHours(s.startMs, s.endMs) && s.covers !== true) continue;
    const person = people.get(s.personId);
    if (!person) continue;
    const group = s.shoCover ? "sho" : (doctorCohort(person, options) ?? s.sheetCohort);
    const conflict =
      conflicted.has(s.id) || ambiguous.has(person.id) || blocked(s, person, options, unavailable);
    candidates.push({ ...s, group, conflict });
  }
  const issues = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const a = localMs(date, "20:00"),
      b = localMs(addDays(date, 1), "08:30");
    const duties = candidates.filter((s) => s.startMs < b && s.endMs > a);
    const notes = (imported.nightNotes ?? []).filter((p) => p.date === date);
    const detail = [],
      missing = [],
      refs = [];
    const cross = duties.filter((s) => s.shoCover);
    // A named margin entry can corroborate a red slot. It never supplies
    // a second person or hours. Stray reminders must not fill a vacant role.
    const corroborating = notes.filter((n) =>
      cross.some((s) => {
        const name = s.personName
          .split(" · ")
          .at(-1)
          .trim()
          .toLowerCase()
          .replace(/\s*\([0-9.]+\)$/, "");
        return (
          name === n.name.toLowerCase() || (name.length === 1 && name === n.name[0].toLowerCase())
        );
      }),
    );
    const samePerson = new Set(
      duties
        .filter((s) =>
          duties.some(
            (t) =>
              t.group !== s.group &&
              t.personId === s.personId &&
              t.startMs < s.endMs &&
              t.endMs > s.startMs,
          ),
        )
        .map((s) => s.personId),
    );
    const row = { date, refs, missing, cross: cross.length > 0 };
    for (const [group, label] of Object.entries(roles)) {
      const assigned = duties.filter((s) => s.group === group);
      const usable = assigned.filter((s) => !s.conflict && !samePerson.has(s.personId));
      const absent = gaps(usable, a, b);
      const names = [
        ...new Set(usable.map((s) => s.personName + (s.shoCover ? " (covering SHO)" : ""))),
      ];
      row[group] = names.join(", ") || "None identified";
      if (absent.length) {
        missing.push(label);
        detail.push(label + " cover needed " + absent.join(", "));
      }
      refs.push(...assigned.flatMap((s) => s.refs ?? []));
    }
    refs.push(...corroborating.map((n) => n.ref));
    if (missing.length) {
      if (samePerson.size) detail.push("One doctor cannot fill both roles");
      if (duties.some((d) => !d.group))
        detail.push("Confirm the rota group of the unassigned night duty");
      if (duties.some((d) => d.conflict))
        detail.push("Check conflicting duties, requests or leave");
      if (missing.includes("SHO") && notes.length && !cross.length)
        detail.push("Check the named note against a timed duty");
      refs.push(
        ...duties.filter((d) => !d.group).flatMap((d) => d.refs ?? []),
        ...notes.filter((n) => !corroborating.includes(n)).map((n) => n.ref),
        ...(imported.calendarRefs ?? []).filter((p) => p.date === date).map((p) => p.ref),
      );
    }
    row.detail = detail.length
      ? detail.join(". ") + "."
      : row.cross
        ? "Both roles shown. A red duty covers the SHO slot."
        : "Both roles shown.";
    row.refs = [...new Map(refs.map((r) => [r.sheet + "!" + r.address, r])).values()];
    rows.push(row);
    if (missing.length)
      issues.push({
        id: "night:" + date,
        personId: null,
        rule,
        source,
        severity: "error",
        shiftIds: [],
        date,
        refs: row.refs,
        group: missing.join(" and "),
        message: row.detail,
      });
  }
  const cross = rows.filter((r) => r.cross).length;
  const detail =
    rows.length -
    issues.length +
    " of " +
    rows.length +
    " nights show both roles from 20:00 to 08:30. " +
    issues.length +
    " need checking. Red SHO cover appears on " +
    cross +
    " nights.";
  return {
    ...report,
    overall:
      issues.length && report.overall !== "insufficient_data" ? "issues_found" : report.overall,
    nightCover: { rows, detail, cross, missing: issues.length },
    issues: [...issues, ...report.issues],
    summary: { ...report.summary, errors: report.summary.errors + issues.length },
    coverage: [
      {
        personId: null,
        personName: "Department",
        rule,
        source,
        status: issues.length ? "issues_found" : "checked",
        detail,
      },
      ...report.coverage,
    ],
  };
}
