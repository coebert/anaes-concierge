import { useLondonToday } from "@/hooks/use-london-today";
import { reportPeriod } from "@/features/analytics/report-period";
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
import { Clock } from "lucide-react";
import { computeShortNotice, type ShortNoticeRow } from "@/features/analytics/analyses";

export const Route = createFileRoute("/_authenticated/admin/analytics/short-notice")({
  head: () => ({
    meta: [
      { title: "Short-notice changes — HR analytics" },
      {
        name: "description",
        content:
          "Who is disproportionately absorbing rota changes made within 48 hours of a session.",
      },
    ],
  }),
  component: ShortNoticePage,
});

function ShortNoticePage() {
  const { hasRole, loading } = useAuth();
  const today = useLondonToday();
  const period = useMemo(() => reportPeriod(today, "year"), [today]);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-analytics-short-notice", today],
    enabled: !loading && hasRole("admin"),
    queryFn: async () => {
      const [changeRes, profRes] = await Promise.all([
        pagedRows("rota_change_log", "staff_id,action,hours_before_session,changed_at", {
          filter: (q) =>
            q
              .gte("changed_at", period.from)
              .lt("changed_at", period.until)
              .gte("hours_before_session", 0)
              .lte("hours_before_session", 48),
          order: ["changed_at", "id"],
        }),
        pagedRows("profiles", "id,full_name,grade,active", {
          filter: (q) => q.eq("active", true),
          order: ["id"],
        }),
      ]);
      if (changeRes.error) throw changeRes.error;
      if (profRes.error) throw profRes.error;
      return {
        rows: (changeRes.data ?? []) as ShortNoticeRow[],
        profiles: profRes.data ?? [],
      };
    },
  });

  const view = useMemo(() => {
    if (!data) return [];
    const nameById = new Map(data.profiles.map((p) => [p.id, p.full_name || "Unknown"]));
    const gradeById = new Map(data.profiles.map((p) => [p.id, p.grade]));
    return computeShortNotice(data.rows)
      .filter((r) => nameById.has(r.staff_id))
      .map((r) => ({
        ...r,
        name: nameById.get(r.staff_id)!,
        grade: gradeById.get(r.staff_id) ?? null,
      }));
  }, [data]);

  const p90 = view.length
    ? sortNums(view.map((r) => r.totalShortNotice))[Math.floor(view.length * 0.9)]
    : 0;

  if (loading) return <PageLoading />;
  if (!hasRole("admin")) return <Navigate to="/" />;
  if (isError)
    return <QueryErrorNotice error={error} onRetry={() => void refetch()} what="this analysis" />;
  if (isLoading) return <PageLoading />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Short-notice changes"
        description={
          period.label +
          " · Changes recorded in the 48 hours before a session for active staff. Highlighting shows the top tenth by number of changes."
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Doctors affected" value={view.length} icon={Clock} />
        <StatCard
          label="Total short-notice events"
          value={view.reduce((a, r) => a + r.totalShortNotice, 0)}
          icon={Clock}
        />
        <StatCard label="Top-decile threshold" value={p90 ?? 0} icon={Clock} />
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Doctor</TableHead>
                <TableHead>Grade</TableHead>
                <TableHead className="text-right">Total ≤48h</TableHead>
                <TableHead className="text-right">Added</TableHead>
                <TableHead className="text-right">Removed</TableHead>
                <TableHead className="text-right">Median hours notice</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.map((r) => (
                <TableRow key={r.staff_id}>
                  <TableCell>{r.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.grade ?? "—"}</Badge>
                  </TableCell>
                  <TableCell className="text-right font-medium">{r.totalShortNotice}</TableCell>
                  <TableCell className="text-right">{r.added}</TableCell>
                  <TableCell className="text-right">{r.removed}</TableCell>
                  <TableCell className="text-right">
                    {r.medianHoursBefore != null ? r.medianHoursBefore.toFixed(1) : "—"}
                  </TableCell>
                  <TableCell>
                    {r.totalShortNotice >= p90 && p90 > 0 && (
                      <Badge variant="destructive">Top decile</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function sortNums(xs: number[]): number[] {
  return [...xs].sort((a, b) => a - b);
}
