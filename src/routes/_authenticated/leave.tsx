import { useLondonToday } from "@/hooks/use-london-today";
import { RouteIndex } from "@/components/route-index";
import { refreshLeaveViews } from "@/features/leave/refresh-views";
import { PageHeader } from "@/components/page-header";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { optimisticCancelLeave } from "@/features/leave/optimistic-cancel-leave";
import { LeaveRequestDialog } from "@/components/leave-request-dialog";
import { toast } from "sonner";
import { pagedSelect } from "@/lib/paged-select";
import { leaveYearStartFor, leaveYearWindow } from "@/features/leave/leave-count";

import { type AllowanceLike as AllowanceRow } from "@/features/leave/leave-allowances";
import { ACTIVE_STATUSES, type LeaveRow, type ProfileRow } from "@/features/leave/tabs/shared";
import { DayCalendarTab } from "@/features/leave/tabs/DayCalendarTab";
import { UpcomingLeaveTab } from "@/features/leave/tabs/UpcomingLeaveTab";
import { SickLeaveTab, type SickRow } from "@/features/leave/tabs/SickLeaveTab";
import { AllowancesTab } from "@/features/leave/tabs/AllowancesTab";
import { MyLeaveTab, MyLeaveTabLabel, MyLeaveDescription } from "@/features/leave/tabs/MyLeaveTab";

// Re-exported so existing UI tests continue to import from "./leave".
export { MyLeaveTabLabel, MyLeaveDescription };

export const Route = createFileRoute("/_authenticated/leave")({
  head: () => ({ meta: [{ title: "Leave — Salisbury Anaesthetics Rota" }] }),
  component: () => (
    <RouteIndex>
      <LeavePage />
    </RouteIndex>
  ),
});

const EMPTY_ROWS: LeaveRow[] = [];
const EMPTY_PROFILES: ProfileRow[] = [];
function LeavePage() {
  const { user, isCoordinatorOrAdmin, isTrainee } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("mine");
  const today = useLondonToday();
  const defaultYearStartISO = leaveYearStartFor(today, "2026-04-01");
  const [chosenYear, setSelectedYearStartISO] = useState<string>();
  const selectedYearStartISO = chosenYear ?? defaultYearStartISO;
  const uid = user?.id;
  const scope = ["leave-page", uid] as const;
  const personalKey = [...scope, "mine"];
  const teamKey = [...scope, "department"];
  const team = ["calendar", "upcoming", "sick"].includes(tab);
  const opts = { retry: false, gcTime: 0, staleTime: 0 } as const;

  // Keep private notes out of shared views and scope every cache to the viewer.
  // Opening My leave needs a single paged request, independent of the staff list.
  const personal = useQuery({
    ...opts,
    queryKey: personalKey,
    enabled: !!uid && tab === "mine",
    queryFn: () =>
      pagedSelect<LeaveRow & { updated_at: string }>(
        "leave_requests",
        "id,staff_id,type,status,start_date,end_date,half_day_start,half_day_end,reason,conflict_notes,decision_notes,decided_at,created_at,updated_at",
        { filter: (q) => q.eq("staff_id", uid), order: ["-start_date", "id"] },
      ),
  });
  const department = useQuery({
    ...opts,
    queryKey: teamKey,
    enabled: !!uid && team,
    queryFn: async () => {
      // Calendar navigation is unrestricted, so an arbitrary cutoff can show a
      // false empty day. Only active requests are used in the department tabs.
      const data = await pagedSelect<
        Omit<LeaveRow, "reason" | "decision_notes" | "conflict_notes">
      >(
        "leave_requests",
        "id,staff_id,type,status,start_date,end_date,half_day_start,half_day_end,created_at,decided_at",
        { filter: (q) => q.in("status", ["approved", "pending"]), order: ["start_date", "id"] },
      );
      return data.map((row) => ({
        ...row,
        reason: null,
        decision_notes: null,
        conflict_notes: null,
      }));
    },
  });
  const staff = useQuery({
    ...opts,
    queryKey: [...scope, "profiles"],
    enabled: !!uid && tab !== "mine",
    queryFn: () =>
      pagedSelect<ProfileRow>("profiles", "id,full_name,grade", {
        filter: (q) => q.eq("active", true),
        order: ["id"],
      }),
  });
  const year = useQuery({
    ...opts,
    queryKey: [...scope, "year", selectedYearStartISO],
    enabled: !!uid && tab === "allowances",
    queryFn: async () => {
      const w = leaveYearWindow(selectedYearStartISO);
      const [allowances, yearLeave] = await Promise.all([
        pagedSelect<AllowanceRow>(
          "leave_allowances",
          "id,staff_id,leave_year_start,annual_days,study_days,professional_days",
          {
            filter: (q) => q.eq("leave_year_start", selectedYearStartISO),
            order: ["staff_id", "id"],
          },
        ),
        pagedSelect<LeaveRow>(
          "leave_requests",
          "id,staff_id,type,status,start_date,end_date,half_day_start,half_day_end",
          {
            filter: (q) =>
              q
                .in("status", ["approved", "pending"])
                .lt("start_date", w.endExclusive)
                .gte("end_date", w.start),
            order: ["start_date", "id"],
          },
        ),
      ]);
      return { allowances, yearLeave };
    },
  });
  const current = tab === "mine" ? [personal] : team ? [department, staff] : [year, staff];
  const unavailable = current.some((q) => q.isError);
  const loading = current.some((q) => q.isPending);
  const rows: LeaveRow[] = department.data ?? EMPTY_ROWS;
  const profiles = staff.data ?? EMPTY_PROFILES;
  const myLeave = personal.data ?? EMPTY_ROWS;
  const reloadAll = () => {
    refreshLeaveViews(qc);
  };
  const patch = (key: (string | undefined)[], update: (rows: LeaveRow[]) => LeaveRow[]) =>
    qc.setQueryData<LeaveRow[]>(key, (old) => old && update(old));

  const cancel = async (id: string) => {
    const row = personal.data?.find((r) => r.id === id);
    if (!row?.updated_at || row.status !== "pending") {
      toast.error("This request has changed. Review it before cancelling.");
      reloadAll();
      return;
    }
    await qc.cancelQueries({ queryKey: personalKey });
    const result = await optimisticCancelLeave({
      id,
      updatedAt: row.updated_at,
      // Supabase's generated typings are deeply generic; the helper only
      // needs the minimal `.from().update().eq()` surface it declares.
      supabase: supabase as unknown as Parameters<typeof optimisticCancelLeave>[0]["supabase"],
      qc,
      patchRows: (u) => patch(teamKey, u),
      patchMyLeave: (u) => patch(personalKey, u),
    });
    if (!result.ok) {
      toast.error(result.error.message);
      reloadAll();
      return;
    }
    toast.success("Request cancelled");
    // Reconcile local row arrays AND year totals with server truth
    // (invalidateWellbeing inside the helper handles the wellbeing caches).
    reloadAll();
  };

  const profileById = useMemo(() => {
    const m = new Map<string, ProfileRow>();
    for (const p of profiles) m.set(p.id, p);
    return m;
  }, [profiles]);

  const activeRows = useMemo(() => rows.filter((r) => ACTIVE_STATUSES.has(r.status)), [rows]);

  const myRows = useMemo(
    () => (user ? myLeave.filter((r) => r.staff_id === user.id) : []),
    [myLeave, user],
  );

  const allUpcoming = useMemo(() => {
    return activeRows
      .filter((r) => r.end_date >= today)
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
  }, [activeRows, today]);

  const sickRows = useMemo<SickRow[]>(() => {
    const out: SickRow[] = [];
    for (const r of rows) {
      if (r.type !== "sick") continue;
      if (r.status === "cancelled" || r.status === "rejected") continue;
      const startMs = new Date(r.start_date + "T00:00:00Z").getTime();
      const createdMs = new Date(r.created_at).getTime();
      const daysLate = Math.floor((createdMs - startMs) / (1000 * 60 * 60 * 24));
      out.push({ ...r, _isRetrospective: daysLate >= 1, _daysLate: daysLate });
    }
    return out.sort((a, b) => b.start_date.localeCompare(a.start_date));
  }, [rows]);

  const recentlyAddedSick = useMemo(() => {
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    return sickRows.filter((r) => new Date(r.created_at).getTime() >= cutoff);
  }, [sickRows]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leave"
        description="Review your requests or check leave across the department."
        actions={
          <div className="flex flex-wrap gap-2">
            {(isTrainee() || isCoordinatorOrAdmin()) && (
              <Button asChild variant="outline" className="min-h-11">
                <Link to="/rota-requests">Trainee rota requests</Link>
              </Button>
            )}
            <Button className="min-h-11" onClick={() => setOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> New leave request
            </Button>
          </div>
        }
      />

      <Tabs
        value={tab}
        onValueChange={setTab}
        className="min-w-0 space-y-4 max-sm:[&_[data-state=active].rounded-xl]:px-0 max-sm:[&_.rounded-xl>div]:px-3"
      >
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 [&_button]:min-h-11 [&_button]:whitespace-normal">
          <TabsTrigger value="mine" className="gap-2">
            <MyLeaveTabLabel isCoordinatorOrAdmin={isCoordinatorOrAdmin()} />
          </TabsTrigger>
          <TabsTrigger value="calendar">Department calendar</TabsTrigger>
          <TabsTrigger value="upcoming">All upcoming</TabsTrigger>
          <TabsTrigger value="sick">Sick leave</TabsTrigger>
          <TabsTrigger value="allowances">Allowances</TabsTrigger>
        </TabsList>

        {unavailable ? (
          <TabsContent value={tab}>
            <QueryErrorNotice
              what={
                tab === "mine"
                  ? "your leave requests"
                  : tab === "allowances"
                    ? "leave allowances"
                    : "department leave"
              }
              error="Please retry before relying on this view."
              onRetry={() => {
                for (const q of current) if (q.isError) void q.refetch();
              }}
            />
          </TabsContent>
        ) : (
          <>
            <TabsContent value="calendar">
              <DayCalendarTab loading={loading} activeRows={activeRows} profileById={profileById} />
            </TabsContent>

            <TabsContent value="upcoming">
              <UpcomingLeaveTab
                loading={loading}
                allUpcoming={allUpcoming}
                profileById={profileById}
              />
            </TabsContent>

            <TabsContent value="sick">
              <SickLeaveTab
                loading={loading}
                sickRows={sickRows}
                recentlyAddedSick={recentlyAddedSick}
                profileById={profileById}
              />
            </TabsContent>

            <TabsContent value="allowances">
              <AllowancesTab
                loading={loading}
                profiles={profiles}
                yearLeave={year.data?.yearLeave ?? EMPTY_ROWS}
                allowances={year.data?.allowances ?? []}
                defaultYearStartISO={defaultYearStartISO}
                selectedYearStartISO={selectedYearStartISO}
                setSelectedYearStartISO={setSelectedYearStartISO}
              />
            </TabsContent>

            <TabsContent value="mine">
              <MyLeaveTab
                loading={loading}
                myRows={myRows}
                isCoordinatorOrAdmin={isCoordinatorOrAdmin()}
                onCancel={cancel}
              />
            </TabsContent>
          </>
        )}
      </Tabs>

      <LeaveRequestDialog open={open} onOpenChange={setOpen} onSubmitted={reloadAll} />
    </div>
  );
}
