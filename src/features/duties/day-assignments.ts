import { queryOptions } from "@tanstack/react-query";
import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso } from "@/features/leave/leave-count";
import type { DayAssignment } from "./daily-lists";

// The coordinator summary and the finder share the same dated snapshot.
// Left joins keep assignments visible even without a theatre record.
export function dayAssignments(date: string) {
  return queryOptions({
    queryKey: ["assignments", "dashboard", date],
    queryFn: () =>
      pagedSelect<DayAssignment>(
        "rota_assignments",
        "id,session_date,session,staff_id,duty_type,role_on_list,theatre_session_id,list:theatre_sessions(theatre:theatres(name))",
        {
          filter: (q) =>
            q
              .gte("session_date", addDaysIso(date, -1))
              .lte("session_date", date)
              .or("session_date.eq." + date + ",session.eq.night"),
          order: ["session_date", "id"],
          source: "daily assignments",
        },
      ),
    retry: false,
    staleTime: 30000,
    refetchInterval: 300000,
  });
}
