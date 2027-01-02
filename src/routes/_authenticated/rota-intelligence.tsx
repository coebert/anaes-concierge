import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth-context";
import { useLondonToday } from "@/hooks/use-london-today";
import { addDaysIso } from "@/features/leave/leave-count";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { PageLoading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { formatDateTimeGB } from "@/lib/utils";
import { getMyIntelligence } from "@/features/rota-intelligence/intelligence.functions";
import { REVIEW_DAYS } from "@/features/rota-intelligence/model";
import {
  clearBaseline,
  compareReview,
  markReviewed,
  readBaseline,
  writeBaseline,
  type ReviewBaseline,
} from "@/features/rota-intelligence/review-storage";
import ReviewChanges from "@/features/rota-intelligence/ReviewChanges";
import CommitmentTimeline from "@/features/rota-intelligence/CommitmentTimeline";
import DepartmentPlanning from "@/features/rota-intelligence/DepartmentPlanning";

export const Route = createFileRoute("/_authenticated/rota-intelligence")({
  head: () => ({ meta: [{ title: "My rota intelligence — Anaesthesia Rota Ally" }] }),
  component: IntelligencePage,
});
function IntelligencePage() {
  const { user, loading, roles, hasRole } = useAuth();
  if (loading) return <PageLoading />;
  if (!user || !roles.length) return <Navigate to="/" />;
  return (
    <IntelligenceWorkspace
      key={user.id}
      owner={user.id}
      coordinator={hasRole("admin") || hasRole("rota_coordinator")}
    />
  );
}
function IntelligenceWorkspace({ owner, coordinator }: { owner: string; coordinator: boolean }) {
  const today = useLondonToday(),
    prev = addDaysIso(today, -1),
    end = addDaysIso(today, REVIEW_DAYS - 1),
    next = addDaysIso(end, 1);
  const fetchReview = useServerFn(getMyIntelligence);
  const data = useQuery({
    queryKey: ["assignments", "my-intelligence", owner, today],
    queryFn: () => fetchReview(),
    retry: false,
    refetchInterval: 300000,
    staleTime: 30000,
  });
  const source = useQuery(weekEvidence(prev, next));
  const [baseline, setBaseline] = useState<ReviewBaseline | null>(null);
  const [ready, setReady] = useState(false),
    [storageError, setStorageError] = useState<string | null>(null),
    [notice, setNotice] = useState("");
  useEffect(() => {
    try {
      setBaseline(readBaseline(owner));
    } catch {
      setStorageError(
        "Tab storage is unavailable; you can review duties but cannot save comparisons.",
      );
    }
    setReady(true);
  }, [owner]);
  const result = data.data?.today === today ? data.data : undefined;
  const now = ready ? Date.now() : 0;
  const fresh = (at: number) => at > 0 && at <= now && now - at < 300000;
  const sourceCurrent = !source.error && !source.isFetching && fresh(source.dataUpdatedAt);
  const verified = (date: string) => sourceCurrent && !verifyWeek(source.data, date);
  const current = !!result && !data.error && !data.isFetching && fresh(data.dataUpdatedAt);
  const comparable = (date: string) =>
    current &&
    verified(date) &&
    !result?.days.find((d) => d.date === date)?.concerns.some((c) => c.kind === "list");
  const canSave =
    ready && !storageError && !!result && result.digests.some((d) => comparable(d.date));
  // Never compare stale data, missing list links or a failed read.
  const comparison = compareReview(baseline, result?.digests ?? [], comparable, now || Date.now());
  function save() {
    if (!canSave || !result) return;
    // A tab may have been idle since its last render. Never save stale evidence.
    const saveTime = Date.now();
    if (
      [data.dataUpdatedAt, source.dataUpdatedAt].some(
        (at) => at <= 0 || at > saveTime || saveTime - at >= 300000,
      )
    ) {
      setNotice("Refresh the records and source evidence before saving a review.");
      return;
    }
    try {
      const b = markReviewed(owner, baseline, result.digests, today, comparable);
      writeBaseline(b);
      setBaseline(b);
      setNotice(
        "Saved current verified dates in this tab. Dates needing source or list verification were not marked reviewed.",
      );
    } catch {
      setStorageError("Could not save this review in tab storage.");
    }
  }
  function clear() {
    try {
      clearBaseline();
      setBaseline(null);
      setNotice("Saved review cleared.");
      setStorageError(null);
    } catch {
      setStorageError("Could not clear the saved review. Close this tab to discard its storage.");
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title="My rota intelligence"
        description="Review what has changed and what needs checking in your upcoming rota."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/me">My rota</Link>
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                void data.refetch();
                void source.refetch();
              }}
              disabled={data.isFetching || source.isFetching}
            >
              Refresh
            </Button>
          </div>
        }
      />
      <RotaWeekEvidence start={today} end={next} previousNight={prev} />
      {data.error ? (
        <QueryErrorNotice
          error={data.error}
          what="your recorded commitments"
          onRetry={() => void data.refetch()}
        />
      ) : !result ? (
        <PageLoading />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Imported records read {formatDateTimeGB(result.generatedAt)}. No changes are made to
            CLWRota.
          </p>
          {notice && (
            <p role="status" className="rounded-md border p-2 text-sm">
              {notice}
            </p>
          )}
          <ReviewChanges
            data={result}
            comparison={comparison}
            ready={ready}
            storageError={storageError}
            canSave={canSave}
            hasBaseline={!!baseline?.days.length}
            onSave={save}
            onClear={clear}
          />
          <CommitmentTimeline
            days={result.days}
            verified={(d) =>
              current && verified(d) && verified(addDaysIso(d, -1)) && verified(addDaysIso(d, 1))
            }
          />
        </>
      )}
      {coordinator && <DepartmentPlanning today={today} />}
    </div>
  );
}
