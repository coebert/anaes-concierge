import { useLondonToday } from "@/hooks/use-london-today";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { loadStaffMonth, validStaffId } from "@/features/calendar/staff-month";
import { calendarDate } from "@/features/calendar/navigation";
import CalendarSession from "@/features/calendar/CalendarSession";
import { isoWeekStart } from "@/features/clwrota/week-status-core";
import { addDaysIso } from "@/features/leave/leave-count";
import { londonDateISO, toISODateLocal } from "@/lib/utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Layers,
  Moon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoading } from "@/components/loading";
import { StatCard } from "@/components/stat-card";
import { StaffWeekView } from "@/components/rota-views";
import { CurrentPatternCard } from "@/components/current-pattern-card";
import { cn, formatMonthYearGB, formatShortDayMonthGB } from "@/lib/utils";
import {
  listSpecialtySessions,
  type SpecialtySession,
} from "@/features/analytics/specialty-workload";

export const Route = createFileRoute("/_authenticated/calendar/staff/$staffId")({
  validateSearch: (raw: Record<string, unknown>): { focus?: string } => ({
    focus: calendarDate(raw.focus),
  }),
  head: () => ({
    meta: [
      { title: "Staff rota calendar — Salisbury Anaesthetics Rota" },
      {
        name: "description",
        content:
          "Month-by-month view of a staff member's rota sessions, on-calls, weekend dates and CLWRota programmed activity values.",
      },
      { property: "og:title", content: "Staff rota calendar" },
      {
        property: "og:description",
        content: "Review recorded duties, leave and PA estimates for a member of staff.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StaffCalendarPage,
});

const SESSION_ORDER: Record<string, number> = { am: 0, pm: 1, eve: 2, night: 3 };

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function monthStart(month: string) {
  return `${month}-01`;
}

function monthEnd(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function friendlyMonth(month: string) {
  return formatMonthYearGB(new Date(`${month}-01T12:00:00Z`), "UTC");
}

function friendlyDay(iso: string) {
  return formatShortDayMonthGB(iso);
}

function StaffCalendarPage() {
  const params = Route.useParams();
  const staffId = params.staffId.toLowerCase();
  const navigate = Route.useNavigate();
  const { date, view: globalView, late, focus } = Route.useSearch();
  const today = useLondonToday();
  const focusDate = focus ?? date ?? today;
  const month = focusDate.slice(0, 7);
  const start = monthStart(month);
  const end = monthEnd(month);
  function selectDate(next: string) {
    if (calendarDate(next))
      void navigate({
        params,
        search: { date, view: globalView, late, focus: next },
        replace: true,
        resetScroll: false,
      });
  }
  function setMonth(value: string) {
    selectDate(value === londonDateISO().slice(0, 7) ? londonDateISO() : monthStart(value));
  }
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["staff-rota-calendar", staffId, start, end],
    queryFn: () => loadStaffMonth(staffId, start, end),
    retry: false,
    enabled: validStaffId(staffId),
  });

  const view = useMemo(() => {
    if (!data) return null;
    const nameById = new Map(data.profiles.map((p) => [p.id, p.full_name || "Unknown"]));
    const selected = data.profiles.find((p) => p.id === staffId);
    const sessions = listSpecialtySessions(data.rows, data.rules)
      .filter((s) => s.staff_id === staffId)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          (SESSION_ORDER[a.session] ?? 9) - (SESSION_ORDER[b.session] ?? 9) ||
          a.area.localeCompare(b.area),
      );

    const byDate = new Map<string, SpecialtySession[]>();
    const dates = new Set<string>();
    const onCallDates = new Set<string>();
    const weekendDates = new Set<string>();
    let recordedPas = 0;
    let estimatedPas = 0;

    for (const session of sessions) {
      const list = byDate.get(session.date) ?? [];
      list.push(session);
      byDate.set(session.date, list);
      dates.add(session.date);
      if (session.isOnCall) onCallDates.add(session.date);
      if (session.isWeekend) weekendDates.add(session.date);
      if (session.recordedPa !== null) recordedPas += session.creditedPa;
      else estimatedPas += session.creditedPa;
    }

    // Monday-first grid cells, including blanks before and after the month.
    const firstDow = new Date(`${start}T12:00:00Z`).getUTCDay();
    const leading = (firstDow + 6) % 7;
    const cells: Array<{ iso: string; inMonth: boolean }> = [];
    for (let i = leading; i > 0; i--) cells.push({ iso: addDaysIso(start, -i), inMonth: false });
    for (let d = start; d <= end; d = addDaysIso(d, 1)) cells.push({ iso: d, inMonth: true });
    while (cells.length % 7 !== 0)
      cells.push({ iso: addDaysIso(cells[cells.length - 1].iso, 1), inMonth: false });

    return {
      selected,
      nameById,
      byDate,
      cells,
      totals: {
        days: dates.size,
        sessions: sessions.filter((s) => !s.isOnCall).length,
        onCalls: onCallDates.size,
        weekendDays: weekendDates.size,
        recordedPas: round2(recordedPas),
        estimatedPas: round2(estimatedPas),
        totalPas: round2(recordedPas + estimatedPas),
      },
    };
  }, [data, end, staffId, start]);

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/calendar" search={{ date, view: globalView, late }}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          Back to global calendar
        </Link>
      </Button>

      {!validStaffId(staffId) ? (
        <p role="alert">This staff link is invalid. Choose a name from the global calendar.</p>
      ) : (
        <>
          <Card>
            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight">
                    {(!error && view?.selected?.full_name) || "Staff member"} — rota calendar
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Rota for {friendlyMonth(month)}. Select a date to see that week’s duties and
                    leave.
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-1.5 max-sm:[&>button]:flex-1 max-sm:[&>div]:w-full">
                  <div className="space-y-1">
                    <Label htmlFor="staff-calendar-month">Month</Label>
                    <Input
                      id="staff-calendar-month"
                      type="month"
                      value={month}
                      onChange={(e) => e.target.value && setMonth(e.target.value)}
                      className="min-h-11 w-full min-w-0"
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 px-2"
                    onClick={() => setMonth(shiftMonth(month, -1))}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 px-2"
                    onClick={() => selectDate(londonDateISO())}
                  >
                    This month
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 px-2"
                    onClick={() => setMonth(shiftMonth(month, 1))}
                  >
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>

              <RotaWeekEvidence start={start} end={end} />
              {error ? (
                <QueryErrorNotice
                  what="this staff calendar"
                  error="Check the selected person and month, then try again."
                  onRetry={() => void refetch()}
                />
              ) : isLoading ? (
                <PageLoading />
              ) : view ? (
                <>
                  <div className="grid grid-cols-2 gap-2 xl:grid-cols-4 [&_.truncate]:whitespace-normal [&_.truncate]:overflow-visible max-lg:[&_svg]:hidden max-lg:[&_.shrink-0]:hidden max-lg:[&_.p-4]:p-3">
                    <StatCard
                      label="Duty dates"
                      value={view.totals.days}
                      hint={`${view.totals.sessions} daytime session${view.totals.sessions === 1 ? "" : "s"}`}
                      icon={CalendarDays}
                    />
                    <StatCard
                      label="Evening / night"
                      value={view.totals.onCalls}
                      hint="Distinct start dates"
                      icon={Moon}
                      tone="info"
                    />
                    <StatCard
                      label="Weekend dates"
                      value={view.totals.weekendDays}
                      hint="Saturday or Sunday work"
                      icon={CalendarClock}
                      tone="warning"
                    />
                    <StatCard
                      label="Total PAs"
                      value={view.totals.totalPas}
                      hint={`${view.totals.recordedPas} recorded · ${view.totals.estimatedPas} estimated`}
                      icon={Layers}
                      tone={view.totals.estimatedPas > 0 ? "warning" : "success"}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">{friendlyMonth(month)}</h2>
                    <Button asChild variant="outline" className="min-h-11">
                      <a href="#week-detail">Week from {friendlyDay(isoWeekStart(focusDate))}</a>
                    </Button>
                  </div>
                  {view.totals.days === 0 && (
                    <p role="status" className="rounded-lg bg-muted p-3 text-sm">
                      No entries recorded for this month. Check CLWRota before assuming time off.
                    </p>
                  )}
                  <div className="@container">
                    <div className="grid gap-2 @[60rem]:grid-cols-7 @[60rem]:gap-0 @[60rem]:overflow-hidden @[60rem]:rounded-xl @[60rem]:border text-sm">
                      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                        <div
                          key={day}
                          className="hidden border-b bg-muted px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground @[60rem]:block"
                        >
                          {day}
                        </div>
                      ))}
                      {view.cells.map((cell) => {
                        const entries = view.byDate.get(cell.iso) ?? [];
                        const dayTotal = round2(entries.reduce((sum, s) => sum + s.creditedPa, 0));
                        const active = cell.iso === focusDate;
                        const isWeekend = [0, 6].includes(
                          new Date(cell.iso + "T12:00:00Z").getUTCDay(),
                        );
                        return (
                          <div
                            key={cell.iso}
                            className={cn(
                              "min-w-0 rounded-lg border p-2 @[60rem]:block @[60rem]:min-h-32 @[60rem]:rounded-none @[60rem]:border-0 @[60rem]:border-b @[60rem]:border-r",
                              !entries.length && "hidden",
                              !cell.inMonth && "bg-muted/40 text-muted-foreground",
                              cell.inMonth && isWeekend && "bg-warning-muted/40",
                              active && "bg-primary/5 ring-2 ring-inset ring-primary",
                            )}
                          >
                            {cell.inMonth && (
                              <>
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                  <button
                                    type="button"
                                    aria-pressed={active}
                                    aria-label={"Show week containing " + friendlyDay(cell.iso)}
                                    className="min-h-11 rounded px-1 font-semibold text-primary underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                      selectDate(cell.iso);
                                      document.getElementById("week-detail")?.focus();
                                    }}
                                  >
                                    <span className="@[60rem]:hidden">{friendlyDay(cell.iso)}</span>
                                    <span className="hidden @[60rem]:inline">
                                      {Number(cell.iso.slice(8))}
                                    </span>
                                  </button>
                                  {entries.length > 0 && (
                                    <Badge variant="outline" className="text-[11px] tabular-nums">
                                      {dayTotal} PA
                                    </Badge>
                                  )}
                                </div>
                                <div className="grid gap-1.5 @md:grid-cols-2 @[60rem]:grid-cols-1">
                                  {entries.length === 0 && (
                                    <span className="text-xs text-muted-foreground">No entry</span>
                                  )}
                                  {entries.map((entry, index) => (
                                    <CalendarSession
                                      key={index}
                                      entry={entry}
                                      nameById={view.nameById}
                                    />
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                    “CLWRota PA” means the PA value stored on the imported CLWRota row. “Estimated”
                    means CLWRota did not store a value, so the department rota rules were used.
                    Weekend credit replaces the session or on-call credit rather than stacking on
                    top of it.
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <section
            id="week-detail"
            tabIndex={-1}
            className="scroll-mt-24 space-y-3 rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
          >
            <h2 className="font-semibold">
              Weekly duties and leave · {friendlyDay(isoWeekStart(focusDate))} –{" "}
              {friendlyDay(addDaysIso(isoWeekStart(focusDate), 6))}
            </h2>
            <StaffWeekView
              staffId={staffId}
              focusDate={focusDate}
              onWeekChange={(d) => selectDate(toISODateLocal(d))}
            />
          </section>
          <CurrentPatternCard staffId={staffId} />
        </>
      )}
    </div>
  );
}
