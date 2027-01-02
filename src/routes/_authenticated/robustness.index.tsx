import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  ShieldAlert,
  AlertTriangle,
  Activity,
  ChevronLeft,
  ChevronRight,
  Info,
  Coffee,
} from "lucide-react";
import { addDaysISO, formatDateGB, cn } from "@/lib/utils";
import { computeRobustness, riskColor, riskLabel } from "@/features/audit/robustness";
import { COVER_TEXT } from "@/features/audit/cover-rules";
import { PageLoading } from "@/components/loading";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { TheatrePressureCard } from "@/features/audit/TheatrePressureCard";
import { HeadroomHeatmap } from "@/features/audit/HeadroomHeatmap";
import { isoWeekStart } from "@/features/clwrota/week-status-core";
import { needsPublicationCheck } from "@/features/duties/week-evidence";
import { buildWeekStatusTimeline, loadWeekStatus } from "@/features/audit/rota-week-status";
import {
  buildImportCoverageTimeline,
  loadImportCoverage,
} from "@/features/audit/rota-sync-coverage";
import {
  buildTheatrePressureForecast,
  loadTheatrePressureEvidence,
} from "@/features/audit/theatre-pressure";

export const Route = createFileRoute("/_authenticated/robustness/")({
  head: () => ({
    meta: [
      { title: "Robustness — Salisbury Anaesthetics Rota" },
      {
        name: "description",
        content:
          "Twelve-week AM/PM cover headroom with a theatre pressure forecast for labelled VRAM, DIEP and robotic lists.",
      },
    ],
  }),
  component: RobustnessPage,
});

const WEEKS_VISIBLE = 12;

function RobustnessPage() {
  const [offsetWeeks, setOffsetWeeks] = useState(0);

  const { rangeStart, rangeEnd } = useMemo(
    () => ({
      rangeStart: addDaysISO(offsetWeeks * 7),
      rangeEnd: addDaysISO(offsetWeeks * 7 + WEEKS_VISIBLE * 7 - 1),
    }),
    [offsetWeeks],
  );

  const robustnessQuery = useQuery({
    queryKey: ["robustness", rangeStart, rangeEnd],
    queryFn: () => computeRobustness(rangeStart, rangeEnd),
  });
  const { data, isLoading } = robustnessQuery;

  // Theatre pressure forecast: label evidence is loaded separately (paged,
  // privacy-stripped) and combined with the SAME robustness days above.
  const evidenceQuery = useQuery({
    queryKey: ["theatre-pressure-evidence", rangeStart, rangeEnd],
    queryFn: () => loadTheatrePressureEvidence(rangeStart, rangeEnd),
  });
  // Week rota status as observed by the import (absent table → not_installed).
  const weekStatusQuery = useQuery({
    queryKey: ["clwrota-week-status", rangeStart, rangeEnd],
    queryFn: () => loadWeekStatus(rangeStart, rangeEnd),
  });
  const weekTimeline = useMemo(
    () =>
      weekStatusQuery.data
        ? buildWeekStatusTimeline({
            rangeStart,
            rangeEnd,
            rows: weekStatusQuery.data.rows,
            capture: weekStatusQuery.data.capture,
            now: new Date(),
          })
        : null,
    [weekStatusQuery.data, rangeStart, rangeEnd],
  );
  // Per-week import coverage/freshness (derived; absent function → not_installed).
  const importCoverageQuery = useQuery({
    queryKey: ["clwrota-import-coverage", rangeStart, rangeEnd],
    queryFn: () => loadImportCoverage(rangeStart, rangeEnd),
  });
  const importTimeline = useMemo(
    () =>
      importCoverageQuery.data
        ? buildImportCoverageTimeline({
            rangeStart,
            rangeEnd,
            rows: importCoverageQuery.data.rows,
            capture: importCoverageQuery.data.capture,
            now: new Date(),
          })
        : null,
    [importCoverageQuery.data, rangeStart, rangeEnd],
  );
  const forecast = useMemo(
    () =>
      evidenceQuery.data
        ? buildTheatrePressureForecast({
            rangeStart,
            rangeEnd,
            evidence: evidenceQuery.data,
            // Failed/loading cover is passed as null → "not verified", never OK.
            staffing: robustnessQuery.isError ? null : (data?.days ?? null),
          })
        : null,
    [evidenceQuery.data, data, robustnessQuery.isError, rangeStart, rangeEnd],
  );

  const days = data?.days ?? [];
  const flagged = days.filter((d) => d.am.risk !== "ok" || d.pm.risk !== "ok");
  const shortfalls = days.filter((d) => d.am.risk === "shortfall" || d.pm.risk === "shortfall");
  // SPA is a SEPARATE metric — never folded into headroom. Aggregate the
  // number of consultant-half-days spent on SPA across the visible window
  // so it shows up in the audit totals on its own.
  const spaHalfDays = days.reduce(
    (sum, d) => sum + d.am.consultantsOnSpa + d.pm.consultantsOnSpa,
    0,
  );

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Rota robustness</h1>
            <p className="text-sm text-muted-foreground">
              Forward-looking coverage headroom for the next {WEEKS_VISIBLE} weeks.{" "}
              {COVER_TEXT.headroom} {COVER_TEXT.soloCapable} On-call, ICU, obstetrics, teaching,
              admin, leave and LTFT days are excluded.
            </p>
            {data?.poolRulesSource === "defaults" ? (
              <p role="status" className="mt-1 text-xs text-muted-foreground">
                No duty categories are set up in admin, so the built-in categories are being used.
              </p>
            ) : null}
          </div>
          <Badge variant="secondary">
            {formatDateGB(rangeStart)} – {formatDateGB(rangeEnd)}
          </Badge>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOffsetWeeks((o) => o - WEEKS_VISIBLE)}
          >
            <ChevronLeft className="mr-1 h-4 w-4" /> Earlier
          </Button>
          <Button variant="outline" size="sm" onClick={() => setOffsetWeeks(0)}>
            Today
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOffsetWeeks((o) => o + WEEKS_VISIBLE)}
          >
            Later <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/robustness/list-feasibility">Regular-list feasibility</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/robustness/consultant-feasibility">Consultant workforce sizing</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/robustness/simulate">Run what-if simulation</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Days flagged (estimate)"
            value={data ? flagged.length : "—"}
            icon={AlertTriangle}
            tone="amber"
          />
          <Stat
            label="Shortfall days (estimate)"
            value={data ? shortfalls.length : "—"}
            icon={ShieldAlert}
            tone="red"
          />
          <Stat
            label="SPA half-days (separate)"
            value={data ? spaHalfDays : "—"}
            icon={Coffee}
            tone="orange"
          />
          <Stat
            label="Workforce (active)"
            value={data ? Object.values(data.totalStaffByGrade).reduce((a, b) => a + b, 0) : "—"}
            icon={Activity}
            tone="emerald"
          />
        </div>

        <p className="text-xs text-muted-foreground">
          Summary estimates use stored rota records, including dates requiring source verification.
          Use the heatmap to distinguish current source evidence from provisional records.
        </p>
        <HeadroomHeatmap
          key={rangeStart + "|" + rangeEnd}
          days={robustnessQuery.error ? undefined : data?.days}
          start={rangeStart}
          end={rangeEnd}
          sourceCurrent={(date) => {
            const week = isoWeekStart(date);
            return (
              !weekStatusQuery.error &&
              !importCoverageQuery.error &&
              !robustnessQuery.isFetching &&
              !weekStatusQuery.isFetching &&
              !importCoverageQuery.isFetching &&
              importTimeline?.byWeek.get(week)?.state === "current" &&
              !needsPublicationCheck(weekTimeline?.byWeek.get(week))
            );
          }}
          error={robustnessQuery.error}
          sourceError={weekStatusQuery.error || importCoverageQuery.error}
          refreshing={
            robustnessQuery.isFetching ||
            weekStatusQuery.isFetching ||
            importCoverageQuery.isFetching
          }
          onRefresh={() => {
            void robustnessQuery.refetch();
            void weekStatusQuery.refetch();
            void importCoverageQuery.refetch();
          }}
        />

        <TheatrePressureCard
          forecast={forecast}
          isLoading={evidenceQuery.isLoading}
          error={evidenceQuery.error}
          onRetry={() => void evidenceQuery.refetch()}
          staffingError={robustnessQuery.error}
          staffingLoading={robustnessQuery.isLoading}
          onRefresh={() => {
            void evidenceQuery.refetch();
            void robustnessQuery.refetch();
            void weekStatusQuery.refetch();
            void importCoverageQuery.refetch();
          }}
          isRefreshing={
            evidenceQuery.isFetching || weekStatusQuery.isFetching || importCoverageQuery.isFetching
          }
          weekStatus={{
            timeline: weekTimeline,
            isLoading: weekStatusQuery.isLoading,
            error: weekStatusQuery.error,
            onRetry: () => void weekStatusQuery.refetch(),
          }}
          importCoverage={{
            timeline: importTimeline,
            isLoading: importCoverageQuery.isLoading,
            error: importCoverageQuery.error,
            onRetry: () => void importCoverageQuery.refetch(),
          }}
        />

        {/* Legend */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Info className="h-4 w-4 text-muted-foreground" />
              Legend & definitions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-3">
              <LegendItem color="bg-emerald-300/50" label="OK" description={COVER_TEXT.risk.ok} />
              <LegendItem
                color="bg-amber-400/80"
                label="Tight"
                description={COVER_TEXT.risk.tight}
              />
              <LegendItem
                color="bg-orange-400/80 text-white"
                label="SPA needed"
                description={COVER_TEXT.risk.spa_required}
              />
              <LegendItem
                color="bg-red-500/80 text-white"
                label="Shortfall"
                description={COVER_TEXT.risk.shortfall}
              />
            </div>
            <div className="rounded-md bg-muted/40 p-2.5 text-muted-foreground">
              <strong className="text-foreground">Who is counted as available?</strong> Consultants
              and trainees who have at least one rota entry that day (evidence they are actually
              rostered to work) and who are <em>not</em> on approved leave, LTFT day off, on-call,
              ICU, obstetrics, teaching, admin or CIC duties, <em>and</em> who are <em>not</em>{" "}
              already covering a clinical list (theatre, POAC, pain clinic or any other
              theatre_session). Staff with no entry on a date are treated as off-duty, not as spare
              capacity. {COVER_TEXT.soloCapable} {COVER_TEXT.spa}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Daily coverage headroom</CardTitle>
            <CardDescription>
              Each cell shows the spare solo-capable headroom (SPA NOT included), with a separate
              SPA count and a breakdown underneath:{" "}
              <span className="font-mono">consultants · senior trainees</span> for headroom, then{" "}
              <span className="font-mono text-orange-700">SPA</span> shown distinctly. Click a date
              to see the full breakdown.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {robustnessQuery.error ? (
              <QueryErrorNotice
                error={robustnessQuery.error}
                onRetry={() => void robustnessQuery.refetch()}
                what="the cover headroom"
                stale={!!data}
              />
            ) : null}
            {isLoading ? (
              <PageLoading />
            ) : robustnessQuery.isError && !data ? null : days.length === 0 ? (
              <div className="text-sm text-muted-foreground">No weekdays in range.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1 text-left font-medium">Date</th>
                      <ThTooltip
                        label="Off"
                        tooltip="Staff on approved leave (annual, study, sick) — excluded from availability."
                      />
                      <ThTooltip
                        label="Other duties"
                        tooltip="Staff on on-call, ICU, obstetrics, teaching, admin or CIC — excluded from availability."
                      />
                      <th className="px-2 py-1 text-center font-medium">AM lists</th>
                      <ThTooltip
                        label="AM unfilled"
                        tooltip="Theatre lists with no anaesthetist assigned (AM)."
                      />
                      <ThTooltip
                        label="AM headroom"
                        tooltip={`${COVER_TEXT.headroom} ${COVER_TEXT.soloCapable} SPA is reported separately in the next column.`}
                      />
                      <ThTooltip
                        label="AM SPA"
                        tooltip="Consultants on SPA time this half-day. Reported as a separate metric — never added into headroom."
                      />
                      <th className="px-2 py-1 text-center font-medium">PM lists</th>
                      <ThTooltip
                        label="PM unfilled"
                        tooltip="Theatre lists with no anaesthetist assigned (PM)."
                      />
                      <ThTooltip
                        label="PM headroom"
                        tooltip={`${COVER_TEXT.headroom} ${COVER_TEXT.soloCapable} SPA is reported separately in the next column.`}
                      />
                      <ThTooltip
                        label="PM SPA"
                        tooltip="Consultants on SPA time this half-day. Reported as a separate metric — never added into headroom."
                      />
                      <th className="px-2 py-1 text-left font-medium">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((d) => {
                      const spa = d.am.consultantsOnSpa + d.pm.consultantsOnSpa;
                      const unfilled = d.am.unfilled + d.pm.unfilled;
                      const notes: string[] = [];
                      if (unfilled > 0) notes.push(`${unfilled} unfilled`);
                      if (d.am.risk === "spa_required" || d.pm.risk === "spa_required") {
                        notes.push("SPA cover needed");
                      } else if (spa > 0) {
                        notes.push(`${spa} on SPA (flex)`);
                      }
                      const renderCell = (h: typeof d.am) => (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex flex-col items-center gap-0.5 cursor-help">
                              <span
                                className={cn(
                                  "inline-block min-w-[2.5rem] rounded px-2 py-0.5 font-medium",
                                  riskColor(h.risk),
                                )}
                              >
                                {h.headroom}
                              </span>
                              <span className="text-[10px] leading-none text-muted-foreground tabular-nums">
                                {h.consultantsAvailable}c · {h.seniorTraineesAvailable}t
                              </span>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            <p className="max-w-[18rem]">
                              {riskLabel(h.risk)} — {h.soloCapable} solo-capable free vs{" "}
                              {h.unfilled} unfilled list(s). SPA is reported separately and NOT
                              included in this number.
                              <br />
                              <span className="text-muted-foreground">
                                Free consultants: {h.consultantsAvailable} · Free senior trainees:{" "}
                                {h.seniorTraineesAvailable} · Junior trainees:{" "}
                                {h.juniorTraineesAvailable} · SAS: {h.sasAvailable}
                                <br />
                                Staff already covering theatre, POAC, pain clinic or any other
                                clinical activity — and anyone on ICU, obstetrics, on-call,
                                teaching, admin or CIC — are excluded from these counts.
                              </span>
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      );
                      const renderSpa = (h: typeof d.am) => (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              className={cn(
                                "inline-block min-w-[2rem] rounded border px-2 py-0.5 text-xs font-medium tabular-nums cursor-help",
                                h.consultantsOnSpa > 0
                                  ? "border-orange-400/60 bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-300"
                                  : "border-transparent text-muted-foreground",
                              )}
                            >
                              {h.consultantsOnSpa}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            <p className="max-w-[18rem]">
                              {h.consultantsOnSpa} consultant(s) on SPA this half-day. Separate
                              metric — never folded into headroom. Pulling someone off SPA to cover
                              a list disrupts their job-plan time and is flagged distinctly.
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      );
                      return (
                        <tr key={d.date} className="border-t">
                          <td className="px-2 py-1.5">
                            <Link
                              to="/robustness/day/$date"
                              params={{ date: d.date }}
                              className="text-primary hover:underline"
                            >
                              {formatDateGB(d.date)}
                            </Link>
                          </td>
                          <td className="px-2 py-1.5 text-center text-muted-foreground">
                            {d.am.onLeave}
                          </td>
                          <td className="px-2 py-1.5 text-center text-muted-foreground">
                            {d.am.onOtherDuty}
                          </td>
                          <td className="px-2 py-1.5 text-center">{d.am.required}</td>
                          <td className="px-2 py-1.5 text-center">
                            <UnfilledBadge count={d.am.unfilled} />
                          </td>
                          <td className="px-2 py-1.5 text-center">{renderCell(d.am)}</td>
                          <td className="px-2 py-1.5 text-center">{renderSpa(d.am)}</td>
                          <td className="px-2 py-1.5 text-center">{d.pm.required}</td>
                          <td className="px-2 py-1.5 text-center">
                            <UnfilledBadge count={d.pm.unfilled} />
                          </td>
                          <td className="px-2 py-1.5 text-center">{renderCell(d.pm)}</td>
                          <td className="px-2 py-1.5 text-center">{renderSpa(d.pm)}</td>
                          <td className="px-2 py-1.5 text-xs text-muted-foreground">
                            {notes.length === 0 ? "—" : notes.join(" · ")}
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

        <p className="text-xs text-muted-foreground">
          This is a first-pass model: available = active staff minus approved leave and LTFT days
          off. Fixed commitments, on-call rest, and SPA reallocation will refine future versions.
        </p>
      </div>
    </TooltipProvider>
  );
}

function ThTooltip({ label, tooltip }: { label: string; tooltip: string }) {
  return (
    <th className="px-2 py-1 text-center font-medium">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help items-center gap-1">
            {label}
            <Info className="h-3 w-3 text-muted-foreground/60" />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          <p className="max-w-[16rem]">{tooltip}</p>
        </TooltipContent>
      </Tooltip>
    </th>
  );
}

function LegendItem({
  color,
  label,
  description,
}: {
  color: string;
  label: string;
  description: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className={cn("inline-block h-3 w-3 rounded-sm", color)} />
      <span className="font-medium">{label}</span>
      <span className="text-muted-foreground">— {description}</span>
    </div>
  );
}

type StatProps = {
  label: string;
  value: number | string;
  icon: typeof Activity;
  tone: "amber" | "red" | "emerald" | "orange";
};

function UnfilledBadge({ count }: { count: number }) {
  if (count === 0) return <span className="text-muted-foreground">0</span>;
  return (
    <span className="inline-flex items-center justify-center rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
      {count}
    </span>
  );
}

function Stat(props: StatProps) {
  const { label, value, tone } = props;
  const Icon = props.icon;
  const toneClass =
    tone === "red"
      ? "bg-red-500/10 text-red-600"
      : tone === "amber"
        ? "bg-warning-muted text-warning"
        : tone === "orange"
          ? "bg-orange-500/10 text-orange-600"
          : "bg-success-muted text-success";
  return (
    <Card>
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
