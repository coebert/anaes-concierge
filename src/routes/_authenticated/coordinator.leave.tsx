import { refreshLeaveViews } from "@/features/leave/refresh-views";
import { leaveDates } from "@/features/leave/leave-dates";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle, Check, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { optimisticUpdateLeaveStatus } from "@/features/leave/optimistic-cancel-leave";
import {
  loadConflictBatch,
  describeConflict,
  type LeaveConflict,
} from "@/features/leave/leave-utils";
import { leaveYearWindow, leaveYearStartFor } from "@/features/leave/leave-count";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { pagedSelect } from "@/lib/paged-select";
import { chunkIds } from "@/lib/supabase-chunked";
import {
  computeStudyBudget,
  previewAfterDecision,
  type StudyLeaveRow,
} from "@/features/leave/study-leave-budget";
import { leaveWorkingDays } from "@/features/leave/leave-allowances";
import { StudyLeaveBudgetCard } from "@/components/leave/StudyLeaveBudgetCard";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { notifyLeaveDecided } from "@/features/leave/leave-notifications.functions";
import { formatDateGB } from "@/lib/utils";
import { PageLoading } from "@/components/loading";

interface LeaveRow {
  id: string;
  staff_id: string;
  type: string;
  status: string;
  start_date: string;
  end_date: string;
  half_day_start: string | null;
  half_day_end: string | null;
  reason: string | null;
  decision_notes: string | null;
  decided_at: string | null;
  reserve_listed_at: string | null;
  created_at: string;
  updated_at: string;
  study_cost_gbp: number | null;
}

interface AllowanceRow {
  staff_id: string;
  leave_year_start: string;
  study_days: number;
  study_budget_gbp: number;
}

interface StaffProfile {
  name: string;
  grade: string | null;
}

function yearFor(r: LeaveRow, allowances: AllowanceRow[]) {
  const match = allowances
    .filter(
      (a) =>
        a.staff_id === r.staff_id &&
        a.leave_year_start <= r.start_date &&
        leaveYearWindow(a.leave_year_start).endExclusive > r.start_date,
    )
    .sort((a, b) => b.leave_year_start.localeCompare(a.leave_year_start))[0];
  return {
    allowance: match,
    yearStart: match?.leave_year_start ?? leaveYearStartFor(r.start_date, "2000-04-01"),
  };
}

async function loadQueue() {
  const rows = await pagedSelect<LeaveRow>(
    "leave_requests",
    "id,staff_id,type,status,start_date,end_date,half_day_start,half_day_end,reason,decision_notes,decided_at,reserve_listed_at,created_at,updated_at,study_cost_gbp",
    { order: ["-created_at", "id"] },
  );
  const batches = chunkIds([...new Set(rows.map((r) => r.staff_id))]);
  const [people, limits] = await Promise.all([
    Promise.all(
      batches.map((ids) =>
        pagedSelect<{ id: string; full_name: string; grade: string | null }>(
          "profiles",
          "id,full_name,grade",
          { filter: (q) => q.in("id", ids), order: ["id"] },
        ),
      ),
    ),
    Promise.all(
      batches.map((ids) =>
        pagedSelect<AllowanceRow>(
          "leave_allowances",
          "staff_id,leave_year_start,study_days,study_budget_gbp",
          { filter: (q) => q.in("staff_id", ids), order: ["id"] },
        ),
      ),
    ),
  ]);
  const profiles = new Map(people.flat().map((p) => [p.id, { name: p.full_name, grade: p.grade }]));
  return { rows, profiles, allowances: limits.flat() };
}

export const Route = createFileRoute("/_authenticated/coordinator/leave")({
  head: () => ({ meta: [{ title: "Coordinator — Leave — Salisbury Anaesthetics Rota" }] }),
  component: ApproveLeavePage,
});

function ApproveLeavePage() {
  const auth = useAuth();
  if (auth.loading) return <PageLoading />;
  if (!auth.user || !auth.isCoordinatorOrAdmin())
    return <p>Coordinator access required to review leave.</p>;
  return <LeaveQueue />;
}

function LeaveQueue() {
  const { user } = useAuth();
  const [tab, setTab] = useState("pending");
  const [page, setPage] = useState(0);
  const queue = useQuery({
    queryKey: ["leave-queue", user?.id],
    queryFn: loadQueue,
    retry: false,
    gcTime: 0,
  });
  const rows = queue.data?.rows ?? [];
  const filtered = rows.filter((r) => (r.status === "pending") === (tab === "pending"));
  const pages = Math.ceil(filtered.length / 12);
  const current = Math.min(page, Math.max(0, pages - 1));
  const visible = filtered.slice(current * 12, current * 12 + 12);
  const cover = useQuery({
    queryKey: [
      "leave-impact",
      user?.id,
      queue.dataUpdatedAt,
      visible.map((r) => [r.id, r.updated_at]),
    ],
    queryFn: () => loadConflictBatch(visible),
    enabled: !queue.error && tab === "pending" && visible.length > 0,
    retry: false,
    gcTime: 0,
  });
  if (queue.error)
    return (
      <QueryErrorNotice
        what="leave requests"
        error="The queue is unavailable."
        onRetry={() => void queue.refetch()}
      />
    );
  if (!queue.data) return <PageLoading />;
  const { profiles, allowances } = queue.data;
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Approve leave</h1>
        <p className="text-sm text-muted-foreground">
          Pending requests with cover-impact analysis.
        </p>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v);
          setPage(0);
        }}
      >
        <TabsList>
          <TabsTrigger value="pending">
            Pending{" "}
            {rows.filter((r) => r.status === "pending").length > 0 &&
              `(${rows.filter((r) => r.status === "pending").length})`}
          </TabsTrigger>
          <TabsTrigger value="decided">Decided</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="space-y-4 mt-4">
          {pages > 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>
                Previous
              </Button>
              Page {current + 1} of {pages}
              <Button
                variant="outline"
                disabled={current + 1 >= pages}
                onClick={() => setPage(current + 1)}
              >
                Next
              </Button>
            </div>
          )}
          {filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {tab === "pending" ? "No pending leave requests." : "No decisions recorded."}
            </p>
          ) : (
            visible.map((r) => (
              <LeaveCard
                key={r.id + r.updated_at}
                row={r}
                profile={
                  profiles.get(r.staff_id) ?? { name: "Staff identity unavailable", grade: null }
                }
                {...yearFor(r, allowances)}
                studyRows={rows}
                conflicts={cover.error ? null : (cover.data?.get(r.id) ?? null)}
                loading={queue.isFetching || cover.isFetching}
                identityKnown={!!profiles.get(r.staff_id)?.name}
                retry={() => void cover.refetch()}
                onChanged={() => void queue.refetch()}
              />
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function LeaveCard({
  row,
  profile,
  allowance,
  studyRows,
  yearStart,
  onChanged,
  conflicts,
  loading,
  retry,
  identityKnown,
}: {
  row: LeaveRow;
  conflicts: LeaveConflict[] | null;
  loading: boolean;
  retry: () => void;
  identityKnown: boolean;
  profile: StaffProfile;
  allowance: AllowanceRow | undefined;
  studyRows: StudyLeaveRow[];
  yearStart: string;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const staffName = profile.name;
  const notifyDecided = useServerFn(notifyLeaveDecided);
  const [checkIssue, setCheckIssue] = useState("");
  const [notes, setNotes] = useState("");
  const [acting, setActing] = useState(false);
  const [costInput, setCostInput] = useState<string>(
    row.study_cost_gbp != null ? String(row.study_cost_gbp) : "",
  );

  const isStudy = row.type === "study";
  const requestDays = leaveWorkingDays(row, yearStart);
  const crossesYear = row.end_date >= leaveYearWindow(yearStart).endExclusive;
  const requestCostGbp = useMemo(() => {
    const n = Number.parseFloat(costInput);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [costInput]);

  const baseBudget = useMemo(
    () =>
      isStudy ? computeStudyBudget(row.staff_id, studyRows, allowance, yearStart, row.id) : null,
    [isStudy, row.staff_id, row.id, studyRows, allowance, yearStart],
  );
  const previewBudget = useMemo(
    () =>
      baseBudget
        ? previewAfterDecision(
            baseBudget,
            { days: requestDays, costGbp: requestCostGbp },
            "approved",
          )
        : null,
    [baseBudget, requestDays, requestCostGbp],
  );

  const self = user?.id === row.staff_id;
  const canApprove =
    !self && !!conflicts && !loading && !!row.updated_at && identityKnown && !checkIssue;
  const decide = async (status: "approved" | "rejected", reserveList = false) => {
    if (
      !user ||
      self ||
      acting ||
      !identityKnown ||
      !row.updated_at ||
      (status === "approved" && !canApprove)
    )
      return;
    const cost = costInput.trim() === "" ? null : Number(costInput);
    if (isStudy && cost !== null && (!Number.isFinite(cost) || cost < 0))
      return toast.error("Enter a valid cost.");
    setActing(true);
    if (status === "approved") {
      try {
        const current = (await loadConflictBatch([row])).get(row.id);
        if (!current || JSON.stringify(current) !== JSON.stringify(conflicts)) {
          setCheckIssue(
            "Cover has changed. Reload the check and review the new duties before approving.",
          );
          setActing(false);
          return;
        }
      } catch {
        setCheckIssue("Unable to verify current duties. No decision has been saved.");
        setActing(false);
        return;
      }
    }
    // Optimistic path — patches every mounted wellbeing cache
    // (`["my-wellbeing", ...]` + `["admin-wellbeing"]`) BEFORE the
    // Supabase round-trip so the personal card and admin retention
    // row recompute instantly, then reconciles via
    // `invalidateWellbeing` on success or rolls back on failure.
    // Mirrors the cancel flow's contract exactly.
    const reserveListedAt = reserveList ? new Date().toISOString() : null;
    const result = await optimisticUpdateLeaveStatus({
      id: row.id,
      status,
      checkedApproval: () =>
        supabase.rpc("approve_checked_leave", {
          p_id: row.id,
          p_version: row.updated_at,
          p_notes: notes || null,
          p_cost: isStudy ? cost : null,
          p_duties: (conflicts ?? [])
            .filter((c) => c.type === "rota_assignment")
            .map((c) => ({ id: c.assignmentId, updated_at: c.changedAt })),
        }),
      decisionGuard: { updatedAt: row.updated_at, ...(isStudy ? { studyCost: cost } : {}) },
      reason: `leave.decide:${status}${reserveList ? "+reserve" : ""}`,
      // decided_by/decided_at are stamped by the server trigger.
      extraPatch: {
        decision_notes: notes || null,
        ...(reserveList ? { reserve_listed_at: reserveListedAt } : {}),
      },
      supabase: supabase as unknown as Parameters<
        typeof optimisticUpdateLeaveStatus
      >[0]["supabase"],
      qc,
    });
    setActing(false);
    if (!result.ok) {
      toast.error(result.error.message);
      onChanged();
      return;
    }
    refreshLeaveViews(qc);
    toast.success(reserveList ? "Rejected & placed on reserve list" : `Leave ${status}`);
    void notifyDecided({ data: { leaveId: row.id } }).catch((e) =>
      console.error("notify failed", e),
    );
  };

  const ownConflicts = (conflicts ?? []).filter((c) => c.type === "rota_assignment");
  const otherConflicts = (conflicts ?? []).filter((c) => c.type === "other_leave");

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">{staffName}</CardTitle>
            <div className="text-xs text-muted-foreground mt-1">
              <span className="capitalize">{row.type}</span> · {leaveDates(row)}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Badge
              variant={
                row.status === "approved"
                  ? "default"
                  : row.status === "pending"
                    ? "secondary"
                    : "destructive"
              }
              className="capitalize"
            >
              {row.status}
            </Badge>
            {row.reserve_listed_at && <Badge variant="outline">Reserve list</Badge>}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {row.reason && (
          <div className="text-sm">
            <span className="text-muted-foreground">Reason:</span> {row.reason}
          </div>
        )}

        {row.status === "pending" && (
          <>
            {self && <p className="text-sm">Another coordinator must decide your own request.</p>}
            {!identityKnown || !row.updated_at ? (
              <QueryErrorNotice
                what="request details"
                onRetry={onChanged}
                error="Verify the staff member and request version."
              />
            ) : loading ? (
              <p className="text-xs text-muted-foreground">Checking cover…</p>
            ) : checkIssue || conflicts === null ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Cover could not be checked</AlertTitle>
                <AlertDescription className="text-xs">
                  {checkIssue || "Approval is unavailable until duties can be checked."}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setCheckIssue("");
                      retry();
                    }}
                  >
                    Retry
                  </button>
                </AlertDescription>
              </Alert>
            ) : (
              <>
                {ownConflicts.length > 0 ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>{ownConflicts.length} affected duties to review</AlertTitle>
                    <AlertDescription>
                      <ul className="mt-1 list-disc pl-5 text-xs">
                        {ownConflicts.map((c, i) => (
                          <li key={i}>{describeConflict(c)}</li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <p className="text-xs text-success">No overlap found in recorded assignments.</p>
                )}

                {otherConflicts.length > 0 && (
                  <div className="text-xs text-muted-foreground">
                    Also off in this window:{" "}
                    {[...new Set(otherConflicts.map((c) => c.staffName))].join(", ")}
                  </div>
                )}
              </>
            )}

            {isStudy && crossesYear && (
              <p className="rounded bg-warning-muted p-2 text-sm">
                Spans two leave years. Review days and allocate costs across both years before
                deciding.
              </p>
            )}
            {isStudy && baseBudget && previewBudget && (
              <div className="space-y-2">
                <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                  <div className="space-y-1">
                    <Label htmlFor={`cost-${row.id}`} className="text-xs">
                      Estimated cost (£)
                      <span className="ml-1 font-normal text-muted-foreground">
                        course fees, travel, accommodation
                      </span>
                    </Label>
                    <Input
                      id={`cost-${row.id}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="10"
                      placeholder="0"
                      value={costInput}
                      onChange={(e) => setCostInput(e.target.value)}
                      className="max-w-[10rem]"
                    />
                  </div>
                  <div className="text-xs text-muted-foreground sm:text-right">
                    {requestDays.toFixed(requestDays % 1 === 0 ? 0 : 1)} working day
                    {requestDays === 1 ? "" : "s"} in year starting {formatDateGB(yearStart)}
                  </div>
                </div>
                {!crossesYear && (
                  <StudyLeaveBudgetCard
                    base={baseBudget}
                    preview={previewBudget}
                    requestDays={requestDays}
                    requestCostGbp={requestCostGbp}
                  />
                )}
              </div>
            )}

            <Textarea
              aria-label={"Decision notes for " + staffName}
              placeholder="Decision notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />

            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => decide("approved")} disabled={acting || !canApprove}>
                <Check className="mr-1 h-4 w-4" /> Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => decide("rejected")}
                disabled={self || acting || loading || !identityKnown || !row.updated_at}
              >
                <X className="mr-1 h-4 w-4" /> Reject
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => decide("rejected", true)}
                disabled={self || acting || loading || !identityKnown || !row.updated_at}
              >
                Reject & place on reserve list
              </Button>
            </div>
          </>
        )}

        {row.status !== "pending" &&
          isStudy &&
          !crossesYear &&
          baseBudget &&
          row.study_cost_gbp != null && (
            <div className="text-xs text-muted-foreground">
              <span className="font-medium">Study cost:</span>{" "}
              {new Intl.NumberFormat("en-GB", {
                style: "currency",
                currency: "GBP",
                maximumFractionDigits: 0,
              }).format(Number(row.study_cost_gbp))}
              {" · "}
              <span className="font-medium">Budget left in request year:</span>{" "}
              {new Intl.NumberFormat("en-GB", {
                style: "currency",
                currency: "GBP",
                maximumFractionDigits: 0,
              }).format(
                baseBudget.remainingGbp -
                  (row.status === "approved" ? Number(row.study_cost_gbp) : 0),
              )}
              {baseBudget.balanceProvisional && (
                <span>
                  {" "}
                  (provisional —{" "}
                  {new Intl.NumberFormat("en-GB", {
                    style: "currency",
                    currency: "GBP",
                    maximumFractionDigits: 0,
                  }).format(baseBudget.unallocatedGbp)}{" "}
                  of cross-year course costs awaiting manual allocation)
                </span>
              )}
            </div>
          )}

        {row.status !== "pending" && row.decision_notes && (
          <div className="text-xs text-muted-foreground">
            <span className="font-medium">Decision notes:</span> {row.decision_notes}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
