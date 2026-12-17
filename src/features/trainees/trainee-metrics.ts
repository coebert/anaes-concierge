// Pure helpers for per-trainee individual metrics (extracted so dashboard
// and trainee detail page share the same logic).

export type MetricAssignment = {
  role_on_list: string;
  session: string;
  duty_type?: string | null;
  theatre_session_id: string | null;
  session_date?: string | null;
  locally_modified?: boolean | null;
  source?: string | null;
};

export type TraineeMetricsWarning = {
  level: "info" | "warn";
  code:
    | "low_real_list_count"
    | "no_real_lists"
    | "high_unmatched_ratio"
    | "no_theatre_session_rows"
    | "no_theatre_rows_non_theatre_block";
  message: string;
};

/** Minimum daytime lists with a recorded role for a reliable solo percentage. */
export const LOW_REAL_LIST_THRESHOLD = 5;
/** Unmatched theatre rows / total theatre rows above which import quality is poor. */
export const HIGH_UNMATCHED_RATIO = 0.5;

export type TraineeMetrics = {
  weeksAtSalisbury: number | null;
  weeksRemaining: number | null;
  daytimeLists: number;
  soloLists: number;
  soloDaytimeLists: number;
  confirmedDaytimeLists: number;
  unconfirmedDaytimeLists: number;
  soloDaytimePct: number | null;
  supervisedLists: number;
  totalClinical: number;
  onCallLists: number;
  /** On-call sessions ÷ all rostered sessions (same unit), or null when no sessions. */
  onCallPct: number | null;
  /** Basis of onCallPct, for UI labelling. */
  onCallPctBasis: "sessions";
  onCallSessions: number;
  sessionDenominator: number;
  icuLists: number;
  obstetricsLists: number;
  totalAssignments: number;
  /** Theatre-duty rows with no matched theatre_session_id (unmatched CLWRota labels). */
  unmatchedTheatreRows: number;
  /** Sanity-check warnings to surface alongside the card. */
  warnings: TraineeMetricsWarning[];
  specialtyBreakdown: Array<{ name: string; count: number; percent: number }>;
};

// These training levels also flag legacy imported solo labels for review.
export const JUNIOR_TRAINEE_LEVELS: ReadonlySet<string> = new Set([
  "FY2",
  "ACCS",
  "CT1",
  "CT2",
  "ST1",
  "ST2",
]);

export function isJuniorTraineeLevel(level: string | null | undefined): boolean {
  if (!level) return false;
  const norm = level.trim().toUpperCase().replace(/\s+/g, "");
  return JUNIOR_TRAINEE_LEVELS.has(norm);
}

/** Older imports used "solo" as a default. Shared staffing and grade are review
 * signals even when the original role label is unavailable to the dashboard. */
export function traineeListRole<Role extends string | null>(
  assignment: {
    role_on_list: Role;
    duty_type?: string | null;
    theatre_session_id: string | null;
    locally_modified?: boolean | null;
    source?: string | null;
  },
  junior: boolean,
  sharedSessionIds: ReadonlySet<string> | null,
): Role | "unconfirmed" {
  const { role_on_list, duty_type, theatre_session_id, locally_modified, source } = assignment;
  if (
    role_on_list === "solo" &&
    duty_type === "theatre" &&
    theatre_session_id &&
    !locally_modified &&
    (source == null || source === "clwrota") &&
    (junior || sharedSessionIds?.has(theatre_session_id))
  ) {
    return "unconfirmed";
  }
  return role_on_list;
}

export function computeTraineeMetrics(
  assignments: MetricAssignment[],
  startDate: string | null | undefined,
  specialtyIdBySession: Map<string, string | null | undefined>,
  specialtyNameById: Map<string, string>,
  now: number = Date.now(),
  rotationEndDate: string | null | undefined = null,
  suppressTheatreWarnings: boolean = false,
  juniorTrainee: boolean = false,
  supervisorSessionIds: ReadonlySet<string> | null = null,
): TraineeMetrics {
  const start = startDate ? new Date(startDate) : null;
  const weeksAtSalisbury = start
    ? Math.max(0, Math.floor((now - start.getTime()) / (1000 * 60 * 60 * 24 * 7)))
    : null;
  const end = rotationEndDate ? new Date(rotationEndDate) : null;
  const weeksRemaining = end
    ? Math.max(0, Math.ceil((end.getTime() - now) / (1000 * 60 * 60 * 24 * 7)))
    : null;

  const effectiveRole = (a: MetricAssignment) =>
    traineeListRole(a, juniorTrainee, supervisorSessionIds);

  // Count theatre exposure for matched sessions, including those without a confirmed role.
  const daytimeAssignments = assignments.filter(
    (a) =>
      a.duty_type === "theatre" &&
      (a.session === "am" || a.session === "pm") &&
      a.theatre_session_id != null,
  );
  const daytimeLists = daytimeAssignments.length;
  const soloLists = assignments.filter(
    (a) => effectiveRole(a) === "solo" && a.duty_type === "theatre" && a.theatre_session_id != null,
  ).length;
  const soloDaytimeLists = daytimeAssignments.filter((a) => effectiveRole(a) === "solo").length;
  const unconfirmedDaytimeLists = daytimeAssignments.filter(
    (a) => effectiveRole(a) === "unconfirmed",
  ).length;
  const confirmedDaytimeLists = daytimeLists - unconfirmedDaytimeLists;
  const soloDaytimePct =
    confirmedDaytimeLists > 0
      ? Math.round((soloDaytimeLists / confirmedDaytimeLists) * 1000) / 10
      : null;
  const supervisedLists = assignments.filter((a) => effectiveRole(a) === "supervised").length;
  // On-call = any duty type that represents an on-call/resident-on-call
  // commitment. The previous "anything that isn't theatre" rule wrongly
  // counted SPA, admin, teaching and non-clinical sessions as on-call,
  // inflating the on-call share for trainees with a lot of non-clinical time.
  const ONCALL_DUTY_TYPES = new Set([
    "icu_consultant_oncall",
    "general_consultant_oncall",
    "registrar_oncall",
    "sho_oncall",
    "icu_trainee",
    "icu_ct2_plus",
    "obstetrics",
    "obstetrics_2nd",
    "consultant_in_charge",
  ]);
  const ICU_DUTY_TYPES = new Set(["icu_trainee", "icu_ct2_plus"]);
  const OBSTETRICS_DUTY_TYPES = new Set(["obstetrics", "obstetrics_2nd"]);

  // CLWRota seeds one row per half-day session. A whole-day ICU shift
  // therefore arrives as AM + PM (sometimes + evening) rows on the same
  // date — treating each row as a separate "shift" triples the reported
  // ICU load. Collapse ICU rows to one shift per (trainee, date). Rows
  // missing a session_date fall back to row identity so we never silently
  // merge unrelated entries.
  const icuRows = assignments.filter((a) => a.duty_type != null && ICU_DUTY_TYPES.has(a.duty_type));
  const icuShiftKey = (a: MetricAssignment, idx: number) => a.session_date ?? `__no-date-${idx}`;
  const icuLists = new Set(icuRows.map((a, i) => icuShiftKey(a, i))).size;

  // Same logic for on-call counting: ICU days collapse to one shift per
  // date so they aren't triple-counted as three on-call sessions. Other
  // on-call duty types keep per-session granularity (an evening on-call
  // is a distinct commitment from a daytime on-call on the same date).
  const nonIcuOnCall = assignments.filter(
    (a) =>
      a.duty_type != null && ONCALL_DUTY_TYPES.has(a.duty_type) && !ICU_DUTY_TYPES.has(a.duty_type),
  ).length;
  const onCallLists = nonIcuOnCall + icuLists;
  const obstetricsLists = assignments.filter(
    (a) => a.duty_type != null && OBSTETRICS_DUTY_TYPES.has(a.duty_type),
  ).length;
  const totalAssignments = assignments.length;
  // On-call share is measured in ONE unit — rostered sessions — for both
  // numerator and denominator. (Previously ICU collapsed-day counts were
  // divided by raw session rows, so an all-ICU AM+PM+eve day read 33.3%.)
  // Exact duplicate rows (same date + session + duty) are counted once.
  const sessionKey = (a: MetricAssignment, i: number) =>
    a.session_date && a.session
      ? `${a.session_date}|${a.session}|${a.duty_type ?? ""}`
      : `__row-${i}`;
  const uniqueSessions = new Map<string, MetricAssignment>();
  assignments.forEach((a, i) => uniqueSessions.set(sessionKey(a, i), a));
  const sessionDenominator = uniqueSessions.size;
  const onCallSessions = [...uniqueSessions.values()].filter(
    (a) => a.duty_type != null && ONCALL_DUTY_TYPES.has(a.duty_type),
  ).length;
  // No sessions → unavailable (null), never a made-up 0%.
  const onCallPct =
    sessionDenominator > 0 ? Math.round((onCallSessions / sessionDenominator) * 1000) / 10 : null;
  void onCallLists;

  // Only real lists (matched to a theatre_session) count toward the clinical
  // specialty breakdown — otherwise unmatched "solo" default rows pollute it
  // as "Unknown".
  const clinical = assignments.filter(
    (a) =>
      a.theatre_session_id != null &&
      ["solo", "supervised", "supervising", "unconfirmed"].includes(a.role_on_list),
  );
  const counts = new Map<string, number>();
  for (const a of clinical) {
    const specId = a.theatre_session_id
      ? (specialtyIdBySession.get(a.theatre_session_id) ?? null)
      : null;
    const name = specId ? (specialtyNameById.get(specId) ?? "Unknown") : "Unknown";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const totalClinical = clinical.length;
  const specialtyBreakdown = Array.from(counts.entries())
    .map(([name, count]) => ({
      name,
      count,
      percent: totalClinical ? Math.round((count / totalClinical) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  // Sanity-check validation: a solo% built on only a handful of real lists is
  // statistically unreliable, and a trainee with no matched theatre_session_id
  // rows usually points to a CLWRota import-quality problem rather than a true
  // 0% / 100%. Surface these so reviewers don't read noise as a signal.
  const unmatchedTheatreRows = assignments.filter(
    (a) =>
      a.duty_type === "theatre" &&
      (a.session === "am" || a.session === "pm") &&
      a.theatre_session_id == null,
  ).length;
  const totalTheatreRows = daytimeLists + unmatchedTheatreRows;
  const warnings: TraineeMetricsWarning[] = [];
  if (suppressTheatreWarnings) {
    // ICU-block trainees can legitimately have no matched theatre lists, so
    // keep the metrics visible but suppress theatre-list data-quality warnings.
  } else if (daytimeLists === 0 && totalTheatreRows > 0) {
    warnings.push({
      level: "warn",
      code: "no_real_lists",
      message:
        "No matched theatre lists — solo / supervised percentages cannot be calculated reliably.",
    });
  } else if (confirmedDaytimeLists > 0 && confirmedDaytimeLists < LOW_REAL_LIST_THRESHOLD) {
    warnings.push({
      level: "warn",
      code: "low_real_list_count",
      message: `Only ${confirmedDaytimeLists} daytime list${confirmedDaytimeLists === 1 ? "" : "s"} with a recorded role — solo% is based on a small sample.`,
    });
  }
  if (suppressTheatreWarnings) {
    // See above — no theatre-list warning expected for ICU blocks.
  } else if (totalTheatreRows === 0) {
    // Distinguish two very different situations that both end up with zero
    // imported theatre rows:
    //   1. A genuine data-quality problem (no clinical activity recorded at
    //      all, or the CLWRota feed isn't producing usable rows for this
    //      trainee). This is the original "no theatre rows imported" case.
    //   2. The trainee has been clinically active in the window but doing
    //      ICU, on-calls, or obstetrics — so they correctly have no theatre
    //      rows. `isIcuBlockOnly` (which gates `suppressTheatreWarnings`)
    //      only checks the *future* window, so a trainee whose remaining
    //      rotation includes theatre work but whose recent past is all
    //      ICU/on-call would otherwise still trip the import-quality alarm.
    const NON_THEATRE_CLINICAL = new Set([
      "clinic",
      "icu_trainee",
      "icu_ct2_plus",
      "icu_consultant_oncall",
      "general_consultant_oncall",
      "registrar_oncall",
      "sho_oncall",
      "consultant_in_charge",
      "obstetrics",
      "obstetrics_2nd",
    ]);
    const hasNonTheatreClinical = assignments.some(
      (a) => a.duty_type != null && NON_THEATRE_CLINICAL.has(a.duty_type),
    );
    if (hasNonTheatreClinical) {
      warnings.push({
        level: "info",
        code: "no_theatre_rows_non_theatre_block",
        message:
          "No daytime theatre lists in this window. The rota includes ICU, on-call, obstetrics or clinic work.",
      });
    } else {
      warnings.push({
        level: "info",
        code: "no_theatre_session_rows",
        message: "No theatre rows imported for this trainee.",
      });
    }
  } else if (unmatchedTheatreRows / totalTheatreRows >= HIGH_UNMATCHED_RATIO) {
    const pct = Math.round((unmatchedTheatreRows / totalTheatreRows) * 100);
    warnings.push({
      level: "warn",
      code: "high_unmatched_ratio",
      message: `${pct}% of theatre rows (${unmatchedTheatreRows}/${totalTheatreRows}) could not be matched to a theatre booking — CLWRota labels may need review.`,
    });
  }

  return {
    weeksAtSalisbury,
    weeksRemaining,
    daytimeLists,
    soloLists,
    soloDaytimeLists,
    soloDaytimePct,
    confirmedDaytimeLists,
    unconfirmedDaytimeLists,
    supervisedLists,
    totalClinical,
    onCallLists,
    onCallPct,
    onCallPctBasis: "sessions",
    onCallSessions,
    sessionDenominator,
    icuLists,
    obstetricsLists,
    totalAssignments,
    unmatchedTheatreRows,
    warnings,
    specialtyBreakdown,
  };
}
