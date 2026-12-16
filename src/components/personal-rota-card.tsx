import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CalendarRange } from "lucide-react";
import { Card } from "@/components/ui/card";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { useAuth } from "@/lib/auth-context";
import { formatShortDayMonthGB } from "@/lib/utils";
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

export function PersonalRotaCard({ summary }: { summary: ReturnType<typeof usePersonalDates> }) {
  const { data, error, isPending, refetch } = summary;
  return (
    <Card className="min-w-0 space-y-2 p-3 sm:p-5">
      <Link
        to="/me"
        className="flex min-h-9 items-center gap-2 text-base font-semibold hover:underline"
      >
        <span className="flex size-8 items-center justify-center rounded-md bg-primary/10 text-primary dark:text-cyan-200">
          <CalendarRange className="size-4" aria-hidden />
        </span>
        My rota
        <ArrowUpRight className="ml-auto size-4" aria-hidden />
      </Link>
      {error && (
        <QueryErrorNotice
          stale={!!data}
          what="your rota"
          error="Check CLWRota."
          onRetry={() => void refetch()}
        />
      )}
      {isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Checking your rota…
        </p>
      )}
      {data &&
        (!data.dates.length ? (
          <p className="text-sm text-muted-foreground">
            No duties listed in the next 14 days. Check CLWRota.
          </p>
        ) : (
          <div className="divide-y">
            {data.dates.map((day) => (
              <Link
                key={day.date}
                to="/me"
                search={{ date: day.date }}
                className="block rounded-sm py-1.5 text-sm [overflow-wrap:anywhere] hover:bg-muted/70"
              >
                <span className="block text-xs font-medium text-muted-foreground">
                  {day.today ? "Today" : "Next recorded date"} · {formatShortDayMonthGB(day.date)}
                </span>
                <span className="font-medium">{day.slots.join(" · ")}</span>
              </Link>
            ))}
          </div>
        ))}
    </Card>
  );
}
