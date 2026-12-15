import { supabase } from "@/integrations/supabase/client";
import { chunkIds } from "@/lib/supabase-chunked";
import { pagedSelect } from "@/lib/paged-select";
import { creditedStaffIds } from "@/features/analytics/icu-workload";
import { type SpecialtyRow, type SpecialtyPaRules } from "@/features/analytics/specialty-workload";
const DEFAULT_RULES: SpecialtyPaRules = {
  sessions_per_pa: 1,
  oncall_pa_credit: 1.5,
  weekend_pa_credit: 3,
};

type AssignmentRow = {
  staff_id: string | null;
  session_date: string | null;
  session: string | null;
  duty_type: string | null;
  extra_type: string | null;
  pa_credit: number | null;
  attending_consultant_ids: string[] | null;
  theatre_session_id: string | null;
};

type ProfileRow = {
  id: string;
  full_name: string | null;
  grade: string | null;
};

type ListRow = { id: string; specialties: { name: string } | { name: string }[] | null };
async function byId<T>(table: string, columns: string, ids: string[]) {
  const rows: T[] = [];
  for (const group of chunkIds(ids)) {
    rows.push(
      ...(await pagedSelect<T>(table, columns, {
        filter: (q) => q.in("id", group),
        order: ["id"],
      })),
    );
  }
  return rows;
}
export function validStaffId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
export async function loadStaffMonth(staffId: string, start: string, end: string) {
  // Scope the assignments before paging, including work credited to named attendees.
  if (!validStaffId(staffId)) throw new Error("Invalid staff reference");
  const [raw, settings] = await Promise.all([
    pagedSelect<AssignmentRow>(
      "rota_assignments",
      "id,staff_id,session_date,session,duty_type,extra_type,pa_credit,attending_consultant_ids,theatre_session_id",
      {
        filter: (q) =>
          q
            .gte("session_date", start)
            .lte("session_date", end)
            .or(`staff_id.eq.${staffId},attending_consultant_ids.cs.{${staffId}}`),
        order: ["session_date", "id"],
      },
    ),
    supabase
      .from("rota_rules")
      .select("sessions_per_pa,oncall_pa_credit,weekend_pa_credit")
      .limit(1)
      .maybeSingle(),
  ]);
  if (settings.error) throw settings.error;
  const rulesRow = settings.data;
  const rules: SpecialtyPaRules = {
    sessions_per_pa: Number(rulesRow?.sessions_per_pa ?? DEFAULT_RULES.sessions_per_pa),
    oncall_pa_credit: Number(rulesRow?.oncall_pa_credit ?? DEFAULT_RULES.oncall_pa_credit),
    weekend_pa_credit: Number(rulesRow?.weekend_pa_credit ?? DEFAULT_RULES.weekend_pa_credit),
  };
  const relevant = raw.filter((r) => creditedStaffIds(r).includes(staffId));
  const profileIds = [...new Set([staffId, ...relevant.flatMap(creditedStaffIds)])].sort();
  const sessionIds = [
    ...new Set(relevant.flatMap((r) => (r.theatre_session_id ? [r.theatre_session_id] : []))),
  ].sort();
  const [profiles, sessions] = await Promise.all([
    byId<ProfileRow>("profiles", "id,full_name,grade", profileIds),
    byId<ListRow>("theatre_sessions", "id,specialties(name)", sessionIds),
  ]);
  if (!profiles.some((p) => p.id === staffId)) throw new Error("Staff profile unavailable");
  const specialtyBySession = new Map(
    sessions.map((s) => [
      s.id,
      (Array.isArray(s.specialties) ? s.specialties[0] : s.specialties)?.name,
    ]),
  );
  const rows: SpecialtyRow[] = relevant.map((r) => ({
    ...r,
    specialty_name: r.theatre_session_id
      ? (specialtyBySession.get(r.theatre_session_id) ?? null)
      : null,
  }));
  return { profiles, rows, rules };
}
