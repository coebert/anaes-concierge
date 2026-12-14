import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { drainPages } from "@/lib/paged-fetch-core";
import { generatorSeed } from "@/features/rota-generator/source-model.js";
import { addDays } from "@/features/rota-checker/time.js";
import { loadRequests } from "@/features/rota-requests/service.server";
export async function loadLiveGeneratorSeed(
  client: SupabaseClient<Database>,
  roles: ReadonlySet<string>,
  data: { from: string; to: string },
) {
  if (!roles.has("admin") && !roles.has("rota_coordinator"))
    throw Error("Forbidden: rota coordinator access required");
  const profiles = await drainPages(
    (from, to) =>
      client
        .from("profiles")
        .select("id,full_name,grade,active,left_at,start_date,rotation_end_date,ltft_days_off")
        .eq("grade", "trainee")
        .eq("active", true)
        .is("left_at", null)
        .order("id")
        .range(from, to),
    { maxRows: 200, label: "generator.trainees" },
  );
  const ids = profiles.map((p) => p.id);
  if (!ids.length) return generatorSeed([], [], [], data.from, data.to, false);
  const [allowances, leave, planning] = await Promise.all([
    drainPages(
      (from, to) =>
        client
          .from("leave_allowances")
          .select("id,staff_id,leave_year_start,ltft_fraction")
          .in("staff_id", ids)
          .order("id")
          .range(from, to),
      { maxRows: 5000, label: "generator.allowances" },
    ),
    drainPages(
      (from, to) =>
        client
          .from("leave_requests")
          .select("id,staff_id,type,status,start_date,end_date")
          .in("staff_id", ids)
          .in("status", ["approved", "pending"])
          .lte("start_date", addDays(data.to, 3))
          .gte("end_date", addDays(data.from, -14))
          .order("id")
          .range(from, to),
      { maxRows: 5000, label: "generator.leave" },
    ),
    loadRequests(client, ids, addDays(data.from, -14), addDays(data.to, 3)),
  ]);
  return generatorSeed(profiles, allowances, leave, data.from, data.to, false, planning);
}
