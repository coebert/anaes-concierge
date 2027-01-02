import { createFileRoute, Navigate, Link } from "@tanstack/react-router";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { pagedRows } from "@/lib/paged-select";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { RotaReviewQueue } from "@/features/inbox/RotaReviewQueue";
import { useLondonToday } from "@/hooks/use-london-today";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageLoading } from "@/components/loading";
import { StatCard } from "@/components/stat-card";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ClipboardList,
  HeartPulse,
  Inbox,
  ShieldAlert,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import {
  buildInbox,
  type InboxItem,
  type InboxItemKind,
  type LeaveInboxRow,
  type ExceptionInboxRow,
  type RtwInboxRow,
  type CompetencyInboxRow,
} from "@/features/inbox/inbox";

export const Route = createFileRoute("/_authenticated/admin/inbox")({
  head: () => ({
    meta: [
      { title: "Coordinator inbox — Salisbury Anaesthetics" },
      {
        name: "description",
        content:
          "Prioritised inbox for the rota coordinator: pending leave, open exceptions, overdue return-to-work interviews and upcoming competency expiries.",
      },
    ],
  }),
  component: CoordinatorInboxPage,
});

type KindFilter = InboxItemKind | "all";

const KIND_META: Record<
  InboxItemKind,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  leave: { label: "Leave", icon: CalendarClock },
  exception: { label: "Exception", icon: ShieldAlert },
  rtw: { label: "RTW", icon: HeartPulse },
  competency: { label: "Competency", icon: ShieldCheck },
};

const SEVERITY_STYLES: Record<InboxItem["severity"], string> = {
  critical: "border-l-4 border-l-destructive",
  warning: "border-l-4 border-l-amber-500",
  info: "border-l-4 border-l-muted",
};

const SEVERITY_BADGE: Record<InboxItem["severity"], string> = {
  critical: "bg-destructive/15 text-destructive",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  info: "bg-muted text-muted-foreground",
};

const RTW_OVERDUE_WORKING_DAYS = 3;

function isoToUTC(iso: string): number {
  const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
  return Date.UTC(y, m - 1, d);
}

function workingDaysSince(dateIso: string, today: Date): number {
  let count = 0;
  const cursor = new Date(isoToUTC(dateIso));
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  while (cursor <= today) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

function CoordinatorInboxPage() {
  const { hasRole, loading } = useAuth();
  if (loading) return <PageLoading />;
  if (!hasRole("admin") && !hasRole("rota_coordinator")) return <Navigate to="/" />;
  return <AuthorizedCoordinatorInbox />;
}

function AuthorizedCoordinatorInbox() {
  const { user } = useAuth();
  const todayIso = useLondonToday();
  const [filter, setFilter] = useState<KindFilter>("all");
  const [showAddressed, setShowAddressed] = useState(false);
  const queryClient = useQueryClient();

  const dismissalsQuery = useQuery({
    queryKey: ["coordinator-inbox-dismissals"],
    queryFn: async () => {
      const { data, error } = await pagedRows(
        "inbox_dismissals",
        "item_id,kind,dismissed_at,dismissed_by",
        { order: ["item_id"] },
      );
      if (error) throw error;
      return data ?? [];
    },
  });

  const dismissedIds = useMemo(
    () => new Set((dismissalsQuery.data ?? []).map((d) => d.item_id)),
    [dismissalsQuery.data],
  );

  const dismissMutation = useMutation({
    mutationFn: async (item: InboxItem) => {
      if (!user) throw new Error("Not signed in");
      const { error } = await supabase.from("inbox_dismissals").upsert({
        item_id: item.id,
        kind: item.kind,
        dismissed_by: user.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["coordinator-inbox-dismissals"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Failed to mark addressed";
      toast.error(msg);
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await supabase.from("inbox_dismissals").delete().eq("item_id", itemId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["coordinator-inbox-dismissals"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Failed to restore item";
      toast.error(msg);
    },
  });

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["coordinator-inbox", todayIso],
    queryFn: async () => {
      const sixtyDays = new Date(todayIso + "T00:00:00Z");
      sixtyDays.setUTCDate(sixtyDays.getUTCDate() + 60);
      const sixtyIso = sixtyDays.toISOString().slice(0, 10);

      const [leaveRes, excRes, sickRes, rtwRes, compRes, profRes, compDefRes] = await Promise.all([
        pagedRows("leave_requests", "id,staff_id,type,status,start_date,end_date,created_at", {
          filter: (q) => q.eq("status", "pending"),
          order: ["start_date", "id"],
        }),
        pagedRows(
          "exception_reports",
          "id,trainee_id,status,due_by,immediate_safety_concern,description,category",
          { order: ["event_date", "id"] },
        ),
        pagedRows("leave_requests", "id,staff_id,start_date,end_date", {
          filter: (q) => q.eq("type", "sick").eq("status", "approved").lte("end_date", todayIso),
          order: ["start_date", "id"],
        }),
        pagedRows("return_to_work_interviews", "leave_request_id", { order: ["created_at", "id"] }),
        pagedRows("staff_competencies", "id,staff_id,competency_id,expires_at,revoked_at", {
          filter: (q) =>
            q.not("expires_at", "is", null).is("revoked_at", null).lte("expires_at", sixtyIso),
          order: ["expires_at", "id"],
        }),
        pagedRows("profiles", "id,full_name,email", { order: ["id"] }),
        pagedRows("competencies", "id,name", { order: ["id"] }),
      ]);

      if (leaveRes.error) throw leaveRes.error;
      if (excRes.error) throw excRes.error;
      if (sickRes.error) throw sickRes.error;
      if (rtwRes.error) throw rtwRes.error;
      if (compRes.error) throw compRes.error;
      if (profRes.error) throw profRes.error;
      if (compDefRes.error) throw compDefRes.error;

      const nameById = new Map<string, string>();
      for (const p of profRes.data ?? []) {
        nameById.set(p.id, p.full_name || p.email || "Unknown");
      }
      const compNameById = new Map<string, string>();
      for (const c of compDefRes.data ?? []) compNameById.set(c.id, c.name);

      // Compute overdue RTW rows client-side (mirrors absence-summary logic).
      const todayUtc = new Date(todayIso + "T00:00:00Z");
      const rtwSet = new Set<string>();
      for (const r of rtwRes.data ?? []) rtwSet.add(r.leave_request_id);

      const rtws: RtwInboxRow[] = [];
      for (const s of sickRes.data ?? []) {
        if (rtwSet.has(s.id)) continue;
        const wd = workingDaysSince(s.end_date, todayUtc);
        if (wd <= RTW_OVERDUE_WORKING_DAYS) continue;
        rtws.push({
          leave_request_id: s.id,
          staff_id: s.staff_id,
          spell_start: s.start_date,
          spell_end: s.end_date,
          daysOverdue: wd - RTW_OVERDUE_WORKING_DAYS,
        });
      }

      const competencies: CompetencyInboxRow[] = (compRes.data ?? [])
        .filter((r) => !!r.expires_at)
        .map((r) => ({
          id: r.id,
          staff_id: r.staff_id,
          competency_name: compNameById.get(r.competency_id) ?? "Competency",
          expires_at: r.expires_at as string,
        }));

      return {
        leave: (leaveRes.data ?? []) as LeaveInboxRow[],
        exceptions: (excRes.data ?? []) as ExceptionInboxRow[],
        rtws,
        competencies,
        nameById,
      };
    },
  });

  const allItems = useMemo(
    () => (data ? buildInbox(data, new Date(todayIso + "T00:00:00Z")) : []),
    [data, todayIso],
  );
  const pendingItems = useMemo(
    () => allItems.filter((i) => !dismissedIds.has(i.id)),
    [allItems, dismissedIds],
  );
  const addressedItems = useMemo(
    () => allItems.filter((i) => dismissedIds.has(i.id)),
    [allItems, dismissedIds],
  );
  const items = showAddressed ? addressedItems : pendingItems;
  const filtered = useMemo(
    () => (filter === "all" ? items : items.filter((i) => i.kind === filter)),
    [items, filter],
  );

  const counts = {
    leave: items.filter((i) => i.kind === "leave").length,
    exception: items.filter((i) => i.kind === "exception").length,
    rtw: items.filter((i) => i.kind === "rtw").length,
    competency: items.filter((i) => i.kind === "competency").length,
  };
  const criticalCount = pendingItems.filter((i) => i.severity === "critical").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Coordinator inbox"
        description="Review urgent decisions and upcoming weeks that need rota verification."
      />

      <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Inbox sections">
        <a href="#decisions-and-actions" className="min-h-11 content-center text-primary underline">
          Decisions and actions
        </a>
        <a href="#rota-verification" className="min-h-11 content-center text-primary underline">
          Rota verification
        </a>
        <Link
          to="/robustness/last-minute-changes"
          search={{ period: "upcoming" }}
          className="min-h-11 content-center text-primary underline"
        >
          Recent changes to upcoming duties
        </Link>
      </nav>
      {!isLoading && !isError && dismissalsQuery.isSuccess && data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard
            icon={AlertTriangle}
            tone={criticalCount > 0 ? "destructive" : "default"}
            label="Critical / overdue"
            value={criticalCount}
          />
          <StatCard icon={CalendarClock} label="Pending leave" value={counts.leave} />
          <StatCard icon={ShieldAlert} label="Open exceptions" value={counts.exception} />
          <StatCard icon={HeartPulse} label="Overdue RTW" value={counts.rtw} />
          <StatCard icon={ShieldCheck} label="Expiring competencies" value={counts.competency} />
        </div>
      )}

      <RotaReviewQueue />

      <h2 id="decisions-and-actions" className="scroll-mt-24 text-lg font-semibold">
        Decisions and actions
      </h2>
      {!isLoading && !isError && dismissalsQuery.isSuccess && data && (
        <div className="flex flex-wrap items-center gap-2">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")}>
            All ({items.length})
          </FilterChip>
          {(Object.keys(KIND_META) as InboxItemKind[]).map((k) => (
            <FilterChip key={k} active={filter === k} onClick={() => setFilter(k)}>
              {KIND_META[k].label} ({counts[k]})
            </FilterChip>
          ))}
          <div className="ml-auto">
            <Button
              type="button"
              size="sm"
              variant={showAddressed ? "default" : "outline"}
              onClick={() => setShowAddressed((v) => !v)}
            >
              {showAddressed
                ? `Back to pending (${pendingItems.length})`
                : `Addressed (${addressedItems.length})`}
            </Button>
          </div>
        </div>
      )}

      {isLoading || dismissalsQuery.isPending ? (
        <PageLoading />
      ) : dismissalsQuery.isError ? (
        <QueryErrorNotice
          error={dismissalsQuery.error}
          onRetry={() => void dismissalsQuery.refetch()}
          what="which inbox items are addressed"
        />
      ) : isError ? (
        <QueryErrorNotice error={error} onRetry={() => void refetch()} what="the inbox" />
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
            <Inbox className="h-8 w-8 opacity-60" aria-hidden="true" />
            <div>
              {isFetching || dismissalsQuery.isFetching
                ? "Refreshing decision items…"
                : filter !== "all"
                  ? "No items match this filter."
                  : showAddressed
                    ? "No items have been marked addressed yet."
                    : "No outstanding decision items in this inbox. Check the rota verification queue separately."}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => (
            <InboxRow
              key={item.id}
              item={item}
              addressed={showAddressed}
              onDismiss={() => {
                dismissMutation.mutate(item, {
                  onSuccess: () => toast.success("Marked as addressed"),
                });
              }}
              onRestore={() => {
                restoreMutation.mutate(item.id, {
                  onSuccess: () => toast.success("Restored to pending"),
                });
              }}
              busy={
                dismissMutation.isPending ||
                restoreMutation.isPending ||
                isFetching ||
                !dismissalsQuery.isSuccess ||
                dismissalsQuery.isFetching
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button type="button" size="sm" variant={active ? "default" : "outline"} onClick={onClick}>
      {children}
    </Button>
  );
}

function InboxRow({
  item,
  addressed,
  onDismiss,
  onRestore,
  busy,
}: {
  item: InboxItem;
  addressed: boolean;
  onDismiss: () => void;
  onRestore: () => void;
  busy: boolean;
}) {
  const meta = KIND_META[item.kind];
  const Icon = meta.icon;
  return (
    <Card className={SEVERITY_STYLES[item.severity]}>
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 rounded-md bg-muted p-2 text-muted-foreground">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="truncate font-medium">{item.title}</div>
              <Badge className={SEVERITY_BADGE[item.severity]} variant="secondary">
                {item.severity === "critical"
                  ? "Urgent"
                  : item.severity === "warning"
                    ? "Soon"
                    : "Upcoming"}
              </Badge>
              <Badge variant="outline">{meta.label}</Badge>
              {addressed ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/50 text-emerald-600 dark:text-emerald-400"
                >
                  Addressed
                </Badge>
              ) : null}
            </div>
            <div className="text-sm text-muted-foreground">{item.detail}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <Button asChild size="sm" variant="outline">
            <Link to={item.href}>Open</Link>
          </Button>
          {addressed ? (
            <Button type="button" size="sm" variant="ghost" onClick={onRestore} disabled={busy}>
              <Undo2 className="mr-1 h-4 w-4" />
              Restore
            </Button>
          ) : (
            <Button type="button" size="sm" variant="secondary" onClick={onDismiss} disabled={busy}>
              <Check className="mr-1 h-4 w-4" />
              Mark addressed
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
