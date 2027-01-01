import {
  addDaysIso,
  calendarLeaveDays,
  isValidIsoDate,
  leaveYearWindow,
} from "@/features/leave/leave-count";
import { creditedStaffIds, isDaytimeHalf, isOnCallHalf } from "@/features/analytics/icu-workload";
import {
  classifyExtraCategory,
  isWeekendISO,
  type ExtraCategory,
  type WeekendWorkloadRow,
} from "@/features/analytics/weekend-workload";
import { validMatrixLeave, type MatrixLeave } from "@/features/cover-planning/matrix";

export type WorkloadGrade = "consultant" | "sas" | "trainee";
export type Person = {
  id: string;
  full_name: string;
  grade: WorkloadGrade;
  training_level: string | null;
  active: boolean;
  start_date: string | null;
  left_at: string | null;
  rotation_end_date: string | null;
};
export type Plan = {
  id: string;
  staff_id: string;
  valid_from: string;
  valid_to: string | null;
  total_pas: number;
  dcc_pas: number;
  spa_pas: number;
  ltft: boolean;
  ltft_percentage: number | null;
};
export type Allowance = { staff_id: string; leave_year_start: string; ltft_fraction: number };
export type WorkloadDuty = WeekendWorkloadRow & {
  id: string;
  session: string;
  duty_type: string;
  role_on_list: string | null;
  theatre_session_id: string | null;
  attending_consultant_ids: string[] | null;
};
export type Metric = "clinical" | "spa" | "onCall" | "nights" | "weekends" | "extra";
export const METRICS: Record<Metric, { label: string; unit: string }> = {
  clinical: { label: "Clinical daytime", unit: "AM/PM slots" },
  spa: { label: "SPA daytime", unit: "AM/PM slots" },
  onCall: { label: "On-call", unit: "evening/night start dates" },
  nights: { label: "Clinical nights", unit: "night start dates" },
  weekends: { label: "Weekend duties", unit: "Sat/Sun start dates" },
  extra: { label: "Additional work", unit: "recorded slots" },
};
export type Window = { start: string; end: string };
export type PlanBasis = {
  status: "complete" | "gap" | "overlap" | "invalid" | "dates-unknown";
  days: number;
  coveredDays: number;
  equivalentDays: number | null;
  meanPa: number | null;
  meanDcc: number | null;
  meanSpa: number | null;
  meanFte: number | null;
  allowanceFte: number | null;
};
export type SlotKind = "clinical" | "spa" | "other" | "extra" | "uncertain" | "mixed";
export type SlotEvidence = {
  date: string;
  session: string;
  kind: SlotKind;
  duties: string[];
  extraCategories: ExtraCategory[];
  onCall: boolean;
  verified: boolean;
  multiDuty: boolean;
};
export type WorkloadRow = {
  person: Person;
  window: Window;
  datesKnown: boolean;
  basis: PlanBasis;
  raw: Record<Metric, number>;
  slots: number;
  other: number;
  uncertain: number;
  mixed: number;
  multiDuty: number;
  ooh: number;
  extras: Record<ExtraCategory, number>;
  leaveDays: number;
  sourceDaysToCheck: number;
  details: SlotEvidence[];
};
const CLINICAL = new Set([
  "theatre",
  "consultant_in_charge",
  "obstetrics",
  "obstetrics_2nd",
  "icu_trainee",
  "icu_ct2_plus",
  "icu_consultant_oncall",
  "general_consultant_oncall",
  "registrar_oncall",
  "sho_oncall",
  "nhh_oncall",
  "clinic",
]);
const NON_CLINICAL = new Set(["admin", "teaching", "non_clinical", "medical_examiner"]);
const ONCALL = new Set([
  "general_consultant_oncall",
  "icu_consultant_oncall",
  "registrar_oncall",
  "sho_oncall",
  "nhh_oncall",
  "obstetrics",
  "obstetrics_2nd",
  "icu_trainee",
  "icu_ct2_plus",
]);
const GRADES = new Set(["consultant", "sas", "trainee"]);

export function validWindow(start: string, end: string) {
  return (
    isValidIsoDate(start) && isValidIsoDate(end) && start <= end && end <= addDaysIso(start, 365)
  );
}

function days(window: Window) {
  const result: string[] = [];
  for (let date = window.start; date <= window.end; date = addDaysIso(date, 1)) result.push(date);
  return result;
}

function personWindow(
  person: Person,
  window: Window,
): { window: Window; datesKnown: boolean } | null {
  if (!person.active || !GRADES.has(person.grade)) return null;
  const boundaries = [
    person.start_date,
    person.left_at,
    person.grade === "trainee" ? person.rotation_end_date : null,
  ];
  const datesKnown =
    isValidIsoDate(person.start_date) && boundaries.every((d) => !d || isValidIsoDate(d));
  const start =
    isValidIsoDate(person.start_date) && person.start_date > window.start
      ? person.start_date
      : window.start;
  let end = window.end;
  for (const date of boundaries.slice(1)) if (isValidIsoDate(date) && date < end) end = date;
  if (start > end) return null;
  return { window: { start, end }, datesKnown };
}

function validPlan(plan: Plan) {
  return (
    isValidIsoDate(plan.valid_from) &&
    (plan.valid_to === null || (isValidIsoDate(plan.valid_to) && plan.valid_to >= plan.valid_from))
  );
}

function planFte(plan: Plan): number | null {
  if (plan.ltft === false)
    return plan.ltft_percentage === null || plan.ltft_percentage === 100 ? 1 : null;
  return plan.ltft === true &&
    typeof plan.ltft_percentage === "number" &&
    Number.isFinite(plan.ltft_percentage) &&
    plan.ltft_percentage > 0 &&
    plan.ltft_percentage < 100
    ? plan.ltft_percentage / 100
    : null;
}

function allowanceFraction(allowances: readonly Allowance[], dates: string[]): number | null {
  let sum = 0;
  for (const date of dates) {
    const matches = allowances.filter(
      (a) =>
        isValidIsoDate(a.leave_year_start) &&
        a.leave_year_start <= date &&
        date < leaveYearWindow(a.leave_year_start).endExclusive,
    );
    if (
      matches.length !== 1 ||
      typeof matches[0].ltft_fraction !== "number" ||
      !Number.isFinite(matches[0].ltft_fraction) ||
      matches[0].ltft_fraction <= 0 ||
      matches[0].ltft_fraction > 1
    )
      return null;
    sum += matches[0].ltft_fraction;
  }
  return dates.length ? sum / dates.length : null;
}

/** Calendar exposure from valid dated job plans only. Senior PA totals already
 * express the recorded contract; do not multiply by the LTFT percentage again.
 * No leave entitlement or working-day pattern is a substitute for a contract.
 */
export function planBasis(
  person: Person,
  plans: readonly Plan[],
  allowances: readonly Allowance[],
  window: Window,
  datesKnown: boolean,
): PlanBasis {
  const dates = days(window);
  const result: PlanBasis = {
    status: "complete",
    days: dates.length,
    coveredDays: 0,
    equivalentDays: null,
    meanPa: null,
    meanDcc: null,
    meanSpa: null,
    meanFte: null,
    allowanceFte: allowanceFraction(allowances, dates),
  };
  let pa = 0,
    dcc = 0,
    spa = 0,
    fte = 0,
    exposure = 0,
    fteDays = 0;
  let gap = false,
    overlap = false,
    invalid = plans.some((p) => !validPlan(p));
  for (const date of dates) {
    const candidates = plans.filter(
      (p) => validPlan(p) && p.valid_from <= date && (!p.valid_to || date <= p.valid_to),
    );
    if (!candidates.length) {
      gap = true;
      continue;
    }
    if (candidates.length > 1) {
      overlap = true;
      continue;
    }
    const p = candidates[0];
    const fraction = planFte(p);
    if (fraction !== null) {
      fte += fraction;
      fteDays++;
    }
    if (person.grade === "trainee") {
      if (fraction === null) {
        invalid = true;
        continue;
      }
      exposure += fraction;
    } else {
      if (
        ![p.total_pas, p.dcc_pas, p.spa_pas].every(Number.isFinite) ||
        p.total_pas <= 0 ||
        p.dcc_pas < 0 ||
        p.spa_pas < 0 ||
        p.dcc_pas + p.spa_pas > p.total_pas + 0.001
      ) {
        invalid = true;
        continue;
      }
      pa += p.total_pas;
      dcc += p.dcc_pas;
      spa += p.spa_pas;
      exposure += p.total_pas / 10;
    }
    result.coveredDays++;
  }
  result.status = !datesKnown
    ? "dates-unknown"
    : invalid
      ? "invalid"
      : overlap
        ? "overlap"
        : gap || result.coveredDays !== dates.length
          ? "gap"
          : "complete";
  if (result.status !== "complete" || !dates.length || exposure <= 0) return result;
  result.equivalentDays = exposure;
  result.meanFte = fteDays === dates.length ? fte / dates.length : null;
  if (person.grade !== "trainee") {
    result.meanPa = pa / dates.length;
    result.meanDcc = dcc / dates.length;
    result.meanSpa = spa / dates.length;
  }
  return result;
}

function slotClassification(row: WorkloadDuty): {
  kind: Exclude<SlotKind, "mixed">;
  extra: ExtraCategory | null;
  call: boolean;
} {
  const extra = classifyExtraCategory(row);
  if (extra) return { kind: "extra", extra, call: false };
  // A theatre row with no reliable theatre kind and no explicit non-SAG marker
  // cannot prove job-plan inclusion. Do not infer from specialty, surgeon or text.
  const knownTheatre =
    !!row.theatre_session_id &&
    ["main", "day_surgery", "private"].includes(row.theatre_sessions?.theatres?.kind ?? "");
  if (
    row.duty_type === "theatre" &&
    !knownTheatre &&
    !row.is_non_sag &&
    !row.theatre_sessions?.is_non_sag
  )
    return { kind: "uncertain", extra: null, call: false };
  if (CLINICAL.has(row.duty_type))
    return {
      kind: "clinical",
      extra: null,
      call:
        isOnCallHalf(row.session) && (ONCALL.has(row.duty_type) || row.role_on_list === "on_call"),
    };
  if (row.duty_type === "spa") return { kind: "spa", extra: null, call: false };
  if (NON_CLINICAL.has(row.duty_type)) return { kind: "other", extra: null, call: false };
  return { kind: "uncertain", extra: null, call: false };
}

type SlotAcc = {
  date: string;
  session: string;
  kinds: Set<SlotKind>;
  duties: Set<string>;
  extras: Set<ExtraCategory>;
  call: boolean;
};
function groupByPerson<T extends { staff_id: string }>(items: readonly T[]) {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const list = result.get(item.staff_id) ?? [];
    list.push(item);
    result.set(item.staff_id, list);
  }
  return result;
}

export function workloadEquity(input: {
  window: Window;
  people: readonly Person[];
  plans: readonly Plan[];
  allowances: readonly Allowance[];
  leave: readonly MatrixLeave[];
  duties: readonly WorkloadDuty[];
  verify: (date: string) => boolean;
}) {
  const { window, people, plans, allowances, leave, duties, verify } = input;
  if (!validWindow(window.start, window.end))
    throw Error("Choose a valid range of up to 366 days.");
  if (leave.some((l) => l.status === "approved" && !validMatrixLeave(l)))
    throw Error("Some approved leave records contain invalid dates or half-day markers.");
  const cohort = new Map(
    people.flatMap((p) => {
      const span = personWindow(p, window);
      return span ? [[p.id, { person: p, ...span }] as const] : [];
    }),
  );
  const plansBy = groupByPerson(plans),
    allowancesBy = groupByPerson(allowances),
    leaveBy = groupByPerson(leave.filter((l) => l.status === "approved"));
  const slotMaps = new Map<string, Map<string, SlotAcc>>();
  let outsideReferences = 0,
    invalidRows = 0;
  for (const duty of duties) {
    const date = duty.session_date;
    if (
      !isValidIsoDate(date) ||
      date < window.start ||
      date > window.end ||
      (!isDaytimeHalf(duty.session) && !isOnCallHalf(duty.session)) ||
      !duty.staff_id
    ) {
      invalidRows++;
      continue;
    }
    for (const id of creditedStaffIds(duty)) {
      const member = cohort.get(id);
      if (!member || date < member.window.start || date > member.window.end) {
        outsideReferences++;
        continue;
      }
      const existing = slotMaps.get(id) ?? new Map<string, SlotAcc>();
      slotMaps.set(id, existing);
      const key = date + "|" + duty.session;
      const slot = existing.get(key) ?? {
        date,
        session: duty.session,
        kinds: new Set<SlotKind>(),
        duties: new Set<string>(),
        extras: new Set<ExtraCategory>(),
        call: false,
      };
      const classification = slotClassification(duty);
      slot.kinds.add(classification.kind);
      slot.duties.add(duty.duty_type);
      if (classification.extra) slot.extras.add(classification.extra);
      slot.call ||= classification.call;
      existing.set(key, slot);
    }
  }
  const rows: WorkloadRow[] = [];
  for (const { person, window: span, datesKnown } of cohort.values()) {
    const raw: Record<Metric, number> = {
      clinical: 0,
      spa: 0,
      onCall: 0,
      nights: 0,
      weekends: 0,
      extra: 0,
    };
    const extras: Record<ExtraCategory, number> = { extra: 0, locum: 0, wli: 0, sag: 0 };
    const details: SlotEvidence[] = [];
    const callDays = new Set<string>(),
      nights = new Set<string>(),
      weekends = new Set<string>(),
      ooh = new Set<string>();
    let other = 0,
      uncertain = 0,
      mixed = 0,
      multiDuty = 0;
    for (const slot of slotMaps.get(person.id)?.values() ?? []) {
      const kind = slot.kinds.size > 1 ? "mixed" : [...slot.kinds][0];
      const multi = slot.duties.size > 1;
      if (multi) multiDuty++;
      if (kind === "mixed") mixed++;
      if (kind === "uncertain") uncertain++;
      if (kind === "clinical") {
        if (isDaytimeHalf(slot.session)) raw.clinical++;
        if (isOnCallHalf(slot.session)) ooh.add(slot.date);
        if (slot.call) callDays.add(slot.date);
        if (slot.session === "night") nights.add(slot.date);
      }
      if (kind === "spa" && isDaytimeHalf(slot.session)) raw.spa++;
      if (kind === "other" || (kind === "spa" && !isDaytimeHalf(slot.session))) other++;
      if (kind === "extra") {
        raw.extra++;
        for (const extra of slot.extras) extras[extra]++;
      }
      if (["clinical", "spa", "other"].includes(kind) && isWeekendISO(slot.date))
        weekends.add(slot.date);
      details.push({
        date: slot.date,
        session: slot.session,
        kind,
        duties: [...slot.duties].sort(),
        extraCategories: [...slot.extras].sort(),
        onCall: kind === "clinical" && slot.call,
        verified: !verify(slot.date),
        multiDuty: multi,
      });
    }
    raw.onCall = callDays.size;
    raw.nights = nights.size;
    raw.weekends = weekends.size;
    rows.push({
      person,
      window: span,
      datesKnown,
      basis: planBasis(
        person,
        plansBy.get(person.id) ?? [],
        allowancesBy.get(person.id) ?? [],
        span,
        datesKnown,
      ),
      raw,
      slots: details.length,
      other,
      uncertain,
      mixed,
      multiDuty,
      ooh: ooh.size,
      extras,
      leaveDays: calendarLeaveDays(leaveBy.get(person.id) ?? [], {
        start: span.start,
        endExclusive: addDaysIso(span.end, 1),
      }),
      sourceDaysToCheck: days(span).filter(verify).length,
      details: details.sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          ["am", "pm", "eve", "night"].indexOf(a.session) -
            ["am", "pm", "eve", "night"].indexOf(b.session),
      ),
    });
  }
  return {
    rows: rows.sort(
      (a, b) =>
        a.person.full_name.localeCompare(b.person.full_name) ||
        a.person.id.localeCompare(b.person.id),
    ),
    outsideReferences,
    invalidRows,
  };
}

/** Record-based rate for a standard 28-calendar-day exposure. For incomplete
 * source data or mixed/uncertain slots the ratio is withheld: a blank roster
 * must not become an apparently low burden. No actual hours or compliance inferred.
 */
export function adjustedRate(
  row: WorkloadRow,
  metric: Metric,
  invalidSourceRows = 0,
): number | null {
  if (
    invalidSourceRows > 0 ||
    row.basis.status !== "complete" ||
    !row.basis.equivalentDays ||
    row.sourceDaysToCheck ||
    row.uncertain ||
    row.mixed ||
    !row.slots
  )
    return null;
  return (row.raw[metric] * 28) / row.basis.equivalentDays;
}
