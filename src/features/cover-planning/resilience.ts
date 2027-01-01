import { needsCoordinatorConfirmation } from "@/features/clwrota/person-identity";
import { creditedStaffIds } from "@/features/analytics/icu-workload";
import type { MatrixDuty } from "./matrix";
import type { CoverSession, CoverSpecialty } from "./cover-evidence";

export type ResiliencePerson = {
  id: string;
  full_name: string;
  grade: string | null;
  active: boolean;
  start_date: string | null;
  left_at: string | null;
};
export type ResilienceTheatre = { id: string; active: boolean };
export type Participation = { id: string; name: string; sessions: number; onlyNamed: number };
export type ResilienceSession = {
  id: string;
  date: string;
  slot: string;
  seniors: string[];
  unverified: boolean;
  unmappedStaff: boolean;
};
export type ResilienceRow = {
  id: string;
  name: string;
  sessions: number;
  named: number;
  single: number;
  noNamed: number;
  verifyCount: number;
  unmapped: number;
  participants: Participation[];
  details: ResilienceSession[];
};

type Inputs = {
  sessions: readonly CoverSession[];
  specialties: readonly CoverSpecialty[];
  theatres: readonly ResilienceTheatre[];
  people: readonly ResiliencePerson[];
  duties: readonly MatrixDuty[];
  verify: (date: string) => boolean;
};

/**
 * Counts distinct recorded AM/PM theatre sessions, not duty rows or patients.
 * A named consultant/SAS is participation evidence only; a solo trainee may
 * legitimately cover a list. Unlinked/mismatched assignments never get placed.
 */
export function specialtyResilience({
  sessions,
  specialties,
  theatres,
  people,
  duties,
  verify,
}: Inputs) {
  const byTheatre = new Map(theatres.map((t) => [t.id, t]));
  const byName = new Map(specialties.map((s) => [s.id, s.name]));
  const byPerson = new Map(people.map((p) => [p.id, p]));
  const linked = new Map<string, MatrixDuty[]>();
  for (const row of duties) {
    if (row.duty_type !== "theatre" || !row.theatre_session_id) continue;
    const items = linked.get(row.theatre_session_id) ?? [];
    items.push(row);
    linked.set(row.theatre_session_id, items);
  }
  const bySpecialty = new Map<string, ResilienceRow>();
  const participantCounts = new Map<string, Map<string, Participation>>();
  const seen = new Set<string>();
  let excludedTheatres = 0;
  let mismatchedLinks = 0;
  for (const session of sessions) {
    if (seen.has(session.id) || !["am", "pm"].includes(session.session)) continue;
    seen.add(session.id);
    if (byTheatre.get(session.theatre_id)?.active !== true) {
      excludedTheatres++;
      continue;
    }
    const id =
      session.specialty_id && byName.has(session.specialty_id)
        ? session.specialty_id
        : "unclassified";
    const name = byName.get(id) ?? "Unclassified specialty";
    const group = bySpecialty.get(id) ?? {
      id,
      name,
      sessions: 0,
      named: 0,
      single: 0,
      noNamed: 0,
      verifyCount: 0,
      unmapped: 0,
      participants: [],
      details: [],
    };
    bySpecialty.set(id, group);
    const counts = participantCounts.get(id) ?? new Map<string, Participation>();
    participantCounts.set(id, counts);
    const represented = new Set<string>();
    let unmappedStaff = false;
    for (const row of linked.get(session.id) ?? []) {
      if (row.session_date !== session.session_date || row.session !== session.session) {
        mismatchedLinks++;
        continue;
      }
      for (const personId of creditedStaffIds(row)) {
        const person = byPerson.get(personId);
        if (
          !person ||
          !person.grade ||
          !person.active ||
          (person.start_date && person.start_date > session.session_date) ||
          needsCoordinatorConfirmation(person, session.session_date)
        ) {
          unmappedStaff = true;
          continue;
        }
        if (person.grade === "consultant" || person.grade === "sas") represented.add(personId);
      }
    }
    group.sessions++;
    if (represented.size) group.named++;
    else group.noNamed++;
    if (represented.size === 1) group.single++;
    const unverified = verify(session.session_date);
    if (unverified) group.verifyCount++;
    if (unmappedStaff) group.unmapped++;
    for (const personId of represented) {
      const participant = counts.get(personId) ?? {
        id: personId,
        name: byPerson.get(personId)?.full_name || "Name unavailable",
        sessions: 0,
        onlyNamed: 0,
      };
      participant.sessions++;
      if (represented.size === 1) participant.onlyNamed++;
      counts.set(personId, participant);
    }
    group.details.push({
      id: session.id,
      date: session.session_date,
      slot: session.session,
      seniors: [...represented],
      unverified,
      unmappedStaff,
    });
  }
  const rows = [...bySpecialty.values()]
    .map((group) => ({
      ...group,
      participants: [...(participantCounts.get(group.id)?.values() ?? [])].sort(
        (a, b) =>
          b.sessions - a.sessions ||
          b.onlyNamed - a.onlyNamed ||
          a.name.localeCompare(b.name) ||
          a.id.localeCompare(b.id),
      ),
      details: group.details.sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot) || a.id.localeCompare(b.id),
      ),
    }))
    .sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
  return { rows, excludedTheatres, mismatchedLinks };
}

export function topShare(row: ResilienceRow): number | null {
  return row.named && row.participants[0] ? (row.participants[0].sessions / row.named) * 100 : null;
}
