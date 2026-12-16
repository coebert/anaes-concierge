import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CalendarRange, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { formatShortDayMonthGB } from "@/lib/utils";

import type { usePersonalDates } from "@/features/duties/use-personal-dates";

export function PersonalRotaCard({ summary }: { summary: ReturnType<typeof usePersonalDates> }) {
  const { data, error, isPending, refetch } = summary;
  return (
    <Card className="min-w-0 space-y-1 p-3 max-sm:col-span-full sm:p-5">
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
                className="flex items-center justify-between gap-2 rounded-sm py-1.5 text-sm [overflow-wrap:anywhere] hover:bg-muted/70"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-muted-foreground">
                    {day.today ? "Today" : "Next recorded date"} · {formatShortDayMonthGB(day.date)}
                  </span>
                  {day.slots.map((slot) => (
                    <span key={slot} className="block font-medium">
                      {slot}
                    </span>
                  ))}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            ))}
          </div>
        ))}
    </Card>
  );
}
