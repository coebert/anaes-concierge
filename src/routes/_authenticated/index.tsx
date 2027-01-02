import { PageHeader } from "@/components/page-header";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CalendarDays,
  CalendarClock,
  ClipboardList,
  GraduationCap,
  Briefcase,
  CalendarRange,
  Stethoscope,
  Activity,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";
import { runSummary } from "@/features/clwrota/run-summary";
import { useEffect, useState } from "react";
import { dashboardClock } from "@/features/duties/daily-lists";
import { addDaysIso } from "@/features/leave/leave-count";
import { formatDateTimeGB } from "@/lib/utils";
import { SummaryDashboard } from "@/components/summary-dashboard";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { usePersonalDates } from "@/features/duties/use-personal-dates";
import { PersonalRotaCard } from "@/components/personal-rota-card";
import { TodayInHospital } from "@/components/today-in-hospital";
import { StatCard as Stat } from "@/components/stat-card";
import { PageLoading } from "@/components/loading";

export const Route = createFileRoute("/_authenticated/")({
  component: DashboardPage,
});

type DashboardProps = { clock: ReturnType<typeof dashboardClock> };
function DashboardPage() {
  const [clock, setClock] = useState(() => dashboardClock());
  useEffect(() => {
    function update() {
      const next = dashboardClock();
      setClock((prev) =>
        prev.today === next.today && prev.late === next.late && prev.morning === next.morning
          ? prev
          : next,
      );
    }
    const timer = window.setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, []);
  const { hasRole, grade, loading } = useAuth();
  if (loading) {
    return <PageLoading />;
  }
  if (hasRole("admin") || hasRole("rota_coordinator")) return <AuditDashboard clock={clock} />;
  if (grade === "trainee") return <TraineeDashboard clock={clock} />;
  return <ConsultantSasDashboard clock={clock} />;
}

/* ---------- Shared header ---------- */
function Header({ subtitle }: { subtitle: string }) {
  const { fullName, roles, grade } = useAuth();
  const roleLabel = roles.includes("admin")
    ? "Admin"
    : roles.includes("rota_coordinator")
      ? "Coordinator"
      : grade === "trainee"
        ? "Trainee"
        : grade === "consultant"
          ? "Consultant"
          : grade === "sas"
            ? "SAS doctor"
            : "Staff";

  return (
    <PageHeader
      title={fullName || "Salisbury Anaesthetics"}
      description={subtitle}
      actions={<Badge variant="secondary">{roleLabel} · Salisbury DGH</Badge>}
    />
  );
}

/* ---------- AUDIT DASHBOARD (admin + coordinator) ---------- */
function AuditDashboard({ clock }: DashboardProps) {
  const { today } = clock;
  const personal = usePersonalDates(today);
  const in90 = addDaysIso(today, 89);
  const { hasRole, grade } = useAuth();
  const admin = hasRole("admin");

  const {
    data,
    error: loadError,
    refetch,
  } = useQuery({
    queryKey: ["audit-dashboard", today],
    refetchInterval: 300000,
    queryFn: async () => {
      const [trainees, leaveSoon, sync, rotaRows] = await Promise.all([
        supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("active", true)
          .eq("grade", "trainee"),
        supabase
          .from("leave_requests")
          .select("id", { count: "exact", head: true })
          .in("status", ["approved", "pending"])
          .lte("start_date", in90)
          .gte("end_date", today),
        supabase
          .from("clwrota_sync_state")
          .select("last_sync_at, last_status, last_error")
          .eq("id", 1)
          .maybeSingle(),
        supabase
          .from("rota_assignments")
          .select("id", { count: "exact", head: true })
          .gte("session_date", today)
          .lte("session_date", in90),
      ]);
      // A failed count must not be shown as 0.
      for (const r of [trainees, leaveSoon, sync, rotaRows]) if (r.error) throw r.error;
      return {
        trainees: trainees.count ?? null,
        leaveSoon: leaveSoon.count ?? null,
        rotaRows: rotaRows.count ?? null,
        sync: sync.data ?? null,
      };
    },
  });

  const run = runSummary(loadError ? null : data?.sync);
  const loadingSync = !data && !loadError;
  const syncWarning = !loadingSync && !run.ok;

  return (
    <div className="space-y-6">
      <Header subtitle="Department command centre" />
      {loadError ? (
        <QueryErrorNotice
          error={loadError}
          stale={!!data}
          what="the audit summary"
          onRetry={() => void refetch()}
        />
      ) : null}

      {/* Sync freshness banner */}
      <Card
        className={syncWarning ? "border-warning/40 bg-warning-muted/40 dark:bg-amber-950/20" : ""}
      >
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-md ${loadingSync ? "bg-muted text-muted-foreground" : syncWarning ? "bg-amber-500/15 text-warning" : "bg-success-muted text-success"}`}
            >
              {loadingSync ? (
                <RefreshCw className="h-5 w-5 motion-safe:animate-spin" />
              ) : syncWarning ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <RefreshCw className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="text-sm font-medium">
                {loadingSync
                  ? "Checking sync history…"
                  : data?.sync?.last_sync_at
                    ? `Last run · ${formatDateTimeGB(data.sync.last_sync_at)}`
                    : "Last sync time unavailable"}
              </div>
              <div className="text-xs text-muted-foreground">
                {loadingSync
                  ? null
                  : run.label === "Unknown"
                    ? "Check the import and publication status for the dates below."
                    : run.label}
                {syncWarning && data?.sync?.last_status && (
                  <details className="mt-1 max-w-prose break-words">
                    <summary className="cursor-pointer font-medium underline">
                      Show import details
                    </summary>
                    <p className="mt-1">{data.sync.last_status.replaceAll("_", " ")}</p>
                    {admin && data.sync.last_error && <p>{data.sync.last_error}</p>}
                  </details>
                )}
              </div>
            </div>
          </div>
          {admin && (
            <Link to="/admin/settings" className="text-xs font-medium text-primary hover:underline">
              Sync settings →
            </Link>
          )}
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          Coordinator tools
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          <PersonalRotaCard summary={personal} />
          <ActionCard
            to="/rota-intelligence"
            icon={CalendarClock}
            title="My rota intelligence"
            body="Review rota changes and upcoming commitments."
          />
          <ActionCard
            to={admin ? "/coordinator/rota" : "/calendar"}
            icon={CalendarRange}
            title={admin ? "Assign anaesthetists" : "View department rota"}
            body={
              admin
                ? "Edit list assignments and review suggestions."
                : "Check the department calendar."
            }
          />
          <ActionCard
            to="/coordinator/leave"
            icon={ClipboardList}
            title="Approve leave"
            body="Review and decide pending leave requests."
          />
          <ActionCard
            to="/cover-planning"
            icon={Users}
            title="Cover planning"
            body="Compare staff commitments and review a named absence."
          />
          <ActionCard
            to="/coordinator/duties"
            icon={Stethoscope}
            title="Duties & on-call"
            body="Review allocations and leave."
          />
          <ActionCard
            to="/admin/inbox"
            icon={AlertTriangle}
            title="Coordinator inbox"
            body="Review items requiring action."
          />
          <ActionCard
            to="/rota-checker"
            icon={ShieldAlert}
            title="Excel rota checker"
            body="Check a draft before publishing."
          />
          <ActionCard
            to="/rota-generator"
            icon={CalendarDays}
            title="Junior rota generator"
            body="Generate a draft rota."
          />
        </div>
      </section>
      <SummaryDashboard today={today} />
      <TodayInHospital clock={clock} />

      {/* Audit pillars */}
      <section className="space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          Audit pillars
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(admin || grade === "trainee") && (
            <PillarCard
              to="/trainees"
              icon={GraduationCap}
              title="Trainee experience"
              body="Specialty breadth, solo/supervised mix, named supervisor exposure, and training-list displacement against curriculum targets."
              stat={`${data?.trainees ?? "—"} active trainees`}
            />
          )}
          <PillarCard
            to="/leave/forecast"
            icon={ClipboardList}
            title="Leave pressure"
            body="Heatmap of approved + pending leave across the calendar. Identify busy weeks and recurring peaks."
            stat={`${data?.leaveSoon ?? "—"} leave ${data?.leaveSoon === 1 ? "item" : "items"} in the next 90 days`}
          />
          <PillarCard
            to="/robustness"
            icon={ShieldAlert}
            title="Rota robustness"
            body="Coverage headroom per session; what-if simulator for sickness scenarios and trainee displacement."
            stat="Forward-looking risk report"
          />
        </div>
      </section>

      {/* At-a-glance */}
      <section className="space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          At-a-glance
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Synced rota items (next 90d)"
            value={data?.rotaRows ?? "—"}
            icon={Activity}
          />
          <Stat label="Active trainees" value={data?.trainees ?? "—"} icon={GraduationCap} />
          <Stat label="Leave next 90d" value={data?.leaveSoon ?? "—"} icon={ClipboardList} />
          <Stat
            label="Last import task"
            value={data || loadError ? run.label : null}
            icon={RefreshCw}
          />
        </div>
      </section>
    </div>
  );
}

/* ---------- CONSULTANT / SAS ---------- */
function ConsultantSasDashboard({ clock }: DashboardProps) {
  const { today } = clock;
  const personal = usePersonalDates(today);
  const { user } = useAuth();
  const {
    data,
    error: loadError,
    refetch,
  } = useQuery({
    enabled: !!user?.id,
    queryKey: ["consultant-dashboard", user?.id, today],
    refetchInterval: 300000,
    queryFn: async () => {
      const [pendingLeave, jobPlan] = await Promise.all([
        supabase
          .from("leave_requests")
          .select("id", { count: "exact", head: true })
          .eq("staff_id", user!.id)
          .eq("status", "pending"),
        supabase
          .from("job_plans")
          .select("total_pas,dcc_pas,spa_pas,ltft_percentage")
          .eq("staff_id", user!.id)
          .maybeSingle(),
      ]);
      // A failed count must not be shown as 0.
      for (const r of [pendingLeave, jobPlan]) if (r.error) throw r.error;
      return {
        pendingLeave: pendingLeave.count ?? null,
        jobPlan: jobPlan.data ?? null,
      };
    },
  });

  return (
    <div className="space-y-6">
      <Header subtitle="Your clinical workspace" />
      {loadError ? (
        <QueryErrorNotice
          error={loadError}
          stale={!!data}
          what="your summary"
          onRetry={() => void refetch()}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <PersonalRotaCard summary={personal} />
        <ActionCard
          to="/rota-intelligence"
          icon={CalendarClock}
          title="My rota intelligence"
          body="Review rota changes and upcoming commitments."
        />
        <ActionCard
          to="/calendar"
          icon={CalendarDays}
          title="View department rota"
          body="See the full department theatre grid."
        />
        <ActionCard
          to="/leave"
          icon={ClipboardList}
          title="Leave"
          body="Request annual, study or compassionate leave."
        />
        <ActionCard
          to="/me/practice-summary"
          icon={Activity}
          title="My practice summary"
          body="Review your rostered clinical activity and appraisal evidence."
        />
      </div>
      <TodayInHospital clock={clock} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Sessions next 14 days"
          value={personal.data?.count ?? "—"}
          icon={CalendarRange}
        />
        <Stat label="Pending leave" value={data?.pendingLeave ?? "—"} icon={ClipboardList} />
        <Stat label="Total PAs" value={data?.jobPlan?.total_pas ?? "—"} icon={Briefcase} />
        <Stat label="LTFT %" value={data?.jobPlan?.ltft_percentage ?? "—"} icon={Stethoscope} />
      </div>
    </div>
  );
}

/* ---------- TRAINEE ---------- */
function TraineeDashboard({ clock }: DashboardProps) {
  const { today } = clock;
  const personal = usePersonalDates(today);
  const { user } = useAuth();
  const {
    data,
    error: loadError,
    refetch,
  } = useQuery({
    enabled: !!user?.id,
    queryKey: ["trainee-dashboard", user?.id, today],
    refetchInterval: 300000,
    queryFn: async () => {
      const [pendingLeave, pastLogged, profile] = await Promise.all([
        supabase
          .from("leave_requests")
          .select("id", { count: "exact", head: true })
          .eq("staff_id", user!.id)
          .eq("status", "pending"),
        supabase
          .from("rota_assignments")
          .select("id", { count: "exact", head: true })
          .eq("staff_id", user!.id)
          .lte("session_date", today)
          .in("role_on_list", ["solo", "supervised"]),
        supabase.from("profiles").select("training_level").eq("id", user!.id).maybeSingle(),
      ]);
      // A failed count must not be shown as 0.
      for (const r of [pendingLeave, pastLogged, profile]) if (r.error) throw r.error;
      return {
        pendingLeave: pendingLeave.count ?? null,
        pastLogged: pastLogged.count ?? null,
        trainingLevel: profile.data?.training_level ?? null,
      };
    },
  });

  return (
    <div className="space-y-6">
      <Header subtitle="Your training workspace" />
      {loadError ? (
        <QueryErrorNotice
          error={loadError}
          stale={!!data}
          what="your summary"
          onRetry={() => void refetch()}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <PersonalRotaCard summary={personal} />
        <ActionCard
          to="/rota-intelligence"
          icon={CalendarClock}
          title="My rota intelligence"
          body="Review rota changes and upcoming commitments."
        />
        <ActionCard
          to="/trainees"
          icon={GraduationCap}
          title="Trainee progress"
          body="Detailed subspecialty exposure tracker."
        />
        <ActionCard
          to="/leave"
          icon={ClipboardList}
          title="Leave"
          body="Request study, annual or compassionate leave."
        />
        <ActionCard
          to="/rota-requests"
          icon={CalendarClock}
          title="Rota requests"
          body="Review preferences and future rota requests."
        />
      </div>
      <TodayInHospital clock={clock} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Sessions next 14 days"
          value={personal.data?.count ?? "—"}
          icon={CalendarRange}
        />
        <Stat label="Pending leave" value={data?.pendingLeave ?? "—"} icon={ClipboardList} />
        <Stat label="Rostered sessions" value={data?.pastLogged ?? "—"} icon={GraduationCap} />
        <Stat label="Training level" value={data?.trainingLevel ?? "—"} icon={Stethoscope} />
      </div>
    </div>
  );
}

/* ---------- Building blocks ---------- */

function ActionCard({
  to,
  icon: Icon,
  title,
  body,
}: {
  to: string;
  icon: typeof Users;
  title: React.ReactNode;
  body: React.ReactNode;
}) {
  return (
    <Link to={to} className="group min-w-0">
      <Card className="h-full transition-colors group-hover:border-primary/40">
        <CardHeader className="p-2.5 sm:p-5 sm:pb-2">
          <div className="flex flex-col items-center gap-1.5 text-center sm:flex-row sm:gap-2 sm:text-left">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary dark:text-cyan-200">
              <Icon className="h-4 w-4" />
            </div>
            <CardTitle className="text-xs leading-snug [overflow-wrap:anywhere] sm:text-base">
              {title}
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="hidden sm:block sm:px-5 sm:pb-4">
          <p className="text-sm text-muted-foreground">{body}</p>
        </CardContent>
      </Card>
    </Link>
  );
}

function PillarCard({
  to,
  icon: Icon,
  title,
  body,
  stat,
}: {
  to: string;
  icon: typeof Users;
  title: string;
  body: string;
  stat: string;
}) {
  return (
    <Link to={to} className="group min-w-0">
      <Card className="h-full transition-all group-hover:border-primary/60 group-hover:shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary dark:text-cyan-200">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base">{title}</CardTitle>
              <CardDescription className="text-xs">{stat}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="hidden sm:block sm:px-5 sm:pb-4">
          <p className="text-sm text-muted-foreground">{body}</p>
        </CardContent>
      </Card>
    </Link>
  );
}
