import { useLondonToday } from "@/hooks/use-london-today";
import { reportPeriod } from "@/features/analytics/report-period";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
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
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { GraduationCap } from "lucide-react";
import { computeTraineeExposure } from "@/features/analytics/analyses";

export const Route = createFileRoute("/_authenticated/admin/analytics/trainee-exposure")({
  head: () => ({
    meta: [
      { title: "Trainee educational exposure — HR analytics" },
      { name: "description", content: "Rostered sessions compared with trainee targets." },
    ],
  }),
  component: TraineeExposurePage,
});

function TraineeExposurePage() {
  const { hasRole, loading } = useAuth();
  const today = useLondonToday();
  const period = useMemo(() => reportPeriod(today, "year"), [today]);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-analytics-trainee-exposure", today],
    enabled: !loading && hasRole("admin"),
    queryFn: async () => {
      const [profRes, rotaRes, tsRes, specRes, targetRes] = await Promise.all([
        pagedRows("profiles", "id,full_name,training_level,active,grade", {
          filter: (q) => q.eq("grade", "trainee").eq("active", true),
          order: ["id"],
        }),
        pagedRows("rota_assignments", "staff_id,theatre_session_id", {
          filter: (q) => q.gte("session_date", period.start).lte("session_date", period.end),
          order: ["session_date", "id"],
        }),
        pagedRows("theatre_sessions", "id,specialty_id", {
          filter: (q) => q.gte("session_date", period.start).lte("session_date", period.end),
          order: ["session_date", "id"],
        }),
        pagedRows("specialties", "id,name", { order: ["id"] }),
        pagedRows("trainee_targets", "training_level,specialty_id,required_sessions", {
          order: ["id"],
        }),
      ]);
      if (profRes.error) throw profRes.error;
      if (rotaRes.error) throw rotaRes.error;
      if (tsRes.error) throw tsRes.error;
      if (specRes.error) throw specRes.error;
      if (targetRes.error) throw targetRes.error;
      const tsById = new Map<string, string | null>();
      for (const t of tsRes.data ?? []) tsById.set(t.id, t.specialty_id);
      const specById = new Map<string, string>();
      for (const s of specRes.data ?? []) specById.set(s.id, s.name);
      return {
        trainees: profRes.data ?? [],
        assignments: (rotaRes.data ?? []).map((a) => ({
          staff_id: a.staff_id!,
          specialty_id: a.theatre_session_id ? (tsById.get(a.theatre_session_id) ?? null) : null,
        })),
        targets: targetRes.data ?? [],
        specById,
      };
    },
  });

  const view = useMemo(() => {
    if (!data) return [];
    const nameById = new Map(data.trainees.map((t) => [t.id, t.full_name || "Unknown"]));
    return computeTraineeExposure({
      trainees: data.trainees.map((t) => ({ id: t.id, training_level: t.training_level })),
      assignments: data.assignments,
      targets: data.targets,
    }).map((r) => ({ ...r, name: nameById.get(r.staff_id) ?? "Unknown" }));
  }, [data]);

  if (loading) return <PageLoading />;
  if (!hasRole("admin")) return <Navigate to="/" />;
  if (isError)
    return <QueryErrorNotice error={error} onRetry={() => void refetch()} what="this analysis" />;
  if (isLoading) return <PageLoading />;

  const assessed = view.filter((r) => r.bySpecialty.some((s) => s.required > 0));
  const totalRed = view.reduce((a, r) => a + r.underexposedCount, 0);
  const specById = data?.specById ?? new Map<string, string>();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trainee educational exposure"
        actions={
          <Button asChild variant="outline">
            <Link to="/training-opportunities">Explore upcoming training lists</Link>
          </Button>
        }
        description={
          period.label +
          " · Rostered sessions compared with training targets. Below 70% is red and 70–99% is amber. Confirm actual experience before using this for appraisal."
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Trainees with targets"
          value={assessed.length + " of " + view.length}
          icon={GraduationCap}
        />
        <StatCard
          label="Specialty gaps below 70%"
          value={assessed.length ? totalRed : "—"}
          icon={GraduationCap}
        />
        <StatCard
          label="Trainees below 70%"
          value={assessed.length ? assessed.filter((r) => r.underexposedCount > 0).length : "—"}
          icon={GraduationCap}
        />
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Trainee</TableHead>
                <TableHead>Level</TableHead>
                <TableHead className="text-right">Red flags</TableHead>
                <TableHead>Rostered sessions / target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!view.length && (
                <TableRow>
                  <TableCell colSpan={4}>No active trainees found.</TableCell>
                </TableRow>
              )}
              {view.map((r) => (
                <TableRow key={r.staff_id}>
                  <TableCell>{r.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.training_level ?? "—"}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {r.underexposedCount > 0 ? (
                      <Badge variant="destructive">{r.underexposedCount}</Badge>
                    ) : (
                      <Badge variant="outline">
                        {r.bySpecialty.some((s) => s.required > 0) ? "0" : "—"}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {r.bySpecialty
                        .filter((s) => s.band === "red" || s.band === "amber")

                        .map((s) => (
                          <Badge
                            key={s.specialty_id}
                            variant={s.band === "red" ? "destructive" : "secondary"}
                          >
                            {specById.get(s.specialty_id) ?? s.specialty_id.slice(0, 4)}:{" "}
                            {s.delivered}/{s.required}
                          </Badge>
                        ))}
                      {r.bySpecialty.filter((s) => s.band === "red" || s.band === "amber")
                        .length === 0 && (
                        <span className="text-muted-foreground text-xs">
                          {r.bySpecialty.some((s) => s.band === "green")
                            ? "Recorded targets met"
                            : "No targets recorded"}
                        </span>
                      )}
                    </div>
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
