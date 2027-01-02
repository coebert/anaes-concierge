import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { useLondonToday } from "@/hooks/use-london-today";
import { addDaysIso } from "@/features/leave/leave-count";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { PageLoading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import { compareBySurname } from "@/lib/name-sort";
import { dutyName } from "@/features/duties/display";
import { loadWorkloadEquity } from "@/features/workload-equity/queries";
import OnCallPatterns from "@/features/workload-equity/OnCallPatterns";
import {
  adjustedRate,
  METRICS,
  validWindow,
  workloadEquity,
  type Metric,
  type WorkloadGrade,
  type WorkloadRow,
  type PlanBasis,
} from "@/features/workload-equity/model";

export const Route = createFileRoute("/_authenticated/workload-equity")({
  head: () => ({ meta: [{ title: "Workload equity — Anaesthesia Rota Ally" }] }),
  component: WorkloadEquityPage,
});
const metricKeys = Object.keys(METRICS) as Metric[];
const basisLabels: Record<PlanBasis["status"], string> = {
  complete: "Dated plan complete",
  gap: "Job plan missing for some dates",
  overlap: "Overlapping job plans",
  invalid: "Job-plan values require review",
  "dates-unknown": "Employment start/dates unknown",
};
const gradeLabels = { consultant: "Consultants", sas: "SAS doctors", trainee: "Trainees" };

function WorkloadEquityPage() {
  const { user, hasRole, loading } = useAuth();
  if (loading) return <PageLoading />;
  if (!hasRole("admin") && !hasRole("rota_coordinator")) return <Navigate to="/" />;
  return <WorkloadWorkspace key={user?.id} />;
}

function WorkloadWorkspace() {
  const { user, hasRole } = useAuth();
  const today = useLondonToday();
  const [period, setPeriod] = useState({
    start: addDaysIso(today, -28),
    end: addDaysIso(today, -1),
  });
  const [draft, setDraft] = useState(period);
  const [grade, setGrade] = useState<WorkloadGrade>("consultant");
  const [training, setTraining] = useState("all");
  const [search, setSearch] = useState("");
  const [metric, setMetric] = useState<Metric>("clinical");
  const [mode, setMode] = useState<"recorded" | "adjusted">("recorded");
  const [view, setView] = useState<"comparison" | "patterns">("comparison");
  const [expanded, setExpanded] = useState("");
  const [page, setPage] = useState(0);
  const apply = (next: { start: string; end: string }) => {
    setPeriod(next);
    setDraft(next);
    setExpanded("");
    setPage(0);
  };
  const valid = validWindow(draft.start, draft.end) && draft.end < today;
  const data = useQuery({
    queryKey: ["workload-equity", user?.id, period.start, period.end],
    queryFn: () => loadWorkloadEquity(period.start, period.end),
    staleTime: 30000,
    retry: false,
  });
  const evidence = useQuery(weekEvidence(period.start, period.end));
  const report = useMemo(() => {
    if (!data.data) return null;
    try {
      return {
        value: workloadEquity({
          ...data.data,
          window: period,
          verify: (date) =>
            !!evidence.error ||
            evidence.isFetching ||
            data.isFetching ||
            verifyWeek(evidence.data, date),
        }),
        error: null,
      };
    } catch (error) {
      return { value: null, error };
    }
  }, [data.data, data.isFetching, period, evidence.data, evidence.error, evidence.isFetching]);
  const rows = report?.value?.rows ?? [];
  const invalidRows = report?.value?.invalidRows ?? 0;
  const levels = [
    ...new Set(
      rows
        .filter((row) => row.person.grade === "trainee")
        .map((row) => row.person.training_level)
        .filter((x): x is string => !!x),
    ),
  ].sort();
  const filtered = rows
    .filter(
      (row) =>
        row.person.grade === grade &&
        (grade !== "trainee" || training === "all" || row.person.training_level === training) &&
        row.person.full_name
          .toLocaleLowerCase("en-GB")
          .includes(search.toLocaleLowerCase("en-GB").trim()),
    )
    .sort(
      (a, b) =>
        compareBySurname(a.person.full_name, b.person.full_name) ||
        a.person.id.localeCompare(b.person.id),
    );
  const value = (row: WorkloadRow): number | null =>
    mode === "adjusted"
      ? adjustedRate(row, metric, invalidRows)
      : row.slots
        ? row.raw[metric]
        : null;
  const largest = Math.max(1, ...filtered.map((row) => value(row) ?? 0));
  const covered = filtered.filter((r) => r.basis.status === "complete").length;
  const adjusted = filtered.filter((r) => adjustedRate(r, metric, invalidRows) !== null).length;
  const provisional = filtered.filter((r) => r.sourceDaysToCheck > 0).length;
  const size = 20,
    shownPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  const modeLabel =
    grade === "trainee"
      ? "28 days at recorded full-time equivalent"
      : "28 days at 10 PA/week equivalent";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Workload equity"
        description="Compare recorded commitments within a staff group. Review differences in the context of job plans, leave, training needs and source quality — not individual performance."
        actions={
          <Button variant="outline" asChild>
            <Link to="/cover-planning">Cover planning</Link>
          </Button>
        }
      />
      <section
        className="space-y-3 rounded-xl border bg-card p-3 sm:p-4"
        aria-label="Workload date range"
      >
        <div className="flex flex-wrap gap-2">
          {[28, 90, 180, 365].map((length) => (
            <Button
              key={length}
              variant={
                period.start === addDaysIso(today, -length) && period.end === addDaysIso(today, -1)
                  ? "default"
                  : "outline"
              }
              onClick={() =>
                apply({ start: addDaysIso(today, -length), end: addDaysIso(today, -1) })
              }
            >
              {length} days
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 items-end">
          <label className="flex flex-col gap-1 text-sm font-medium">
            From
            <input
              type="date"
              value={draft.start}
              max={draft.end || addDaysIso(today, -1)}
              onChange={(e) => setDraft({ ...draft, start: e.target.value })}
              className="min-h-11 border rounded-md bg-background px-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            To
            <input
              type="date"
              value={draft.end}
              min={draft.start}
              max={addDaysIso(today, -1)}
              onChange={(e) => setDraft({ ...draft, end: e.target.value })}
              className="min-h-11 border rounded-md bg-background px-2"
            />
          </label>
          <Button disabled={!valid} onClick={() => apply(draft)}>
            Apply dates
          </Button>
        </div>
        {!valid && (
          <p role="status" className="text-sm text-destructive">
            Choose up to 366 completed calendar days, ending before today.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Selected: {formatDateGB(period.start)} – {formatDateGB(period.end)} · completed dates
          only, not a record of attendance.
        </p>
      </section>
      <RotaWeekEvidence start={period.start} end={period.end} />
      {data.error || report?.error ? (
        <QueryErrorNotice
          error={data.error || report?.error}
          what="workload and contract evidence"
          onRetry={() => void data.refetch()}
        />
      ) : !report?.value ? (
        <PageLoading />
      ) : (
        <>
          <div className="flex flex-wrap gap-2" aria-label="Workload view">
            <Button
              variant={view === "comparison" ? "default" : "outline"}
              aria-pressed={view === "comparison"}
              onClick={() => setView("comparison")}
            >
              Compare totals
            </Button>
            <Button
              variant={view === "patterns" ? "default" : "outline"}
              aria-pressed={view === "patterns"}
              onClick={() => setView("patterns")}
            >
              On-call patterns
            </Button>
          </div>
          <div className="rounded-xl border bg-card p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(gradeLabels) as WorkloadGrade[]).map((g) => (
                <Button
                  key={g}
                  variant={grade === g ? "default" : "outline"}
                  aria-pressed={grade === g}
                  onClick={() => {
                    setGrade(g);
                    setTraining("all");
                    setExpanded("");
                    setPage(0);
                  }}
                >
                  {gradeLabels[g]}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="flex flex-1 min-w-40 flex-col gap-1 text-sm font-medium">
                Find clinician
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(0);
                  }}
                  className="min-h-11 border rounded-md bg-background px-2"
                  placeholder="Search by name"
                />
              </label>
              {grade === "trainee" && (
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Training level
                  <select
                    value={training}
                    onChange={(e) => {
                      setTraining(e.target.value);
                      setPage(0);
                    }}
                    className="min-h-11 border rounded-md bg-background px-2"
                  >
                    <option value="all">All levels</option>
                    {levels.map((level) => (
                      <option key={level}>{level}</option>
                    ))}
                  </select>
                </label>
              )}
              {view === "comparison" && (
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Compare
                  <select
                    value={metric}
                    onChange={(e) => setMetric(e.target.value as Metric)}
                    className="min-h-11 border rounded-md bg-background px-2"
                  >
                    {metricKeys.map((k) => (
                      <option value={k} key={k}>
                        {METRICS[k].label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {view === "comparison" && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={mode === "recorded" ? "default" : "outline"}
                    aria-pressed={mode === "recorded"}
                    onClick={() => setMode("recorded")}
                  >
                    Recorded counts
                  </Button>
                  <Button
                    variant={mode === "adjusted" ? "default" : "outline"}
                    aria-pressed={mode === "adjusted"}
                    onClick={() => setMode("adjusted")}
                  >
                    Contract-adjusted rates
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {mode === "adjusted"
                    ? "Reference: " +
                      modeLabel +
                      ". Rates are displayed only when dates, plan coverage, rota source and slot classification support the calculation. These are calendar-normalised recorded counts, not hours or contracted targets."
                    : METRICS[metric].label +
                      " · " +
                      METRICS[metric].unit +
                      ". Counts are distinct per clinician/date/slot or date, as indicated. Classified records only; unclassified or mixed slots are excluded."}
                </p>
              </>
            )}
          </div>
          {evidence.error && (
            <QueryErrorNotice
              error={evidence.error}
              what="rota source evidence"
              onRetry={() => void evidence.refetch()}
            />
          )}
          {view === "patterns" ? (
            <OnCallPatterns
              key={period.start + "|" + period.end + "|" + grade + "|" + training + "|" + search}
              rows={filtered}
              invalidRows={invalidRows}
              verify={(d) =>
                !!evidence.error ||
                evidence.isFetching ||
                data.isFetching ||
                verifyWeek(evidence.data, d)
              }
            />
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ["Staff in view", filtered.length],
                  ["Dated plan complete", covered],
                  ["Staff with source checks", provisional],
                  ["Adjusted rate supported", adjusted],
                ].map(([label, count]) => (
                  <div className="rounded-xl border bg-card p-3" key={label}>
                    <p className="text-xs text-muted-foreground font-medium">{label}</p>
                    <p className="text-2xl font-semibold tabular-nums mt-1">{count}</p>
                  </div>
                ))}
              </div>
              {mode === "adjusted" && adjusted < filtered.length && (
                <div
                  role="status"
                  className="rounded-md border border-warning/40 bg-warning-muted p-3 text-sm"
                >
                  <p className="font-medium">Some adjusted rates are unavailable</p>
                  <p className="text-xs mt-1">
                    Missing or overlapping plans, unknown employment dates, unverified source weeks,
                    no entries, or mixed/unclassified slots are not interpreted as low workload.
                    Switch to recorded counts to inspect the underlying data.
                  </p>
                </div>
              )}
              {(report.value.invalidRows > 0 || report.value.outsideReferences > 0) && (
                <p className="rounded-md border p-2 text-xs text-muted-foreground">
                  {report.value.invalidRows > 0 &&
                    report.value.invalidRows +
                      " invalid assignment record(s) excluded; adjusted rates withheld. "}
                  {report.value.outsideReferences > 0 &&
                    report.value.outsideReferences +
                      " staff-row references outside the current active cohort or recorded in-post dates excluded."}{" "}
                  Historical changes to membership or grade are not reconstructed.
                </p>
              )}
              {filtered.length === 0 ? (
                <p className="rounded-xl border p-4 text-sm">
                  No active staff match the filters within these recorded dates.
                </p>
              ) : (
                <section
                  className="rounded-xl border bg-card divide-y"
                  aria-label="Workload comparison"
                >
                  <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">{METRICS[metric].label}</h2>
                      <p className="text-xs text-muted-foreground">
                        {gradeLabels[grade]} · by surname ·{" "}
                        {mode === "adjusted" ? modeLabel : METRICS[metric].unit}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Bar scale: 0–{mode === "adjusted" ? largest.toFixed(1) : largest}
                    </span>
                  </div>
                  {filtered.slice(shownPage * size, (shownPage + 1) * size).map((row) => {
                    const n = value(row);
                    return (
                      <div key={row.person.id} className="p-3 sm:p-4 space-y-2">
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] sm:items-center">
                          <div>
                            <Link
                              to="/calendar/staff/$staffId"
                              params={{ staffId: row.person.id }}
                              search={{ date: row.window.start, view: "week" }}
                              className="font-medium text-primary underline break-words"
                            >
                              {row.person.full_name || "Name unavailable"}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {row.person.training_level || gradeLabels[row.person.grade]}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {basisLabels[row.basis.status]}
                              {row.sourceDaysToCheck > 0 && " · source needs verification"}
                              {(row.uncertain > 0 || row.mixed > 0) &&
                                " · classification incomplete"}
                            </p>
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-muted-foreground">
                                {mode === "adjusted" ? "Adjusted recorded rate" : "Recorded count"}
                              </span>
                              <span className="font-semibold tabular-nums">
                                {n === null ? "—" : mode === "adjusted" ? n.toFixed(1) : n}
                              </span>
                            </div>
                            {n === null ? (
                              <div className="h-2 rounded-full border border-dashed" />
                            ) : (
                              <div
                                className="h-2 rounded-full bg-muted overflow-hidden"
                                role="img"
                                aria-label={String(n) + " on scale to " + largest}
                              >
                                <div
                                  className="h-full rounded-full bg-primary"
                                  style={{ width: (n / largest) * 100 + "%" }}
                                />
                              </div>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {row.slots
                                ? row.slots + " distinct recorded slots"
                                : "No slot entries recorded"}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-expanded={expanded === row.person.id}
                            onClick={() =>
                              setExpanded(expanded === row.person.id ? "" : row.person.id)
                            }
                          >
                            {expanded === row.person.id ? "Hide detail" : "Details"}
                          </Button>
                        </div>
                        {expanded === row.person.id && (
                          <WorkloadDetail key={row.person.id} row={row} invalidRows={invalidRows} />
                        )}
                      </div>
                    );
                  })}
                  {filtered.length > size && (
                    <div className="p-3 flex items-center justify-between gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={shownPage === 0}
                        onClick={() => {
                          setPage(shownPage - 1);
                          setExpanded("");
                        }}
                      >
                        Previous
                      </Button>
                      <span className="text-xs text-muted-foreground" role="status">
                        {shownPage * size + 1}–{Math.min((shownPage + 1) * size, filtered.length)}{" "}
                        of {filtered.length}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={(shownPage + 1) * size >= filtered.length}
                        onClick={() => {
                          setPage(shownPage + 1);
                          setExpanded("");
                        }}
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
          <details className="rounded-xl border p-3 text-sm">
            <summary className="font-medium cursor-pointer">
              How counts and adjustments work
            </summary>
            <div className="mt-2 text-muted-foreground space-y-2">
              <p>
                Each named primary or recorded attending doctor is counted once per date and AM, PM,
                evening or night slot. Supervisory references alone are not attendance. Clinical
                daytime, SPA and other work use explicit duty types; on-call dates are clinical
                evening/night slots with an explicit on-call duty or role. Overnight dates are the
                recorded start dates, not hours worked.
              </p>
              <p>
                Additional, locum, WLI and SAG slots are separate from the job-plan counts. Private
                theatre lists are SAG unless explicitly non-SAG. Unlinked theatre rows without
                explicit non-SAG evidence and conflicting categories are counted as uncertain/mixed
                rather than assigned to a job plan. Weekend dates count distinct Saturday/Sunday
                dates with at least one classified job-plan slot. A Friday night ending Saturday is
                not counted twice.
              </p>
              <p>
                For consultants/SAS, calendar exposure is the sum of daily recorded weekly PAs
                divided by 10. For trainees, it is the sum of daily explicitly recorded job-plan
                FTE. Count ÷ exposure days × 28 gives the adjusted rate. PAs are already the
                recorded total, so LTFT is not applied a second time. Contract changes are weighted
                by dates; gaps/overlap and unknown dates block adjustment. Current grade and
                recorded active status are used, not a historical grade reconstruction.
              </p>
              <p>
                Approved leave is shown as distinct calendar days including half-days, without
                reasons. It is not subtracted from the denominator: leave entitlements, actual
                attendance, patient complexity and hours are not interchangeable. An allowance
                fraction is context only and never a contract substitute. Existing job-plan records
                may have been edited retrospectively. This view is not a compliance, payroll or
                fairness judgement.
              </p>
              {hasRole("admin") && (
                <Link to="/admin/job-plans" className="font-medium text-primary underline">
                  Review recorded job plans
                </Link>
              )}
            </div>
          </details>
        </>
      )}
    </div>
  );
}

function WorkloadDetail({ row, invalidRows }: { row: WorkloadRow; invalidRows: number }) {
  const [kind, setKind] = useState("all");
  const [visible, setVisible] = useState(16);
  const b = row.basis;
  const records = row.details.filter((d) => kind === "all" || d.kind === kind);
  const number = (n: number | null) => (n === null ? "—" : n.toFixed(1).replace(/\.0$/, ""));
  return (
    <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {metricKeys.map((k) => (
          <div key={k} className="rounded-md border bg-card p-2">
            <p className="text-xs text-muted-foreground">{METRICS[k].label}</p>
            <p className="font-semibold tabular-nums text-lg">{row.slots ? row.raw[k] : "—"}</p>
            <p className="text-xs text-muted-foreground">
              Adjusted: {number(adjustedRate(row, k, invalidRows))}
            </p>
          </div>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-2 text-sm">
        <div className="space-y-1">
          <h3 className="font-medium">Contract evidence</h3>
          <p>
            {formatDateGB(row.window.start)} – {formatDateGB(row.window.end)} · {b.days} calendar
            days
          </p>
          <p>
            {basisLabels[b.status]} · {b.coveredDays}/{b.days} days with usable plan data
          </p>
          {row.person.grade !== "trainee" && (
            <p>
              Mean recorded weekly plan: {number(b.meanPa)} total PAs · {number(b.meanDcc)} DCC ·{" "}
              {number(b.meanSpa)} SPA
            </p>
          )}
          <p>
            Recorded job-plan FTE: {b.meanFte === null ? "—" : (b.meanFte * 100).toFixed(0) + "%"}
          </p>
          {b.allowanceFte !== null && (
            <p>
              Leave allowance fraction: {(b.allowanceFte * 100).toFixed(0)}% (context, not used for
              rates)
            </p>
          )}
        </div>
        <div className="space-y-1">
          <h3 className="font-medium">Context and record checks</h3>
          <p>Approved calendar leave: {number(row.leaveDays)} days recorded</p>
          <p>{row.sourceDaysToCheck} calendar dates require source verification</p>
          <p>
            {row.ooh} clinical evening/night start dates · {row.other} other planned slots
          </p>
          <p>
            {row.mixed} mixed category · {row.uncertain} unclassified · {row.multiDuty} multiple
            duty types
          </p>
          <p>
            Additional slots: {row.extras.extra} extra · {row.extras.locum} locum · {row.extras.wli}{" "}
            WLI · {row.extras.sag} SAG. Categories may overlap within a slot.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap justify-between items-end gap-2">
        <h3 className="font-medium text-sm">Recorded slot detail</h3>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Category
          <select
            className="min-h-10 rounded border bg-background px-2"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setVisible(16);
            }}
          >
            <option value="all">All recorded slots</option>
            {["clinical", "spa", "other", "extra", "uncertain", "mixed"].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>
      {records.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No matching slot entries. This does not establish absence of work.
        </p>
      ) : (
        <ul className="divide-y border rounded-md bg-card px-2">
          {records.slice(0, visible).map((d) => (
            <li className="py-2 text-sm" key={d.date + "|" + d.session}>
              <Link
                to="/calendar"
                search={{
                  date: d.date,
                  view: "day",
                  late: d.session === "eve" || d.session === "night" || undefined,
                }}
                className="text-primary font-medium underline"
              >
                {formatDateGB(d.date)} · {d.session.toUpperCase()}
              </Link>
              <span className="ml-2 capitalize text-xs">{d.kind}</span>
              <p className="text-xs text-muted-foreground">
                {d.duties.map(dutyName).join(" · ")}
                {d.extraCategories.length > 0 && " · " + d.extraCategories.join(", ")}
                {d.multiDuty && " · Multiple duty types"}
                {!d.verified && " · Verify source"}
              </p>
            </li>
          ))}
        </ul>
      )}
      {records.length > visible && (
        <Button size="sm" variant="outline" onClick={() => setVisible(visible + 30)}>
          Show more ({records.length - visible} remaining)
        </Button>
      )}
    </div>
  );
}
