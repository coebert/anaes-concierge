import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ChevronLeft, ChevronRight, CalendarDays, Search } from "lucide-react";
import { cn, formatDateWithWeekdayGB } from "@/lib/utils";
import { gradeLabel } from "@/features/leave/tabs/shared";
import { matchesName } from "@/features/leave/department-leave";
import type { ForecastDay } from "@/features/audit/leave-forecast";
import { shiftMonth } from "@/features/audit/leave-forecast";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Link } from "@tanstack/react-router";

function partLabel(parts: Set<"am" | "pm">) {
  return parts.size === 2
    ? "Full day"
    : parts.has("am")
      ? "AM only"
      : parts.has("pm")
        ? "PM only"
        : "Check half days";
}
function chip(type: string, status: string) {
  if (status === "pending") return "bg-amber-100 text-amber-950 border-dashed border-amber-500";
  switch (type) {
    case "annual":
      return "bg-emerald-100 text-emerald-950 border-emerald-300";
    case "sick":
      return "bg-rose-100 text-rose-950 border-rose-300";
    case "professional":
      return "bg-sky-100 text-sky-950 border-sky-300";
    case "study":
      return "bg-violet-100 text-violet-950 border-violet-300";
    default:
      return "bg-muted text-foreground border-border";
  }
}
export function DayBreakdown({
  day,
  close,
  description,
}: {
  day: ForecastDay;
  close: () => void;
  description: string;
}) {
  const [part, setPart] = useState<"am" | "pm" | "all">("all");
  const [query, setQuery] = useState("");
  const rows = day.items.filter(
    (item) => (part === "all" || item.parts.has(part)) && matchesName(item.name, query),
  );
  const people = new Set(rows.filter((r) => r.parts.size).map((r) => r.row.staff_id)).size;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-lg gap-3 overflow-y-auto p-4 sm:p-6">
        <DialogHeader className="pr-7 text-left">
          <DialogTitle>{formatDateWithWeekdayGB(day.date)}</DialogTitle>
          <DialogDescription>
            {description} · {day.people} {day.people === 1 ? "person" : "people"} · {day.total}{" "}
            staff-days
          </DialogDescription>
        </DialogHeader>
        <div role="group" aria-label="Leave session" className="grid grid-cols-3 gap-1">
          {(["all", "am", "pm"] as const).map((p) => (
            <Button
              key={p}
              aria-pressed={p === part}
              variant={p === part ? "default" : "outline"}
              className="h-11 px-1"
              onClick={() => setPart(p)}
            >
              {p === "all" ? "All" : p.toUpperCase()} · {p === "all" ? day.people : day[p]}
            </Button>
          ))}
        </div>
        {day.ambiguous > 0 && (
          <p role="alert" className="rounded border border-amber-400 p-2 text-sm">
            Check half days on {day.ambiguous} request(s). These are shown under All and excluded
            from totals.
          </p>
        )}
        {day.items.length > 0 && (
          <div className="relative">
            <Search className="absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              aria-label="Find a staff member"
              placeholder="Find a staff member"
              value={query}
              className="h-10 pl-9"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}
        <p className="text-sm text-muted-foreground" role="status">
          {rows.length
            ? people +
              (people === 1 ? " person" : " people") +
              " · " +
              rows.length +
              (rows.length === 1 ? " request" : " requests")
            : day.items.length
              ? "No requests match these filters."
              : "No leave recorded for these filters."}
        </p>
        {!!rows.length && (
          <ul aria-label="Leave on this date" className="divide-y">
            {rows.map(({ row, name, grade, parts }) => (
              <li
                key={row.id}
                className="flex flex-wrap items-start justify-between gap-1.5 py-3 text-sm"
              >
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div className="font-semibold">{name}</div>
                  <div className="text-xs text-muted-foreground">
                    {gradeLabel(grade)} ·{" "}
                    <span className="capitalize">{row.type.replaceAll("_", " ")}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>{partLabel(parts)}</span>
                  <Badge variant="outline" className={cn("capitalize", chip(row.type, row.status))}>
                    {row.status}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Overlapping requests count once per person and session. Pending requests still await a
          decision.
        </p>
        <Button variant="outline" asChild className="min-h-11">
          <Link to="/calendar" search={{ view: "day", date: day.date }}>
            Open this day on the rota
          </Link>
        </Button>
      </DialogContent>
    </Dialog>
  );
}

type Props = {
  month: string;
  today: string;
  days: ForecastDay[];
  onChange: (month: string) => void;
  show: (date: string) => void;
  description: string;
  notice?: React.ReactNode;
};
export function LeaveMonthlyCalendar({
  month,
  today,
  days,
  onChange,
  show,
  description,
  notice,
}: Props) {
  const title = new Date(month + "T12:00:00Z").toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <Card className="min-w-0">
      <CardHeader className="space-y-2 p-3 sm:p-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarDays className="size-4" aria-hidden />
          Monthly leave calendar
        </CardTitle>
        <CardDescription>
          {description}. Select a date to see everyone, their sessions and approval status.
        </CardDescription>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            className="size-10"
            onClick={() => onChange(shiftMonth(month, -1))}
            aria-label="Previous month"
          >
            <ChevronLeft />
          </Button>
          <div aria-live="polite" className="min-w-32 text-center text-sm font-semibold">
            {title}
          </div>
          <Button
            variant="outline"
            size="icon"
            className="size-10"
            onClick={() => onChange(shiftMonth(month, 1))}
            aria-label="Next month"
          >
            <ChevronRight />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="min-h-10"
            onClick={() => onChange(shiftMonth(today, 0))}
          >
            This month
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-2 pt-0 sm:p-5 sm:pt-0">
        {notice ?? (
          <>
            <p className="mb-3 px-1 text-xs text-muted-foreground">
              Daily totals show people with leave in either session. A dashed amber border marks a
              pending request.
            </p>
            <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
                <div key={w} className="pb-1 text-center text-xs text-muted-foreground">
                  {w}
                </div>
              ))}
              {days.map((d) => {
                const pending = d.items.some((i) => i.row.status === "pending");
                const unique = [
                  ...new Map(
                    d.items.filter((i) => i.parts.size).map((i) => [i.row.staff_id, i]),
                  ).values(),
                ];
                const label =
                  formatDateWithWeekdayGB(d.date) +
                  ", " +
                  d.people +
                  " on leave, AM " +
                  d.am +
                  ", PM " +
                  d.pm +
                  (pending ? ", pending requests" : "") +
                  (d.ambiguous ? ", check half days" : "");
                return (
                  <button
                    type="button"
                    key={d.date}
                    aria-label={label}
                    aria-current={today === d.date ? "date" : undefined}
                    onClick={() => show(d.date)}
                    className={cn(
                      "flex min-h-16 min-w-0 flex-col items-stretch gap-1 rounded-md border p-0.5 text-left text-xs hover:bg-accent focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-24 sm:p-1.5",
                      d.date.slice(0, 7) !== month.slice(0, 7)
                        ? "bg-muted/40 text-muted-foreground"
                        : d.people
                          ? "bg-primary/5"
                          : "bg-card",
                      pending && "border-dashed border-amber-500",
                      today === d.date && "ring-2 ring-inset ring-primary",
                    )}
                  >
                    <span className="flex flex-col items-center justify-between gap-1 sm:flex-row">
                      <span className="font-medium">{Number(d.date.slice(-2))}</span>
                      {!!d.people && (
                        <span className="min-w-5 rounded bg-primary px-1 py-0.5 text-center font-semibold text-primary-foreground">
                          {d.people}
                        </span>
                      )}
                    </span>
                    {d.ambiguous > 0 && (
                      <span className="text-center font-bold text-destructive">!</span>
                    )}
                    <span className="hidden space-y-0.5 lg:block">
                      {unique.slice(0, 3).map(({ name, row }) => (
                        <span
                          key={row.staff_id}
                          className={cn(
                            "block truncate rounded border px-1 text-[11px] leading-5",
                            chip(row.type, row.status),
                          )}
                        >
                          {name}
                        </span>
                      ))}
                      {unique.length > 3 && (
                        <span className="block text-xs text-muted-foreground">
                          +{unique.length - 3} more
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
