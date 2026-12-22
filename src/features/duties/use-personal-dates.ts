import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso } from "@/features/leave/leave-count";
import {
  personalDates,
  personalOverlaps,
  type PersonalAssignment,
} from "@/features/duties/personal-dates";

export function usePersonalDates(today: string) {
  const { user } = useAuth();
  const leave = useQuery({
    queryKey: ["staff-leave", user?.id, "personal-dates", today],
    enabled: !!user?.id,
    refetchInterval: 300000,
    retry: false,
    queryFn: () =>
      pagedSelect<import("./display").RotaLeave>(
        "leave_requests",
        "start_date,end_date,status,half_day_start,half_day_end",
        {
          filter: (q) =>
            q
              .eq("staff_id", user!.id)
              .eq("status", "approved")
              .lte("start_date", addDaysIso(today, 14))
              .gte("end_date", today),
          order: ["start_date", "id"],
        },
      ),
  });
  const assignments = useQuery({
    queryKey: ["assignments", "personal-dates", user?.id, today],
    enabled: !!user?.id,
    refetchInterval: 300000,
    retry: false,
    queryFn: async () => {
      const rows = await pagedSelect<PersonalAssignment>(
        "rota_assignments",
        "id,session_date,session,duty_type,list:theatre_sessions(theatre:theatres(name))",
        {
          filter: (q) =>
            q
              .eq("staff_id", user!.id)
              .gte("session_date", addDaysIso(today, -1))
              .lte("session_date", addDaysIso(today, 13))
              .or("session_date.gte." + today + ",session.eq.night"),
          order: ["session_date", "id"],
        },
      );
      return { ...personalDates(rows, today, true), rows };
    },
  });
  const overlaps =
    assignments.data && leave.data && !leave.error && !assignments.error
      ? personalOverlaps(assignments.data.rows, leave.data, today)
      : [];
  return {
    data: assignments.data,
    error: assignments.error,
    isPending: assignments.isPending,
    refetch: assignments.refetch,
    leave,
    overlaps,
  };
}
