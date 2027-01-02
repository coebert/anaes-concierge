import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { useLondonToday } from "@/hooks/use-london-today";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { PageLoading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { compareBySurname } from "@/lib/name-sort";
import { loadCoverMatrix } from "@/features/cover-planning/queries";
import { groupByStaff, groupDutyCommitments } from "@/features/cover-planning/matrix";
import AvailabilityMatrix from "@/features/cover-planning/AvailabilityMatrix";
import NamedAbsence from "@/features/cover-planning/NamedAbsence";
import DutyCoverSearch from "@/features/cover-planning/DutyCoverSearch";

export const Route = createFileRoute("/_authenticated/cover-planning")({
  head: () => ({ meta: [{ title: "Cover planning — Anaesthesia Rota Ally" }] }),
  component: CoverPlanning,
});

function CoverPlanning() {
  const { loading, hasRole, user } = useAuth();
  if (loading) return <PageLoading />;
  if (!hasRole("admin") && !hasRole("rota_coordinator")) return <Navigate to="/" />;
  return <CoverWorkspace key={user?.id} />;
}

function CoverWorkspace() {
  const today = useLondonToday();
  const [start, setStart] = useState(today);
  const [length, setLength] = useState(7);
  const [dayOnly, setDayOnly] = useState(false);
  const [grade, setGrade] = useState("all");
  const [search, setSearch] = useState("");
  const [personId, setPersonId] = useState("");
  const [finder, setFinder] = useState<"duty" | "person">("duty");
  const [page, setPage] = useState(0);
  const end = addDaysIso(start, length - 1);
  const { user, hasRole } = useAuth();
  const data = useQuery({
    queryKey: ["cover-planning", user?.id, start, end],
    queryFn: () => loadCoverMatrix(start, end),
    retry: false,
    staleTime: 30000,
  });
  const evidence = useQuery(weekEvidence(addDaysIso(start, -2), addDaysIso(end, 1)));
  const verify = (date: string) =>
    !!evidence.error || evidence.isFetching || data.isFetching || verifyWeek(evidence.data, date);
  const dates = useMemo(
    () => Array.from({ length: dayOnly ? 1 : length }, (_, i) => addDaysIso(start, i)),
    [dayOnly, length, start],
  );
  const people = useMemo(
    () =>
      (data.data?.people ?? [])
        .slice()
        .sort((a, b) => compareBySurname(a.full_name, b.full_name) || a.id.localeCompare(b.id)),
    [data.data],
  );
  const duties = useMemo(() => groupDutyCommitments(data.data?.duties ?? []), [data.data]);
  const leave = useMemo(() => groupByStaff(data.data?.leave ?? []), [data.data]);
  const visible = people.filter(
    (p) =>
      (grade === "all" || grade === p.grade) &&
      (p.full_name ?? "")
        .toLocaleLowerCase("en-GB")
        .includes(search.trim().toLocaleLowerCase("en-GB")),
  );
  const pageSize = 25;
  const lastPage = Math.max(0, Math.ceil(visible.length / pageSize) - 1);
  const shownPage = Math.min(page, lastPage);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Cover planning"
        description="Review recorded duties, leave and working patterns. Never assumes a blank slot means available."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/specialty-resilience">Specialty resilience</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/workload-equity">Workload equity</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/training-opportunities">Training opportunities</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/robustness/simulate">Grade-based simulation</Link>
            </Button>
          </div>
        }
      />
      <div className="flex flex-wrap gap-2 rounded-xl border bg-card p-3 items-end">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Start date
          <input
            type="date"
            value={start}
            onChange={(e) => {
              if (isValidIsoDate(e.target.value)) setStart(e.target.value);
            }}
            className="min-h-11 rounded-md border bg-background px-2"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Range
          <select
            className="min-h-11 rounded-md border bg-background px-2"
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
          >
            <option value={7}>7 days</option>
            <option value={14}>14 days</option>
            <option value={28}>28 days</option>
          </select>
        </label>
        <Button variant="outline" onClick={() => setStart(addDaysIso(start, -length))}>
          Previous
        </Button>
        <Button variant="outline" onClick={() => setStart(today)}>
          Today
        </Button>
        <Button variant="outline" onClick={() => setStart(addDaysIso(start, length))}>
          Next
        </Button>
      </div>
      <RotaWeekEvidence
        start={start}
        end={addDaysIso(end, 1)}
        previousNight={addDaysIso(start, -1)}
      />
      {data.error ? (
        <QueryErrorNotice
          error={data.error}
          what="staff commitments and leave"
          onRetry={() => void data.refetch()}
        />
      ) : !data.data ? (
        <PageLoading />
      ) : (
        <>
          <div className="flex flex-wrap gap-2" aria-label="Cover finder mode">
            <Button
              variant={finder === "duty" ? "default" : "outline"}
              aria-pressed={finder === "duty"}
              onClick={() => setFinder("duty")}
            >
              Find by duty
            </Button>
            <Button
              variant={finder === "person" ? "default" : "outline"}
              aria-pressed={finder === "person"}
              onClick={() => setFinder("person")}
            >
              Find by staff member
            </Button>
            <Button asChild variant="ghost">
              <Link to="/leave/forecast">Explore leave windows</Link>
            </Button>
          </div>
          {finder === "duty" ? (
            <DutyCoverSearch
              key={start + "|" + end}
              people={people}
              duties={data.data.duties}
              commitments={duties}
              leave={leave}
              start={start}
              end={end}
              today={today}
              verify={verify}
              uncertain={
                !evidence.data ||
                !!evidence.error ||
                evidence.isFetching ||
                evidence.data.some((e) => e.verify)
              }
              refreshing={data.isFetching}
            />
          ) : (
            <NamedAbsence
              people={people}
              personId={people.some((p) => p.id === personId) ? personId : ""}
              onChange={setPersonId}
              duties={data.data.duties}
              commitments={duties}
              leave={leave}
              verify={verify}
              today={today}
              start={start}
              end={end}
              uncertain={
                !evidence.data ||
                !!evidence.error ||
                evidence.isFetching ||
                data.isFetching ||
                evidence.data.some((e) => e.verify)
              }
            />
          )}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Staff commitments</h2>
              <span className="text-xs text-muted-foreground">
                {visible.length} of {people.length} staff
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-medium">
                Find staff
                <input
                  className="min-h-11 rounded-md border bg-background px-3"
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Search by name"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Staff group
                <select
                  className="min-h-11 rounded-md border bg-background px-2"
                  value={grade}
                  onChange={(e) => {
                    setGrade(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="all">All grades</option>
                  <option value="consultant">Consultants</option>
                  <option value="sas">SAS</option>
                  <option value="trainee">Trainees</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Display
                <select
                  className="min-h-11 rounded-md border bg-background px-2"
                  value={dayOnly ? "day" : "range"}
                  onChange={(e) => setDayOnly(e.target.value === "day")}
                >
                  <option value="range">Full range</option>
                  <option value="day">Start date only</option>
                </select>
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Scroll across dates. Night duty continues into the next day; an ending night triggers
              review. Leave status is shown without reasons. Check source, specialty eligibility and
              rest separately.{" "}
              {hasRole("admin") && (
                <Link to="/admin/competencies" className="font-medium text-primary underline">
                  Competency register
                </Link>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={shownPage === 0}
                onClick={() => setPage(shownPage - 1)}
              >
                Previous staff
              </Button>
              <span className="text-xs text-muted-foreground" role="status">
                {visible.length ? shownPage * pageSize + 1 : 0}–
                {Math.min((shownPage + 1) * pageSize, visible.length)} of {visible.length}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={shownPage === lastPage}
                onClick={() => setPage(shownPage + 1)}
              >
                Next staff
              </Button>
            </div>
            <AvailabilityMatrix
              people={visible.slice(shownPage * pageSize, (shownPage + 1) * pageSize)}
              dates={dates}
              duties={duties}
              leave={leave}
              verify={verify}
            />
          </section>
        </>
      )}
    </div>
  );
}
