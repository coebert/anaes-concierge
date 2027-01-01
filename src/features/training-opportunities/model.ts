import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { creditedStaffIds } from "@/features/analytics/icu-workload";
import {
  groupDutyCommitments,
  groupByStaff,
  matrixCell,
  type MatrixPerson,
  type MatrixDuty,
  type MatrixLeave,
} from "@/features/cover-planning/matrix";
import type { CoverSession, CoverSpecialty } from "@/features/cover-planning/cover-evidence";

export type TrainingTarget = {
  id: string;
  training_level: string;
  specialty_id: string;
  required_sessions: number;
  required_supervised: number;
  required_solo: number;
};
export type TrainingTheatre = { id: string; name: string; active: boolean; kind: string };
export type ExposureSlot = {
  id: string;
  date: string;
  slot: "am" | "pm";
  specialtyId: string;
  role: "supervised" | "solo" | "other";
  namedSenior: boolean;
  verify: boolean;
};
export type Exposure = {
  person: MatrixPerson;
  start: string;
  end: string;
  datesKnown: boolean;
  sourceDays: number;
  unresolved: number;
  excludedOutside: number;
  slots: ExposureSlot[];
};
export type OpportunityState = "rostered" | "discuss" | "check" | "conflict";
export type Opportunity = {
  session: CoverSession;
  theatre: string;
  specialty: string;
  state: OpportunityState;
  seniors: string[];
  otherTrainees: string[];
  reasons: string[];
};
type Input = {
  people: readonly MatrixPerson[];
  duties: readonly MatrixDuty[];
  leave: readonly MatrixLeave[];
  history: readonly MatrixDuty[];
  pastSessions: readonly CoverSession[];
  upcoming: readonly CoverSession[];
  specialties: readonly CoverSpecialty[];
  theatres: readonly TrainingTheatre[];
  targets: readonly TrainingTarget[];
};
const senior = (p?: MatrixPerson) => p?.grade === "consultant" || p?.grade === "sas";
const validDates = (p: MatrixPerson) =>
  isValidIsoDate(p.start_date) &&
  (!p.left_at || isValidIsoDate(p.left_at)) &&
  (p.grade !== "trainee" || isValidIsoDate(p.rotation_end_date));
function inPost(p: MatrixPerson, date: string) {
  return (
    (!isValidIsoDate(p.start_date) || date >= p.start_date) &&
    (!isValidIsoDate(p.left_at) || date <= p.left_at) &&
    (p.grade !== "trainee" || !isValidIsoDate(p.rotation_end_date) || date <= p.rotation_end_date)
  );
}
const isHalf = (slot: string): slot is "am" | "pm" => slot === "am" || slot === "pm";
const key = (date: string, slot: string) => date + "|" + slot;
function exactLink(d: MatrixDuty, s?: CoverSession) {
  return (
    d.duty_type === "theatre" &&
    !!s &&
    d.theatre_session_id === s.id &&
    d.session_date === s.session_date &&
    d.session === s.session &&
    isHalf(s.session)
  );
}
function byList(duties: readonly MatrixDuty[], sessions: ReadonlyMap<string, CoverSession>) {
  const linked = new Map<string, MatrixDuty[]>();
  const unresolved = new Set<string>();
  for (const d of duties) {
    if (d.duty_type !== "theatre" || !isHalf(d.session)) continue;
    const s = d.theatre_session_id ? sessions.get(d.theatre_session_id) : undefined;
    if (!exactLink(d, s)) {
      unresolved.add(key(d.session_date, d.session));
      continue;
    }
    const arr = linked.get(s!.id) ?? [];
    arr.push(d);
    linked.set(s!.id, arr);
  }
  return { linked, unresolved };
}

/** Only explicit primary trainee assignment, exact list/date/half and known
 * specialty. Duplicate rows collapse. Conflicting/listless slots are unknown.
 * Counts are roster evidence, not cases, delivered attendance or competencies. */
export function historicalExposure(
  input: Input,
  start: string,
  end: string,
  verify: (date: string) => boolean,
) {
  const people = new Map(input.people.map((p) => [p.id, p]));
  const sessions = new Map(input.pastSessions.map((s) => [s.id, s]));
  const specialties = new Set(input.specialties.map((s) => s.id));
  const { linked } = byList(input.history, sessions);
  const primary = groupByStaff(input.history.filter((d) => d.duty_type === "theatre"));
  const result: Exposure[] = [];
  for (const p of input.people.filter((p) => p.grade === "trainee")) {
    const from = isValidIsoDate(p.start_date) && p.start_date > start ? p.start_date : start;
    let to = end;
    for (const boundary of [p.left_at, p.rotation_end_date])
      if (isValidIsoDate(boundary) && boundary < to) to = boundary;
    let sourceDays = 0,
      excludedOutside = 0,
      unresolved = 0;
    for (let d = from; d <= to; d = addDaysIso(d, 1)) if (verify(d)) sourceDays++;
    const groups = new Map<string, MatrixDuty[]>();
    for (const d of primary.get(p.id) ?? []) {
      if (!isValidIsoDate(d.session_date) || !isHalf(d.session)) {
        unresolved++;
        continue;
      }
      if (d.session_date < start || d.session_date > end) continue;
      if (!inPost(p, d.session_date)) {
        excludedOutside++;
        continue;
      }
      const k = key(d.session_date, d.session);
      const arr = groups.get(k) ?? [];
      arr.push(d);
      groups.set(k, arr);
    }
    const slots: ExposureSlot[] = [];
    for (const rows of groups.values()) {
      const d = rows[0],
        s = d.theatre_session_id ? sessions.get(d.theatre_session_id) : undefined;
      if (
        !s ||
        !s.specialty_id ||
        !specialties.has(s.specialty_id) ||
        !rows.every((r) => exactLink(r, s))
      ) {
        unresolved++;
        continue;
      }
      const roles = new Set(rows.map((r) => r.role_on_list));
      const role =
        roles.size === 1 && roles.has("supervised")
          ? "supervised"
          : roles.size === 1 && roles.has("solo")
            ? "solo"
            : "other";
      const namedIds = new Set((linked.get(s.id) ?? []).flatMap((r) => creditedStaffIds(r)));
      for (const r of rows) if (r.supervisor_id) namedIds.add(r.supervisor_id);
      const namedSenior = [...namedIds].some((id) => {
        const person = people.get(id);
        return senior(person) && !!person && inPost(person, d.session_date);
      });
      slots.push({
        id: s.id,
        date: d.session_date,
        slot: d.session as "am" | "pm",
        specialtyId: s.specialty_id,
        role,
        namedSenior,
        verify: verify(d.session_date),
      });
    }
    result.push({
      person: p,
      start: from,
      end: to,
      datesKnown: validDates(p) && from <= to,
      sourceDays,
      unresolved,
      excludedOutside,
      slots: slots.sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot) || a.id.localeCompare(b.id),
      ),
    });
  }
  return result;
}

export function exposureFor(row: Exposure, specialtyId: string) {
  const slots = row.slots.filter((s) => s.specialtyId === specialtyId);
  return {
    count: slots.length,
    supervised: slots.filter((s) => s.role === "supervised").length,
    solo: slots.filter((s) => s.role === "solo").length,
    namedSenior: slots.filter((s) => s.namedSenior).length,
    last: slots.at(-1)?.date ?? null,
    slots,
    provisional:
      !row.datesKnown || row.sourceDays > 0 || row.unresolved > 0 || row.excludedOutside > 0,
  };
}

export function targetFor(
  targets: readonly TrainingTarget[],
  person: MatrixPerson,
  specialtyId: string,
) {
  const found = targets.filter(
    (t) => t.specialty_id === specialtyId && t.training_level === person.training_level,
  );
  return found.length === 1 &&
    [found[0].required_sessions, found[0].required_supervised, found[0].required_solo].every(
      (n) => Number.isInteger(n) && n >= 0,
    )
    ? found[0]
    : null;
}

/** Named senior participation is not confirmed supervision or capacity.
 * A blank slot never proves availability; even "discuss" is a review prompt. */
export function upcomingOpportunities(
  input: Input,
  trainee: MatrixPerson,
  start: string,
  end: string,
  verify: (date: string) => boolean,
) {
  const people = new Map(input.people.map((p) => [p.id, p]));
  const theatres = new Map(input.theatres.map((t) => [t.id, t]));
  const specialties = new Map(input.specialties.map((s) => [s.id, s.name]));
  const sessions = new Map(input.upcoming.map((s) => [s.id, s]));
  // Only unresolved theatre rows on the relevant date/half count as unknown.
  const { linked, unresolved } = byList(input.duties, sessions);
  const commitments = groupDutyCommitments(input.duties);
  const leave = groupByStaff(input.leave);
  const rows: Opportunity[] = [];
  for (const s of sessions.values()) {
    if (
      !isValidIsoDate(s.session_date) ||
      s.session_date < start ||
      s.session_date > end ||
      !isHalf(s.session) ||
      !s.specialty_id ||
      !specialties.has(s.specialty_id)
    )
      continue;
    const theatre = theatres.get(s.theatre_id);
    // Don't offer private/inactive/unknown theatre lists as training opportunities.
    if (!theatre?.active || !["main", "day_surgery"].includes(theatre.kind)) continue;
    const date = s.session_date,
      prev = addDaysIso(date, -1),
      next = addDaysIso(date, 1);
    const list = linked.get(s.id) ?? [];
    const directIds = new Set(list.flatMap((d) => creditedStaffIds(d)));
    const traineeRows = list.filter((d) => d.staff_id === trainee.id);
    const already = traineeRows.length > 0;
    const otherTrainees = [...directIds].filter(
      (id) => id !== trainee.id && people.get(id)?.grade === "trainee",
    );
    const named = [...directIds].filter((id) => senior(people.get(id)));
    const unmapped = [...directIds].some((id) => !people.has(id) || !inPost(people.get(id)!, date));
    const availableSenior = named.some((id) => {
      const p = people.get(id)!;
      const duty = commitments.get(id) ?? [];
      const cell = matrixCell(p, date, s.session as "am" | "pm", duty, leave.get(id) ?? [], verify);
      return (
        validDates(p) &&
        inPost(p, date) &&
        cell.state === "duty" &&
        !cell.unverified &&
        !duty.some((d) => d.session_date === date && d.session === s.session && !exactLink(d, s)) &&
        !duty.some(
          (d) => d.session === "night" && (d.session_date === prev || d.session_date === date),
        )
      );
    });
    const own = commitments.get(trainee.id) ?? [];
    const cell = matrixCell(trainee, date, s.session, own, leave.get(trainee.id) ?? [], verify);
    const adjacent = own.some(
      (d) => d.session === "night" && (d.session_date === prev || d.session_date === date),
    );
    const sameDay = own.some((d) => d.session_date === date);
    const sourceUnverified = [prev, date, next].some(verify);
    const hard =
      ["duty", "conflict", "leave", "pattern", "not-active"].includes(cell.state) ||
      !inPost(trainee, date);
    const reasons: string[] = [];
    if (already) reasons.push("Already linked to this list");
    if (cell.state !== "unlisted") reasons.push(cell.detail);
    if (adjacent) reasons.push("Night before or on this date — check rest");
    if (sameDay && cell.state === "unlisted")
      reasons.push("Other recorded commitment on this date");
    if (!validDates(trainee)) reasons.push("Placement or employment dates incomplete");
    if (sourceUnverified) reasons.push("Import or publication evidence requires verification");
    if (!named.length) reasons.push("No named consultant/SAS participation");
    else if (!availableSenior) reasons.push("Named senior's dates or commitments require review");
    if (otherTrainees.length)
      reasons.push("Other trainee(s) already linked; confirm training capacity");
    if (unmapped || unresolved.has(key(date, s.session)))
      reasons.push("Unresolved staff or theatre links on this half-day");
    const discuss =
      cell.state === "unlisted" &&
      !adjacent &&
      !sameDay &&
      validDates(trainee) &&
      !sourceUnverified &&
      availableSenior &&
      !otherTrainees.length &&
      !unmapped &&
      !unresolved.has(key(date, s.session));
    const state: OpportunityState = already
      ? "rostered"
      : hard
        ? "conflict"
        : discuss
          ? "discuss"
          : "check";
    if (state === "discuss")
      reasons.push(
        "No recorded conflicting commitment; confirm availability, supervision and capacity",
      );
    rows.push({
      session: s,
      theatre: theatre.name,
      specialty: specialties.get(s.specialty_id)!,
      state,
      seniors: named.map((id) => people.get(id)?.full_name || "Name unavailable").sort(),
      otherTrainees: otherTrainees
        .map((id) => people.get(id)?.full_name || "Name unavailable")
        .sort(),
      reasons,
    });
  }
  return rows.sort(
    (a, b) =>
      a.session.session_date.localeCompare(b.session.session_date) ||
      a.session.session.localeCompare(b.session.session) ||
      a.theatre.localeCompare(b.theatre) ||
      a.session.id.localeCompare(b.session.id),
  );
}
