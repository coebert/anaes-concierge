import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  ShieldAlert,
  UserMinus,
  GraduationCap,
  MapPin,
  Info,
  ListChecks,
  CalendarOff,
} from "lucide-react";
import { pagedSelect } from "@/lib/paged-select";
import { dayAssignments } from "@/features/duties/day-assignments";
import { gradeNames } from "@/features/duties/daily-lists";
import { slotNames } from "@/features/duties/display";
import {
  leaveOnDay,
  unlistedStaff,
  soloLists,
  type ApprovedLeave,
  type CoordinatorProfile,
  type TheatreRow,
} from "@/features/duties/daily-summary";
import { computeCoverageReport, riskLabel } from "@/features/audit/robustness";
import { COVER_TEXT, worseRisk } from "@/features/audit/cover-rules";
import { addDaysIso } from "@/features/leave/leave-count";
import { NightReview } from "./night-review";
import { ConfirmDutiesNotice } from "./confirm-duties-notice";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { formatDateGB, cn } from "@/lib/utils";
import { useNameSortDirection } from "@/lib/name-sort";
import { PageLoading } from "@/components/loading";
import { QueryErrorNotice } from "@/components/query-state-notice";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function shortDay(iso: string) {
  const d = new Date(iso + "T00:00:00Z");
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()}`;
}

function dayParts(iso: string) {
  const d = new Date(iso + "T00:00:00Z");
  return {
    weekday: DAY_NAMES[d.getUTCDay()],
    day: d.getUTCDate(),
    month: MONTH_NAMES[d.getUTCMonth()],
  };
}

// Sleeker, tonal styling for the day-risk chip surface. Distinct from the
// flat fill used in dense tables so the dashboard row reads as primary tiles.
function dayChipSurface(risk: "ok" | "tight" | "shortfall" | "spa_required") {
  if (risk === "shortfall")
    return "border-red-500/50 bg-red-500/10 hover:bg-red-500/15 hover:border-red-500/70";
  if (risk === "spa_required")
    return "border-orange-400/50 bg-orange-400/10 hover:bg-orange-400/15 hover:border-orange-500/70";
  if (risk === "tight")
    return "border-amber-400/60 bg-amber-400/10 hover:bg-amber-400/15 hover:border-amber-500/70";
  return "border-success/40 bg-success-muted/30 hover:bg-emerald-500/10 hover:border-emerald-500/60";
}

function dayChipAccent(risk: "ok" | "tight" | "shortfall" | "spa_required") {
  if (risk === "shortfall") return "bg-red-500 text-white";
  if (risk === "spa_required") return "bg-orange-500 text-white";
  if (risk === "tight") return "bg-amber-500 text-white";
  return "bg-emerald-500 text-white";
}

// Worst half of a day — same severity order as every other cover roll-up.
const worstRisk = worseRisk;

export function SummaryDashboard({ today }: { today: string }) {
  const in6 = addDaysIso(today, 6);

  const {
    data: robustness,
    isLoading: rLoading,
    error: rLoadingErr,
    refetch: rLoadingRetry,
  } = useQuery({
    queryKey: ["summary-robustness", today, in6],
    refetchInterval: 300000,
    queryFn: () => computeCoverageReport(today, in6),
  });

  useNameSortDirection();
  const leave = useQuery({
    queryKey: ["summary-leave-today", today],
    refetchInterval: 300000,
    queryFn: () =>
      pagedSelect<ApprovedLeave>(
        "leave_requests",
        "id,type,staff_id,start_date,end_date,half_day_start,half_day_end,profiles!leave_requests_staff_id_fkey(full_name,grade)",
        {
          filter: (q) => q.eq("status", "approved").lte("start_date", today).gte("end_date", today),
          order: ["id"],
        },
      ),
  });
  const leaveToday = leave.data ? leaveOnDay(leave.data, today) : undefined;

  const {
    data: soloToday,
    isLoading: sLoading,
    error: sLoadingErr,
    refetch: sLoadingRetry,
  } = useQuery({
    queryKey: ["assignments", "summary-solo-trainees-today", today],
    refetchInterval: 300000,
    queryFn: () =>
      pagedSelect<TheatreRow>(
        "rota_assignments",
        "id,staff_id,role_on_list,session,theatre_session_id,profiles!rota_assignments_staff_id_fkey(full_name,grade,training_level),list:theatre_sessions(theatre:theatres(name))",
        {
          filter: (q) =>
            q
              .eq("session_date", today)
              .eq("duty_type", "theatre")
              .not("theatre_session_id", "is", null),
          order: ["id"],
        },
      ),
    select: soloLists,
  });

  const listCoverage = robustness?.listCoverage;
  const cLoading = rLoading;
  const cLoadingErr = rLoadingErr;
  const cLoadingRetry = rLoadingRetry;

  const assignments = useQuery(dayAssignments(today));
  const directory = useQuery({
    queryKey: ["summary-directory"],
    refetchInterval: 300000,
    queryFn: () =>
      pagedSelect<CoordinatorProfile>(
        "profiles",
        "id,full_name,grade,training_level,ltft_days_off,start_date,rotation_end_date",
        {
          filter: (q) => q.eq("active", true).in("grade", ["consultant", "sas", "trainee"]),
          order: ["id"],
        },
      ),
  });
  const nwLoading = directory.isPending || assignments.isPending || leave.isPending;
  const nwLoadingErr = directory.error || assignments.error || leave.error;
  const nwLoadingRetry = () =>
    Promise.all([directory.refetch(), assignments.refetch(), leave.refetch()]);
  const notWorking =
    directory.data && assignments.data && leave.data
      ? unlistedStaff(today, directory.data, assignments.data, leave.data)
      : undefined;

  const days = robustness?.days ?? [];

  return (
    <TooltipProvider>
      <section className="space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          Today &amp; the week ahead
        </h2>
        <RotaWeekEvidence start={addDaysIso(today, -1)} end={in6} />
        <ConfirmDutiesNotice today={today} />
        <NightReview
          key={today}
          today={today}
          profiles={directory.data}
          directoryError={directory.error}
          refreshDirectory={() => void directory.refetch()}
        />
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Robustness — next 7 days */}
          <Card className="lg:col-span-3">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-primary" />
                Rota robustness — next 7 days
              </CardTitle>
              <CardDescription>Worst-half risk per day. Click a day to drill down.</CardDescription>
            </CardHeader>
            <CardContent>
              {rLoadingErr && robustness ? (
                <QueryErrorNotice
                  stale
                  error={rLoadingErr}
                  what="the 7-day robustness check"
                  onRetry={() => void rLoadingRetry()}
                />
              ) : null}
              {rLoading ? (
                <PageLoading />
              ) : rLoadingErr && !robustness ? (
                <QueryErrorNotice
                  error={rLoadingErr}
                  what="the 7-day robustness check"
                  onRetry={() => void rLoadingRetry()}
                />
              ) : days.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  No assessment available for this week. Check CLWRota.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {days.map((d) => {
                      const risk = worstRisk(d.am.risk, d.pm.risk);
                      const headroom = Math.min(d.am.headroom, d.pm.headroom);
                      // SPA is a SEPARATE metric — surface it alongside, never inside, headroom.
                      const spa = d.am.consultantsOnSpa + d.pm.consultantsOnSpa;
                      const parts = dayParts(d.date);
                      const isToday = d.date === today;
                      return (
                        <Tooltip key={d.date}>
                          <TooltipTrigger asChild>
                            <Link
                              to="/robustness/day/$date"
                              params={{ date: d.date }}
                              aria-label={`${parts.weekday} ${parts.day} ${parts.month} — ${riskLabel(risk)}, headroom ${headroom}, SPA ${spa}`}
                              className={cn(
                                "group/daychip relative flex min-w-[5.75rem] flex-col items-stretch overflow-hidden rounded-lg border text-xs shadow-sm transition-all duration-150",
                                "hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                                dayChipSurface(risk),
                                isToday &&
                                  "ring-2 ring-primary/60 ring-offset-1 ring-offset-background",
                              )}
                            >
                              <div className="flex items-baseline justify-between gap-1.5 px-2.5 pt-1.5">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                  {parts.weekday}
                                </span>
                                {isToday ? (
                                  <span className="rounded-sm bg-primary/15 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-primary">
                                    Today
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground/80">
                                    {parts.month}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-baseline gap-1.5 px-2.5 pb-1">
                                <span className="text-base font-semibold leading-none tabular-nums text-foreground">
                                  {parts.day}
                                </span>
                                <span className="text-[10px] text-muted-foreground tabular-nums">
                                  hr{" "}
                                  <span className="font-semibold text-foreground">{headroom}</span>
                                  <span className="mx-1 text-muted-foreground/50">·</span>
                                  spa{" "}
                                  <span
                                    className={cn(
                                      "font-semibold tabular-nums",
                                      spa > 0
                                        ? "text-orange-600 dark:text-orange-400"
                                        : "text-foreground/70",
                                    )}
                                  >
                                    {spa}
                                  </span>
                                </span>
                              </div>
                              <div
                                className={cn(
                                  "mt-auto px-2.5 py-0.5 text-center text-[10px] font-semibold uppercase tracking-wide",
                                  dayChipAccent(risk),
                                )}
                              >
                                {riskLabel(risk)}
                              </div>
                            </Link>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            <p className="text-xs">
                              {formatDateGB(d.date)}
                              <br />
                              AM: {riskLabel(d.am.risk)} (headroom {d.am.headroom}, SPA{" "}
                              {d.am.consultantsOnSpa}, {d.am.unfilled} unfilled)
                              <br />
                              PM: {riskLabel(d.pm.risk)} (headroom {d.pm.headroom}, SPA{" "}
                              {d.pm.consultantsOnSpa}, {d.pm.unfilled} unfilled)
                              <br />
                              <span className="text-muted-foreground">
                                SPA is reported separately and never folded into headroom.
                              </span>
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                  <RobustnessLegend />
                </>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <UserMinus className="h-4 w-4 text-orange-600" />
                Approved leave today
                {leaveToday && (
                  <Badge variant="secondary" className="ml-auto">
                    {leaveToday.total} staff
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>
                {formatDateGB(today)} · Each person counts once per session.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {leave.error && (
                <QueryErrorNotice
                  stale={!!leaveToday}
                  what="approved leave"
                  error="Check leave records."
                  onRetry={() => void leave.refetch()}
                />
              )}
              {leave.isPending ? (
                <PageLoading />
              ) : (
                leaveToday &&
                (leaveToday.total === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    No approved leave recorded today.
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <Badge variant="outline">AM · {leaveToday.am}</Badge>
                      <Badge variant="outline">PM · {leaveToday.pm}</Badge>
                    </div>
                    {(["consultant", "sas", "trainee", null] as const).map((grade) => {
                      const people = leaveToday.people.filter((p) => p.grade === grade);
                      if (!people.length) return null;
                      return (
                        <section key={grade ?? "other"}>
                          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
                            {gradeNames[grade ?? "unknown"]} · {people.length}
                          </h3>
                          <ul className="divide-y text-sm">
                            {people.map((p) => (
                              <li
                                key={p.id}
                                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1.5 [overflow-wrap:anywhere]"
                              >
                                <span>{p.name}</span>
                                <span className="text-xs text-muted-foreground">{p.detail}</span>
                              </li>
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                  </>
                ))
              )}
            </CardContent>
          </Card>
          {/* Solo trainee assignments */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-warning" />
                Solo trainee assignments
                <Badge variant="secondary" className="ml-auto">
                  {soloToday?.length ?? "—"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Marked solo with no consultant or SAS doctor listed on the same theatre session.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {sLoadingErr && soloToday ? (
                <QueryErrorNotice
                  stale
                  error={sLoadingErr}
                  what="solo trainees"
                  onRetry={() => void sLoadingRetry()}
                />
              ) : null}
              {sLoading ? (
                <PageLoading />
              ) : sLoadingErr && !soloToday ? (
                <QueryErrorNotice
                  error={sLoadingErr}
                  what="solo trainees"
                  onRetry={() => void sLoadingRetry()}
                />
              ) : (soloToday?.length ?? 0) === 0 ? (
                <div className="text-sm text-muted-foreground">
                  No solo trainee assignments recorded today.
                </div>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {soloToday!.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-muted/30 px-2 py-1.5"
                    >
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                      <div className="flex-1">
                        <div className="font-medium">
                          {slotNames[s.session]} · {s.theatre}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {s.name}
                          {s.trainingLevel ? ` · ${s.trainingLevel}` : ""}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Not scheduled today — consultants / SAS / trainees with no rota
              entry at all, excluding leave and LTFT contractual days off.
              SPA/admin counts as scheduled, so those people don't appear. */}
          <NotScheduledCard
            title="Consultants without a rota entry"
            tone="text-muted-foreground"
            loading={nwLoading}
            error={nwLoadingErr && !notWorking ? nwLoadingErr : null}
            staleError={nwLoadingErr && notWorking ? nwLoadingErr : null}
            onRetry={() => void nwLoadingRetry()}
            entries={notWorking?.consultants ?? []}
            today={today}
            showLevel={false}
          />
          <NotScheduledCard
            title="SAS without a rota entry"
            tone="text-indigo-600"
            loading={nwLoading}
            error={nwLoadingErr && !notWorking ? nwLoadingErr : null}
            staleError={nwLoadingErr && notWorking ? nwLoadingErr : null}
            onRetry={() => void nwLoadingRetry()}
            entries={notWorking?.sas ?? []}
            today={today}
            showLevel={false}
          />
          <NotScheduledCard
            title="Trainees without a rota entry"
            tone="text-fuchsia-600"
            loading={nwLoading}
            error={nwLoadingErr && !notWorking ? nwLoadingErr : null}
            staleError={nwLoadingErr && notWorking ? nwLoadingErr : null}
            onRetry={() => void nwLoadingRetry()}
            entries={notWorking?.trainees ?? []}
            today={today}
            showLevel
          />
        </div>

        {/* Per-day list coverage breakdown */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-primary" />
              List coverage breakdown — next 7 days
            </CardTitle>
            <CardDescription>
              Planned lists by eligible recorded cover. Supervision-only lists are not solo-capable;
              conflicting leave and fixed days off do not count. SPA is a separate contingency.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {cLoadingErr && listCoverage ? (
              <QueryErrorNotice
                stale
                error={cLoadingErr}
                what="list coverage"
                onRetry={() => void cLoadingRetry()}
              />
            ) : null}
            {cLoading ? (
              <PageLoading />
            ) : cLoadingErr && !listCoverage ? (
              <QueryErrorNotice
                error={cLoadingErr}
                what="list coverage"
                onRetry={() => void cLoadingRetry()}
              />
            ) : (listCoverage?.length ?? 0) === 0 ? (
              <div className="text-sm text-muted-foreground">No data for the next 7 days.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="pb-2 pr-4 font-medium">Day</th>
                      <th className="pb-2 pr-4 font-medium text-right">Lists</th>
                      <th className="pb-2 pr-4 font-medium text-right">Solo-capable</th>
                      <th className="pb-2 pr-4 font-medium text-right">Supervision only</th>
                      <th className="pb-2 pr-4 font-medium text-right">Unfilled</th>
                      <th className="pb-2 pr-4 font-medium text-right text-orange-700">
                        SPA (separate)
                      </th>
                      <th className="pb-2 font-medium">SPA needed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {listCoverage!.map((d) => {
                      const totalLists = d.am.total + d.pm.total;
                      const totalSolo = d.am.soloCapable + d.pm.soloCapable;
                      const totalUnfilled = d.am.unfilled + d.pm.unfilled;
                      const totalSupervised = d.am.supervised + d.pm.supervised;
                      const robustDay = days.find((r) => r.date === d.date);
                      const amSpa = robustDay?.am.consultantsOnSpa ?? 0;
                      const pmSpa = robustDay?.pm.consultantsOnSpa ?? 0;
                      const totalSpa = robustDay ? amSpa + pmSpa : null;
                      const spaHalves: string[] = [];
                      if (d.am.spaNeeded) spaHalves.push("AM");
                      if (d.pm.spaNeeded) spaHalves.push("PM");
                      return (
                        <tr key={d.date}>
                          <td className="py-2 pr-4">
                            <Link
                              to="/robustness/day/$date"
                              params={{ date: d.date }}
                              className="font-medium hover:underline"
                            >
                              {shortDay(d.date)}
                            </Link>
                          </td>
                          <td className="py-2 pr-4 text-right">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-help">{totalLists}</span>
                              </TooltipTrigger>
                              <TooltipContent side="top">
                                <p className="text-xs">
                                  AM: {d.am.total} lists
                                  <br />
                                  PM: {d.pm.total} lists
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </td>
                          <td className="py-2 pr-4 text-right">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  className={cn(
                                    "cursor-help",
                                    totalSolo < totalLists - totalUnfilled &&
                                      "text-warning font-medium",
                                  )}
                                >
                                  {totalSolo}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">
                                <p className="text-xs">
                                  AM: {d.am.soloCapable} solo-capable
                                  <br />
                                  PM: {d.pm.soloCapable} solo-capable
                                  {d.am.supervised + d.pm.supervised > 0 && (
                                    <>
                                      <br />
                                      Total supervised: {d.am.supervised + d.pm.supervised}
                                    </>
                                  )}
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </td>
                          <td
                            className={cn(
                              "py-2 pr-4 text-right",
                              totalSupervised > 0 && "font-medium text-warning",
                            )}
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-help">{totalSupervised}</span>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="text-xs">
                                  AM: {d.am.supervised} supervision only
                                  <br />
                                  PM: {d.pm.supervised} supervision only
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </td>
                          <td className="py-2 pr-4 text-right">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  className={cn(
                                    "cursor-help",
                                    totalUnfilled > 0 && "text-red-600 font-medium",
                                  )}
                                >
                                  {totalUnfilled}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">
                                <p className="text-xs">
                                  AM: {d.am.unfilled} unfilled
                                  <br />
                                  PM: {d.pm.unfilled} unfilled
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </td>
                          <td className="py-2 pr-4 text-right">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  className={cn(
                                    "cursor-help text-orange-700",
                                    totalSpa === 0 && "text-muted-foreground",
                                  )}
                                >
                                  {totalSpa ?? "—"}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">
                                <p className="text-xs">
                                  AM · {robustDay ? amSpa : "—"} consultant(s) on SPA
                                  <br />
                                  PM · {robustDay ? pmSpa : "—"} consultant(s) on SPA
                                  <br />
                                  <span className="text-muted-foreground">
                                    SPA is a separate metric — not added into headroom.
                                  </span>
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </td>
                          <td className="py-2">
                            {spaHalves.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {spaHalves.map((h) => (
                                  <Badge
                                    key={h}
                                    variant="outline"
                                    className="text-[10px] border-orange-400/60 text-orange-700 bg-orange-50 dark:bg-orange-950/30"
                                  >
                                    {h} SPA needed
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </TooltipProvider>
  );
}

function LegendSwatch({
  color,
  label,
  description,
}: {
  color: string;
  label: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className={cn("mt-0.5 inline-block h-3 w-3 shrink-0 rounded-sm", color)} />
      <div className="leading-tight">
        <span className="text-xs font-medium">{label}</span>
        <p className="text-[10px] text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function RobustnessLegend() {
  return (
    <div className="mt-3 rounded-md border bg-muted/30 px-3 py-2">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Info className="h-3.5 w-3.5" />
        How rota robustness is calculated
      </div>
      <p className="mb-2 text-[10px] text-muted-foreground leading-relaxed">
        {COVER_TEXT.headroom} {COVER_TEXT.soloCapable} {COVER_TEXT.spa} Each day shows the worst
        half (AM or PM).
      </p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
        <LegendSwatch color="bg-emerald-300/50" label="OK" description={COVER_TEXT.risk.ok} />
        <LegendSwatch color="bg-amber-400/80" label="Tight" description={COVER_TEXT.risk.tight} />
        <LegendSwatch
          color="bg-orange-400/80"
          label="SPA needed"
          description={COVER_TEXT.risk.spa_required}
        />
        <LegendSwatch
          color="bg-red-500/80"
          label="Shortfall"
          description={COVER_TEXT.risk.shortfall}
        />
      </div>
    </div>
  );
}

function NotScheduledCard({
  title,
  tone,
  loading,
  error,
  staleError,
  onRetry,
  entries,
  today,
  showLevel,
}: {
  title: string;
  tone: string;
  loading: boolean;
  error?: unknown;
  /** Refresh failed while older data is shown. */
  staleError?: unknown;
  onRetry?: () => void;
  entries: Array<{ id: string; name: string; trainingLevel: string | null }>;
  today: string;
  showLevel: boolean;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <CalendarOff className={cn("h-4 w-4", tone)} />
          {title}
          <Badge variant="secondary" className="ml-auto">
            {loading || error ? "—" : entries.length}
          </Badge>
        </CardTitle>
        <CardDescription>
          {formatDateGB(today)} · Excludes recorded leave, LTFT days off and nights ending today.
          Confirm availability separately.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {staleError ? (
          <QueryErrorNotice stale error={staleError} what="today's schedule" onRetry={onRetry} />
        ) : null}
        {loading ? (
          <PageLoading />
        ) : error ? (
          <QueryErrorNotice error={error} what="today's schedule" onRetry={onRetry} />
        ) : entries.length === 0 ? (
          <div className="text-sm text-muted-foreground">No matching staff in the records.</div>
        ) : (
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2">
                <span className="text-foreground">{e.name}</span>
                {showLevel && e.trainingLevel ? (
                  <span className="capitalize">{e.trainingLevel}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
