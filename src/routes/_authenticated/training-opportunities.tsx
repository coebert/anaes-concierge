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
import { compareBySurname } from "@/lib/name-sort";
import { formatDateGB } from "@/lib/utils";
import { loadTrainingOpportunities } from "@/features/training-opportunities/queries";
import { historicalExposure, upcomingOpportunities } from "@/features/training-opportunities/model";
import ExposurePanel from "@/features/training-opportunities/ExposurePanel";
import OpportunityPanel from "@/features/training-opportunities/OpportunityPanel";
import CohortPanel from "@/features/training-opportunities/CohortPanel";

export const Route = createFileRoute("/_authenticated/training-opportunities")({
  head: () => ({ meta: [{ title: "Training opportunities — Anaesthesia Rota Ally" }] }),
  component: TrainingPage,
});
function TrainingPage() {
  const { loading, user, hasRole } = useAuth();
  if (loading) return <PageLoading />;
  if (!hasRole("admin") && !hasRole("rota_coordinator")) return <Navigate to="/" />;
  return <TrainingWorkspace key={user?.id} />;
}
function TrainingWorkspace() {
  const { user, hasRole } = useAuth();
  const today = useLondonToday();
  const [lookback, setLookback] = useState(90);
  const [ahead, setAhead] = useState(14);
  const [traineeId, setTraineeId] = useState("");
  const [specialtyId, setSpecialtyId] = useState("");
  const start = addDaysIso(today, -lookback),
    historyEnd = addDaysIso(today, -1),
    end = addDaysIso(today, ahead - 1);
  const prev = addDaysIso(today, -1),
    next = addDaysIso(end, 1);
  const data = useQuery({
    queryKey: ["training-opportunities", user?.id, start, today, end],
    queryFn: () => loadTrainingOpportunities(start, today, end),
    staleTime: 30000,
    retry: false,
  });
  const prior = useQuery(weekEvidence(start, historyEnd));
  const future = useQuery(weekEvidence(prev, next));
  const report = useMemo(
    () =>
      data.data
        ? historicalExposure(
            data.data,
            start,
            historyEnd,
            (d) => !!prior.error || verifyWeek(prior.data, d),
          )
        : [],
    [data.data, start, historyEnd, prior.data, prior.error],
  );
  const trainees = report
    .slice()
    .sort(
      (a, b) =>
        compareBySurname(a.person.full_name, b.person.full_name) ||
        a.person.id.localeCompare(b.person.id),
    );
  const specialties = (data.data?.specialties ?? [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const row = trainees.find((t) => t.person.id === traineeId) ?? trainees[0];
  const specialty = specialties.find((s) => s.id === specialtyId) ?? specialties[0];
  const opportunities = useMemo(
    () =>
      data.data && row
        ? upcomingOpportunities(
            data.data,
            row.person,
            today,
            end,
            (d) => !!future.error || verifyWeek(future.data, d),
          )
        : [],
    [data.data, row, today, end, future.data, future.error],
  );
  const filtered = opportunities.filter((r) => r.session.specialty_id === specialty?.id);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Training opportunities"
        description="Connect rostered specialty exposure with upcoming lists and potential educational discussions."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/admin/supervision">Educational supervision</Link>
            </Button>
            {hasRole("admin") && (
              <Button variant="outline" asChild>
                <Link to="/admin/analytics/trainee-exposure">Annual exposure report</Link>
              </Button>
            )}
          </div>
        }
      />
      <div className="rounded-xl border bg-card p-3 sm:p-4 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-sm font-medium mb-2">Exposure lookback</p>
          <div className="flex flex-wrap gap-2">
            {[28, 90, 180, 365].map((n) => (
              <Button
                key={n}
                size="sm"
                variant={lookback === n ? "default" : "outline"}
                aria-pressed={lookback === n}
                onClick={() => setLookback(n)}
              >
                {n} days
              </Button>
            ))}
          </div>
          <p className="text-xs mt-2 text-muted-foreground">
            {formatDateGB(start)} – {formatDateGB(historyEnd)}
          </p>
        </div>
        <div>
          <p className="text-sm font-medium mb-2">Upcoming lists</p>
          <div className="flex flex-wrap gap-2">
            {[7, 14, 28].map((n) => (
              <Button
                key={n}
                size="sm"
                variant={ahead === n ? "default" : "outline"}
                aria-pressed={ahead === n}
                onClick={() => setAhead(n)}
              >
                {n} days
              </Button>
            ))}
          </div>
          <p className="text-xs mt-2 text-muted-foreground">
            {formatDateGB(today)} – {formatDateGB(end)}
          </p>
        </div>
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <div className="space-y-1">
          <p className="text-xs font-medium">Historical rota source</p>
          <RotaWeekEvidence start={start} end={historyEnd} />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium">Upcoming source and adjacent dates</p>
          <RotaWeekEvidence start={today} end={next} previousNight={prev} />
        </div>
      </div>
      {data.error ? (
        <QueryErrorNotice
          error={data.error}
          what="training exposure and upcoming lists"
          onRetry={() => void data.refetch()}
        />
      ) : !data.data ? (
        <PageLoading />
      ) : !row ? (
        <p className="rounded-xl border p-4">No active trainees recorded.</p>
      ) : (
        <>
          <div
            id="training-person-selection"
            className="rounded-xl border bg-card p-3 sm:p-4 flex flex-wrap gap-3 scroll-mt-24"
          >
            <label className="flex flex-1 min-w-48 flex-col gap-1 text-sm font-medium">
              Trainee
              <select
                value={row.person.id}
                onChange={(e) => setTraineeId(e.target.value)}
                className="min-h-11 rounded-md border bg-background px-2 max-w-full"
              >
                {trainees.map((t) => (
                  <option key={t.person.id} value={t.person.id}>
                    {t.person.full_name || "Name unavailable"} ·{" "}
                    {t.person.training_level || "Level unknown"}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-1 min-w-48 flex-col gap-1 text-sm font-medium">
              Specialty to explore
              <select
                value={specialty?.id ?? ""}
                onChange={(e) => setSpecialtyId(e.target.value)}
                className="min-h-11 rounded-md border bg-background px-2 max-w-full"
              >
                {!specialties.length && <option value="">No specialties recorded</option>}
                {specialties.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ExposurePanel
            key={row.person.id + "|" + start}
            row={row}
            specialties={specialties}
            targets={data.data.targets}
            selectSpecialty={(id) => {
              setSpecialtyId(id);
              document
                .getElementById("upcoming-training-lists")
                ?.scrollIntoView({ block: "start" });
            }}
          />
          {specialty && (
            <>
              <OpportunityPanel
                key={row.person.id + "|" + specialty.id + "|" + end}
                rows={filtered}
                specialty={specialty.name}
              />
              <CohortPanel
                rows={trainees}
                specialtyId={specialty.id}
                specialtyName={specialty.name}
                selected={row.person.id}
                select={(id) => {
                  setTraineeId(id);
                  document
                    .getElementById("training-person-selection")
                    ?.scrollIntoView({ block: "start" });
                }}
              />
            </>
          )}
          <details className="rounded-xl border p-3 text-sm">
            <summary className="font-medium cursor-pointer">How to interpret the evidence</summary>
            <div className="text-muted-foreground space-y-2 mt-2">
              <p>
                Counts use the current active trainee cohort and recorded placement dates, primary
                AM/PM theatre assignments, and a matching list, date, slot and specialty. Duplicates
                collapse; unlinked and contradictory slots are excluded and flagged. Recorded
                supervised/solo roles and mapped current consultant/SAS references are separate
                indicators, not actual supervision or completed competencies. Stored level
                references are not adjusted for the selected time period.
              </p>
              <p>
                Upcoming lists exclude private and inactive/unknown theatres. Discussion prompts
                require current published import evidence for adjacent dates, known trainee dates, a
                mapped senior with no identified overlapping or overnight commitment, no other
                linked trainee, and no identified trainee duty, pending/approved leave,
                working-pattern or adjacent-night concern. Blank entries never establish free
                capacity or eligibility. Other current lists remain visible for review.
              </p>
              <p>
                No assignments or educational records are changed. Use local training requirements
                and supervisors' judgement when planning.
              </p>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
