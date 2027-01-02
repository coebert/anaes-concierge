import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { PageLoading } from "@/components/loading";
import { formatDateGB } from "@/lib/utils";
import { dutyName, slotNames } from "@/features/duties/display";
import { loadCoverEvidence } from "./evidence-queries";
import { linkedSpecialty, reviewCandidates } from "./cover-evidence";
import { useCoverWorkload } from "@/features/workload-equity/use-cover-workload";
import { addDaysIso } from "@/features/leave/leave-count";
import type { MatrixPerson, MatrixDuty, MatrixLeave } from "./matrix";

type Props = {
  target: MatrixDuty;
  original: MatrixPerson;
  people: MatrixPerson[];
  commitments: ReadonlyMap<string, MatrixDuty[]>;
  leave: ReadonlyMap<string, MatrixLeave[]>;
  verify: (date: string) => boolean;
  start: string;
  end: string;
  today: string;
};

const categories = {
  "review-first": {
    name: "Matching evidence · review first",
    style: "border-primary/35 bg-primary/5",
  },
  check: { name: "Further checks needed", style: "border-warning/40 bg-warning-muted" },
  conflict: {
    name: "Recorded conflict / commitment",
    style: "border-destructive/30 bg-destructive/5",
  },
};

export default function CoverFinder({
  target,
  original,
  people,
  commitments,
  leave,
  verify,
  start,
  end,
  today,
}: Props) {
  const { user } = useAuth();
  const data = useQuery({
    queryKey: ["cover-evidence", user?.id, start, end, today, target.duty_type],
    queryFn: () => loadCoverEvidence(start, end, today, target.duty_type),
    staleTime: 30000,
    retry: false,
  });
  const [grade, setGrade] = useState("all");
  const [filter, setFilter] = useState("review");
  const [page, setPage] = useState(0);
  const [showWorkload, setShowWorkload] = useState(false);
  // Completed dates strictly before the target, including if the duty is in
  // the past. Never leak forward-looking duties into historical burden.
  const workloadEnd = addDaysIso(today < target.session_date ? today : target.session_date, -1);
  const workloadStart = addDaysIso(workloadEnd, -89);
  const workload = useCoverWorkload(workloadStart, workloadEnd, showWorkload);
  const candidates = useMemo(
    () =>
      data.data
        ? reviewCandidates({
            target,
            original,
            people,
            commitments,
            leave,
            verify,
            evidence: data.data,
          })
        : [],
    [data.data, target, original, people, commitments, leave, verify],
  );
  if (data.error)
    return (
      <QueryErrorNotice
        error={data.error}
        what="cover evidence"
        onRetry={() => void data.refetch()}
      />
    );
  if (!data.data || data.isFetching) return <PageLoading />;
  const evidence = data.data;
  const specialtyId = linkedSpecialty(target, new Map(evidence.sessions.map((s) => [s.id, s])));
  const specialty = evidence.specialties.find((s) => s.id === specialtyId)?.name;
  const counts = {
    "review-first": candidates.filter((c) => c.category === "review-first").length,
    check: candidates.filter((c) => c.category === "check").length,
    conflict: candidates.filter((c) => c.category === "conflict").length,
  };
  const filtered = candidates.filter(
    (c) =>
      (grade === "all" || c.person.grade === grade) &&
      (filter === "all" ||
        (filter === "review" ? c.category !== "conflict" : c.category === filter)),
  );
  const size = 12;
  const shownPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  return (
    <section className="space-y-3 rounded-xl border p-3 sm:p-4" aria-label="Cover evidence review">
      <div>
        <h3 className="font-semibold">Compare potential cover</h3>
        <p className="text-sm font-medium">
          {formatDateGB(target.session_date)} · {slotNames[target.session]} ·{" "}
          {dutyName(target.duty_type)}
          {specialty && " · " + specialty}
          {target.duty_type === "theatre" && " · " + (target.role_on_list || "Role unrecorded")}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Historical entries: {formatDateGB(evidence.historyStart)} –{" "}
          {formatDateGB(evidence.historyEnd)}. Rostered evidence only, not proof of delivered work.
          Similar duty history is not a current credential.
        </p>
      </div>
      {candidates.some((c) => c.sourceUnverified) && (
        <p
          role="status"
          className="rounded-md border border-warning/40 bg-warning-muted p-2 text-sm"
        >
          Target or adjacent date needs CLWRota verification. No staff are placed in Review first
          while evidence is unverified.
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(["review-first", "check", "conflict"] as const).map((c) => (
          <button
            type="button"
            key={c}
            onClick={() => {
              setFilter(c);
              setPage(0);
            }}
            aria-pressed={filter === c}
            className={
              "rounded-lg border p-3 text-left focus-visible:ring-2 focus-visible:ring-ring " +
              categories[c].style +
              (filter === c ? " ring-2 ring-ring" : "")
            }
          >
            <span className="block text-xl font-semibold tabular-nums">{counts[c]}</span>
            <span className="text-xs font-medium">{categories[c].name}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          Show
          <select
            className="min-h-11 rounded-md border bg-background px-2"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="review">Review first + further checks</option>
            <option value="review-first">Review first</option>
            <option value="check">Further checks</option>
            <option value="conflict">Recorded conflicts</option>
            <option value="all">All staff</option>
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          Grade
          <select
            className="min-h-11 rounded-md border bg-background px-2"
            value={grade}
            onChange={(e) => {
              setGrade(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">All grades</option>
            <option value="consultant">Consultant</option>
            <option value="sas">SAS</option>
            <option value="trainee">Trainee</option>
          </select>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        Grouped by recorded evidence, then most recent matching primary duty. No assignment or
        automated clinical eligibility decision. For SHO/SpR, only the exact recorded duty role
        matches; verify the current on-call group separately. Check rest, working hours,
        availability, patient-specific needs, local sign-off and consent with the rota team.
      </p>
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold">Recent workload context</h4>
            <p className="text-xs text-muted-foreground">
              Compare recorded on-call burden in the previous 90 completed dates.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={showWorkload}
            onClick={() => setShowWorkload(!showWorkload)}
          >
            {showWorkload ? "Hide context" : "Compare workload"}
          </Button>
        </div>
        {showWorkload && (
          <>
            <p className="text-xs text-muted-foreground">
              {formatDateGB(workloadStart)} – {formatDateGB(workloadEnd)}. Planned dates and
              explicit additional ICU/general calls are separate. Weekend and clustering counts
              include both, counting each date once. The adjusted planned rate is per 28 equivalent
              calendar days. No eligibility group or candidate ordering changes; these records do
              not establish actual work, rest, or contractual fairness.
            </p>
            {workload.error ? (
              <QueryErrorNotice
                error={workload.error}
                what="historical workload"
                onRetry={workload.retry}
              />
            ) : workload.pending ? (
              <p role="status" className="text-sm">
                Checking recorded workload…
              </p>
            ) : !workload.patterns ? (
              <p role="status" className="text-sm">
                Workload evidence unavailable.
              </p>
            ) : (
              <Link to="/workload-equity" className="text-sm font-medium text-primary underline">
                Open workload equity
              </Link>
            )}
          </>
        )}
      </div>
      {filtered.length === 0 ? (
        <p className="rounded-md bg-muted p-3 text-sm">
          No staff in this evidence group for the chosen filters. This does not establish a staffing
          gap.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {filtered.slice(shownPage * size, (shownPage + 1) * size).map((c) => {
            const pattern = showWorkload ? workload.patterns?.get(c.person.id) : undefined;
            return (
              <li
                key={c.person.id}
                className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
              >
                <div className="min-w-0">
                  <Link
                    to="/calendar/staff/$staffId"
                    params={{ staffId: c.person.id }}
                    search={{ date: target.session_date, view: "week" }}
                    className="font-medium text-primary underline break-words"
                  >
                    {c.person.full_name || "Name unavailable"}
                  </Link>
                  <p className="text-xs capitalize text-muted-foreground">
                    {c.person.grade ?? "Unknown"} {c.person.training_level ?? ""}
                  </p>
                  <span
                    className={
                      "inline-block mt-1 rounded border px-2 py-1 text-xs font-medium " +
                      categories[c.category].style
                    }
                  >
                    {categories[c.category].name}
                  </span>
                </div>
                <div className="space-y-1 text-sm">
                  <p>
                    <strong>Commitments:</strong> {c.commitment}
                  </p>
                  <p>
                    <strong>Matching history:</strong>{" "}
                    {c.priorSlots
                      ? c.priorSlots +
                        " recorded slot" +
                        (c.priorSlots === 1 ? "" : "s") +
                        " · latest " +
                        formatDateGB(c.lastDate!)
                      : "No matching slot recorded in lookback"}
                  </p>
                  {c.groupEvidence && (
                    <p>
                      <strong>On-call group:</strong> {c.groupEvidence}
                    </p>
                  )}
                  {!c.gradeMatch && (
                    <p>
                      <strong>Grade:</strong> Different grade / solo-cover rule needs review.
                    </p>
                  )}
                  <p>
                    <strong>Sign-offs:</strong> {c.credential.detail.join("; ")}
                  </p>
                  {showWorkload && workload.patterns && (
                    <div className="mt-2 rounded-md border bg-muted/20 p-2 space-y-1">
                      <p className="text-xs font-medium">90-day recorded workload</p>
                      {pattern?.hasRecords ? (
                        <>
                          <p className="text-xs">
                            {pattern.planned} planned call starts
                            {c.person.grade === "consultant" &&
                              " · General " + pattern.general + " · ICU " + pattern.icu}
                            {" · " + pattern.additional + " explicit additional consultant calls"}
                          </p>
                          <p className="text-xs">
                            {pattern.weekend} weekend starts · max {pattern.peakSeven ?? "—"} in 7
                            days · adjusted planned rate{" "}
                            {pattern.rate === null ? "—" : pattern.rate.toFixed(1)}
                          </p>
                          {pattern.provisional && (
                            <p className="text-xs text-muted-foreground">
                              Incomplete evidence; observed counts only, no adjusted rate.
                            </p>
                          )}
                          {!pattern.provisional && pattern.rate === null && (
                            <p className="text-xs text-muted-foreground">
                              Dated contract basis unavailable for adjustment.
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No assessable record for this period; unknown workload, not zero.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {filtered.length > size && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={shownPage === 0}
            onClick={() => setPage(shownPage - 1)}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground" role="status">
            {shownPage * size + 1}–{Math.min((shownPage + 1) * size, filtered.length)} of{" "}
            {filtered.length}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={(shownPage + 1) * size >= filtered.length}
            onClick={() => setPage(shownPage + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
