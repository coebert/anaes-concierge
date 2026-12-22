import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Moon,
  RefreshCw,
  Search,
  Sun,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageLoading } from "@/components/loading";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { listActiveStaffSafe } from "@/features/staff/staff-directory.functions";
import {
  dailyLists,
  gradeNames,
  type dashboardClock,
  type Shift,
  type ShiftEntry,
} from "@/features/duties/daily-lists";
import { nightReports } from "@/features/duties/night-roles";
import { DailyNightRoles } from "@/components/night-roles";
import { dayAssignments } from "@/features/duties/day-assignments";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { cn, formatDateWithWeekdayGB, formatShortDayMonthGB } from "@/lib/utils";
import { useNameSortDirection } from "@/lib/name-sort";

export function TodayInHospital({ clock }: { clock: ReturnType<typeof dashboardClock> }) {
  const [picked, setPicked] = useState<string>();
  const [period, setPeriod] = useState<"day" | "late">();
  const [search, setSearch] = useState("");
  const date = picked ?? clock.today;
  const late = period ? period === "late" : clock.late;
  const previous = addDaysIso(date, -1);
  const next = addDaysIso(date, 1);
  const isToday = date === clock.today;
  const handover = isToday && clock.morning;
  const start = late || handover ? previous : date;
  const queryClient = useQueryClient();
  const listStaff = useServerFn(listActiveStaffSafe);
  const rota = useQuery(dayAssignments(date));
  const staff = useQuery({
    queryKey: ["staff-active-safe"],
    queryFn: () => listStaff(),
    staleTime: 300000,
    refetchInterval: 300000,
    retry: false,
  });
  const refreshing = rota.isFetching || staff.isFetching;
  const refresh = () => {
    void rota.refetch();
    void staff.refetch();
    void queryClient.invalidateQueries({ queryKey: ["week-evidence", start, date] });
  };
  function move(to: string) {
    setPicked(to === clock.today ? undefined : to);
  }
  const order = useNameSortDirection();
  const ready = !!rota.data && !!staff.data;
  // dailyLists uses the current sort preference through compareBySurname.
  const lists = useMemo(() => {
    void order;
    return dailyLists(rota.data ?? [], staff.data ?? [], date, search);
  }, [rota.data, staff.data, date, search, order]);
  const roleRows = useMemo(() => {
    const dates = handover ? [previous, date] : late ? [date, previous] : [date];
    return nightReports(dates, rota.data ?? [], new Map((staff.data ?? []).map((p) => [p.id, p])));
  }, [rota.data, staff.data, previous, date, late, handover]);
  const day: Shift[] = ["am", "pm"];
  const night: Shift[] =
    isToday && clock.morning ? ["handover", "eve", "night"] : ["eve", "night", "handover"];
  const shown = late ? night : day;
  const matches = shown.some((s) => lists[s].length);
  const otherMatches = (late ? day : night).some((s) => lists[s].length);
  const titles: Record<Shift, string> = {
    am: "Morning",
    pm: "Afternoon",
    eve: "Evening",
    night: "Night starting " + formatShortDayMonthGB(date),
    handover: "Night ending " + formatShortDayMonthGB(date),
  };
  return (
    <Card>
      <CardHeader className="gap-3 space-y-0 p-4 pb-3 sm:p-5 sm:pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg">Daily rota</CardTitle>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-10 px-2 text-primary dark:text-cyan-200"
              asChild
            >
              <Link to="/calendar" search={{ date, view: "day", late: late || undefined }}>
                Full rota <ArrowUpRight aria-hidden />
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-10"
              aria-label="Refresh daily rota"
              onClick={refresh}
              disabled={refreshing}
            >
              <RefreshCw aria-hidden className={cn(refreshing && "motion-safe:animate-spin")} />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 lg:gap-3">
          <div className="flex w-full items-center justify-between gap-1 sm:w-auto">
            <Button
              size="icon"
              variant="outline"
              className="size-10 shrink-0"
              aria-label="Previous day"
              onClick={() => move(previous)}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <div
              aria-live="polite"
              aria-atomic="true"
              className="relative min-w-0 rounded px-1 text-center text-sm font-semibold tabular-nums focus-within:ring-2 focus-within:ring-ring sm:min-w-40"
            >
              {isToday && (
                <span className="block text-xs text-primary dark:text-cyan-200">Today</span>
              )}
              <time dateTime={date}>
                {formatDateWithWeekdayGB(date)}{" "}
                <CalendarDays aria-hidden className="inline size-4 text-primary" />
              </time>
              <input
                type="date"
                aria-label="Choose daily rota date"
                value={date}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker?.();
                  } catch {
                    /* Native fallback on embedded browsers. */
                  }
                }}
                onChange={(e) => {
                  if (isValidIsoDate(e.target.value)) move(e.target.value);
                }}
              />
            </div>
            <Button
              size="icon"
              variant="outline"
              className="size-10 shrink-0"
              aria-label="Next day"
              onClick={() => move(next)}
            >
              <ChevronRight aria-hidden />
            </Button>
            {!isToday && (
              <Button
                size="sm"
                variant="secondary"
                className="h-10 px-2"
                onClick={() => {
                  setPicked(undefined);
                  setPeriod(undefined);
                }}
              >
                Today
              </Button>
            )}
          </div>
          <div
            className="grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:grid-cols-[auto_1fr] gap-1 rounded-lg bg-muted p-1 sm:w-auto"
            role="group"
            aria-label="Sessions"
          >
            {(["day", "late"] as const).map((p) => {
              const active = (p === "late") === late;
              const Icon = p === "late" ? Moon : Sun;
              return (
                <Button
                  key={p}
                  variant="ghost"
                  className={cn(
                    "min-h-10 h-auto gap-1.5 whitespace-normal px-1 text-xs sm:px-4 sm:text-sm",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground dark:bg-cyan-200 dark:text-slate-950"
                      : "text-muted-foreground",
                  )}
                  aria-pressed={active}
                  onClick={() => setPeriod(p)}
                >
                  <Icon aria-hidden />
                  {p === "late" ? "Evening & night" : "Daytime"}
                </Button>
              );
            })}
          </div>
          <div className="relative w-full lg:min-w-56 lg:flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearch("");
              }}
              aria-label="Find a name, duty or theatre"
              placeholder="Name, duty or theatre"
              className="h-10 px-10"
            />
            {search && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Clear search"
                className="absolute right-0 top-0 size-10"
                onClick={() => setSearch("")}
              >
                <X aria-hidden />
              </Button>
            )}
          </div>
        </div>
        <RotaWeekEvidence start={start} end={date} />
        {ready && !rota.error && !staff.error && <DailyNightRoles nights={roleRows} date={date} />}
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0 sm:p-5 sm:pt-0">
        {(rota.error || staff.error) && (
          <QueryErrorNotice
            stale={ready}
            error="Please check CLWRota."
            what="the daily rota"
            onRetry={refresh}
          />
        )}
        {!ready ? (
          !rota.error && !staff.error && <PageLoading />
        ) : !matches ? (
          <div className="rounded-lg border border-dashed p-4 text-sm" role="status">
            {search.trim()
              ? "No matches in these sessions."
              : "No clinical duties recorded for these sessions. Check CLWRota."}
            {otherMatches && (
              <Button
                variant="link"
                className="h-auto whitespace-normal px-1 py-2"
                onClick={() => setPeriod(late ? "day" : "late")}
              >
                {late ? "Show daytime" : "Show evening & night"}
              </Button>
            )}
          </div>
        ) : (
          <div className={cn("grid items-start gap-3", late ? "lg:grid-cols-3" : "md:grid-cols-2")}>
            {shown.map((slot) => (
              <SessionColumn
                key={slot + date}
                title={titles[slot]}
                date={date}
                late={late}
                note={
                  slot === "handover"
                    ? "From " + formatShortDayMonthGB(previous)
                    : slot === "night"
                      ? "Into " + formatShortDayMonthGB(next)
                      : undefined
                }
                entries={lists[slot]}
                filtered={!!search.trim()}
              />
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Clinical assignments in UK time. Check attendance and any gaps with the team.
        </p>
      </CardContent>
    </Card>
  );
}

function SessionColumn({
  title,
  date,
  note,
  entries,
  late,
  filtered,
}: {
  title: string;
  date: string;
  note?: string;
  entries: ShiftEntry[];
  late: boolean;
  filtered: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  // Keep every grade and the separate New Hall group visible on a busy day.
  const groupKey = (entry: ShiftEntry) =>
    (entry.newHall ? "nhh/" : "main/") + (entry.grade ?? "unknown");
  const seen = new Map<string, number>();
  const preview = entries.filter((entry) => {
    const key = groupKey(entry);
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count < 3;
  });
  const limited = !late && !filtered && entries.length > 8 && preview.length < entries.length;
  const visible = limited && !expanded ? preview : entries;
  return (
    <section className="min-w-0 rounded-lg border">
      <div className={cn("rounded-t-lg px-3 py-2", note ? "bg-indigo-500/10" : "bg-muted/70")}>
        <h3 className="flex items-center justify-between gap-2 text-sm font-semibold">
          {title}
          <span className="shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground">
            {new Set(entries.map((e) => e.id)).size} {filtered ? "matched" : "listed"}
          </span>
        </h3>
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
      </div>
      {entries.length === 0 ? (
        <p className="p-3 text-sm text-muted-foreground">
          {filtered ? "No matches" : "No entries recorded"}
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {visible.map((entry, i) => {
            const prev = visible[i - 1];
            const grade = gradeNames[entry.grade ?? "unknown"];
            return (
              <li
                key={entry.id + String(entry.newHall)}
                className="px-3 py-2 [overflow-wrap:anywhere]"
              >
                {entry.newHall && !prev?.newHall && (
                  <h4 className="mb-1 font-semibold text-primary dark:text-cyan-200">
                    New Hall Hospital
                  </h4>
                )}
                {(!prev || prev.grade !== entry.grade || prev.newHall !== entry.newHall) && (
                  <div className="mb-1 text-xs font-medium text-muted-foreground">
                    {grade}
                    {limited && !expanded && " · " + seen.get(groupKey(entry))}
                  </div>
                )}
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span>
                    {entry.name ? (
                      <Link
                        to="/calendar/staff/$staffId"
                        params={{ staffId: entry.id }}
                        search={{ date, focus: date, view: "day", late: late || undefined }}
                        className="font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-current dark:text-cyan-100 dark:decoration-cyan-200/50"
                      >
                        {entry.name}
                      </Link>
                    ) : (
                      <span className="font-medium">Name unavailable</span>
                    )}
                    {entry.level && entry.level !== "Consultant" && (
                      <span className="ml-1.5 text-xs text-muted-foreground">{entry.level}</span>
                    )}
                  </span>
                  <span className="text-xs font-medium">{entry.duties.join(" · ")}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {limited && (
        <Button
          variant="ghost"
          className="h-10 w-full border-t text-primary dark:text-cyan-200"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer" : "Show all " + entries.length + " entries"}
        </Button>
      )}
    </section>
  );
}
