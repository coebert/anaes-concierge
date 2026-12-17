import { isNonWorkingRotaLabel } from "./clwrota-labels";

export type InvestigateAssignment = {
  id: string;
  staff_id: string;
  role_on_list: string;
  theatre_session_id: string | null;
  session_date: string | null;
  duty_type?: string | null;
  session?: string | null;
  locally_modified?: boolean | null;
  source?: string | null;
};

export type InvestigateProfile = {
  id: string;
  grade: "consultant" | "sas" | "trainee" | string | null;
  full_name?: string | null;
};

export type InvestigateTheatreSession = {
  id: string;
  specialty_name?: string | null;
  surgical_consultant?: string | null;
  notes?: string | null;
};

export type SupervisionFinding = {
  assignment_id: string;
  staff_id: string;
  staff_name: string;
  session_date: string | null;
  category: "consultant_or_sas_on_session" | "unmatched_theatre_solo" | "non_training_label";
  reason: string;
};

export function isSeniorRotaGrade(g: string | null | undefined): boolean {
  return g === "consultant" || g === "sas";
}

export function findSupervisionReviewItems(args: {
  assignments: InvestigateAssignment[];
  profilesById: Map<string, InvestigateProfile>;
  theatreSessionsById: Map<string, InvestigateTheatreSession>;
  extraNonWorkingTokens?: string[];
}): SupervisionFinding[] {
  const { assignments, profilesById, theatreSessionsById, extraNonWorkingTokens = [] } = args;
  const out: SupervisionFinding[] = [];

  // Bucket assignments by theatre_session for category 1.
  const bySession = new Map<string, InvestigateAssignment[]>();
  for (const a of assignments) {
    if (!a.theatre_session_id) continue;
    const list = bySession.get(a.theatre_session_id);
    if (list) list.push(a);
    else bySession.set(a.theatre_session_id, [a]);
  }

  for (const a of assignments) {
    const profile = profilesById.get(a.staff_id);
    if (profile?.grade !== "trainee") continue;
    if (a.role_on_list !== "solo" && a.role_on_list !== "unconfirmed") continue;
    if (a.locally_modified || a.source !== "clwrota") continue;

    const name = profile.full_name || a.staff_id;

    // A theatre assignment has no matched theatre session.
    if (a.duty_type === "theatre" && !a.theatre_session_id) {
      out.push({
        assignment_id: a.id,
        staff_id: a.staff_id,
        staff_name: name,
        session_date: a.session_date,
        category: "unmatched_theatre_solo",
        reason: "theatre row has no matched theatre_session_id",
      });
      continue;
    }

    if (!a.theatre_session_id) continue;

    // The session label looks non-working.
    const ts = theatreSessionsById.get(a.theatre_session_id);
    if (ts) {
      const labels = [ts.specialty_name, ts.surgical_consultant, ts.notes];
      if (isNonWorkingRotaLabel(labels, extraNonWorkingTokens)) {
        out.push({
          assignment_id: a.id,
          staff_id: a.staff_id,
          staff_name: name,
          session_date: a.session_date,
          category: "non_training_label",
          reason: "theatre session label matches a non-working placeholder",
        });
        continue;
      }
    }

    // Category 1: consultant/SAS on the same session.
    const peers = bySession.get(a.theatre_session_id) ?? [];
    const hasSeniorPeer = peers.some(
      (peer) =>
        peer.staff_id !== a.staff_id && isSeniorRotaGrade(profilesById.get(peer.staff_id)?.grade),
    );
    if (!hasSeniorPeer) continue;

    out.push({
      assignment_id: a.id,
      staff_id: a.staff_id,
      staff_name: name,
      session_date: a.session_date,
      category: "consultant_or_sas_on_session",
      reason: "Shared list with a consultant or SAS doctor. Review the supervision record.",
    });
  }

  return out;
}
