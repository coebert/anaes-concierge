import { approvedOverlapDays, type RotaLeave } from "./display";
import { compareBySurnameAsc } from "@/lib/utils";
import { onCallGroup } from "./on-call";

export type NightDuty = {
  session_date: string;
  session: string;
  staff_id: string;
  duty_type: string;
};
export type NightLeave = RotaLeave & { staff_id: string };
type Person = { id: string; name: string | null; leaveDates: string[] };
type Directory = ReadonlyMap<string, { full_name: string | null }>;
export type NightReport = {
  date: string;
  sho: Person[];
  spr: Person[];
  missing: ("SHO" | "SpR")[];
  identityIssue: boolean;
  concerns: string[];
  leaveConflict: boolean;
};

// Only the recorded slot identifies the role. A senior doctor can cover SHO.
// Neither grade, a person's other duty nor a free-text label supplies a second role.
export function nightReports(
  dates: readonly string[],
  rows: readonly NightDuty[],
  directory: Directory,
  leave: readonly NightLeave[] = [],
): NightReport[] {
  const byDoctor = new Map<string, NightLeave[]>();
  for (const l of leave) {
    if (l.status !== "approved") continue;
    const group = byDoctor.get(l.staff_id) ?? [];
    group.push(l);
    byDoctor.set(l.staff_id, group);
  }
  const groups = new Map(
    dates.map((date) => [date, { sho: new Set<string>(), spr: new Set<string>() }]),
  );
  for (const row of rows) {
    if (row.session !== "night" || !onCallGroup(row.duty_type)) continue;
    const group = groups.get(row.session_date);
    if (group)
      group[row.duty_type === "sho_oncall" ? "sho" : "spr"].add(row.staff_id?.trim() || "");
  }
  return dates.map((date) => {
    const group = groups.get(date)!;
    const list = (ids: Set<string>) =>
      Array.from(ids, (id) => ({
        id,
        name: id ? directory.get(id)?.full_name?.trim() || null : null,
        leaveDates: approvedOverlapDays(
          { session_date: date, session: "night" },
          byDoctor.get(id) ?? [],
        ),
      })).sort((a, b) => compareBySurnameAsc(a.name, b.name) || a.id.localeCompare(b.id));
    const sho = list(group.sho),
      spr = list(group.spr);
    const missing: NightReport["missing"] = [];
    const concerns: string[] = [];
    if (!sho.length) missing.push("SHO");
    if (!spr.length) missing.push("SpR");
    if (missing.length) concerns.push(missing.join(" and ") + " not listed");
    if (sho.some((person) => person.id && group.spr.has(person.id)))
      concerns.push("Same doctor in both roles");
    if (sho.length > 1) concerns.push("Multiple SHO entries");
    if (spr.length > 1) concerns.push("Multiple SpR entries");
    const all = [...sho, ...spr];
    if (all.some((p) => !p.name)) concerns.push("Doctor unidentified");
    const names = new Map<string, string>();
    for (const p of all) {
      const name = p.name?.toLocaleLowerCase("en-GB").replace(/\s+/g, " ");
      if (!name) continue;
      if (names.has(name) && names.get(name) !== p.id) {
        concerns.push("Matching names – check identities");
        break;
      }
      names.set(name, p.id);
    }
    const identityIssue = concerns.length > (missing.length ? 1 : 0);
    const leaveConflict = all.some((p) => p.leaveDates.length > 0);
    if (leaveConflict) concerns.push("Approved leave overlaps");
    return { date, sho, spr, missing, concerns, identityIssue, leaveConflict };
  });
}

export function roleSearchTerm(duty: string) {
  return duty === "registrar_oncall"
    ? "SpR registrar on call on-call oncall"
    : duty === "sho_oncall"
      ? "SHO on call on-call oncall"
      : "";
}
