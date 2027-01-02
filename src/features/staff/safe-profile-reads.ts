import type { MembershipClient } from "@/lib/app-membership";
import { pagedSelect } from "@/lib/paged-select";

export type SafeStaff = {
  id: string;
  full_name: string | null;
  grade: "consultant" | "sas" | "trainee" | null;
  training_level: string | null;
  active: boolean;
  start_date: string | null;
};

type SafeProfileScope = { activeOnly: true } | { ids: readonly string[] };

/** Existing profiles RLS permits own rows and coordinator/admin directory reads.
 * Other members' cross-staff directory requests continue to use the established
 * member-gated server function. Never fall back on a failed RLS query.
 */
export function canReadSafeProfilesDirectly(
  roles: ReadonlySet<string>,
  userId: string,
  scope: SafeProfileScope,
): boolean {
  return (
    roles.has("admin") ||
    roles.has("rota_coordinator") ||
    ("ids" in scope && scope.ids.every((id) => id === userId))
  );
}

const SAFE_COLUMNS = "id,full_name,grade,training_level,active,start_date";

/** Only the already-granted unencrypted safe projection; no decrypted RPC,
 * credential escalation, or sensitive columns. Caller must verify membership.
 */
export async function readSafeProfiles(
  client: MembershipClient,
  scope: SafeProfileScope,
): Promise<SafeStaff[]> {
  if ("activeOnly" in scope) {
    const rows = await pagedSelect<SafeStaff>("profiles", SAFE_COLUMNS, {
      client,
      filter: (q) => q.eq("active", true),
      order: ["id"],
    });
    return rows.sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));
  }
  const ids = [...new Set(scope.ids)];
  const rows: SafeStaff[] = [];
  // Small batches avoid oversized PostgREST query strings.
  for (let i = 0; i < ids.length; i += 100) {
    rows.push(
      ...(await pagedSelect<SafeStaff>("profiles", SAFE_COLUMNS, {
        client,
        filter: (q) => q.in("id", ids.slice(i, i + 100)),
        order: ["id"],
      })),
    );
  }
  return rows;
}
