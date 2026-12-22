import { PageHeader } from "@/components/page-header";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { pagedRows, pagedSelect } from "@/lib/paged-select";
import { chunkIds } from "@/lib/supabase-chunked";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  auditTcs2016,
  type AuditAssignment,
  type AuditLeave,
  type AuditOverall,
  type AuditResult,
  type RuleResult,
  type RuleStatus,
  type ShiftSummary,
} from "@/lib/tcs-2016-audit";
import { fetchAllRowsPaged, rotaAssignmentKey } from "@/features/audit/paginate";
import { dutyName, slotNames } from "@/features/duties/display";
import { formatDateGB } from "@/lib/utils";
import { compareBySurname } from "@/lib/name-sort";
import {
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { StatCard } from "@/components/stat-card";
import { PageLoading } from "@/components/loading";

export const Route = createFileRoute("/_authenticated/admin/tcs-audit")({
  head: () => ({
    meta: [
      { title: "TCS 2016 working-hours screening (estimated) — Salisbury Anaesthetics Rota" },
      {
        name: "description",
        content:
          "Estimated screening of trainee rotas against 2016 TCS working-hours limits. Not a compliance certification.",
      },
    ],
  }),
  component: TcsAuditPage,
});

type Lookback = "90" | "180" | "365" | "all";
const LOOKBACK_LABEL: Record<Lookback, string> = {
  "90": "Last 90 days",
  "180": "Last 6 months",
  "365": "Last 12 months",
  all: "All available",
};

function TcsAuditPage() {
  const { hasRole, loading } = useAuth();
  const [lookback, setLookback] = useState<Lookback>("180");
  const [filter, setFilter] = useState("");

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["tcs-audit", "session-leave", lookback],
    enabled: !loading && hasRole("admin"),
    queryFn: async () => {
      const today = new Date();
      const todayISO = today.toISOString().slice(0, 10);
      const since =
        lookback === "all"
          ? null
          : new Date(today.getTime() - parseInt(lookback) * 86400_000).toISOString().slice(0, 10);

      const { data: trainees, error: e1 } = await pagedRows(
        "profiles",
        "id, full_name, training_level, start_date, rotation_end_date, ltft_days_off",
        { filter: (q) => q.eq("grade", "trainee").eq("active", true), order: ["full_name", "id"] },
      );
      if (e1) throw e1;
      const ids = (trainees ?? []).map((t) => t.id);
      if (!ids.length)
        return {
          trainees: [],
          assignmentsByStaff: new Map<string, AuditAssignment[]>(),
          leaveByStaff: new Map<string, AuditLeave[]>(),
          todayISO,
          sinceISO: since,
        };

      // Fetch through the shared paginator: deterministic order +
      // page-boundary overlap detection + dedupe by (staff, date, session).
      const all = await fetchAllRowsPaged<{
        staff_id: string;
        session_date: string;
        session: string;
        duty_type: string;
        role_on_list: string;
        theatre_session_id: string | null;
      }>(
        (from, to) => {
          let q = supabase
            .from("rota_assignments")
            .select("staff_id, session_date, session, duty_type, role_on_list, theatre_session_id")
            .in("staff_id", ids)
            .lte("session_date", todayISO)
            .order("session_date", { ascending: true })
            .order("staff_id", { ascending: true })
            .order("session", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
          if (since) q = q.gte("session_date", since);
          return q;
        },
        { rowKey: rotaAssignmentKey, label: "tcs-audit.rota_assignments" },
      );

      // Keep the original boundaries for half-day matching. No leave reasons are needed.
      // Every page of approved leave, per ≤200-id chunk (URL-safe), stable order.
      const leaveRows = (
        await Promise.all(
          chunkIds(ids).map((c) =>
            pagedSelect<AuditLeave & { staff_id: string }>(
              "leave_requests",
              "id, staff_id, start_date, end_date, half_day_start, half_day_end, status",
              {
                filter: (q) => {
                  const f = q.in("staff_id", c).eq("status", "approved");
                  return since ? f.gte("end_date", since) : f;
                },
                order: ["start_date", "id"],
                source: "tcs-audit.leave_requests",
              },
            ),
          ),
        )
      ).flat();
      const leaveByStaff = new Map<string, AuditLeave[]>();
      for (const lr of leaveRows) {
        const requests = leaveByStaff.get(lr.staff_id) ?? [];
        requests.push(lr);
        leaveByStaff.set(lr.staff_id, requests);
      }

      // Reclassify trainee "solo" lists where a consultant OR SAS doctor is
      // on the same theatre_session_id — those trainees are supervised.
      const tsIds = Array.from(
        new Set(all.map((a) => a.theatre_session_id).filter(Boolean) as string[]),
      );
      const supervisorSessionIds = new Set<string>();
      if (tsIds.length) {
        // Page through in chunks to avoid PostgREST IN() limits.
        const CHUNK = 500;
        for (let i = 0; i < tsIds.length; i += CHUNK) {
          const slice = tsIds.slice(i, i + CHUNK);
          const { data: tsAssigns, error: eS } = await pagedRows(
            "rota_assignments",
            "theatre_session_id,profiles!rota_assignments_staff_id_fkey!inner(grade)",
            {
              filter: (q) =>
                q.in("theatre_session_id", slice).in("profiles.grade", ["consultant", "sas"]),
              order: ["session_date", "id"],
            },
          );
          if (eS) throw eS;
          for (const r of (tsAssigns ?? []) as Array<{ theatre_session_id: string | null }>) {
            if (r.theatre_session_id) supervisorSessionIds.add(r.theatre_session_id);
          }
        }
      }

      const map = new Map<string, AuditAssignment[]>();
      const seen = new Set<string>();
      for (const a of all) {
        // Defensive dedupe — one row per (staff, date, session). Prevents an
        // AM session from ever being counted twice if the upstream query
        // ever returns overlapping pages.
        const key = `${a.staff_id}|${a.session_date}|${a.session}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const arr = map.get(a.staff_id) ?? [];
        const role =
          a.role_on_list === "solo" &&
          a.theatre_session_id &&
          supervisorSessionIds.has(a.theatre_session_id)
            ? "supervised"
            : a.role_on_list;
        arr.push({
          session_date: a.session_date,
          session: a.session as AuditAssignment["session"],
          duty_type: a.duty_type,
          role_on_list: role,
        });
        map.set(a.staff_id, arr);
      }
      return {
        trainees: trainees ?? [],
        assignmentsByStaff: map,
        leaveByStaff,
        todayISO,
        sinceISO: since,
      };
    },
  });

  const rows = useMemo(() => {
    if (!data) return [];
    const todayISO = data.todayISO;
    return data.trainees
      .map((t) => {
        const all = data.assignmentsByStaff.get(t.id) ?? [];
        // Clamp the audit window to the trainee's actual rotation dates so
        // we don't report "no data" for trainees who haven't started yet
        // (start_date in the future) or whose rotation has ended.
        const startISO = t.start_date ?? null;
        const endISO = t.rotation_end_date ?? null;
        const inRotation = all.filter((a) => {
          if (startISO && a.session_date < startISO) return false;
          if (endISO && a.session_date > endISO) return false;
          return true;
        });
        let reason: "not_started" | "rotation_ended" | "no_sync" | null = null;
        if (inRotation.length === 0) {
          if (startISO && startISO > todayISO) reason = "not_started";
          else if (endISO && endISO < todayISO) reason = "rotation_ended";
          else reason = "no_sync";
        }
        // Reference window for R1 averaging: the user-selected lookback
        // (or rotation start if 'all') clamped to the rotation window and
        // to today. This stops a sparse dataset / leave block from
        // artificially deflating the WTD average.
        const lookbackStart = data.sinceISO ?? startISO ?? inRotation[0]?.session_date ?? todayISO;
        const refStart = [startISO ?? lookbackStart, lookbackStart]
          .filter(Boolean)
          .sort()
          .reverse()[0]; // later of the two
        const refEnd = [endISO ?? todayISO, todayISO].sort()[0]; // earlier of the two
        const ltftDaysOff = Array.isArray(t.ltft_days_off) ? t.ltft_days_off.map(Number) : [];
        return {
          trainee: t,
          audit: auditTcs2016(inRotation, {
            windowStartISO: refStart,
            windowEndISO: refEnd,
            leaveRequests: data.leaveByStaff.get(t.id),
            ltftDaysOff,
          }),
          reason,
          startISO,
          endISO,
        };
      })
      .filter((r) => {
        if (!filter) return true;
        const q = filter.toLowerCase();
        return (
          r.trainee.full_name?.toLowerCase().includes(q) ||
          r.trainee.training_level?.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Possible breaches first, then incomplete, then by surname
        const rank = (o: string) =>
          o === "possible_breach" ? 0 : o === "incomplete" ? 1 : o === "insufficient_data" ? 3 : 2;
        const diff = rank(a.audit.overall) - rank(b.audit.overall);
        if (diff !== 0) return diff;
        return compareBySurname(a.trainee.full_name, b.trainee.full_name);
      });
  }, [data, filter]);

  if (loading) return <PageLoading />;
  if (!hasRole("admin")) return <Navigate to="/" />;

  const compliantCount = rows.filter(
    (r) => r.audit.overall === "no_flags_estimated" && !r.reason,
  ).length;
  const breachCount = rows.filter((r) => r.audit.overall === "possible_breach").length;
  const noDataCount = rows.filter((r) => r.reason === "no_sync").length;
  const preRotationCount = rows.filter(
    (r) => r.reason === "not_started" || r.reason === "rotation_ended",
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="TCS 2016 working-hours screening (estimated)"
        description="An estimated screen of each trainee's rota against 2016 TCS limits — not a compliance certification. Shift times are inferred from AM/PM/eve/night blocks; a definitive check needs actual start/finish times, the full rota cycle and any recorded agreements (e.g. for 5 consecutive long shifts)."
        actions={
          <>
            <div className="w-44">
              <label className="mb-1 block text-xs text-muted-foreground">Reference period</label>
              <Select value={lookback} onValueChange={(v) => setLookback(v as Lookback)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(LOOKBACK_LABEL) as Lookback[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {LOOKBACK_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Input
              placeholder="Filter…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="max-w-xs"
            />
          </>
        }
      />

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Running audit…</div>
      ) : isError ? (
        <QueryErrorNotice error={error} onRetry={() => void refetch()} what="the hours screen" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Stat
              icon={ShieldCheck}
              tone="ok"
              label="No flags (estimated)"
              value={compliantCount}
            />
            <Stat icon={ShieldAlert} tone="bad" label="Possible breaches" value={breachCount} />
            <Stat icon={HelpCircle} tone="muted" label="No rota synced" value={noDataCount} />
            <Stat
              icon={HelpCircle}
              tone="muted"
              label="Pre/post rotation"
              value={preRotationCount}
            />
          </div>

          {rows.length === 0 ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                No trainees on record.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {rows.map(({ trainee, audit, reason, startISO, endISO }) => (
                <Card key={trainee.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-base">
                        {trainee.full_name || "—"}{" "}
                        {trainee.training_level && (
                          <Badge variant="secondary" className="ml-2">
                            {trainee.training_level}
                          </Badge>
                        )}
                        {audit.ltftFraction < 1 && (
                          <Badge variant="outline" className="ml-2">
                            LTFT {(audit.ltftFraction * 100).toFixed(0)}%
                          </Badge>
                        )}
                      </CardTitle>
                      {!audit.totalShifts && audit.leaveOverlaps.length ? (
                        <Badge variant="outline">Approved leave · no shifts to assess</Badge>
                      ) : (
                        <OverallBadge overall={audit.overall} reason={reason} />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {audit.totalShifts} shift(s) · {audit.totalHours} h ·{" "}
                      {audit.windowStart && audit.windowEnd
                        ? `${formatDateGB(audit.windowStart)} → ${formatDateGB(audit.windowEnd)}`
                        : reason === "not_started" && startISO
                          ? `rotation starts ${formatDateGB(startISO)}`
                          : reason === "rotation_ended" && endISO
                            ? `rotation ended ${formatDateGB(endISO)}`
                            : audit.leaveOverlaps.length
                              ? "all sessions excluded for approved leave"
                              : "no rota data synced for this trainee"}
                      {audit.requestedWindowStart &&
                        audit.requestedWindowEnd &&
                        audit.windowStart &&
                        audit.windowEnd &&
                        (audit.requestedWindowStart !== audit.windowStart ||
                          audit.requestedWindowEnd !== audit.windowEnd) && (
                          <span className="ml-1 italic">
                            (audit window {formatDateGB(audit.requestedWindowStart)} →{" "}
                            {formatDateGB(audit.requestedWindowEnd)})
                          </span>
                        )}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {reason ? (
                      <ReasonBanner reason={reason} startISO={startISO} endISO={endISO} />
                    ) : (
                      <>
                        {audit.leaveOverlaps.length > 0 && <LeaveReview audit={audit} />}
                        {audit.caveats.length > 0 && audit.totalShifts > 0 && (
                          <ul
                            className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground"
                            aria-label="Why this is an estimate"
                          >
                            {audit.caveats.map((c) => (
                              <li key={c}>{c}</li>
                            ))}
                          </ul>
                        )}
                        {audit.totalShifts > 0 && (
                          <div className="grid gap-2 md:grid-cols-2">
                            {audit.rules.map((r) => (
                              <RuleCard key={r.id} rule={r} />
                            ))}
                          </div>
                        )}
                        {audit.totalShifts > 0 && <AllSessionsDrilldown audit={audit} />}
                      </>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function LeaveReview({ audit }: { audit: AuditResult }) {
  const excluded = audit.leaveOverlaps.filter((a) => a.excluded).length;
  const spill = audit.leaveOverlaps.length - excluded;
  return (
    <section className="rounded-md border bg-muted/30 p-3 text-sm">
      <h3 className="font-semibold">Rota entries during approved leave</h3>
      <p className="mt-1">
        {excluded > 0 && (
          <>
            Excluded {excluded} {excluded === 1 ? "session" : "sessions"} from all hours and rest
            checks.{" "}
          </>
        )}
        {spill > 0 && (
          <>
            Kept {spill} overnight {spill === 1 ? "shift that started" : "shifts that started"}{" "}
            before leave and ran into the morning.{" "}
          </>
        )}
        Review any work that actually took place, including keeping-in-touch days.
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-primary">
          Review overlapping sessions ({audit.leaveOverlaps.length})
        </summary>
        <ul className="mt-2 max-h-60 overflow-y-auto divide-y text-sm">
          {audit.leaveOverlaps.map((a) => (
            <li key={a.session_date + a.session} className="py-1">
              {formatDateGB(a.session_date)} · {slotNames[a.session]} · {dutyName(a.duty_type)} ·{" "}
              {a.excluded ? "Excluded" : "Counted · check finish time"}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

type ReasonCode = "not_started" | "rotation_ended" | "no_sync" | null;

function OverallBadge({ overall, reason }: { overall: AuditOverall; reason?: ReasonCode }) {
  if (overall === "no_flags_estimated")
    return <Badge variant="secondary">No flags (estimated)</Badge>;
  if (overall === "possible_breach")
    return <Badge variant="destructive">Possible breach — verify</Badge>;
  if (overall === "incomplete" && !reason)
    return <Badge variant="outline">Incomplete — not fully assessed</Badge>;
  if (reason === "not_started") return <Badge variant="outline">Pre-rotation</Badge>;
  if (reason === "rotation_ended") return <Badge variant="outline">Rotation ended</Badge>;
  if (reason === "no_sync") return <Badge variant="outline">No rota synced</Badge>;
  return <Badge variant="outline">Insufficient data</Badge>;
}

function ReasonBanner({
  reason,
  startISO,
  endISO,
}: {
  reason: Exclude<ReasonCode, null>;
  startISO: string | null;
  endISO: string | null;
}) {
  const msg =
    reason === "not_started"
      ? `This trainee's rotation has not started yet${startISO ? ` (starts ${formatDateGB(startISO)})` : ""}. The audit will run once they begin.`
      : reason === "rotation_ended"
        ? `This trainee's rotation ended${endISO ? ` on ${formatDateGB(endISO)}` : ""}, before the selected reference period. Widen the reference period to audit their past rota.`
        : "No rota assignments have been synced for this trainee within the reference period. Check the CLWRota sync or the trainee's rota source.";
  return (
    <div className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
      <div className="flex items-start gap-2">
        <HelpCircle className="mt-0.5 h-4 w-4" />
        <span>{msg}</span>
      </div>
    </div>
  );
}

function RuleIcon({ status }: { status: RuleStatus }) {
  if (status === "pass") return <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" />;
  if (status === "fail") return <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />;
  if (status === "warn") return <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" />;
  return <HelpCircle className="mt-0.5 h-4 w-4 text-muted-foreground" />;
}

function Stat({
  icon: Icon,
  tone,
  label,
  value,
}: {
  icon: typeof CheckCircle2;
  tone: "ok" | "bad" | "muted";
  label: string;
  value: number;
}) {
  const t = tone === "ok" ? "success" : tone === "bad" ? "destructive" : "default";
  return <StatCard icon={Icon} tone={t} label={label} value={value} />;
}

const SESSION_LABEL: Record<ShiftSummary["session"], string> = {
  am: "AM (08:00–13:00)",
  pm: "PM (13:00–18:00)",
  eve: "Eve (18:00–21:00)",
  night: "Night (21:00–08:00 +1)",
};

// Start/end hours per half-day, used to render the true span of a merged
// shift (e.g. AM+PM = 08:00–18:00, AM+PM+eve = 08:00–21:00).
const SESSION_BOUNDS: Record<ShiftSummary["session"], { start: string; end: string }> = {
  am: { start: "08:00", end: "13:00" },
  pm: { start: "13:00", end: "18:00" },
  eve: { start: "18:00", end: "21:00" },
  night: { start: "21:00", end: "08:00 +1" },
};

function shiftLabel(s: ShiftSummary): string {
  const parts = s.sessions && s.sessions.length > 0 ? s.sessions : [s.session];
  if (parts.length === 1) return SESSION_LABEL[parts[0]];
  const tag = parts.map((p) => p.toUpperCase()).join("+");
  const start = SESSION_BOUNDS[parts[0]].start;
  const end = SESSION_BOUNDS[parts[parts.length - 1]].end;
  return `${tag} (${start}–${end})`;
}

function ShiftRow({ s }: { s: ShiftSummary }) {
  const tags: string[] = [];
  if (s.isNight) tags.push("night");
  if (s.isLong) tags.push("long >10h");
  if (s.isWeekend) tags.push("weekend");
  return (
    <li className="grid grid-cols-[110px_180px_1fr_auto] items-center gap-2 border-b py-1 text-xs last:border-b-0">
      <span className="font-mono">{formatDateGB(s.date)}</span>
      <span className="text-muted-foreground">{shiftLabel(s)}</span>
      <span className="truncate" title={s.duty_type}>
        {s.duty_type || "—"}
      </span>
      <span className="flex items-center gap-1">
        <span className="tabular-nums">{s.hours} h</span>
        {tags.map((t) => (
          <Badge key={t} variant="outline" className="px-1 py-0 text-[10px]">
            {t}
          </Badge>
        ))}
      </span>
    </li>
  );
}

function RuleCard({ rule }: { rule: RuleResult }) {
  const [open, setOpen] = useState(false);
  const hasEvidence = !!rule.evidence && rule.evidence.shifts.length > 0;
  return (
    <div className="rounded-md border p-2 text-sm">
      <div className="flex items-start gap-2">
        <RuleIcon status={rule.status} />
        <div className="flex-1">
          <div className="font-medium">{rule.label}</div>
          <div className="text-xs text-muted-foreground">{rule.detail}</div>
          {rule.breaches && rule.breaches.length > 0 && (
            <ul className="mt-1 list-disc pl-4 text-xs text-destructive">
              {rule.breaches.map((b, i) => (
                <li key={i}>{b.note}</li>
              ))}
            </ul>
          )}
          {hasEvidence && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              {open ? "Hide" : "Show"} sessions used ({rule.evidence!.shifts.length})
            </button>
          )}
        </div>
      </div>
      {open && hasEvidence && (
        <div className="mt-2 rounded-md bg-muted/40 p-2">
          {rule.evidence!.windowStart && rule.evidence!.windowEnd && (
            <div className="mb-1 text-[11px] text-muted-foreground">
              Window: {formatDateGB(rule.evidence!.windowStart)} →{" "}
              {formatDateGB(rule.evidence!.windowEnd)}
            </div>
          )}
          {rule.evidence!.notes && rule.evidence!.notes.length > 0 && (
            <ul className="mb-2 list-disc pl-4 text-[11px] text-muted-foreground">
              {rule.evidence!.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          <ul className="max-h-64 overflow-y-auto">
            {rule.evidence!.shifts.map((s, i) => (
              <ShiftRow key={`${s.date}-${s.session}-${i}`} s={s} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AllSessionsDrilldown({ audit }: { audit: AuditResult }) {
  const [open, setOpen] = useState(false);
  if (audit.shifts.length === 0) return null;
  return (
    <div className="rounded-md border bg-muted/20 p-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {open ? "Hide" : "Show"} all {audit.shifts.length} session(s) used in this audit
      </button>
      {open && (
        <ul className="mt-2 max-h-80 overflow-y-auto px-1">
          {audit.shifts.map((s, i) => (
            <ShiftRow key={`${s.date}-${s.session}-${i}`} s={s} />
          ))}
        </ul>
      )}
    </div>
  );
}
