import { useLondonToday } from "@/hooks/use-london-today";
import { reportPeriod, clipToPeriod } from "@/features/analytics/report-period";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { pagedRows } from "@/lib/paged-select";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/loading";
import { Card, CardContent } from "@/components/ui/card";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AlertTriangle } from "lucide-react";
import { computeNewStarterWarnings, type ShortNoticeRow } from "@/features/analytics/analyses";

export const Route = createFileRoute("/_authenticated/admin/analytics/new-starters")({
  head: () => ({
    meta: [
      { title: "New starters — HR analytics" },
      {
        name: "description",
        content:
          "First-90-days sickness, exception reports, and short-notice changes for new joiners.",
      },
    ],
  }),
  component: NewStartersPage,
});

function NewStartersPage() {
  const { hasRole, loading } = useAuth();
  const today = useLondonToday();
  const period = useMemo(() => reportPeriod(today, "ninetyDays"), [today]);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-analytics-new-starters", today],
    enabled: !loading && hasRole("admin"),
    queryFn: async () => {
      const [profRes, sickRes, exRes, changeRes] = await Promise.all([
        pagedRows("profiles", "id,full_name,grade,start_date,active,training_level", {
          filter: (q) =>
            q.gte("start_date", period.start).lte("start_date", period.end).eq("active", true),
          order: ["id"],
        }),
        pagedRows("leave_requests", "staff_id,start_date,end_date,half_day_start,half_day_end", {
          filter: (q) =>
            q
              .eq("type", "sick")
              .eq("status", "approved")
              .gte("end_date", period.start)
              .lte("start_date", period.end),
          order: ["start_date", "id"],
        }),
        pagedRows("exception_reports", "trainee_id,created_at", {
          filter: (q) => q.gte("created_at", period.from).lt("created_at", period.until),
          order: ["event_date", "id"],
        }),
        pagedRows("rota_change_log", "staff_id,action,hours_before_session,changed_at", {
          filter: (q) =>
            q
              .gte("changed_at", period.from)
              .lt("changed_at", period.until)
              .gte("hours_before_session", 0)
              .lte("hours_before_session", 48),
          order: ["changed_at", "id"],
        }),
      ]);
      if (profRes.error) throw profRes.error;
      if (sickRes.error) throw sickRes.error;
      if (exRes.error) throw exRes.error;
      if (changeRes.error) throw changeRes.error;
      return {
        starters: (profRes.data ?? []).filter((p) => p.start_date),
        sickRows: clipToPeriod(sickRes.data ?? [], period).map((s) => ({
          staff_id: s.staff_id as string,
          start_date: s.start_date,
          end_date: s.end_date,
          half_day_start: s.half_day_start,
          half_day_end: s.half_day_end,
        })),
        exceptionRows: (exRes.data ?? []).map((e) => ({
          trainee_id: e.trainee_id as string,
          created_at: e.created_at as string,
        })),
        shortNoticeRows: (changeRes.data ?? []) as ShortNoticeRow[],
      };
    },
  });

  const view = useMemo(() => {
    if (!data) return [];
    const nameById = new Map(data.starters.map((s) => [s.id, s.full_name || "Unknown"]));
    const gradeById = new Map(data.starters.map((s) => [s.id, s.grade]));
    return computeNewStarterWarnings({
      newStarters: data.starters.map((s) => ({ id: s.id, start_date: s.start_date! })),
      sickRows: data.sickRows,
      exceptionRows: data.exceptionRows,
      shortNoticeRows: data.shortNoticeRows,
      now: new Date(),
    }).map((r) => ({
      ...r,
      name: nameById.get(r.staff_id) ?? "Unknown",
      grade: gradeById.get(r.staff_id) ?? null,
    }));
  }, [data]);

  if (loading) return <PageLoading />;
  if (!hasRole("admin")) return <Navigate to="/" />;
  if (isError)
    return <QueryErrorNotice error={error} onRetry={() => void refetch()} what="this analysis" />;
  if (isLoading) return <PageLoading />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="New starters"
        description={
          period.label +
          " · Active doctors who started in the past 90 days. The score combines sickness days (×3), exception reports (×4) and up to ten short-notice changes. It is unvalidated and should only prompt a supportive review."
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard label="New starters (90d)" value={view.length} icon={AlertTriangle} />
        <StatCard
          label="With any signal"
          value={view.filter((r) => r.score > 0).length}
          icon={AlertTriangle}
        />
        <StatCard
          label="Highest score"
          value={view.length ? view[0].score : 0}
          icon={AlertTriangle}
        />
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Doctor</TableHead>
                <TableHead>Grade</TableHead>
                <TableHead className="text-right">Days in</TableHead>
                <TableHead className="text-right">Sickness</TableHead>
                <TableHead className="text-right">Exceptions</TableHead>
                <TableHead className="text-right">Short-notice</TableHead>
                <TableHead className="text-right">Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.map((r) => (
                <TableRow key={r.staff_id}>
                  <TableCell>{r.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.grade ?? "—"}</Badge>
                  </TableCell>
                  <TableCell className="text-right">{r.daysSinceStart}</TableCell>
                  <TableCell className="text-right">{r.sicknessDays}</TableCell>
                  <TableCell className="text-right">{r.exceptionReports}</TableCell>
                  <TableCell className="text-right">{r.shortNoticeReceived}</TableCell>
                  <TableCell className="text-right">
                    <Badge
                      variant={
                        r.score >= 10 ? "destructive" : r.score >= 4 ? "secondary" : "outline"
                      }
                    >
                      {r.score}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {view.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground">
                    No new starters in the last 90 days.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
