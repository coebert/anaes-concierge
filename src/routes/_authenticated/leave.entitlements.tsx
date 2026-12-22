import { leaveYearWindow } from "@/features/leave/leave-count";
import { pagedSelect } from "@/lib/paged-select";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { useLondonToday } from "@/hooks/use-london-today";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRowsPaged } from "@/features/audit/paginate";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageLoading } from "@/components/loading";
import { formatDateWithWeekdayGB } from "@/lib/utils";
import {
  computeEntitlementLedger,
  defaultAllowanceYear,
  rowsInLeaveYear,
  type AllowanceRow,
  type LeaveRow,
  type EntitlementLine,
} from "@/features/leave/entitlement-ledger";
import { Clock, CalendarClock, AlertTriangle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/leave/entitlements")({
  head: () => ({
    meta: [
      { title: "My leave entitlements — Salisbury Anaesthetics" },
      {
        name: "description",
        content:
          "Full ledger of leave allowances, taken, pending and remaining including TOIL balance.",
      },
    ],
  }),
  component: EntitlementsPage,
});

function EntitlementsPage() {
  const { user } = useAuth();
  const today = useLondonToday();

  const { data, isLoading, error, refetch } = useQuery({
    enabled: !!user,
    queryKey: ["my-entitlements", user?.id],
    queryFn: async () => {
      const [allowRes, profRes, leave, ledger] = await Promise.all([
        pagedSelect<AllowanceRow>(
          "leave_allowances",
          "leave_year_start,annual_days,study_days,professional_days,carers_days,parental_days,compassionate_days,ltft_fraction,carry_over_days,sla_target_days",
          { filter: (q) => q.eq("staff_id", user!.id), order: ["-leave_year_start", "id"] },
        ),
        supabase.from("profiles").select("start_date,left_at").eq("id", user!.id).single(),
        // Paged with a stable order: the API returns at most 1000 rows per
        // request, so a wide .range() could silently drop history.
        fetchAllRowsPaged<LeaveRow>(
          (from, to) =>
            supabase
              .from("leave_requests")
              .select(
                "id,type,status,start_date,end_date,half_day_start,half_day_end,created_at,decided_at",
              )
              .eq("staff_id", user!.id)
              .order("start_date")
              .order("id")
              .range(from, to) as never,
          { label: "Leave history" },
        ),
        // TOIL balance sums EVERY ledger entry — a 500-row cap made it wrong.
        fetchAllRowsPaged<{
          entry_date: string;
          kind: "accrual" | "spend" | "adjustment";
          hours: number;
          reason: string | null;
          created_at: string;
          id: string;
        }>(
          (from, to) =>
            supabase
              .from("leave_ledger_entries")
              .select("id,entry_date,kind,hours,reason,created_at")
              .eq("staff_id", user!.id)
              .order("entry_date", { ascending: false })
              .order("id")
              .range(from, to) as never,
          { label: "TOIL ledger" },
        ),
      ]);

      if (profRes.error) throw profRes.error;
      return {
        allowances: allowRes,
        profile: profRes.data,
        leave,
        ledger,
      };
    },
  });

  const years = useMemo(
    () =>
      (data?.allowances ?? []).map((a) => a.leave_year_start).sort((a, b) => b.localeCompare(a)),
    [data],
  );
  const [selectedYear, setSelectedYear] = useState<string | null>(null);
  const activeYear =
    selectedYear && years.includes(selectedYear)
      ? selectedYear
      : defaultAllowanceYear(years, today);
  const current =
    !!activeYear && activeYear <= today && today < leaveYearWindow(activeYear).endExclusive;

  const allowance = data?.allowances.find((a) => a.leave_year_start === activeYear);

  const lines: EntitlementLine[] = useMemo(() => {
    if (!allowance || !data) return [];
    return computeEntitlementLedger(
      allowance,
      { start_date: data.profile?.start_date, left_at: data.profile?.left_at },
      data.leave,
      (data.ledger as {
        entry_date: string;
        kind: "accrual" | "spend" | "adjustment";
        hours: number;
      }[]) ?? [],
    );
  }, [allowance, data]);

  const pendingRequests = useMemo(
    () =>
      allowance && data
        ? rowsInLeaveYear(data.leave, allowance).filter((r) => r.status === "pending")
        : [],
    [data, allowance],
  );

  const slaTarget = allowance?.sla_target_days ?? 14;

  if (isLoading) return <PageLoading />;
  if (error)
    return (
      <QueryErrorNotice
        what="your leave entitlements"
        error="No totals are shown until the data loads."
        onRetry={() => void refetch()}
      />
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="My leave entitlements"
        description="Remaining days include carry-over and deduct both approved and pending requests. Time off in lieu (TOIL) is shown in hours across all years."
      />

      {!allowance ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No leave allowance has been recorded for you yet. Ask an admin to set up an allowance
            record so entitlements can be shown.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-sm text-muted-foreground">Leave year starting</div>
            <Select value={activeYear ?? undefined} onValueChange={(v) => setSelectedYear(v)}>
              <SelectTrigger aria-label="Leave year starting" className="w-[220px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map((y) => (
                  <SelectItem key={y} value={y}>
                    {formatDateWithWeekdayGB(y)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Badge variant="secondary" className="ml-auto">
              {Math.round((allowance.ltft_fraction ?? 1) * 100)}% full time
            </Badge>
          </div>

          {!current && activeYear && (
            <p
              role="status"
              className="rounded-md border border-warning/40 bg-warning-muted p-3 text-sm"
            >
              {activeYear > today ? "Future" : "Previous"} leave year selected. These figures do not
              show your current allowance.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {lines.map((line) => (
              <EntitlementCard key={line.type} line={line} />
            ))}
          </div>

          {pendingRequests.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4" />
                  Pending in this leave year · {slaTarget} day response target
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {pendingRequests.map((r) => {
                  const ageDays = r.created_at
                    ? Math.floor((Date.now() - new Date(r.created_at).getTime()) / 86_400_000)
                    : 0;
                  const breached = ageDays > slaTarget;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-md border p-2 text-sm"
                    >
                      <div>
                        <div className="font-medium capitalize">{r.type}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatDateWithWeekdayGB(r.start_date)} →{" "}
                          {formatDateWithWeekdayGB(r.end_date)}
                        </div>
                      </div>
                      <Badge variant={breached ? "destructive" : "secondary"}>
                        {breached ? (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" /> SLA {ageDays}d
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {ageDays}d waiting
                          </span>
                        )}
                      </Badge>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {data && data.ledger.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent TOIL entries · all years</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-1 text-sm">
                  {data.ledger.slice(0, 20).map((l) => (
                    <div
                      key={l.id}
                      className="flex flex-wrap items-center gap-2 border-b py-2 last:border-none"
                    >
                      <div className="w-28 shrink-0 text-xs text-muted-foreground">
                        {formatDateWithWeekdayGB(l.entry_date)}
                      </div>
                      <Badge variant="outline" className="capitalize">
                        {l.kind}
                      </Badge>
                      <div className={l.kind === "spend" ? "text-destructive" : ""}>
                        {l.kind === "spend" || l.hours < 0 ? "−" : "+"}
                        {Math.abs(l.hours).toFixed(2)} h
                      </div>
                      <div className="min-w-0 basis-full text-xs text-muted-foreground [overflow-wrap:anywhere] sm:ml-auto sm:basis-auto">
                        {(l as { reason?: string | null }).reason ?? ""}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function EntitlementCard({ line }: { line: EntitlementLine }) {
  const isToil = line.type === "toil";
  const total = line.prorated + line.carryOver;
  const used = line.taken + line.pending;
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between text-sm font-medium">
          <span>{line.label}</span>
          {isToil ? (
            <Badge variant="secondary">{line.remaining.toFixed(2)} h</Badge>
          ) : (
            <Badge variant={line.remaining < 0 ? "destructive" : "secondary"}>
              {line.remaining.toFixed(1)} days left
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {!isToil && (
          <>
            <Progress aria-label={line.label + " used or pending"} value={pct} />
            <div className="grid grid-cols-2 gap-2 text-xs min-[480px]:grid-cols-4 sm:grid-cols-2 xl:grid-cols-4 text-xs text-muted-foreground">
              <Stat label="Allowance" value={line.prorated.toFixed(1)} />
              <Stat label="Carry-over" value={line.carryOver.toFixed(1)} />
              <Stat label="Taken" value={line.taken.toFixed(1)} />
              <Stat label="Pending" value={line.pending.toFixed(1)} />
            </div>
          </>
        )}
        {isToil && (
          <div className="text-xs text-muted-foreground">
            Includes accruals, spending and adjustments across all years.
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide">{label}</div>
      <div className="text-sm font-medium text-foreground">{value}</div>
    </div>
  );
}
