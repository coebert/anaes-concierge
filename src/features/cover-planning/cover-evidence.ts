import { addDaysIso } from "@/features/leave/leave-count";
import { onCallGroup, type GroupDay } from "@/features/duties/on-call";
import { isSoloCapable } from "@/features/audit/cover-rules";
import {
  isHoldingActive,
  roleMatchesRequirement,
  type CompetencyRequirement,
  type StaffCompetency,
} from "@/features/competencies/competencies";
import { matrixCell, type MatrixDuty, type MatrixLeave, type MatrixPerson } from "./matrix";

export type CoverSpecialty = { id: string; name: string };
export type CoverSession = {
  id: string;
  session_date: string;
  session: string;
  specialty_id: string | null;
  theatre_id: string;
};
export type CoverCompetency = { id: string; name: string; active: boolean };
export type Holding = Omit<StaffCompetency, "notes">;
export type CoverEvidence = {
  history: MatrixDuty[];
  groups: GroupDay[];
  sessions: CoverSession[];
  specialties: CoverSpecialty[];
  requirements: CompetencyRequirement[];
  competencies: CoverCompetency[];
  holdings: Holding[];
  historyStart: string;
  historyEnd: string;
};
export type CredentialEvidence = { state: "matched" | "missing" | "unknown"; detail: string[] };
export type Candidate = {
  person: MatrixPerson;
  category: "review-first" | "check" | "conflict";
  commitment: string;
  credential: CredentialEvidence;
  priorSlots: number;
  lastDate: string | null;
  sourceUnverified: boolean;
  gradeMatch: boolean;
  groupEvidence: string | null;
};

/** Only the exact linked session with matching slot/date supplies a specialty. */
export function linkedSpecialty(duty: MatrixDuty, sessions: ReadonlyMap<string, CoverSession>) {
  const s = duty.theatre_session_id ? sessions.get(duty.theatre_session_id) : undefined;
  return s && s.session_date === duty.session_date && s.session === duty.session
    ? s.specialty_id
    : null;
}

/** Stricter evidence screen than assignment validation: blank/aware/supervised never proves independent sign-off. */
export function credentialEvidence(
  person: MatrixPerson,
  duty: MatrixDuty,
  evidence: CoverEvidence,
  specialtyId: string | null,
): CredentialEvidence {
  if (duty.duty_type !== "theatre")
    return {
      state: "unknown",
      detail: [
        "No explicit specialty sign-off mapping for this duty. Confirm the relevant local credential.",
      ],
    };
  const role = duty.role_on_list;
  if (!specialtyId || !role || !["solo", "supervising", "supervised"].includes(role))
    return {
      state: "unknown",
      detail: ["Specialty or role is not explicitly recorded; confirm requirements."],
    };
  const relevant = evidence.requirements.filter(
    (r) => r.specialty_id === specialtyId && roleMatchesRequirement(role, r.applies_to_role),
  );
  const required = relevant.filter((r) => r.requirement === "required");
  if (!required.length)
    return {
      state: "unknown",
      detail: [
        "No required sign-offs configured for this specialty and role. Absence of rules is not evidence of competency.",
      ],
    };
  const details: string[] = [];
  let missing = false;
  let unknown = false;
  for (const req of required) {
    const comp = evidence.competencies.find((c) => c.id === req.competency_id);
    if (!comp?.active) {
      unknown = true;
      details.push("Required sign-off definition missing or inactive.");
      continue;
    }
    const holding = evidence.holdings.find(
      (h) =>
        h.staff_id === person.id &&
        h.competency_id === req.competency_id &&
        isHoldingActive(h, duty.session_date),
    );
    const positive =
      role === "supervised"
        ? holding?.level === "independent" || holding?.level === "supervised"
        : holding?.level === "independent";
    if (!positive) {
      missing = true;
      details.push(comp.name + ": no applicable current recorded sign-off");
    }
  }
  return missing
    ? { state: "missing", detail: details }
    : unknown
      ? { state: "unknown", detail: details }
      : {
          state: "matched",
          detail: [
            "Recorded required sign-offs match the role on this date. Confirm local authorisation and scope.",
          ],
        };
}

/** Match primary roles only; a supervisor/attending reference must not turn into duty history. */
export function matchingHistory(
  personId: string,
  duty: MatrixDuty,
  evidence: CoverEvidence,
  specialtyId: string | null,
  sessions: ReadonlyMap<string, CoverSession>,
) {
  const slots = new Map<string, string>();
  for (const row of evidence.history) {
    if (
      row.staff_id !== personId ||
      row.duty_type !== duty.duty_type ||
      row.session_date >= duty.session_date ||
      row.session_date < evidence.historyStart ||
      row.session_date > evidence.historyEnd
    )
      continue;
    if (duty.duty_type === "theatre") {
      if (
        !specialtyId ||
        !duty.role_on_list ||
        row.role_on_list !== duty.role_on_list ||
        linkedSpecialty(row, sessions) !== specialtyId
      )
        continue;
    } else if (row.session !== duty.session) continue;
    slots.set(row.session_date + "|" + row.session, row.session_date);
  }
  const dates = [...slots.values()].sort();
  return { priorSlots: slots.size, lastDate: dates.at(-1) ?? null };
}

function probableGrade(person: MatrixPerson, original: MatrixPerson, duty: MatrixDuty) {
  if (duty.duty_type === "theatre" && duty.role_on_list === "solo")
    return isSoloCapable(person.grade, person.training_level);
  // Do not infer inter-grade substitution or cross-group authority. Other
  // grades remain visible for review, never recommended as interchangeable.
  return !!original.grade && person.grade === original.grade;
}

export function reviewCandidates(args: {
  target: MatrixDuty;
  original: MatrixPerson;
  people: readonly MatrixPerson[];
  commitments: ReadonlyMap<string, MatrixDuty[]>;
  leave: ReadonlyMap<string, MatrixLeave[]>;
  evidence: CoverEvidence;
  verify: (date: string) => boolean;
}): Candidate[] {
  const { target, original, people, commitments, leave, evidence, verify } = args;
  const date = target.session_date;
  const prev = addDaysIso(date, -1),
    next = addDaysIso(date, 1);
  const sourceUnverified = [prev, date, next].some(verify);
  const sessions = new Map(evidence.sessions.map((s) => [s.id, s]));
  const specialtyId = linkedSpecialty(target, sessions);
  const results: Candidate[] = [];
  for (const person of people) {
    if (person.id === original.id) continue;
    const duties = commitments.get(person.id) ?? [];
    const cell = matrixCell(
      person,
      date,
      target.session,
      duties,
      leave.get(person.id) ?? [],
      verify,
    );
    const credential = credentialEvidence(person, target, evidence, specialtyId);
    const history = matchingHistory(person.id, target, evidence, specialtyId, sessions);
    const adjacentNight = duties.some(
      (d) =>
        (d.session === "night" && (d.session_date === prev || d.session_date === date)) ||
        (target.session === "night" &&
          (d.session_date === date || (d.session_date === next && d.session === "am"))),
    );
    const otherDuty = duties.some((d) => d.session_date === date);
    const ltftNext =
      target.session === "night" &&
      matrixCell(person, next, "am", [], [], verify).state === "pattern";
    const outsideNext =
      target.session === "night" &&
      matrixCell(person, next, "am", [], [], verify).state === "not-active";
    const exactGroup = onCallGroup(target.duty_type);
    const recordedGroups = [
      ...new Set(
        evidence.groups
          .filter((g) => g.staff_id === person.id && g.duty_date === date)
          .map((g) => g.duty_group),
      ),
    ];
    const differentGroup = exactGroup && recordedGroups.some((g) => g !== target.duty_type);
    const matchedGroup =
      !exactGroup || (recordedGroups.length === 1 && recordedGroups[0] === target.duty_type);
    const groupEvidence = !exactGroup
      ? null
      : differentGroup
        ? "Different or conflicting confirmed group — do not swap SHO/SpR groups"
        : matchedGroup
          ? "Exact group confirmed for this date"
          : "No exact group confirmation for this date";
    const hardConflict =
      ["duty", "conflict", "leave", "pattern", "not-active"].includes(cell.state) ||
      ltftNext ||
      outsideNext ||
      differentGroup;
    const roleMatch = probableGrade(person, original, target);
    const commitment = hardConflict
      ? differentGroup
        ? "Confirmed group conflicts with target role"
        : ltftNext || outsideNext
          ? "Next morning: recorded day off or placement ends"
          : cell.detail
      : cell.state !== "unlisted"
        ? cell.detail
        : adjacentNight
          ? "Adjacent duty or overnight commitment; verify rest"
          : otherDuty
            ? "No entry in target slot; other duty on this date"
            : "No duty recorded on this date; availability not confirmed";
    const positiveCredential =
      target.duty_type === "theatre" ? credential.state === "matched" : true;
    // On-call history is supporting evidence only, not current group or
    // eligibility. Never promote an unverified source, adjacent duty, or missing rule.
    const category = hardConflict
      ? "conflict"
      : cell.state === "unlisted" &&
          !adjacentNight &&
          !otherDuty &&
          !sourceUnverified &&
          roleMatch &&
          matchedGroup &&
          positiveCredential &&
          history.priorSlots > 0
        ? "review-first"
        : "check";
    results.push({
      person,
      category,
      commitment,
      credential,
      ...history,
      sourceUnverified,
      gradeMatch: roleMatch,
      groupEvidence,
    });
  }
  const rank = { "review-first": 0, check: 1, conflict: 2 };
  return results.sort(
    (a, b) =>
      rank[a.category] - rank[b.category] ||
      (b.lastDate ?? "").localeCompare(a.lastDate ?? "") ||
      b.priorSlots - a.priorSlots ||
      (a.person.full_name ?? "").localeCompare(b.person.full_name ?? "") ||
      a.person.id.localeCompare(b.person.id),
  );
}
