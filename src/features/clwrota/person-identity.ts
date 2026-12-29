/**
 * Who does a CLWRota feed row belong to? Shared by the rota import, leave
 * import, staff import and the ICU / tutorial comparisons.
 *
 * `person.local_id` is CLWRota's stable person ID (stored as
 * `profiles.clwrota_external_id`). When a row carries it, only an exact,
 * unambiguous match on it counts: email and name never choose a different,
 * unknown or conflicting ID. Other identifier fields (ESR number, assignment
 * number, person_id, …) are different namespaces and are never matched
 * against it. Email / name are a fallback only for rows with no identifier at
 * all, and only when they point to exactly one person. Anything else is left
 * for a coordinator to review — never guessed.
 */
import { pick } from "./parsing";

export interface DirectoryPerson {
  id: string;
  email: string | null;
  full_name: string | null;
  clwrota_external_id: string | null;
}

export interface SourcePerson {
  stableId: string | null;
  /** The row carries an identifier from a namespace we do not recognise. */
  hasOtherId: boolean;
  email: string | null;
  name: string | null;
}

export type IdentityReview =
  | "unknown_id"
  | "conflicting_id"
  | "duplicate_id"
  | "unrecognised_id"
  | "conflicting_evidence"
  | "ambiguous"
  | "no_match";

/** Safe wording: no names, emails or IDs. */
export const IDENTITY_REVIEW_TEXT: Record<IdentityReview, string> = {
  unknown_id: "the CLWRota ID is not linked to any staff record",
  conflicting_id: "the email or name belongs to a staff record with a different CLWRota ID",
  duplicate_id: "the CLWRota ID appears on more than one record",
  unrecognised_id: "the row only has an identifier this app does not recognise",
  conflicting_evidence: "the email and name do not point to the same staff record",
  ambiguous: "the email or name matches more than one staff record",
  no_match: "no staff record matches",
};

export type IdentityResult =
  | {
      matched: true;
      id: string;
      via: "stable_id" | "email" | "name";
      /** Matched by ID, but the feed email belongs to someone else. */
      emailElsewhere: boolean;
    }
  | { matched: false; reason: IdentityReview };

export function normalisePersonName(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLowerCase()
    .replace(/[[({][^\])}]*non[\s-]?sag[^\])}]*[\])}]/g, " ")
    .replace(/\bnon[\s-]?sag\b/g, " ")
    .replace(/^\s*(dr|mr|mrs|ms|miss|prof)\b\.?\s*/, "")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const emailKey = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const idKey = (id: string | null | undefined) => (id ?? "").trim();

function fullNameOf(row: Record<string, unknown>): string | null {
  const direct = pick(row, [
    "person.rota_name",
    "person",
    "person_name",
    "name",
    "staff",
    "Name",
    "full_name",
  ]);
  if (direct) return direct;
  const composed = [pick(row, ["person.first_name"]), pick(row, ["person.last_name"])]
    .filter(Boolean)
    .join(" ")
    .trim();
  return composed || null;
}

/** Person fields of an assignment or leave row. */
export function readRowPerson(row: Record<string, unknown>): SourcePerson {
  return {
    stableId: pick(row, ["person.local_id"]),
    hasOtherId: !!pick(row, [
      "person.esr_employee_number",
      "person.assignment_number",
      "person_id",
      "local_id",
      "staff_id",
      "user_id",
    ]),
    email: pick(row, ["person.email", "email", "person_email", "Email"]),
    name: fullNameOf(row),
  };
}

export interface IdentityIndex<P extends DirectoryPerson> {
  byId: Map<string, P[]>;
  byEmail: Map<string, P[]>;
  byName: Map<string, P[]>;
  add(person: P): void;
}

export function buildIdentityIndex<P extends DirectoryPerson>(
  people: readonly P[],
): IdentityIndex<P> {
  const byId = new Map<string, P[]>();
  const byEmail = new Map<string, P[]>();
  const byName = new Map<string, P[]>();
  const push = (map: Map<string, P[]>, key: string, person: P) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(person);
    else map.set(key, [person]);
  };
  const add = (p: P) => {
    push(byId, idKey(p.clwrota_external_id), p);
    push(byEmail, emailKey(p.email), p);
    push(byName, normalisePersonName(p.full_name), p);
  };
  people.forEach(add);
  return { byId, byEmail, byName, add };
}

export function resolvePerson<P extends DirectoryPerson>(
  source: SourcePerson,
  index: IdentityIndex<P>,
): IdentityResult {
  const no = (reason: IdentityReview): IdentityResult => ({ matched: false, reason });
  const byEmail = index.byEmail.get(emailKey(source.email)) ?? [];
  const byName = index.byName.get(normalisePersonName(source.name)) ?? [];
  const stableId = idKey(source.stableId);

  if (stableId) {
    const holders = index.byId.get(stableId) ?? [];
    if (holders.length > 1) return no("duplicate_id");
    const holder = holders[0];
    if (holder) {
      return {
        matched: true,
        id: holder.id,
        via: "stable_id",
        emailElsewhere: byEmail.some((p) => p.id !== holder.id),
      };
    }
    const elsewhere = [...byEmail, ...byName].some((p) => idKey(p.clwrota_external_id) !== "");
    return no(elsewhere ? "conflicting_id" : "unknown_id");
  }

  if (source.hasOtherId) return no("unrecognised_id");

  if (emailKey(source.email)) {
    const only = byEmail[0];
    if (!only) return no(byName.length ? "conflicting_evidence" : "no_match");
    if (byEmail.length > 1) return no("ambiguous");
    if (byName.length && !byName.some((p) => p.id === only.id)) return no("conflicting_evidence");
    return { matched: true, id: only.id, via: "email", emailElsewhere: false };
  }
  const only = byName[0];
  if (!only) return no("no_match");
  if (byName.length > 1) return no("ambiguous");
  return { matched: true, id: only.id, via: "name", emailElsewhere: false };
}

function sameSurname(a: string | null | undefined, b: string | null | undefined): boolean {
  const ta = normalisePersonName(a).split(" ").filter(Boolean);
  const tb = normalisePersonName(b).split(" ").filter(Boolean);
  const lastA = ta[ta.length - 1];
  const lastB = tb[tb.length - 1];
  if (!lastA || !lastB) return true; // nothing to disagree with
  return tb.includes(lastA) || ta.includes(lastB);
}

export type StaffRowPlan =
  | {
      action: "update";
      id: string;
      /** First link of a CLWRota ID onto a record that has none. */
      linkStableId: boolean;
      /** Feed email differs from the stored one; it is never copied across. */
      emailDiffers: boolean;
    }
  | { action: "insert" }
  | { action: "review"; reason: IdentityReview };

/**
 * What the staff import may do with one staff-report row. It never replaces a
 * stored CLWRota ID, never moves an email between records and never creates a
 * second record for someone who looks like an existing unlinked one.
 */
export function planStaffRow<P extends DirectoryPerson>(
  source: SourcePerson,
  index: IdentityIndex<P>,
  duplicatedFeedIds: ReadonlySet<string>,
): StaffRowPlan {
  const review = (reason: IdentityReview): StaffRowPlan => ({ action: "review", reason });
  const byEmail = index.byEmail.get(emailKey(source.email)) ?? [];
  const byName = index.byName.get(normalisePersonName(source.name)) ?? [];
  const stableId = idKey(source.stableId);
  const update = (p: P, linkStableId: boolean): StaffRowPlan => ({
    action: "update",
    id: p.id,
    linkStableId,
    emailDiffers: emailKey(p.email) !== emailKey(source.email),
  });

  if (stableId) {
    if (duplicatedFeedIds.has(stableId)) return review("duplicate_id");
    const holders = index.byId.get(stableId) ?? [];
    if (holders.length > 1) return review("duplicate_id");
    const holder = holders[0];
    if (holder) {
      const plan = update(holder, false);
      // Both the name and the email changed: could be a different person.
      if (
        plan.action === "update" &&
        plan.emailDiffers &&
        !sameSurname(source.name, holder.full_name)
      ) {
        return review("conflicting_evidence");
      }
      return plan;
    }
    if (byEmail.length > 1) return review("ambiguous");
    const match = byEmail[0];
    if (match) {
      if (idKey(match.clwrota_external_id)) return review("conflicting_id");
      if (!sameSurname(source.name, match.full_name)) return review("conflicting_evidence");
      return update(match, true);
    }
    if (byName.some((p) => !idKey(p.clwrota_external_id))) return review("conflicting_evidence");
    return { action: "insert" };
  }

  if (source.hasOtherId) return review("unrecognised_id");
  if (byEmail.length > 1) return review("ambiguous");
  const match = byEmail[0];
  if (match) {
    return sameSurname(source.name, match.full_name)
      ? update(match, false)
      : review("conflicting_evidence");
  }
  return byName.length ? review("conflicting_evidence") : { action: "insert" };
}

/**
 * A duty on this date belongs to someone marked inactive, or past their leaving
 * date. It is still source-assigned (not missing cover), but a coordinator
 * needs to confirm it. Never a reason to reactivate anyone or move the duty.
 */
export function needsCoordinatorConfirmation(
  person: { active?: boolean | null; left_at?: string | null },
  date: string,
): boolean {
  if (person.active === false) return true;
  return !!person.left_at && date > person.left_at;
}
