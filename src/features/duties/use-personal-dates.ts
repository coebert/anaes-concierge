import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso } from "@/features/leave/leave-count";
import { personalDates, type PersonalAssignment } from "@/features/duties/personal-dates";

export function usePersonalDates(today: string) {
  const { user } = useAuth();
  return useQuery({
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
      return personalDates(rows, today);
    },
  });
}
