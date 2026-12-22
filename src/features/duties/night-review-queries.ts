import { queryOptions } from "@tanstack/react-query";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { pagedSelect } from "@/lib/paged-select";
import { chunkIds } from "@/lib/supabase-chunked";
import type { NightDuty, NightLeave } from "./night-roles";

// Coordinator overview only. No leave categories or notes are needed.
export const nightDuties = (start: string, end: string) =>
  queryOptions({
    queryKey: ["assignments", "night-review", start, end],
    retry: false,
    refetchInterval: 300000,
    queryFn: () =>
      pagedSelect<NightDuty>("rota_assignments", "id,staff_id,session_date,session,duty_type", {
        filter: (q) =>
          q
            .eq("session", "night")
            .in("duty_type", ["sho_oncall", "registrar_oncall"])
            .gte("session_date", start)
            .lte("session_date", end),
        order: ["session_date", "id"],
      }),
  });

export function nightLeave(start: string, end: string, rows: NightDuty[] | undefined) {
  const ids = [...new Set((rows ?? []).map((r) => r.staff_id).filter(Boolean))].sort();
  return queryOptions({
    queryKey: ["staff-leave", "night-review", start, end, ids],
    enabled: !!rows,
    retry: false,
    refetchInterval: 300000,
    queryFn: async () => {
      const result: NightLeave[] = [];
      for (const part of chunkIds(ids)) {
        const batch = await pagedSelect<NightLeave>(
          "leave_requests",
          "staff_id,start_date,end_date,half_day_start,half_day_end,status",
          {
            filter: (q) =>
              q
                .eq("status", "approved")
                .in("staff_id", part)
                .lte("start_date", addDaysIso(end, 1))
                .gte("end_date", start),
            order: ["start_date", "id"],
          },
        );
        if (
          batch.some(
            (l) =>
              !l.staff_id ||
              !isValidIsoDate(l.start_date) ||
              !isValidIsoDate(l.end_date) ||
              l.end_date < l.start_date ||
              !leaveHalvesOn(l, l.start_date).size,
          )
        )
          throw Error("Check leave dates and staff details.");
        result.push(...batch);
      }
      return result;
    },
  });
}
