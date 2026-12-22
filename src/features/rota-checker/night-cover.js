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

// The personal hours report can cover a smaller date range than the night
// roster. Check duty clashes across the entire upload even in that case.
// Duplicate rows with identical times count once, as in the hours check.
function markClashes(shifts, conflicted) {
  const byPerson = new Map();
  for (const s of shifts) {
    if (!byPerson.has(s.personId)) byPerson.set(s.personId, new Map());
    const spans = byPerson.get(s.personId);
    const key = s.startMs + "/" + s.endMs;
    if (!spans.has(key)) spans.set(key, { start: s.startMs, end: s.endMs, ids: [] });
    spans.get(key).ids.push(s.id);
  }
  for (const spans of byPerson.values()) {
    let active;
    for (const span of [...spans.values()].sort((a, b) => a.start - b.start)) {
      if (active && active.end > span.start) {
        active.clash = true;
        span.clash = true;
      }
      if (!active || span.end > active.end) active = span;
    }
    for (const span of spans.values())
      if (span.clash) for (const id of span.ids) conflicted.add(id);
  }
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
  markClashes(imported.shifts, conflicted);
  const requests = new Map();
  for (const entry of imported.notOnCall ?? []) {
    if (!requests.has(entry.personId)) requests.set(entry.personId, new Map());
    requests.get(entry.personId).set(entry.date, entry);
  }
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
    const night = nightHours(s.startMs, s.endMs);
    if (!night && s.covers !== true) continue;
    const person = people.get(s.personId);
    if (!person) continue;
    const group = s.shoCover ? "sho" : (doctorCohort(person, options) ?? s.sheetCohort);
    const byDate = requests.get(person.id);
    const request =
      byDate && (s.onCall || night >= 3)
        ? datesTouched(s.startMs, s.endMs)
            .map((day) => byDate.get(day))
            .find(Boolean)
        : null;
    const conflict =
      !!request ||
      conflicted.has(s.id) ||
      ambiguous.has(person.id) ||
      blocked(s, person, options, unavailable);
    candidates.push({ ...s, group, conflict, request });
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
      const pending = duties.filter((d) => d.request && missing.includes(roles[d.group]));
      if (pending.length) {
        detail.push("Confirm the not-on-call request with the trainee before relying on this duty");
        refs.push(...pending.flatMap((d) => d.request.refs ?? []));
      }
      if (duties.some((d) => d.conflict && !d.request))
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
        // Keep every source for the evidence list. A staffed role on the same
        // night is context, so highlight the date and only the affected slot.
        highlightRefs: [
          ...(imported.calendarRefs ?? []).filter((p) => p.date === date).map((p) => p.ref),
          ...duties
            .filter((s) => !s.group || missing.includes(roles[s.group]))
            .flatMap((s) => [...(s.refs ?? []), ...(s.request?.refs ?? [])]),
        ],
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
