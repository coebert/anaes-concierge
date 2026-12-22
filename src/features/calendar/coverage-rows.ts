import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { drainPages } from "@/lib/paged-fetch-core";
// Called only behind the server's administrator check. Do not fetch private contact or feed fields.
export async function loadCoverageRows(
  client: SupabaseClient<Database>,
  start: string,
  end: string,
) {
  const [profiles, assignments] = await Promise.all([
    drainPages<{ id: string; full_name: string | null; active: boolean }>(
      (from, to) =>
        client.from("profiles").select("id,full_name,active").order("id").range(from, to),
      { label: "Calendar staff" },
    ),
    drainPages<{ staff_id: string | null; session_date: string }>(
      (from, to) =>
        client
          .from("rota_assignments")
          .select("staff_id,session_date")
          .gte("session_date", start)
          .lte("session_date", end)
          .order("session_date")
          .order("id")
          .range(from, to),
      { label: "Calendar assignments" },
    ),
  ]);
  return { profiles, assignments };
}
