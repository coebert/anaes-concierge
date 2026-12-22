import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CalendarRange, ChevronRight, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { formatShortDayMonthGB, formatDateGB } from "@/lib/utils";
import type { usePersonalDates } from "@/features/duties/use-personal-dates";

export function PersonalRotaCard({ summary }: { summary: ReturnType<typeof usePersonalDates> }) {
  const { data, error, isPending, refetch, leave, overlaps } = summary;
  const [expanded, setExpanded] = useState(false);
  const dates = data?.dates ?? [];
  const initial = dates[0]?.today ? 2 : 1;
  const shown = expanded ? dates : dates.slice(0, initial);
  return (
    <Card className="min-w-0 space-y-1 p-3 max-sm:col-span-full sm:p-5">
      <Link
        to="/me"
        className="flex min-h-10 items-center gap-2 text-base font-semibold hover:underline"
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
      {!!data && !error && leave.error && (
        <QueryErrorNotice
          error="The duties below have not been checked against leave."
          what="approved leave"
          onRetry={() => void leave.refetch()}
        />
      )}
      {!!data && !error && leave.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          Checking approved leave…
        </p>
      )}
      {overlaps.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-warning/50 bg-warning-muted p-3 text-sm"
        >
          <strong className="flex items-start gap-1.5">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            Check duties against approved leave
          </strong>
          <p className="mt-1 text-xs">
            Both appear on your rota. Confirm cover with the rota team.
          </p>
          <ul className="mt-1 divide-y">
            {overlaps.map((x) => (
              <li key={x.id}>
                <Link
                  className="block py-2 text-xs font-medium underline underline-offset-2"
                  to="/me"
                  search={{ date: x.date }}
                >
                  {formatDateGB(x.date)} · {x.slot}
                  {x.dates.some((d) => d !== x.date) ? " · includes leave the next morning" : ""}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data &&
        (!dates.length ? (
          !error && (
            <p className="text-sm text-muted-foreground">
              No duties listed in the next 14 days. Check CLWRota.
            </p>
          )
        ) : (
          <div className="divide-y">
            {shown.map((day, index) => (
              <Link
                key={day.date}
                to="/me"
                search={{ date: day.date }}
                className="flex min-h-11 items-center justify-between gap-2 rounded-sm py-2 text-sm [overflow-wrap:anywhere] hover:bg-muted/70"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-muted-foreground">
                    {day.today ? "Today · " : index === initial - 1 ? "Next recorded date · " : ""}
                    {formatShortDayMonthGB(day.date)}
                  </span>
                  {day.slots.map((slot) => (
                    <span key={slot} className="block font-medium">
                      {slot}
                    </span>
                  ))}
                </span>
                <ChevronRight className="size-4 shrink-0" aria-hidden />
              </Link>
            ))}
            {dates.length > initial && (
              <Button
                variant="ghost"
                className="h-auto min-h-11 w-full whitespace-normal text-primary"
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded
                  ? "Show fewer dates"
                  : "Show all " + dates.length + " dates in the next 14 days"}
              </Button>
            )}
          </div>
        ))}
    </Card>
  );
}
