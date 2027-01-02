import { addDaysIso } from "@/features/leave/leave-count";
import { MATRIX_SLOTS, type MatrixDuty, type MatrixPerson } from "./matrix";

export type DutySearchFilter = {
  role: string;
  slot: string;
  date: string;
  person: string;
};

/** Primary recorded assignments only. A carry-in night remains anchored to its start date. */
export function searchCoverDuties(
  duties: readonly MatrixDuty[],
  people: readonly MatrixPerson[],
  start: string,
  end: string,
  filter: DutySearchFilter,
) {
  const byId = new Map(people.map((p) => [p.id, p]));
  const previous = addDaysIso(start, -1);
  const inRange = duties.filter(
    (d) =>
      (d.session_date >= start && d.session_date <= end) ||
      (d.session_date === previous && d.session === "night"),
  );
  const name = filter.person.trim().toLocaleLowerCase("en-GB");
  return inRange
    .filter(
      (d) =>
        (filter.role === "all" || d.duty_type === filter.role) &&
        (filter.slot === "all" || d.session === filter.slot) &&
        (!filter.date ||
          d.session_date === filter.date ||
          (d.session === "night" && addDaysIso(d.session_date, 1) === filter.date)) &&
        (!name ||
          (byId.get(d.staff_id)?.full_name ?? "").toLocaleLowerCase("en-GB").includes(name)),
    )
    .map((duty) => ({ duty, original: byId.get(duty.staff_id) }))
    .sort(
      (a, b) =>
        a.duty.session_date.localeCompare(b.duty.session_date) ||
        MATRIX_SLOTS.indexOf(a.duty.session) - MATRIX_SLOTS.indexOf(b.duty.session) ||
        (a.original?.full_name ?? "").localeCompare(b.original?.full_name ?? "", "en-GB") ||
        a.duty.id.localeCompare(b.duty.id),
    );
}
