import { QueryErrorNotice } from "@/components/query-state-notice";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertTriangle,
  ArrowRight,
  CalendarIcon,
  CircleHelp,
  Clock,
  GraduationCap,
  Info,
  Users,
  X,
} from "lucide-react";
import type { DateRange } from "react-day-picker";
import { format, startOfMonth, startOfYear, subDays, subMonths, addDays } from "date-fns";
import { formatDateGB, cn } from "@/lib/utils";
import {
  getLastMinuteChangesAudit,
  type LastMinuteChangeRow,
  type StaffingGroup,
} from "@/features/audit/last-minute-changes.functions";
import { PageLoading } from "@/components/loading";
import { useLondonToday } from "@/hooks/use-london-today";
import { addDaysIso } from "@/features/leave/leave-count";
import { ChangeTimeline } from "@/features/audit/ChangeTimeline";
import { eventInBucket } from "@/features/audit/change-timeline";

export const Route = createFileRoute("/_authenticated/robustness/last-minute-changes")({
  head: () => ({ meta: [{ title: "Last-minute changes — Salisbury Anaesthetics Rota" }] }),
  validateSearch: (search: Record<string, unknown>) => ({
    period: search.period === "upcoming" ? ("upcoming" as const) : undefined,
  }),
  component: LastMinuteChangesPage,
  errorComponent: ({ error }) => (
    <div role="alert" className="p-4 text-sm text-destructive">
      {error instanceof Error ? error.message : String(error)}
    </div>
  ),
  notFoundComponent: () => <div className="p-4">Not found.</div>,
});

const GROUP_LABEL: Record<StaffingGroup, string> = {
  consultant: "Consultants",
  trainee: "Trainees",
  sas: "SAS doctors",
  anp: "ANPs",
  other: "Other",
  unknown: "Unknown grade",
};

type DrillFilter =
  | { kind: "date-range"; start: string; end: string }
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "action"; action: "insert" | "update" | "delete" }
  | { kind: "action-pair"; actions: Array<"insert" | "delete"> }
  | { kind: "group"; group: StaffingGroup }
  | { kind: "group-action"; group: StaffingGroup; action: "insert" | "update" | "delete" };

function describeFilter(f: DrillFilter): string {
  switch (f.kind) {
    case "none":
      return "";
    case "all":
      return "All last-minute changes";
    case "date-range":
      return f.start === f.end
        ? `Events for ${formatDateGB(f.start)}`
        : `Events for ${formatDateGB(f.start)} – ${formatDateGB(f.end)}`;
    case "action":
      return `All ${f.action === "update" ? "moves/updates" : f.action + "s"}`;
    case "action-pair":
      return "All inserts + removals";
    case "group":
      return `${GROUP_LABEL[f.group]} — all changes`;
    case "group-action":
      return `${GROUP_LABEL[f.group]} — ${f.action === "update" ? "moves/updates" : f.action + "s"}`;
  }
}

function applyFilter(rows: LastMinuteChangeRow[], f: DrillFilter): LastMinuteChangeRow[] {
  switch (f.kind) {
    case "none":
      return [];
    case "all":
      return rows;
    case "date-range":
      return rows.filter((r) => eventInBucket(r.sessionDate, f));
    case "action":
      return rows.filter((r) => r.action === f.action);
    case "action-pair":
      return rows.filter((r) => f.actions.includes(r.action as "insert" | "delete"));
    case "group":
      return rows.filter((r) => r.group === f.group);
    case "group-action":
      return rows.filter((r) => r.group === f.group && r.action === f.action);
  }
}

// Display every timestamp in the viewer's local timezone, with the zone
// abbreviation appended so it is unambiguous. Hours-before is a duration
// (timezone-agnostic) but we re-derive it from the two absolute instants
// so the displayed value always matches the displayed times exactly.
const LOCAL_TZ =
  typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";

// DD/MM/YYYY, HH:mm pinned to the user's local IANA timezone so the "hours
// before" duration always matches the two absolute instants shown alongside.
// eslint-disable-next-line no-restricted-syntax -- explicit en-GB DD/MM/YYYY with pinned timeZone.
const localDateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: LOCAL_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
// Timezone abbreviation only ("BST", "GMT") — no date/time content.
// eslint-disable-next-line no-restricted-syntax
const localTzAbbrFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: LOCAL_TZ,
  timeZoneName: "short",
  hour: "2-digit",
});

function formatLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return localDateTimeFmt.format(d);
}

function localTzAbbr(): string {
  const parts = localTzAbbrFmt.formatToParts(new Date());
  return parts.find((p) => p.type === "timeZoneName")?.value ?? LOCAL_TZ;
}

function hoursBetween(fromIso: string, toIso: string): number {
  const a = new Date(fromIso).getTime();
  const b = new Date(toIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return (b - a) / 3_600_000;
}

type WindowKey = "24" | "48";
const DRILL_PAGE_SIZE = 50;

function LastMinuteChangesPage() {
  const { period } = Route.useSearch();
  return <ChangeAuditWorkspace key={period ?? "history"} upcoming={period === "upcoming"} />;
}

function ChangeAuditWorkspace({ upcoming }: { upcoming: boolean }) {
  const today = useLondonToday();
  const [rangeStart, setRangeStart] = useState(() => (upcoming ? today : addDaysIso(today, -89)));
  const [rangeEnd, setRangeEnd] = useState(() => (upcoming ? addDaysIso(today, 6) : today));
  const [windowKey, setWindowKey] = useState<WindowKey>("48");
  const [filter, setFilter] = useState<DrillFilter>({ kind: "none" });
  const [drillPage, setDrillPage] = useState(0);
  const drillRef = useRef<HTMLDivElement | null>(null);

  const fetchAudit = useServerFn(getLastMinuteChangesAudit);
  const {
    data: queryData,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["last-minute-changes", rangeStart, rangeEnd],
    queryFn: () => fetchAudit({ data: { rangeStart, rangeEnd } }),
  });

  // Even a failed background refresh must withhold the timeline and totals.
  const data = error ? undefined : queryData;
  const windowHours = Number(windowKey);
  const totals = data?.totalsByWindow[windowKey];
  const byGroup = data?.byGroupByWindow[windowKey];

  // Rows in the audit are captured to ±48h; narrow client-side when 24h is active.
  const windowRows = useMemo(
    () => (data ? data.rows.filter((r) => Math.abs(r.hoursBeforeSession) <= windowHours) : []),
    [data, windowHours],
  );

  const drillRows = useMemo(() => applyFilter(windowRows, filter), [windowRows, filter]);
  const drillPages = Math.max(1, Math.ceil(drillRows.length / DRILL_PAGE_SIZE));
  const currentDrillPage = Math.min(drillPage, drillPages - 1);
  const visibleDrillRows = drillRows.slice(
    currentDrillPage * DRILL_PAGE_SIZE,
    (currentDrillPage + 1) * DRILL_PAGE_SIZE,
  );

  const groupRows = useMemo(() => {
    if (!byGroup) return [];
    const order: StaffingGroup[] = ["consultant", "trainee", "sas", "anp", "other", "unknown"];
    return order.map((g) => ({ group: g, ...byGroup[g] })).filter((r) => r.total > 0);
  }, [byGroup]);

  function drill(f: DrillFilter) {
    setFilter(f);
    setDrillPage(0);
    requestAnimationFrame(() =>
      drillRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Last minute changes audit</h1>
          <p className="text-sm text-muted-foreground">
            Counts every change to a rota assignment (insert, move or removal) made within the
            selected window of the scheduled start of the clinical activity. Toggle between{" "}
            <strong>24 hours</strong> and
            <strong> 48 hours</strong> to compare. Click any total or row count below to drill into
            the underlying events.
          </p>
        </header>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Date range &amp; window</CardTitle>
            <CardDescription>
              Filter by the <em>session date</em> of the affected clinical activity.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <DateRangeFilter
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              today={today}
              onChange={(s, e) => {
                setRangeStart(s);
                setRangeEnd(e);
                setFilter({ kind: "none" });
                setDrillPage(0);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Change window:</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="How are the change windows calculated?"
                  >
                    <CircleHelp className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs">
                  <p className="leading-relaxed">
                    A change counts as a last-minute change if the time between the rota edit and
                    the scheduled start of the session is
                    <strong> within {windowHours} hours</strong>. This uses the exact timestamps of
                    both events, so a change made at 09:00 on Monday for a session starting at 10:00
                    on Tuesday is counted in the 24-hour window. Changes made after the session has
                    started appear as negative &ldquo;hours before&rdquo; and are also included if
                    they fall within the window.
                  </p>
                </TooltipContent>
              </Tooltip>
              {(["24", "48"] as const).map((w) => (
                <Button
                  key={w}
                  size="sm"
                  variant={windowKey === w ? "default" : "outline"}
                  onClick={() => {
                    setWindowKey(w);
                    setFilter({ kind: "none" });
                    setDrillPage(0);
                  }}
                >
                  Within {w}h
                </Button>
              ))}
              {data && (
                <Badge variant="secondary" className="ml-2">
                  24h: {data.totalsByWindow["24"]?.all ?? 0} · 48h:{" "}
                  {data.totalsByWindow["48"]?.all ?? 0}
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-primary/60 bg-primary/[0.03]">
          <CardContent className="flex items-start gap-4 p-4">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <Info className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium">Why 24 h and 48 h totals can look identical</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                The database trigger that records last-minute rota changes was widened from ±24
                hours to ±48 hours on <strong>25 June 2026 at 07:59:15 UTC</strong>. Historical rows
                captured before that moment could only record edits within ±24 hours, so the 24–48
                hour band has no data for any session range that predates that migration. Both
                totals will appear the same for older ranges. New edits made from that point onward
                are captured across the full ±48 hour window.
              </p>
            </div>
          </CardContent>
        </Card>

        {error && (
          <QueryErrorNotice
            error={error}
            onRetry={() => void refetch()}
            what="last-minute changes (totals withheld)"
          />
        )}

        {isFetching && !isLoading && (
          <p role="status" className="text-sm text-muted-foreground">
            Refreshing audit events…
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label={`Total changes within ${windowHours}h`}
            value={totals?.all ?? (isLoading ? "…" : "—")}
            icon={Clock}
            tone="amber"
            onClick={() => drill({ kind: "all" })}
          />
          <Stat
            label="Reassignments / moves"
            value={totals?.updates ?? (isLoading ? "…" : "—")}
            icon={Users}
            tone="orange"
            onClick={() => drill({ kind: "action", action: "update" })}
          />
          <Stat
            label="Inserts + removals"
            value={totals ? totals.inserts + totals.deletes : isLoading ? "…" : "—"}
            icon={AlertTriangle}
            tone="red"
            onClick={() => drill({ kind: "action-pair", actions: ["insert", "delete"] })}
          />
          <Stat
            label="Trainee changes (incl. list moves)"
            value={totals?.traineeListMoves ?? (isLoading ? "…" : "—")}
            icon={GraduationCap}
            tone="emerald"
            onClick={() => drill({ kind: "group", group: "trainee" })}
          />
        </div>

        {data && (
          <ChangeTimeline
            key={rangeStart + "|" + rangeEnd + "|" + windowKey}
            rows={windowRows}
            start={rangeStart}
            end={rangeEnd}
            onSelect={(bucket) =>
              drill({ kind: "date-range", start: bucket.start, end: bucket.end })
            }
          />
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">By staffing group</CardTitle>
            <CardDescription>Click any cell to drill into the matching events.</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <PageLoading />
            ) : !data ? (
              <div className="text-sm text-muted-foreground">
                Unavailable — see the error above.
              </div>
            ) : groupRows.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                No last-minute changes recorded in this range.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Staffing group</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Inserts</TableHead>
                    <TableHead className="text-right">Moves / updates</TableHead>
                    <TableHead className="text-right">Removals</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groupRows.map((r) => (
                    <TableRow key={r.group}>
                      <TableCell className="font-medium">
                        {GROUP_LABEL[r.group]}
                        {r.group === "trainee" && (
                          <Badge variant="outline" className="ml-2">
                            tracks list moves
                          </Badge>
                        )}
                      </TableCell>
                      <DrillCell
                        value={r.total}
                        onClick={() => drill({ kind: "group", group: r.group })}
                      />
                      <DrillCell
                        value={r.inserts}
                        onClick={() =>
                          drill({ kind: "group-action", group: r.group, action: "insert" })
                        }
                      />
                      <DrillCell
                        value={r.updates}
                        onClick={() =>
                          drill({ kind: "group-action", group: r.group, action: "update" })
                        }
                      />
                      <DrillCell
                        value={r.deletes}
                        onClick={() =>
                          drill({ kind: "group-action", group: r.group, action: "delete" })
                        }
                      />
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card ref={drillRef}>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-base">
                {filter.kind === "none" ? "Drill-down" : describeFilter(filter)}
              </CardTitle>
              <CardDescription>
                {!data
                  ? "Event details are unavailable until the audit loads."
                  : filter.kind === "none"
                    ? "Click any total or timeline period above to see the underlying change events here."
                    : `${drillRows.length} event(s). Negative hours mean the change happened after the session had already started.`}
              </CardDescription>
            </div>
            {filter.kind !== "none" && (
              <Button variant="ghost" size="sm" onClick={() => setFilter({ kind: "none" })}>
                <X className="mr-1 h-4 w-4" /> Clear
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {!data ? (
              <div className="text-sm text-muted-foreground">
                Event details unavailable until the audit loads.
              </div>
            ) : filter.kind === "none" ? (
              <div className="text-sm text-muted-foreground">No filter selected.</div>
            ) : drillRows.length === 0 ? (
              <div className="text-sm text-muted-foreground">No matching events.</div>
            ) : (
              <div className="space-y-3">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Session</TableHead>
                        <TableHead>Scheduled start ({localTzAbbr()})</TableHead>
                        <TableHead>Who</TableHead>
                        <TableHead>Group</TableHead>
                        <TableHead>Action</TableHead>
                        <TableHead>From → To list</TableHead>
                        <TableHead className="text-right">Hours before</TableHead>
                        <TableHead>Changed at ({localTzAbbr()})</TableHead>
                        <TableHead>Changed by</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleDrillRows.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="whitespace-nowrap">
                            {formatDateGB(r.sessionDate)}{" "}
                            <span className="uppercase text-xs text-muted-foreground">
                              {r.session}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {formatLocal(r.sessionStartTs)}
                          </TableCell>
                          <TableCell>
                            {r.action === "update" &&
                            r.prevStaffName &&
                            r.prevStaffName !== r.staffName ? (
                              <span className="inline-flex items-center gap-1">
                                <span className="line-through text-muted-foreground">
                                  {r.prevStaffName}
                                </span>
                                <ArrowRight className="h-3 w-3" />
                                <span>{r.staffName}</span>
                              </span>
                            ) : (
                              r.staffName
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant={r.group === "trainee" ? "default" : "secondary"}>
                              {GROUP_LABEL[r.group]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                "rounded px-2 py-0.5 text-xs font-medium",
                                r.action === "insert" && "bg-success-muted text-success",
                                r.action === "update" && "bg-warning-muted text-warning",
                                r.action === "delete" && "bg-red-100 text-red-700",
                              )}
                            >
                              {r.action}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs">
                            <ListMove
                              from={r.fromList?.label ?? null}
                              to={r.toList?.label ?? null}
                              action={r.action}
                            />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {hoursBetween(r.changedAt, r.sessionStartTs).toFixed(1)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {formatLocal(r.changedAt)}
                          </TableCell>
                          <TableCell className="text-xs">{r.changedByName ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {drillPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11"
                      disabled={currentDrillPage === 0}
                      onClick={() => setDrillPage(currentDrillPage - 1)}
                    >
                      Previous events
                    </Button>
                    <span className="text-xs text-muted-foreground" aria-live="polite">
                      Showing {currentDrillPage * DRILL_PAGE_SIZE + 1}–
                      {Math.min((currentDrillPage + 1) * DRILL_PAGE_SIZE, drillRows.length)} of{" "}
                      {drillRows.length}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11"
                      disabled={currentDrillPage === drillPages - 1}
                      onClick={() => setDrillPage(currentDrillPage + 1)}
                    >
                      Next events
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground">
          Source: <code>rota_change_log</code>. The database trigger captures every insert, update
          or delete on a rota assignment whose session start is within ±48 hours of the change; the
          24h view is a strict subset of the 48h view (currently showing ±{windowHours}h). All times
          shown in your local timezone (<code>{LOCAL_TZ}</code>, {localTzAbbr()}); &ldquo;hours
          before&rdquo; is the elapsed duration between the change and the scheduled session start.
        </p>
      </div>
    </TooltipProvider>
  );
}

function DrillCell({ value, onClick }: { value: number; onClick: () => void }) {
  return (
    <TableCell className="text-right tabular-nums">
      {value === 0 ? (
        <span className="text-muted-foreground">0</span>
      ) : (
        <button
          type="button"
          onClick={onClick}
          className="rounded px-2 py-0.5 font-medium text-primary hover:bg-primary/10 hover:underline"
        >
          {value}
        </button>
      )}
    </TableCell>
  );
}

function ListMove({
  from,
  to,
  action,
}: {
  from: string | null;
  to: string | null;
  action: string;
}) {
  if (!from && !to) return <span className="text-muted-foreground">—</span>;
  if (action === "insert")
    return (
      <span>
        <span className="text-muted-foreground">added to</span> {to ?? "—"}
      </span>
    );
  if (action === "delete")
    return (
      <span>
        <span className="text-muted-foreground">removed from</span> {from ?? "—"}
      </span>
    );
  if (from && to && from !== to) {
    return (
      <span className="inline-flex items-center gap-1">
        <span className="line-through text-muted-foreground">{from}</span>
        <ArrowRight className="h-3 w-3" />
        <span>{to}</span>
      </span>
    );
  }
  return <span>{to ?? from}</span>;
}

type StatProps = {
  label: string;
  value: number | string;
  icon: typeof Clock;
  tone: "amber" | "red" | "emerald" | "orange";
  onClick?: () => void;
};

function Stat({ label, value, icon: Icon, tone, onClick }: StatProps) {
  const toneClass =
    tone === "red"
      ? "bg-red-500/10 text-red-600"
      : tone === "amber"
        ? "bg-warning-muted text-warning"
        : tone === "orange"
          ? "bg-orange-500/10 text-orange-600"
          : "bg-success-muted text-success";
  const interactive = typeof value === "number" && value > 0 && !!onClick;
  return (
    <Card
      onClick={interactive ? onClick : undefined}
      className={cn(interactive && "cursor-pointer transition-colors hover:bg-accent/40")}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") onClick!();
            }
          : undefined
      }
    >
      <CardContent className="flex items-center gap-3 p-4">
        <div className={cn("flex h-10 w-10 items-center justify-center rounded-md", toneClass)}>
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="text-xl font-semibold">{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function parseISO(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, day ?? 1);
}
function toISO(d: Date): string {
  return format(d, "yyyy-MM-dd");
}

type Preset = { label: string; range: (today: Date) => { start: Date; end: Date } };

const PRESETS: Preset[] = [
  { label: "Next 7 days", range: (today) => ({ start: today, end: addDays(today, 6) }) },
  { label: "Last 7 days", range: (today) => ({ start: subDays(today, 6), end: today }) },
  { label: "Last 30 days", range: (today) => ({ start: subDays(today, 29), end: today }) },
  { label: "Last 90 days", range: (today) => ({ start: subDays(today, 89), end: today }) },
  { label: "This month", range: (today) => ({ start: startOfMonth(today), end: today }) },
  {
    label: "Last month",
    range: (today) => {
      const start = startOfMonth(subMonths(today, 1));
      const end = subDays(startOfMonth(today), 1);
      return { start, end };
    },
  },
  { label: "Year to date", range: (today) => ({ start: startOfYear(today), end: today }) },
];

type DateRangeFilterProps = {
  rangeStart: string;
  rangeEnd: string;
  today: string;
  onChange: (start: string, end: string) => void;
};

function DateRangeFilter({ rangeStart, rangeEnd, today, onChange }: DateRangeFilterProps) {
  const range: DateRange = { from: parseISO(rangeStart), to: parseISO(rangeEnd) };
  const days = Math.max(
    1,
    Math.round((parseISO(rangeEnd).getTime() - parseISO(rangeStart).getTime()) / 86_400_000) + 1,
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-[280px] justify-start text-left font-normal">
            <CalendarIcon className="mr-2 h-4 w-4" />
            {formatDateGB(rangeStart)} – {formatDateGB(rangeEnd)}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="range"
            numberOfMonths={2}
            defaultMonth={range.from}
            selected={range}
            onSelect={(next) => {
              if (next?.from && next?.to) onChange(toISO(next.from), toISO(next.to));
              else if (next?.from) onChange(toISO(next.from), toISO(next.from));
            }}
            initialFocus
            className={cn("p-3 pointer-events-auto")}
          />
        </PopoverContent>
      </Popover>

      <div className="flex flex-wrap gap-1">
        {PRESETS.map((p) => {
          const { start, end } = p.range(parseISO(today));
          const active = toISO(start) === rangeStart && toISO(end) === rangeEnd;
          return (
            <Button
              key={p.label}
              size="sm"
              variant={active ? "default" : "outline"}
              onClick={() => onChange(toISO(start), toISO(end))}
            >
              {p.label}
            </Button>
          );
        })}
      </div>

      <Badge variant="secondary" className="ml-auto">
        {days} day{days === 1 ? "" : "s"}
      </Badge>
    </div>
  );
}
