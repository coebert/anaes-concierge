import { RULES } from "./rules.js";
import { formatTime, localTime, localDate } from "./time.js";

const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});
export const displayDate = (day) => (day ? dayFormatter.format(new Date(day + "T12:00:00Z")) : "");
const period = (a, b) =>
  !a ? "" : a === b || !b ? displayDate(a) : displayDate(a) + " to " + displayDate(b);
export const isInput = (issue) => issue.rule === "import";
export function durationLabel(hours) {
  const minutes = Math.round(hours * 60);
  const whole = Math.floor(minutes / 60),
    part = minutes % 60;
  return (
    [whole ? whole + " h" : "", part ? part + " min" : ""].filter(Boolean).join(" ") || "0 min"
  );
}

// Repeated rows describe one check per person, not additional breaches.
export function missingChecks(coverage) {
  const groups = new Map();
  for (const row of coverage) {
    if (row.status !== "not_assessed") continue;
    const key = JSON.stringify([row.rule, row.detail]);
    if (!groups.has(key))
      groups.set(key, {
        key,
        rule: row.rule,
        label: RULES[row.rule]?.label ?? row.rule,
        detail: row.detail,
        names: new Set(),
        windows: new Map(),
      });
    const group = groups.get(key);
    group.names.add(row.personName);
    if (row.recoveryWindow) {
      if (!group.windows.has(row.recoveryWindow)) group.windows.set(row.recoveryWindow, new Set());
      group.windows.get(row.recoveryWindow).add(row.personName);
    }
  }
  return [...groups.values()].map((g) => ({
    ...g,
    names: [...g.names],
    windows: [...g.windows].map(([period, names]) => ({ period, names: [...names] })),
  }));
}

function nextStep(issue) {
  if (isInput(issue))
    return issue.needsReview
      ? "Review the referenced cells before confirming the import."
      : "Check the worksheet mapping and shift times, then rerun the check.";
  if (issue.earliestStartMs)
    return (
      "Move or reassign the following duty. The earliest restart under the assessed rules is " +
      formatTime(issue.earliestStartMs) +
      "."
    );
  const actions = {
    not_on_call: "Check the request with the trainee before confirming the on-call allocation.",
    night_cover:
      "Check both sheets and confirm the duty times. Arrange a separate eligible doctor for each uncovered role, then check again.",
    service_cover:
      "Check the preceding night and any missing duties, then arrange cover from the required group.",
    working_days: "Break up the run of duties and check recovery time before the next shift.",
    rolling_hours:
      "Reduce work in this window by at least " +
      durationLabel(issue.actualHours - issue.limitHours) +
      ". Preserve cover and recheck both doctors’ hours and rest.",
    overlap:
      "Check the start and finish times. If both duties are real, arrange alternative cover.",
    duplicate: "Check whether the same shift was entered twice before changing the rota.",
    breaks: "Confirm paid break times and arrange relief for the shortfall.",
    leave_conflict: "Check the leave dates and reassign any conflicting work.",
    fixed_days: "Verify the agreed working pattern before moving the duty.",
    shift_length: "Check handover times and arrange relief to shorten the shift.",
    night_run: "Split this block of nights and check recovery time.",
    long_run: "Split this block of long shifts and check recovery time.",
    average: "Review the reference period, leave adjustment and contracted hours.",
  };
  return (
    actions[issue.rule] ??
    "Review the highlighted duties with the rota coordinator and recheck any changes."
  );
}
// Share the same dates, source addresses and next steps with the Excel report.
export function presentFindings(report) {
  const duties = new Map();
  for (const shift of report.shifts ?? [])
    for (const id of shift.originalIds ?? [shift.id]) duties.set(id, shift);
  const people = new Map(report.people.map((p) => [p.id, p.name]));
  return report.issues
    .map((issue) => {
      const rows = [
        ...new Set((issue.shiftIds ?? []).map((id) => duties.get(id)).filter(Boolean)),
      ].sort((a, b) => a.startMs - b.startMs);
      const refs = [
        ...new Map((issue.refs ?? []).map((ref) => [ref.sheet + "!" + ref.address, ref])).values(),
      ];
      const date = issue.date ?? rows[0]?.date;
      const when =
        issue.windowStartMs && issue.windowEndMs
          ? formatTime(issue.windowStartMs) + " to " + formatTime(issue.windowEndMs)
          : period(date, rows.at(-1)?.date);
      const dutyLabels = rows.map(
        (s) =>
          displayDate(s.date) +
          " · " +
          s.code.replace(/ \d\d:\d\d–\d\d:\d\d$/, " (colour key)") +
          " " +
          localTime(s.startMs) +
          "–" +
          localTime(s.endMs) +
          (localDate(s.endMs) !== s.date ? " next day" : ""),
      );
      let explanation = issue.message;
      if (issue.rule === "rolling_hours" && Number.isFinite(issue.actualHours))
        explanation =
          "This 168-hour window contains " +
          Number(issue.actualHours.toFixed(2)) +
          " hours of work. This is " +
          durationLabel(issue.actualHours - issue.limitHours) +
          " above the " +
          issue.limitHours +
          "-hour limit.";
      if (issue.rule === "working_days" && issue.runLength > issue.limit)
        explanation =
          issue.runLength +
          " consecutive days with work exceed the " +
          issue.limit +
          "-day limit. Overnight duties count on both dates.";
      if (issue.requiredHours != null && issue.actualHours != null && issue.earliestStartMs) {
        const less = durationLabel(issue.requiredHours - issue.actualHours);
        explanation =
          issue.actualHours +
          " hours of rest. This is " +
          less +
          " short of the " +
          issue.requiredHours +
          " hours required.";
        if (issue.rule === "daily_rest" && rows.length === 2) {
          const wall = (ms) => Date.parse(localDate(ms) + "T" + localTime(ms) + "Z");
          const clockHours = (wall(rows[1].startMs) - wall(rows[0].endMs)) / 3600000;
          if (clockHours - issue.actualHours === 1)
            explanation += " The clocks go forward during this break, reducing rest by one hour.";
        }
      }
      return {
        ...issue,
        refs,
        date,
        when,
        dutyLabels,
        explanation,
        action: nextStep(issue),
        personName:
          issue.rule === "service_cover" || issue.rule === "night_cover"
            ? "Department"
            : (people.get(issue.personId) ?? "Workbook"),
        title: RULES[issue.rule]?.label ?? "Workbook review",
      };
    })
    .sort(
      (a, b) =>
        Number(isInput(a)) - Number(isInput(b)) ||
        Number(a.severity !== "error") - Number(b.severity !== "error") ||
        String(a.date ?? "").localeCompare(b.date ?? ""),
    );
}
export function inputGroups(items, blanks) {
  const groups = new Map();
  const add = (message, refs, type, sheet) => {
    const key = JSON.stringify([sheet, message, type]);
    if (!groups.has(key)) groups.set(key, { key, message, sheet, refs: [], type });
    const group = groups.get(key);
    for (const ref of refs) group.refs.push(ref);
  };
  for (const issue of items.filter(isInput))
    add(
      issue.message,
      issue.refs,
      issue.severity === "error" ? "Check input" : "Review",
      issue.refs[0]?.sheet ?? "Workbook",
    );
  for (const cell of blanks)
    add(
      "Confirm whether blanks mean rest or no scheduled work. They have not been counted as rest.",
      [cell],
      "Blank cells",
      cell.sheet,
    );
  return [...groups.values()];
}
