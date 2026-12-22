import { reviewNights } from "./night-cover.js";
import { auditCoverage } from "../rota-generator/coverage.js";
import {
  addDays,
  daysBetween,
  formatTime,
  localMs,
  localDate,
  localTime,
  plainDate,
} from "./time.js";
import { doctorCohort } from "./solver.js";
import { RULES } from "./rules.js";

// This is a separate local staffing check, outside the per-doctor TCS rules.
// Explicit service flags take precedence over the optional whole-sheet declaration.
export function reviewDepartment(imported, report, options = {}) {
  return reviewNights(imported, reviewExtendedCover(imported, report, options), options);
}

function reviewExtendedCover(imported, report, options) {
  if (!options.checkCover || !report.window) return report;
  const { start, end } = report.window;
  const holidays = new Set(
    (options.bankHolidays ?? "")
      .split(/[,;\s]+/)
      .filter(Boolean)
      .map(plainDate),
  );
  if ([...holidays].some((d) => d < start || d > end))
    throw Error("Choose bank holidays within the checked dates.");
  const people = new Map(imported.people.map((p) => [p.id, { cohort: doctorCohort(p, options) }]));
  // Preserve recorded duties for rest and hours, but do not promise cover
  // from a doctor who is unavailable for the duty.
  const unavailable = new Set(
    report.issues
      .filter(
        (issue) =>
          issue.severity === "error" && ["fixed_days", "leave_conflict"].includes(issue.rule),
      )
      .flatMap((issue) => issue.shiftIds ?? []),
  );
  const clinical = imported.shifts.filter(
    (s) => s.kind === "resident" && !s.studyAttendance && s.covers !== false,
  );
  const missing = [];
  if (!options.completeWindow) missing.push("confirm the upload includes all work");
  if (!options.holidaysConfirmed) missing.push("review and confirm the bank holidays");
  if (
    imported.issues?.some((p) => p.rule === "import") ||
    imported.unknownCells?.length ||
    report.summary.truncated
  )
    missing.push("resolve spreadsheet errors and blanks");
  if (clinical.some((s) => !people.get(s.personId)?.cohort))
    missing.push("assign the rota group of each covering doctor");
  if (clinical.some((s) => s.covers == null) && !options.allClinicalCover)
    missing.push("confirm which resident duties provide cover");
  const gaps = [];
  if (!missing.length) {
    const available = clinical.filter((s) => !unavailable.has(s.id));
    // Keep a red duty in the SHO pool for the wider audit too. Never
    // change the grade or other assignments of the covering doctor.
    const shoSlot = Symbol("SHO slot");
    people.set(shoSlot, { cohort: "sho" });
    const shifts = available.map((s) => ({
      ...s,
      personId: s.shoCover ? shoSlot : s.personId,
      covers: true,
    }));
    if (options.repeats) {
      const offset = -(daysBetween(start, end) + 1);
      for (const s of available)
        if (localDate(s.endMs) > end)
          shifts.push({
            ...s,
            personId: s.shoCover ? shoSlot : s.personId,
            covers: true,
            startMs: localMs(addDays(localDate(s.startMs), offset), localTime(s.startMs)),
            endMs: localMs(addDays(localDate(s.endMs), offset), localTime(s.endMs)),
          });
    }
    gaps.push(...auditCoverage({ startDate: start, endDate: end, holidays, people }, shifts));
  }
  const status = missing.length ? "not_assessed" : gaps.length ? "issues_found" : "checked";
  const exclusion =
    !missing.length && clinical.some((s) => unavailable.has(s.id))
      ? " Duties conflicting with recorded availability were excluded from cover."
      : "";
  const detail =
    (missing.length
      ? "To check departmental cover, " + missing.join(", ") + "."
      : gaps.length
        ? gaps.length +
          (gaps.length === 1 ? " uncovered interval." : " uncovered intervals.") +
          " Include the night before the first date."
        : "Every required interval has at least one recorded SHO and registrar. Check eligibility, handovers and break relief locally.") +
    exclusion;
  const extra = gaps.map((gap, i) => {
    const group = gap.cohort === "sho" ? "SHO" : "registrar";
    return {
      id: "department-" + i,
      personId: null,
      rule: "service_cover",
      severity: "error",
      refs: [],
      shiftIds: [],
      source: RULES.service_cover.reference,
      message:
        "Missing " +
        group +
        " cover from " +
        formatTime(gap.startMs) +
        " to " +
        formatTime(gap.endMs) +
        ".",
      group,
    };
  });
  const summary = {
    ...report.summary,
    errors: report.summary.errors + extra.length,
    notAssessed: report.summary.notAssessed + Number(!!missing.length),
  };
  const overall =
    report.overall === "insufficient_data"
      ? report.overall
      : summary.errors
        ? "issues_found"
        : missing.length
          ? "review_needed"
          : report.overall;
  return {
    ...report,
    overall,
    summary,
    department: { status, detail, holidays: [...holidays], gaps },
    issues: [...extra, ...report.issues],
    coverage: [
      {
        personId: null,
        personName: "Department",
        rule: "service_cover",
        status,
        detail,
        source: RULES.service_cover.reference,
      },
      ...report.coverage,
    ],
  };
}
