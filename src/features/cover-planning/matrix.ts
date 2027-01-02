import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { needsCoordinatorConfirmation } from "@/features/clwrota/person-identity";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { dutyName, touchesLeave, type Slot } from "@/features/duties/display";

export type MatrixPerson = {
  id: string;
  full_name: string;
  grade: string | null;
  ltft_days_off: number[] | null;
  start_date: string | null;
  rotation_end_date: string | null;
  training_level?: string | null;
  left_at?: string | null;
};
export type MatrixDuty = {
  id: string;
  staff_id: string;
  session_date: string;
  session: Slot;
  duty_type: string;
  role_on_list?: string | null;
  theatre_session_id?: string | null;
  attending_consultant_ids?: string[] | null;
  supervisor_id?: string | null;
};
export type MatrixLeave = {
  id: string;
  staff_id: string;
  start_date: string;
  end_date: string;
  half_day_start: string | null;
  half_day_end: string | null;
  status: string;
};
export type MatrixState =
  | "conflict"
  | "duty"
  | "leave"
  | "review"
  | "pattern"
  | "unlisted"
  | "not-active";
export type MatrixCell = { state: MatrixState; label: string; detail: string; unverified: boolean };
export const MATRIX_SLOTS: Slot[] = ["am", "pm", "eve", "night"];

export function validMatrixLeave(row: MatrixLeave) {
  return (
    !!row.staff_id &&
    isValidIsoDate(row.start_date) &&
    isValidIsoDate(row.end_date) &&
    row.start_date <= row.end_date &&
    [row.half_day_start, row.half_day_end].every((x) => x === null || x === "am" || x === "pm") &&
    leaveHalvesOn(row, row.start_date).size > 0 &&
    leaveHalvesOn(row, row.end_date).size > 0
  );
}

export function groupByStaff<T extends { staff_id: string }>(rows: readonly T[]) {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const entries = result.get(row.staff_id) ?? [];
    entries.push(row);
    result.set(row.staff_id, entries);
  }
  return result;
}

/** Include explicitly named shared/supervisory commitments, never inferred from a label. */
export function groupDutyCommitments(rows: readonly MatrixDuty[]) {
  const result = new Map<string, MatrixDuty[]>();
  for (const row of rows) {
    const ids = new Set([row.staff_id, ...(row.attending_consultant_ids ?? []), row.supervisor_id]);
    for (const id of ids) {
      if (!id) continue;
      const entries = result.get(id) ?? [];
      entries.push(row);
      result.set(id, entries);
    }
  }
  return result;
}

export function matrixCell(
  person: MatrixPerson,
  date: string,
  slot: Slot,
  duties: readonly MatrixDuty[],
  leave: readonly MatrixLeave[],
  verify: (date: string) => boolean,
): MatrixCell {
  const previous = addDaysIso(date, -1);
  const next = addDaysIso(date, 1);
  const unverified =
    verify(date) || (slot === "am" && verify(previous)) || (slot === "night" && verify(next));
  const result = (state: MatrixState, label: string, detail: string) => ({
    state,
    label,
    detail,
    unverified,
  });
  const direct = duties.filter((d) => d.session_date === date && d.session === slot);
  const endingNight =
    slot === "am" && duties.some((d) => d.session_date === previous && d.session === "night");
  const matchedLeave = leave.filter((l) => touchesLeave(l, { session_date: date, session: slot }));
  const approved = matchedLeave.some((l) => l.status === "approved");
  const pending = matchedLeave.some((l) => l.status === "pending");
  const dow = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
  const pattern = person.ltft_days_off?.includes(dow);
  const outside =
    needsCoordinatorConfirmation(person, date) ||
    (!!person.start_date && date < person.start_date) ||
    (person.grade === "trainee" && !!person.rotation_end_date && date > person.rotation_end_date);
  const duty = [
    ...new Set(
      direct.map((d) => dutyName(d.duty_type) + (d.staff_id !== person.id ? " (linked)" : "")),
    ),
  ].join(" · ");
  if (direct.length && (approved || pending || outside || pattern || endingNight)) {
    const flags = [
      approved && "approved leave overlaps",
      pending && "pending leave",
      outside && "outside recorded placement",
      pattern && "LTFT day off",
      endingNight && "night ending",
    ].filter(Boolean);
    return result("conflict", "Check overlap", duty + " — " + flags.join("; "));
  }
  if (direct.length) return result("duty", direct.length > 1 ? "Multiple entries" : duty, duty);
  if (endingNight)
    return result(
      "review",
      "Night ending",
      "Night duty started the previous date; check rest and commitments.",
    );
  if (outside)
    return result(
      "not-active",
      "Outside dates",
      "Outside recorded employment or trainee placement dates.",
    );
  if (approved) return result("leave", "Approved leave", "Approved leave covers this session.");
  if (pending)
    return result(
      "review",
      "Pending leave",
      "Pending request covers this session; check before planning.",
    );
  if (pattern)
    return result(
      "pattern",
      "LTFT day off",
      "Recorded LTFT day-off pattern; confirm any exceptions.",
    );
  return result(
    "unlisted",
    "No entry",
    "No recorded duty in this slot. This does not establish availability, eligibility or rest.",
  );
}
