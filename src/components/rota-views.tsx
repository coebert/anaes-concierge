import { NightJumps } from "@/features/calendar/NightJumps";
import CalendarJump from "@/features/calendar/CalendarJump";
import { outOfHoursRows } from "@/features/calendar/out-of-hours";
import { rotaDay, type ViewMode } from "@/features/calendar/navigation";
import {
  entriesForDate,
  dutyName,
  slotNames,
  approvedOverlapDays,
} from "@/features/duties/display";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { drainPages } from "@/lib/paged-fetch-core";
import { queryProblem } from "@/components/query-problem";
import CalendarMatches from "@/features/calendar/CalendarMatches";
import { memo, useMemo, useState, useRef } from "react";
import { buildSearchTokens, cellMatchesSearch } from "@/lib/calendar-search";
import { filterAssignmentsForCell } from "@/features/clwrota/me-cell-visibility";
import { isTutorialAuditCandidate } from "@/features/clwrota/tutorial-audit";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import {
  listActiveStaffSafe,
  listStaffByIdsSafe,
} from "@/features/staff/staff-directory.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GraduationCap,
  Info,
  User,
} from "lucide-react";

import {
  cn,
  parseDateLocal,
  toISODateLocal,
  formatDateGB,
  formatDateWithWeekdayGB,
  formatMonthYearGB,
  formatDateTimeGB,
} from "@/lib/utils";
import { compareBySurname } from "@/lib/name-sort";
import { specialtyTone, specialtyColorKey } from "@/lib/specialty-colors";

type SessionHalf = "am" | "pm";

// Trainee levels too junior to ever genuinely run a list solo. Kept in sync
// with JUNIOR_LEVELS in src/lib/solo-stats.ts — an unmatched entry means the
// calendar and the solo-stats aggregator would disagree.
const JUNIOR_TRAINEE_LEVELS = new Set(["FY2", "ACCS", "CT1", "CT2", "ST1", "ST2"]);

export function startOfWeek(d: Date) {
  const x = new Date(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
}
export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
export function iso(d: Date) {
  return toISODateLocal(d);
}
export function fmt(d: Date) {
  // British DD/MM/YYYY with weekday context, e.g. "Mon 26/05/2026".
  return formatDateWithWeekdayGB(d);
}

export type { ViewMode } from "@/features/calendar/navigation";

/**
 * Small pill used to mark AM / PM session columns and labels.
 * Distinct tones for AM (sky) vs PM (indigo) help scanning the grid quickly.
 */
export function SessionChip({
  half,
  active = false,
  className,
}: {
  half: "am" | "pm";
  active?: boolean;
  className?: string;
}) {
  const isAm = half === "am";
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] tabular-nums transition-colors",
        isAm
          ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
          : "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
        active &&
          (isAm
            ? "bg-sky-500 text-white border-sky-500 shadow-sm"
            : "bg-indigo-500 text-white border-indigo-500 shadow-sm"),
        className,
      )}
    >
      {half.toUpperCase()}
    </span>
  );
}

export function startOfMonth(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), 1);
  x.setHours(0, 0, 0, 0);
  return x;
}
export function endOfMonth(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function buildDays(anchor: Date, mode: ViewMode, includeWeekend = false): Date[] {
  if (mode === "day") return [new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())];
  if (mode === "month") {
    const start = startOfMonth(anchor);
    const end = endOfMonth(anchor);
    const out: Date[] = [];
    for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
      const dow = d.getDay();
      if (!includeWeekend && (dow === 0 || dow === 6)) continue;
      out.push(new Date(d));
    }
    return out;
  }
  const ws = startOfWeek(anchor);
  const len = includeWeekend ? 7 : 5;
  return Array.from({ length: len }, (_, i) => addDays(ws, i));
}

export function shiftAnchor(anchor: Date, mode: ViewMode, dir: 1 | -1): Date {
  if (mode === "day") return addDays(anchor, dir);
  if (mode === "week") return addDays(anchor, dir * 7);
  return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
}

export function ViewModeToggle({
  mode,
  onChange,
}: {
  mode: ViewMode;
  onChange: (m: ViewMode) => void;
}) {
  return (
    <div className="inline-flex rounded-md border">
      {(["day", "week", "month"] as ViewMode[]).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => onChange(m)}
          className={cn(
            "min-h-11 px-4 py-1.5 text-sm font-medium capitalize first:rounded-l-md last:rounded-r-md",
            mode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted",
          )}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

export function PeriodNav({
  anchor,
  mode,
  onChange,
}: {
  anchor: Date;
  mode: ViewMode;
  onChange: (d: Date) => void;
}) {
  const label = (() => {
    if (mode === "day") {
      // British DD/MM/YYYY with full weekday, e.g. "Monday, 26/05/2026".
      // eslint-disable-next-line no-restricted-syntax -- weekday name only; numeric date comes from formatDateGB.
      const wd = anchor.toLocaleDateString("en-GB", { weekday: "long" });
      return `${wd}, ${formatDateGB(anchor)}`;
    }
    // Month-only navigation label (e.g. "May 2026") — not a full date.

    if (mode === "month") return formatMonthYearGB(anchor);
    const ws = startOfWeek(anchor);
    return `Week of ${fmt(ws)}`;
  })();
  return (
    <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto sm:gap-2">
      <Button
        aria-label={"Previous " + mode}
        className="min-h-11 min-w-11"
        variant="outline"
        size="sm"
        onClick={() => onChange(shiftAnchor(anchor, mode, -1))}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <CalendarJump day={anchor} label={label} onChange={onChange} />
      <Button
        aria-label={"Next " + mode}
        className="min-h-11 min-w-11"
        variant="outline"
        size="sm"
        onClick={() => onChange(shiftAnchor(anchor, mode, 1))}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
      <Button
        className="min-h-11"
        size="sm"
        variant="secondary"
        onClick={() => onChange(rotaDay())}
      >
        Today
      </Button>
    </div>
  );
}

export function WeekPicker({
  weekStart,
  onChange,
  focusDate,
  days,
}: {
  weekStart: Date;
  onChange: (d: Date) => void;
  days?: 5 | 7;
  focusDate?: string;
}) {
  void days;
  const base = focusDate ? rotaDay(focusDate) : weekStart;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        aria-label="Previous week"
        className="min-h-11 min-w-11"
        variant="outline"
        size="sm"
        onClick={() => onChange(addDays(base, -7))}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Input
        type="date"
        aria-label="Week containing date"
        value={iso(base)}
        onChange={(e) => {
          const d = parseDateLocal(e.target.value);
          if (d) onChange(focusDate ? d : startOfWeek(d));
        }}
        className="min-h-11 w-40"
      />
      <Button
        aria-label="Next week"
        className="min-h-11 min-w-11"
        variant="outline"
        size="sm"
        onClick={() => onChange(addDays(base, 7))}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
      <Button
        size="sm"
        variant="secondary"
        className="min-h-11"
        onClick={() => onChange(focusDate ? rotaDay() : startOfWeek(rotaDay()))}
      >
        This week
      </Button>
    </div>
  );
}

/* --------------------- Global read-only grid --------------------- */

type StaffLite = {
  id: string;
  full_name: string;
  grade: string | null;
  training_level: string | null;
};

type TheatreAssignModel = {
  id: string;
  staffId: string;
  fullName: string;
  grade: string | null;
  trainingLevel: string | null;
  roleOnList: string;
  isSoloTrainee: boolean;
};

type TheatreCellModel = {
  date: string;
  key: string;
  isPm: boolean;
  hasSession: boolean;
  isNonSag: boolean;
  spec: string | undefined;
  tone: ReturnType<typeof specialtyTone>;
  surgicalConsultant: string | null;
  assigns: TheatreAssignModel[];
  parts: string[];
};

export type MedicalExaminerDetails = {
  assignmentId: string;
  sessionDate: string;
  session: SessionHalf;
  dutyType: string;
  clwrotaExternalId: string | null;
  source: string;
  roleOnList: string;
  notes: string | null;
  extraType: string | null;
  locallyModified: boolean;
  isNonSag: boolean;
  createdAt: string;
  updatedAt: string;
};

type StaffListAssignModel = {
  id: string;
  staffId: string;
  fullName: string;
  grade: string | null;
  trainingLevel: string | null;
  tag?: string | null;
  medicalExaminer?: MedicalExaminerDetails;
};

type StaffListCellModel = {
  date: string;
  key: string;
  isPm: boolean;
  assigns: StaffListAssignModel[];
  parts: string[];
};

type NhhCellModel = {
  date: string;
  key: string;
  staff: Array<{ id: string; fullName: string }>;
  parts: string[];
};

type NightCellModel = ReturnType<typeof outOfHoursRows>[number]["cells"][number];

const TheatreCellContent = memo(function TheatreCellContent({
  model,
}: {
  model: TheatreCellModel;
}) {
  if (!model.hasSession) {
    return <div className="text-muted-foreground/40 text-[10px]">—</div>;
  }
  const { spec, tone, surgicalConsultant, assigns, isNonSag } = model;
  return (
    <div className="space-y-1">
      {isNonSag && (
        <Badge
          variant="outline"
          className="text-[9px] border-amber-500/60 bg-warning-muted text-warning"
          title="NHH list covered as part of NHS job plan (non-SAG)"
        >
          Non-SAG
        </Badge>
      )}
      {spec && <div className={cn("font-bold [overflow-wrap:anywhere]", tone.label)}>{spec}</div>}
      {surgicalConsultant && (
        <div className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
          {surgicalConsultant}
        </div>
      )}
      {assigns.map((a) => {
        const isConsultant = a.grade === "consultant";
        const isTrainee = a.grade === "trainee";
        const showRoleBadge = !(a.roleOnList === "solo" && (isConsultant || !a.isSoloTrainee));
        return (
          <Link
            key={a.id}
            to="/calendar/staff/$staffId"
            search={(prev) => ({
              date: prev.date ?? model.date,
              view: prev.view,
              late: prev.late,
              focus: model.date,
            })}
            params={{ staffId: a.staffId }}
            className={cn(
              "block text-xs leading-snug py-1 [overflow-wrap:anywhere] hover:underline focus-visible:underline",
              isConsultant && "font-bold",
              isTrainee && "text-blue-600 dark:text-blue-400",
            )}
          >
            {showRoleBadge && (
              <Badge
                variant={a.roleOnList === "supervising" ? "default" : "outline"}
                className={cn(
                  "mr-1 px-1 py-0 text-[9px]",
                  a.roleOnList === "solo" &&
                    "bg-yellow-400 text-black border-yellow-500 hover:bg-yellow-400",
                )}
              >
                {a.roleOnList}
              </Badge>
            )}
            {a.fullName}
            {isTrainee ? ` (${a.trainingLevel || "Level unknown"})` : ""}
          </Link>
        );
      })}
    </div>
  );
});

const SESSION_TIMES: Record<SessionHalf, { start: string; end: string; label: string }> = {
  am: { start: "08:00", end: "13:00", label: "AM (08:00–13:00)" },
  pm: { start: "13:00", end: "18:00", label: "PM (13:00–18:00)" },
};

const MedicalExaminerDetailsDialog = memo(function MedicalExaminerDetailsDialog({
  details,
  staffName,
}: {
  details: MedicalExaminerDetails;
  staffName: string;
}) {
  const times = SESSION_TIMES[details.session];
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Medical examiner session details"
          data-testid="medical-examiner-details-trigger"
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Info className="h-3 w-3" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md" data-testid="medical-examiner-details-panel">
        <DialogHeader>
          <DialogTitle>Medical examiner session</DialogTitle>
          <DialogDescription>
            {staffName} — {formatDateWithWeekdayGB(parseDateLocal(details.sessionDate))}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs">
          <dt className="text-muted-foreground">Session</dt>
          <dd className="font-medium">{times.label}</dd>
          <dt className="text-muted-foreground">Start time</dt>
          <dd className="font-mono">{times.start}</dd>
          <dt className="text-muted-foreground">End time</dt>
          <dd className="font-mono">{times.end}</dd>
          <dt className="text-muted-foreground">Duty type</dt>
          <dd className="font-medium">{details.dutyType}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd>{details.roleOnList}</dd>
          <dt className="text-muted-foreground">Source</dt>
          <dd>
            {details.source}
            {details.locallyModified && (
              <Badge variant="outline" className="ml-2 text-[9px]">
                Locally modified
              </Badge>
            )}
          </dd>
          <dt className="text-muted-foreground">CLWRota ID</dt>
          <dd className="font-mono break-all">
            {details.clwrotaExternalId ?? <span className="text-muted-foreground">—</span>}
          </dd>
          {details.extraType && (
            <>
              <dt className="text-muted-foreground">Extra type</dt>
              <dd>{details.extraType}</dd>
            </>
          )}
          {details.isNonSag && (
            <>
              <dt className="text-muted-foreground">Flags</dt>
              <dd>
                <Badge variant="outline" className="text-[9px]">
                  Non-SAG
                </Badge>
              </dd>
            </>
          )}
          {details.notes && (
            <>
              <dt className="text-muted-foreground">Notes</dt>
              <dd className="whitespace-pre-wrap">{details.notes}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Synced</dt>
          <dd className="text-muted-foreground">{formatDateTimeGB(details.updatedAt)}</dd>
        </dl>
      </DialogContent>
    </Dialog>
  );
});

const StaffListCellContent = memo(function StaffListCellContent({
  model,
}: {
  model: StaffListCellModel;
}) {
  if (model.assigns.length === 0) {
    return <div className="text-muted-foreground/40 text-[10px]">—</div>;
  }
  return (
    <div className="space-y-1">
      {model.assigns.map((a) => {
        const isConsultant = a.grade === "consultant";
        const isTrainee = a.grade === "trainee";
        return (
          <div key={a.id} className="flex items-center gap-1 min-w-0">
            <Link
              to="/calendar/staff/$staffId"
              search={(prev) => ({
                date: prev.date ?? model.date,
                view: prev.view,
                late: prev.late,
                focus: model.date,
              })}
              params={{ staffId: a.staffId }}
              className={cn(
                "block text-xs leading-snug py-1 [overflow-wrap:anywhere] hover:underline focus-visible:underline flex-1 min-w-0",
                isConsultant && "font-bold",
                isTrainee && "text-blue-600 dark:text-blue-400",
              )}
            >
              {a.tag && (
                <Badge variant="outline" className="mr-1 px-1 py-0 text-[9px]">
                  {a.tag}
                </Badge>
              )}
              {a.fullName}
              {isTrainee ? ` (${a.trainingLevel || "Level unknown"})` : ""}
            </Link>
            {a.medicalExaminer && (
              <MedicalExaminerDetailsDialog details={a.medicalExaminer} staffName={a.fullName} />
            )}
          </div>
        );
      })}
    </div>
  );
});

const NhhCellContent = memo(function NhhCellContent({ model }: { model: NhhCellModel }) {
  if (model.staff.length === 0) {
    return <div className="text-muted-foreground/40 text-[10px]">—</div>;
  }
  return (
    <div className="space-y-1">
      <Badge
        variant="outline"
        className="px-1 py-0 text-[9px] border-purple-500 text-purple-700 dark:text-purple-300"
      >
        OOH
      </Badge>
      {model.staff.map((s) => (
        <Link
          key={s.id}
          to="/calendar/staff/$staffId"
          search={(prev) => ({
            date: prev.date ?? model.date,
            view: prev.view,
            late: prev.late,
            focus: model.date,
          })}
          params={{ staffId: s.id }}
          className="block text-xs leading-snug py-1 [overflow-wrap:anywhere] font-bold hover:underline"
        >
          {s.fullName}
        </Link>
      ))}
    </div>
  );
});

const LateCellContent = memo(function LateCellContent({ model }: { model: NightCellModel }) {
  if (model.staff.length === 0 && !model.night) {
    return <div className="text-muted-foreground/40 text-[10px]">—</div>;
  }
  return (
    <div className="space-y-1">
      {!!model.night?.concerns.length && (
        <p className="rounded border border-warning/50 bg-warning-muted p-1.5 text-xs font-semibold text-foreground">
          {model.night.concerns.join(" · ")}. Verify in CLWRota.
        </p>
      )}
      {model.staff.map((s) => {
        const isConsultant = s.grade === "consultant";
        const isTrainee = s.grade === "trainee";
        return (
          <Link
            key={s.id + ":" + s.duty}
            to="/calendar/staff/$staffId"
            search={(prev) => ({
              date: prev.date ?? model.date,
              view: prev.view,
              late: prev.late,
              focus: model.date,
            })}
            params={{ staffId: s.id }}
            className={cn(
              "block text-xs leading-snug py-1 [overflow-wrap:anywhere] hover:underline focus-visible:underline",
              isConsultant && "font-bold",
              isTrainee && "text-blue-600 dark:text-blue-400",
            )}
          >
            {s.tag && (
              <Badge variant="outline" className="mr-1 whitespace-normal px-1 py-0 text-[11px]">
                {s.tag}
              </Badge>
            )}
            {s.fullName}
          </Link>
        );
      })}
    </div>
  );
});

export function GlobalWeekGrid({
  weekStart,
  days: daysProp,
  searchQuery = "",
  lateOnly,
  onLateChange,
}: {
  weekStart: Date;
  days?: Date[];
  searchQuery?: string;
  lateOnly: boolean;
  onLateChange: (value: boolean) => void;
}) {
  const days = useMemo(
    () => daysProp ?? Array.from({ length: 5 }, (_, i) => addDays(weekStart, i)),
    [weekStart, daysProp],
  );
  const startIso = iso(days[0]);
  const endIso = iso(days[days.length - 1]);

  const searchTokens = useMemo(() => buildSearchTokens(searchQuery), [searchQuery]);

  const theatresQuery = useQuery({
    queryKey: ["theatres-active"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("theatres")
            .select("id,name,kind,sort_order")
            .eq("active", true)
            .order("sort_order")
            .order("id")
            .range(from, to),
        { label: "rota.theatres", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: theatres } = theatresQuery;

  const sessionsQuery = useQuery({
    queryKey: ["theatre-sessions", startIso, endIso],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("theatre_sessions")
            .select(
              "id,theatre_id,session,session_date,surgical_consultant,specialty_id,is_non_sag",
            )
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.theatre_sessions", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: sessions } = sessionsQuery;

  const assignmentsQuery = useQuery({
    queryKey: ["assignments", startIso, endIso],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select(
              "id,staff_id,session,session_date,theatre_session_id,role_on_list,supervisor_id",
            )
            .eq("duty_type", "theatre")
            .in("session", ["am", "pm"])
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.rota_assignments", maxRows: 50000 },
      );
      return (data ?? []) as Array<{
        id: string;
        staff_id: string;
        session: SessionHalf;
        session_date: string;
        theatre_session_id: string | null;
        role_on_list: string;
        supervisor_id: string | null;
      }>;
    },
  });
  const { data: assignments } = assignmentsQuery;

  const nhhOncallQuery = useQuery({
    queryKey: ["nhh-oncall", startIso, endIso],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select("id,staff_id,session,session_date")
            .eq("duty_type", "nhh_oncall")
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.rota_assignments", maxRows: 50000 },
      );
      return (data ?? []) as Array<{
        id: string;
        staff_id: string;
        session: string;
        session_date: string;
      }>;
    },
  });
  const { data: nhhOncall } = nhhOncallQuery;

  const spaAdminQuery = useQuery({
    queryKey: ["spa-admin", startIso, endIso],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select(
              "id,staff_id,session,session_date,duty_type,clwrota_external_id,source,role_on_list,notes,extra_type,locally_modified,is_non_sag,created_at,updated_at",
            )
            .or(
              [
                "duty_type.in.(spa,admin,medical_examiner,clinic)",
                "duty_type.eq.teaching",
                "and(duty_type.eq.teaching,notes.ilike.%tutorial%)",
                "and(duty_type.eq.teaching,notes.ilike.%tutor%)",
                "and(duty_type.eq.teaching,notes.ilike.%lecture%)",
                "and(duty_type.eq.teaching,notes.ilike.%departmental teaching%)",
              ].join(","),
            )
            .in("session", ["am", "pm"])
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.rota_assignments", maxRows: 50000 },
      );
      return (data ?? [])
        .filter((r) => r.duty_type !== "teaching" || isTutorialAuditCandidate(r))
        .map((r) => ({
          ...r,
          // Re-map teaching-tutorial rows onto a synthetic "tutorial" bucket
          // so the calendar row config filter (filterAssignmentsForCell) can
          // find them without leaking generic teaching blocks into the row.
          duty_type:
            r.duty_type !== "medical_examiner" &&
            r.duty_type !== "clinic" &&
            isTutorialAuditCandidate(r)
              ? "tutorial"
              : r.duty_type,
        })) as Array<{
        id: string;
        staff_id: string;
        session: SessionHalf;
        session_date: string;
        duty_type: "spa" | "admin" | "medical_examiner" | "clinic" | "tutorial";
        clwrota_external_id: string | null;
        source: string;
        role_on_list: string;
        notes: string | null;
        extra_type: string | null;
        locally_modified: boolean;
        is_non_sag: boolean;
        created_at: string;
        updated_at: string;
      }>;
    },
  });
  const { data: spaAdmin } = spaAdminQuery;

  const extraDutyTypes = useMemo(
    () =>
      [
        "consultant_in_charge",
        "obstetrics",
        "obstetrics_2nd",
        "icu_consultant_oncall",
        "icu_ct2_plus",
        "icu_trainee",
        "general_consultant_oncall",
        "registrar_oncall",
        "sho_oncall",
      ] as const,
    [],
  );
  const extraDutiesQuery = useQuery({
    queryKey: ["extra-duties", startIso, endIso],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select("id,staff_id,session,session_date,duty_type")
            .in("duty_type", [...extraDutyTypes])
            .in("session", ["am", "pm"])
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.rota_assignments", maxRows: 50000 },
      );
      return (data ?? []) as Array<{
        id: string;
        staff_id: string;
        session: SessionHalf;
        session_date: string;
        duty_type: string;
      }>;
    },
  });
  const { data: extraDuties } = extraDutiesQuery;

  // Keep both out-of-hours slots, including obstetrics, trainee and theatre duties.
  // NHH has its own row which includes all slots.
  const lateQuery = useQuery({
    queryKey: ["night-oncall", startIso, endIso, "evening-night"],
    refetchInterval: 300000,
    queryFn: () =>
      drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select("id,staff_id,session,session_date,duty_type")
            .in("session", ["eve", "night"])
            .neq("duty_type", "nhh_oncall")
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.late-duties", maxRows: 50000 },
      ),
  });

  const listActive = useServerFn(listActiveStaffSafe);
  const staffQuery = useQuery({
    queryKey: ["staff-active-safe"],
    queryFn: () => listActive(),
  });
  const { data: staff } = staffQuery;

  const specsQuery = useQuery({
    queryKey: ["specialties-list"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) => supabase.from("specialties").select("id,name").order("id").range(from, to),
        { label: "rota.specialties", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: specs } = specsQuery;

  // Stable lookup map of staff by id. Recomputed only when the staff list changes.
  const staffMap = useMemo(() => {
    const m = new Map<string, StaffLite>();
    for (const s of (staff ?? []) as StaffLite[]) m.set(s.id, s);
    return m;
  }, [staff]);
  const specMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of specs ?? []) m.set(s.id, s.name);
    return m;
  }, [specs]);

  const gradeRank = (g: string | null | undefined) =>
    g === "consultant" ? 0 : g === "sas" ? 1 : g === "trainee" ? 2 : 3;

  // Precompute per-theatre rows of cell models. Token changes do NOT invalidate
  // this — only the underlying data does — so memoized cell content components
  // can bail out and only the outer <td> reflows the dim class while typing.
  const theatreRows = useMemo(() => {
    type Theatre = NonNullable<typeof theatres>[number];
    if (!theatres) return [] as Array<{ theatre: Theatre; cells: TheatreCellModel[] }>;
    // Index once per data change rather than rescanning the month's rows in each cell.
    const bySlot = new Map<string, NonNullable<typeof sessions>[number]>();
    for (const s of sessions ?? []) {
      const key = s.theatre_id + "|" + s.session_date + "|" + s.session;
      if (!bySlot.has(key)) bySlot.set(key, s);
    }
    const bySession = new Map<string, NonNullable<typeof assignments>>();
    for (const a of assignments ?? []) {
      if (!a.theatre_session_id) continue;
      const group = bySession.get(a.theatre_session_id) ?? [];
      group.push(a);
      bySession.set(a.theatre_session_id, group);
    }
    return theatres.map((t) => {
      const cells: TheatreCellModel[] = [];
      for (const d of days) {
        const dayIso = iso(d);
        for (const sh of ["am", "pm"] as SessionHalf[]) {
          const ts = bySlot.get(t.id + "|" + dayIso + "|" + sh);
          const rawAssigns = ts ? (bySession.get(ts.id) ?? []) : [];
          const sortedAssigns = [...rawAssigns].sort(
            (a, b) =>
              gradeRank(staffMap.get(a.staff_id)?.grade) -
              gradeRank(staffMap.get(b.staff_id)?.grade),
          );
          const hasSupervisor = sortedAssigns.some((x) => {
            const g = staffMap.get(x.staff_id)?.grade;
            return g === "consultant" || g === "sas";
          });
          const assignModels: TheatreAssignModel[] = sortedAssigns.map((a) => {
            const sp = staffMap.get(a.staff_id);
            const isTrainee = sp?.grade === "trainee";
            const level = (sp?.training_level ?? "").trim().toUpperCase().replace(/\s+/g, "");
            const isJunior = JUNIOR_TRAINEE_LEVELS.has(level);
            return {
              id: a.id,
              staffId: a.staff_id,
              fullName: sp?.full_name ?? "Name unavailable",
              grade: sp?.grade ?? null,
              trainingLevel: sp?.training_level ?? null,
              roleOnList: a.role_on_list,
              isSoloTrainee:
                !!isTrainee &&
                a.role_on_list === "solo" &&
                !a.supervisor_id &&
                !hasSupervisor &&
                !isJunior,
            };
          });
          const spec = ts ? specMap.get(ts.specialty_id ?? "") : undefined;
          const parts: string[] = [t.name];
          if (spec) parts.push(spec);
          if (ts?.surgical_consultant) parts.push(ts.surgical_consultant);
          for (const a of assignModels) parts.push(a.fullName);
          cells.push({
            date: dayIso,
            key: t.id + dayIso + sh,
            isPm: sh === "pm",
            hasSession: !!ts,
            isNonSag: !!ts?.is_non_sag,
            spec,
            tone: specialtyTone(spec ?? null),
            surgicalConsultant: ts?.surgical_consultant ?? null,
            assigns: assignModels,
            parts,
          });
        }
      }
      return { theatre: t, cells };
    });
  }, [theatres, days, sessions, assignments, staffMap, specMap]);

  const spaAdminRowConfigs = useMemo(
    () =>
      [
        { key: "spa", label: "SPA", sub: "Supporting prof. activities", tint: "bg-emerald-500/5" },
        { key: "admin", label: "Admin", sub: "Administrative time", tint: "bg-sky-500/5" },
        { key: "clinic", label: "Clinic", sub: "", tint: "bg-cyan-500/5" },
        {
          key: "medical_examiner",
          label: "Medical examiner",
          sub: "ME session",
          tint: "bg-violet-500/5",
        },
        {
          key: "tutorial",
          label: "Tutorials",
          sub: "Tutorial / lecture delivery",
          tint: "bg-amber-500/5",
        },
      ] as const,
    [],
  );

  const spaAdminRows = useMemo(() => {
    return spaAdminRowConfigs.map((row) => {
      const cells: StaffListCellModel[] = [];
      for (const d of days) {
        const dayIso = iso(d);
        for (const sh of ["am", "pm"] as SessionHalf[]) {
          const raw = filterAssignmentsForCell(spaAdmin, row.key, dayIso, sh).filter(
            (assignment) => {
              if (row.key !== "tutorial") return true;
              const grade = staffMap.get(assignment.staff_id)?.grade;
              return grade === "consultant" || grade === "sas";
            },
          );
          const sorted = [...raw].sort(
            (a, b) =>
              gradeRank(staffMap.get(a.staff_id)?.grade) -
              gradeRank(staffMap.get(b.staff_id)?.grade),
          );
          const assigns: StaffListAssignModel[] = sorted.map((a) => {
            const sp = staffMap.get(a.staff_id);
            return {
              id: a.id,
              staffId: a.staff_id,
              fullName: sp?.full_name ?? "Name unavailable",
              grade: sp?.grade ?? null,
              trainingLevel: sp?.training_level ?? null,
              medicalExaminer:
                a.duty_type === "medical_examiner"
                  ? {
                      assignmentId: a.id,
                      sessionDate: a.session_date,
                      session: a.session,
                      dutyType: a.duty_type,
                      clwrotaExternalId: a.clwrota_external_id,
                      source: a.source,
                      roleOnList: a.role_on_list,
                      notes: a.notes,
                      extraType: a.extra_type,
                      locallyModified: a.locally_modified,
                      isNonSag: a.is_non_sag,
                      createdAt: a.created_at,
                      updatedAt: a.updated_at,
                    }
                  : undefined,
            };
          });
          cells.push({
            date: dayIso,
            key: row.key + dayIso + sh,
            isPm: sh === "pm",
            assigns,
            parts: [
              row.label,
              ...assigns.map((a) => [a.tag, a.fullName].filter(Boolean).join(" ")),
            ],
          });
        }
      }
      return { row, cells };
    });
  }, [spaAdminRowConfigs, days, spaAdmin, staffMap]);

  // Tutorial overlay — counts of tutorial/lecture sessions delivered by
  // consultants/SAS per day+half, so the calendar header can flag days at a
  // glance without the reader having to scan the Tutorials row.
  const [highlightTutorials, setHighlightTutorials] = useState(true);
  const tutorialHighlights = useMemo(() => {
    const perHalf = new Map<string, number>(); // key: `${dayIso}|${am|pm}`
    const perDay = new Map<string, number>();
    for (const a of spaAdmin ?? []) {
      if (a.duty_type !== "tutorial") continue;
      const grade = staffMap.get(a.staff_id)?.grade;
      if (grade !== "consultant" && grade !== "sas") continue;
      const halfKey = `${a.session_date}|${a.session}`;
      perHalf.set(halfKey, (perHalf.get(halfKey) ?? 0) + 1);
      perDay.set(a.session_date, (perDay.get(a.session_date) ?? 0) + 1);
    }
    return { perHalf, perDay, total: [...perDay.values()].reduce((s, n) => s + n, 0) };
  }, [spaAdmin, staffMap]);

  const extraRowConfigs = useMemo(
    () =>
      [
        {
          key: "consultant_in_charge",
          label: "Consultant in charge",
          sub: "Site lead for the session",
          tint: "bg-rose-500/5",
          duties: ["consultant_in_charge"],
        },
        {
          key: "obstetrics",
          label: "Obstetrics / Labour ward",
          sub: "1st + 2nd on-call",
          tint: "bg-pink-500/5",
          duties: ["obstetrics", "obstetrics_2nd"],
        },
        {
          key: "icu",
          label: "ICU",
          sub: "Consultant + trainee cover",
          tint: "bg-cyan-500/5",
          duties: ["icu_consultant_oncall", "icu_ct2_plus", "icu_trainee"],
        },
        {
          key: "oncall",
          label: "On-call",
          sub: "General hospital cover",
          tint: "bg-amber-500/5",
          duties: ["general_consultant_oncall", "registrar_oncall", "sho_oncall"],
        },
      ] as const,
    [],
  );

  const dutyTag = (duty: string): string | null => {
    switch (duty) {
      case "obstetrics_2nd":
        return "2nd";
      case "icu_consultant_oncall":
        return "Cons";
      case "icu_ct2_plus":
        return "CT2+";
      case "icu_trainee":
        return "Trn";
      case "general_consultant_oncall":
        return "Cons";
      case "registrar_oncall":
        return "Reg";
      case "sho_oncall":
        return "SHO";
      default:
        return null;
    }
  };

  const extraRows = useMemo(() => {
    return extraRowConfigs.map((row) => {
      const cells: StaffListCellModel[] = [];
      for (const d of days) {
        const dayIso = iso(d);
        for (const sh of ["am", "pm"] as SessionHalf[]) {
          const raw = (extraDuties ?? []).filter(
            (a) =>
              (row.duties as readonly string[]).includes(a.duty_type) &&
              a.session_date === dayIso &&
              a.session === sh,
          );
          const sorted = [...raw].sort(
            (a, b) =>
              gradeRank(staffMap.get(a.staff_id)?.grade) -
              gradeRank(staffMap.get(b.staff_id)?.grade),
          );
          const assigns: StaffListAssignModel[] = sorted.map((a) => {
            const sp = staffMap.get(a.staff_id);
            return {
              id: a.id,
              staffId: a.staff_id,
              fullName: sp?.full_name ?? "Name unavailable",
              grade: sp?.grade ?? null,
              trainingLevel: sp?.training_level ?? null,
              tag: dutyTag(a.duty_type),
            };
          });
          cells.push({
            date: dayIso,
            key: row.key + dayIso + sh,
            isPm: sh === "pm",
            assigns,
            parts: [
              row.label,
              ...assigns.map((a) => [a.tag, a.fullName].filter(Boolean).join(" ")),
            ],
          });
        }
      }
      return { row, cells };
    });
  }, [extraRowConfigs, days, extraDuties, staffMap]);

  const nhhRow = useMemo(() => {
    const cells: NhhCellModel[] = [];
    for (const d of days) {
      const dayIso = iso(d);
      const dayAssigns = (nhhOncall ?? []).filter((a) => a.session_date === dayIso);
      const seen = new Set<string>();
      const uniqueStaff: Array<{ id: string; fullName: string }> = [];
      for (const a of dayAssigns) {
        if (seen.has(a.staff_id)) continue;
        seen.add(a.staff_id);
        uniqueStaff.push({
          id: a.staff_id,
          fullName: staffMap.get(a.staff_id)?.full_name ?? "Name unavailable",
        });
      }
      cells.push({
        date: dayIso,
        key: "nhh-" + dayIso,
        staff: uniqueStaff,
        parts: ["NHH New Hall on call", ...uniqueStaff.map((s) => s.fullName)],
      });
    }
    return cells;
  }, [days, nhhOncall, staffMap]);

  const lateRows = useMemo(
    () => outOfHoursRows(lateQuery.data ?? [], staffMap, days.map(iso)),
    [lateQuery.data, staffMap, days],
  );

  const grid = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const hits = new Set<string>();
    if (!searchTokens.length) return hits;
    if (!lateOnly) {
      for (const row of theatreRows)
        for (const c of row.cells)
          if (c.hasSession && cellMatchesSearch(searchTokens, c.parts)) hits.add(c.key);
      for (const row of [...spaAdminRows, ...extraRows])
        for (const c of row.cells)
          if (c.assigns.length && cellMatchesSearch(searchTokens, c.parts)) hits.add(c.key);
    }
    for (const c of nhhRow)
      if (c.staff.length && cellMatchesSearch(searchTokens, c.parts)) hits.add(c.key);
    for (const row of lateRows)
      for (const c of row.cells)
        if (c.parts.some((part) => cellMatchesSearch(searchTokens, [part]))) hits.add(c.key);
    return hits;
  }, [searchTokens, lateOnly, theatreRows, spaAdminRows, extraRows, nhhRow, lateRows]);
  const problem = queryProblem(
    [
      theatresQuery,
      sessionsQuery,
      assignmentsQuery,
      nhhOncallQuery,
      spaAdminQuery,
      extraDutiesQuery,
      lateQuery,
      staffQuery,
      specsQuery,
    ],
    "calendar records",
  );
  if (problem) return problem;
  return (
    <div className="min-w-0 space-y-3">
      <RotaWeekEvidence start={startIso} end={endIso} />
      {lateOnly && (
        <NightJumps
          nights={lateRows.flatMap((row) => row.cells.flatMap((c) => (c.night ? [c.night] : [])))}
          grid={grid}
        />
      )}
      <Card className="min-w-0 overflow-hidden">
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            <Button
              type="button"
              className="min-h-11 max-w-full whitespace-normal px-3 text-xs"
              variant={lateOnly ? "default" : "outline"}
              aria-pressed={lateOnly}
              onClick={() => onLateChange(!lateOnly)}
            >
              Evenings, nights &amp; NHH only
            </Button>
            {!lateOnly && (
              <>
                <div className="text-xs text-muted-foreground">
                  {tutorialHighlights.total > 0
                    ? `${tutorialHighlights.total} tutorial session${tutorialHighlights.total === 1 ? "" : "s"} in view`
                    : "No tutorial sessions in this view"}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={highlightTutorials ? "default" : "outline"}
                  onClick={() => setHighlightTutorials((v) => !v)}
                  className="min-h-11 gap-1.5"
                  aria-pressed={highlightTutorials}
                  data-testid="toggle-tutorial-highlight"
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  {highlightTutorials ? "Tutorial overlay on" : "Tutorial overlay off"}
                </Button>
              </>
            )}
            {searchTokens.length > 0 && (
              <CalendarMatches
                key={searchQuery + startIso + endIso + lateOnly + Array.from(matches).join()}
                count={matches.size}
                grid={grid}
              />
            )}
          </div>
          <div
            ref={grid}
            key={startIso + "-" + endIso}
            role="region"
            aria-label="Scrollable rota"
            tabIndex={0}
            className="isolate max-h-[68dvh] overflow-auto scroll-pl-28 scroll-pt-20 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <table className="min-w-full border-separate border-spacing-0 text-xs [&_tbody_th]:sticky [&_tbody_th]:left-0 [&_tbody_th]:z-10 [&_tbody_th]:w-28 [&_tbody_th]:min-w-24 [&_tbody_th]:max-w-28 [&_tbody_th]:bg-card [&_tbody_td]:scroll-mt-20 [&_tbody_th]:text-left [&_td[data-match]]:ring-2 [&_td[data-match]]:ring-inset [&_td[data-match]]:ring-primary [&_td[data-current][data-match]]:bg-muted [&_td[data-current][data-match]]:ring-4">
              <caption className="sr-only">
                Department rota. Evening and night duties are shown on their start date.
              </caption>
              <thead className="sticky top-0 z-20 bg-card">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 border-b border-r bg-card p-2 text-left font-medium w-28"
                  >
                    Location or duty
                  </th>
                  {days.map((d) => {
                    const dayIso = iso(d);
                    const dayCount = tutorialHighlights.perDay.get(dayIso) ?? 0;
                    const hit = !lateOnly && highlightTutorials && dayCount > 0;
                    return (
                      <th
                        key={dayIso}
                        colSpan={2}
                        scope="colgroup"
                        className={cn(
                          "border-b border-r p-2 text-center font-medium",
                          hit && "bg-amber-500/10 text-amber-900 dark:text-amber-100",
                        )}
                        data-testid={hit ? `tutorial-day-${dayIso}` : undefined}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {fmt(d)}
                          {hit && (
                            <Badge
                              variant="outline"
                              className="h-4 gap-1 border-amber-500/50 bg-amber-500/15 px-1 text-[10px] text-amber-900 dark:text-amber-100"
                              title={`${dayCount} tutorial session${dayCount === 1 ? "" : "s"} on this day`}
                            >
                              <GraduationCap className="h-2.5 w-2.5" />
                              {dayCount}
                            </Badge>
                          )}
                        </span>
                      </th>
                    );
                  })}
                </tr>
                {!lateOnly && (
                  <tr className="text-muted-foreground">
                    <th className="sticky left-0 z-10 border-b border-r bg-card p-1">
                      <span className="sr-only">Session</span>
                    </th>
                    {days.flatMap((d) => {
                      const dayIso = iso(d);
                      const amHit =
                        highlightTutorials &&
                        (tutorialHighlights.perHalf.get(`${dayIso}|am`) ?? 0) > 0;
                      const pmHit =
                        highlightTutorials &&
                        (tutorialHighlights.perHalf.get(`${dayIso}|pm`) ?? 0) > 0;
                      return [
                        <th
                          key={dayIso + "am"}
                          className={cn(
                            "border-b p-1 font-normal",
                            amHit && "bg-amber-500/10 ring-1 ring-inset ring-amber-500/40",
                          )}
                        >
                          <SessionChip half="am" />
                        </th>,
                        <th
                          key={dayIso + "pm"}
                          className={cn(
                            "border-b border-r p-1 font-normal",
                            pmHit && "bg-amber-500/10 ring-1 ring-inset ring-amber-500/40",
                          )}
                        >
                          <SessionChip half="pm" />
                        </th>,
                      ];
                    })}
                  </tr>
                )}
              </thead>
              <tbody>
                {!lateOnly && (
                  <>
                    {theatreRows.map(({ theatre: t, cells }) => (
                      <tr key={t.id} className="align-top">
                        <th
                          scope="row"
                          className="border-r border-b p-2 font-medium [overflow-wrap:anywhere]"
                        >
                          {t.name}
                          <div className="text-[10px] text-muted-foreground">
                            {t.kind === "main"
                              ? "Main"
                              : t.kind === "day_surgery"
                                ? "Day surgery"
                                : "Private (NHH)"}
                          </div>
                        </th>
                        {cells.map((c) => (
                          <td
                            key={c.key}
                            data-match={matches.has(c.key) || undefined}
                            className={cn(
                              "min-w-32 max-w-52 border-b p-1.5 align-top transition-colors",
                              c.isPm ? "border-r" : "border-r border-r-border/30",
                              c.hasSession && c.tone.cell,
                            )}
                          >
                            <TheatreCellContent model={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                    {/* SPA and Admin sessions — non-clinical, broken down per AM/PM. */}
                    {spaAdminRows.map(({ row, cells }) => (
                      <tr key={row.key} className={cn("align-top", row.tint)}>
                        <th
                          scope="row"
                          className="border-r border-t p-2 font-medium [overflow-wrap:anywhere]"
                        >
                          {row.label}
                          <div className="text-[10px] text-muted-foreground">{row.sub}</div>
                        </th>
                        {cells.map((c) => (
                          <td
                            key={c.key}
                            data-match={matches.has(c.key) || undefined}
                            className={cn(
                              "min-w-32 max-w-52 border-b border-t p-1.5 align-top",
                              c.isPm ? "border-r" : "border-r border-r-border/30",
                            )}
                          >
                            <StaffListCellContent model={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                    {/* Consultant in charge / Obstetrics / ICU / On-call rows. */}
                    {extraRows.map(({ row, cells }) => (
                      <tr key={row.key} className={cn("align-top", row.tint)}>
                        <th
                          scope="row"
                          className="border-r border-t p-2 font-medium [overflow-wrap:anywhere]"
                        >
                          {row.label}
                          <div className="text-[10px] text-muted-foreground">{row.sub}</div>
                        </th>
                        {cells.map((c) => (
                          <td
                            key={c.key}
                            data-match={matches.has(c.key) || undefined}
                            className={cn(
                              "min-w-32 max-w-52 border-b border-t p-1.5 align-top",
                              c.isPm ? "border-r" : "border-r border-r-border/30",
                            )}
                          >
                            <StaffListCellContent model={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </>
                )}
                {/* NHH 1st On-call — out-of-hours cover for New Hall Hospital.
                Spans the whole day so we render one cell per date (colSpan=2). */}
                <tr className="align-top bg-purple-500/5">
                  <th
                    scope="row"
                    className="border-r border-t p-2 font-medium [overflow-wrap:anywhere]"
                  >
                    NHH 1st On-call
                    <div className="text-[10px] text-muted-foreground">Out of hours</div>
                  </th>
                  {nhhRow.map((c) => (
                    <td
                      key={c.key}
                      data-match={matches.has(c.key) || undefined}
                      colSpan={2}
                      className={cn("min-w-32 max-w-52 border-b border-t border-r p-1.5 align-top")}
                    >
                      <NhhCellContent model={c} />
                    </td>
                  ))}
                </tr>
                {lateRows.map((row) => (
                  <tr key={row.slot} className="align-top bg-info-muted/40">
                    <th scope="row" className="border-r border-t p-2 font-medium">
                      {row.label}
                      <div className="text-[11px] font-normal text-muted-foreground">
                        {row.slot === "night" ? "Start date" : "Evening duties"}
                      </div>
                    </th>
                    {row.cells.map((c) => (
                      <td
                        key={c.key}
                        data-match={matches.has(c.key) || undefined}
                        colSpan={2}
                        className="min-w-52 max-w-72 border-b border-t border-r p-2 align-top focus:ring-2 focus:ring-inset focus:ring-ring"
                        data-night={c.night?.date}
                        tabIndex={c.night ? -1 : undefined}
                      >
                        <LateCellContent model={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/* --------------------- Per-staff week view --------------------- */

export function StaffWeekView({
  staffId,
  focusDate,
  onWeekChange,
  onRequestLeave,
}: {
  staffId: string;
  focusDate?: string;
  onWeekChange?: (day: Date) => void;
  onRequestLeave?: (day: string) => void;
}) {
  const [localWeek, setLocalWeek] = useState(() => startOfWeek(rotaDay()));
  const weekStart = useMemo(
    () => (focusDate ? startOfWeek(rotaDay(focusDate)) : localWeek),
    [focusDate, localWeek],
  );
  const setWeekStart = onWeekChange ?? setLocalWeek;
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const toggleDay = (dayIso: string) => {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      if (next.has(dayIso)) next.delete(dayIso);
      else next.add(dayIso);
      return next;
    });
  };
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );
  const startIso = iso(days[0]);
  const endIso = iso(days[days.length - 1]);

  const lookupStaff = useServerFn(listStaffByIdsSafe);
  const profileQuery = useQuery({
    queryKey: ["profile-safe", staffId],
    queryFn: async () => {
      const rows = await lookupStaff({ data: { ids: [staffId] } });
      return rows[0] ?? null;
    },
  });
  const { data: profile } = profileQuery;

  const assignsQuery = useQuery({
    queryKey: ["staff-assigns", staffId, startIso, endIso, "all-slots"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select(
              "id,session,session_date,duty_type,theatre_session_id,role_on_list,supervisor_id",
            )
            .eq("staff_id", staffId)
            .gte("session_date", iso(addDays(days[0], -1)))
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.rota_assignments", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: assigns } = assignsQuery;

  const sessionIds = [
    ...new Set(
      (assigns ?? []).flatMap((a) => (a.theatre_session_id ? [a.theatre_session_id] : [])),
    ),
  ];
  const tsQuery = useQuery({
    queryKey: ["staff-theatre-sessions", sessionIds],
    enabled: sessionIds.length > 0,
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("theatre_sessions")
            .select("id,theatre_id,specialty_id,surgical_consultant,is_non_sag")
            .in("id", sessionIds)
            .order("id")
            .range(from, to),
        { label: "rota.theatre_sessions", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: ts } = tsQuery;

  const theatresQuery = useQuery({
    queryKey: ["theatres-staff-history"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("theatres")
            .select("id,name")
            .order("sort_order")
            .order("id")
            .range(from, to),
        { label: "rota.theatres", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: theatres } = theatresQuery;

  const specsQuery = useQuery({
    queryKey: ["specialties-list"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) => supabase.from("specialties").select("id,name").order("id").range(from, to),
        { label: "rota.specialties", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: specs } = specsQuery;

  const leaveQuery = useQuery({
    queryKey: ["staff-leave", staffId, startIso, endIso, "overnight"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("leave_requests")
            .select("id,type,status,start_date,end_date,half_day_start,half_day_end")
            .eq("staff_id", staffId)
            .in("status", ["approved", "pending"])
            .lte("start_date", iso(addDays(days[6], 1)))
            .gte("end_date", iso(addDays(days[0], -1)))
            .order("id")
            .range(from, to),
        { label: "rota.leave_requests", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: leave } = leaveQuery;

  const problem = queryProblem(
    [profileQuery, assignsQuery, tsQuery, theatresQuery, specsQuery, leaveQuery],
    "this rota",
  );
  if (problem) return problem;
  const sessionsById = new Map(ts?.map((t) => [t.id, t]));
  const theatresById = new Map(theatres?.map((t) => [t.id, t.name]));
  const specsById = new Map(specs?.map((t) => [t.id, t.name]));
  const today = iso(rotaDay());
  const week = days.map((day) => ({
    day,
    date: iso(day),
    entries: entriesForDate(assigns ?? [], iso(day)),
  }));
  const next = week.find(
    ({ date, entries }) => date >= today && entries.some((e) => !e.continuation),
  );
  const headline = next?.entries.find((e) => !e.continuation)?.assignment;
  const handovers = week.find((d) => d.date === today)?.entries.filter((e) => e.continuation) ?? [];
  function title(a: NonNullable<typeof assigns>[number]) {
    const session = a.theatre_session_id ? sessionsById.get(a.theatre_session_id) : undefined;
    const location = session ? theatresById.get(session.theatre_id) : undefined;
    return location && a.duty_type === "theatre"
      ? location
      : [dutyName(a.duty_type), location].filter(Boolean).join(" · ");
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2
            className={cn("text-xl font-semibold", profile?.grade === "consultant" && "font-bold")}
          >
            {profile?.full_name ?? "Staff member"}
          </h2>
          <p className="text-sm capitalize text-muted-foreground">
            {profile?.grade ?? "—"}
            {profile?.grade === "trainee" ? ` · ${profile?.training_level || "Level unknown"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <WeekPicker weekStart={weekStart} focusDate={focusDate} onChange={setWeekStart} />
          {(!focusDate || onRequestLeave) && (
            <Button asChild variant="outline" className="min-h-11">
              <Link
                to="/calendar/staff/$staffId"
                params={{ staffId }}
                search={{
                  date: startIso,
                  view: "week",
                  focus: focusDate ?? (today >= startIso && today <= endIso ? today : startIso),
                }}
              >
                Monthly view
              </Link>
            </Button>
          )}
        </div>
      </div>

      {handovers.length > 0 && (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm">
          <strong>Overnight into today</strong> ·{" "}
          {handovers.map((h) => title(h.assignment)).join(", ")}
        </p>
      )}
      {headline && next && (
        <div className="rounded-xl bg-primary p-4 text-primary-foreground">
          <p className="text-xs font-semibold uppercase tracking-wide">
            {next.date === today ? "First listed today" : "Next in this view"} · {fmt(next.day)}
          </p>
          <p className="mt-1 text-lg font-semibold">
            {slotNames[headline.session]} · {title(headline)}
          </p>
          {headline.session === "night" && (
            <p className="text-sm">Continues into {fmt(addDays(next.day, 1))}</p>
          )}
        </div>
      )}
      <RotaWeekEvidence start={startIso} end={endIso} previousNight={iso(addDays(weekStart, -1))} />
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {week.map(({ day: d, date: dayIso, entries }) => {
          const dayLeave = (leave ?? []).filter(
            (l) =>
              (l.status === "approved" || l.status === "pending") &&
              leaveHalvesOn(l, dayIso).size > 0,
          );
          const isToday = dayIso === today;
          const isExpanded = expandedDays.has(dayIso);
          return (
            <Card
              key={dayIso}
              className={cn(
                "min-w-0",
                isToday && "ring-2 ring-primary",
                focusDate === dayIso && "border-primary bg-primary/5",
              )}
            >
              <CardContent className="space-y-2 p-3">
                <button
                  type="button"
                  disabled={!entries.length}
                  onClick={() => toggleDay(dayIso)}
                  aria-expanded={entries.length ? isExpanded : undefined}
                  aria-label={
                    entries.length ? (isExpanded ? "Collapse " : "Expand ") + fmt(d) : fmt(d)
                  }
                  className="flex min-h-11 w-full items-center justify-between gap-1 rounded text-left text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{fmt(d)}</span>
                  {isToday ? (
                    <Badge>Today</Badge>
                  ) : focusDate === dayIso ? (
                    <Badge variant="outline">Selected</Badge>
                  ) : null}
                  {entries.length > 0 &&
                    (isExpanded ? (
                      <ChevronUp className="size-4" />
                    ) : (
                      <ChevronDown className="size-4" />
                    ))}
                </button>
                {dayLeave.map((l) => {
                  const halves = leaveHalvesOn(l, dayIso);
                  return (
                    <div key={l.id} className="rounded bg-warning-muted p-2 text-sm">
                      <strong>
                        {halves.size === 2 ? "Full day" : halves.has("am") ? "AM only" : "PM only"}
                      </strong>{" "}
                      · {l.type} leave ({l.status})
                    </div>
                  );
                })}
                {!entries.length && (
                  <p className="pb-2 text-sm text-muted-foreground">No duty recorded</p>
                )}
                {entries.map(({ assignment: a, continuation }) => {
                  const session = a.theatre_session_id
                    ? sessionsById.get(a.theatre_session_id)
                    : undefined;
                  const spec = session?.specialty_id ? specsById.get(session.specialty_id) : null;
                  const clashes = approvedOverlapDays(a, leave ?? []);
                  return (
                    <div
                      key={a.id}
                      className={cn(
                        "rounded-lg border p-2 text-sm break-words",
                        specialtyTone(spec ?? null).cell,
                      )}
                    >
                      <div className="text-xs font-semibold">
                        {continuation ? "Night from " + fmt(addDays(d, -1)) : slotNames[a.session]}
                      </div>
                      <div className="font-medium">
                        {title(a)}
                        {spec ? " · " + spec : ""}
                      </div>
                      {a.session === "night" && !continuation && (
                        <p className="text-xs">Continues into {fmt(addDays(d, 1))}</p>
                      )}
                      {clashes.length > 0 && (
                        <p className="mt-1 rounded-md border border-warning/60 bg-warning-muted p-2 text-xs font-medium text-foreground">
                          Also on approved leave ·{" "}
                          {clashes.map((day) => fmt(rotaDay(day))).join(", ")}. Confirm cover with
                          the rota team.
                        </p>
                      )}
                      {session?.is_non_sag && <Badge variant="outline">Non-SAG</Badge>}
                      {isExpanded && (
                        <div className="mt-1 border-t pt-1 text-xs">
                          {session?.surgical_consultant && (
                            <div>Surgeon · {session.surgical_consultant}</div>
                          )}
                          {a.role_on_list && (
                            <div>Role · {a.role_on_list.replaceAll("_", " ")}</div>
                          )}
                          <div>Confirm exact hours in CLWRota.</div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {onRequestLeave &&
                  (dayLeave.length ? (
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className="min-h-10 w-full text-primary"
                    >
                      <Link to="/leave">View my leave</Link>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-10 w-full text-primary"
                      onClick={() => onRequestLeave(dayIso)}
                      aria-label={"Request leave for " + fmt(d)}
                    >
                      Request leave
                    </Button>
                  ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------- Staff picker --------------------- */

export function StaffPicker({
  value,
  onChange,
}: {
  value?: string;
  onChange: (id: string) => void;
}) {
  const listActive = useServerFn(listActiveStaffSafe);
  const dataQuery = useQuery({
    queryKey: ["staff-active-safe"],
    queryFn: () => listActive(),
  });
  const { data } = dataQuery;
  const problem = queryProblem([dataQuery], "staff");
  if (problem) return problem;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Jump to staff" className="min-h-11 w-64">
        <User className="mr-2 h-4 w-4" />
        <SelectValue placeholder="Jump to staff…" />
      </SelectTrigger>
      <SelectContent>
        {data
          ?.slice()
          ?.sort((a, b) => compareBySurname(a.full_name, b.full_name))
          .map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.full_name} {s.grade ? `(${s.grade})` : ""}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

/* --------------------- Specialty colour legend --------------------- */

export function SpecialtyLegend() {
  const [open, setOpen] = useState(true);
  const specsQuery = useQuery({
    queryKey: ["specialties-list"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) => supabase.from("specialties").select("id,name").order("id").range(from, to),
        { label: "rota.specialties", maxRows: 50000 },
      );
      return data;
    },
  });
  const { data: specs } = specsQuery;

  const problem = queryProblem([specsQuery], "specialties");
  if (problem) return problem;
  if (!specs?.length) return null;

  // Group by colour key so "Ortho", "Orthopedics", "Trauma" etc. share one swatch
  const groups = new Map<
    string,
    { key: string; names: string[]; tone: ReturnType<typeof specialtyTone> }
  >();
  for (const sp of specs) {
    const ck = specialtyColorKey(sp.name);
    const key = ck ?? "neutral";
    const existing = groups.get(key);
    if (existing) {
      existing.names.push(sp.name);
    } else {
      groups.set(key, { key, names: [sp.name], tone: specialtyTone(sp.name) });
    }
  }

  // Sort groups alphabetically by their first (canonical) name
  const sortedGroups = Array.from(groups.values()).sort((a, b) =>
    a.names[0].localeCompare(b.names[0]),
  );

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex min-h-10 items-center gap-1 text-sm font-medium text-foreground hover:opacity-80 transition-opacity cursor-pointer">
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        <span>Specialties</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mt-1.5">
          {sortedGroups.map((g) => {
            const label = g.names.sort((a, b) => a.localeCompare(b)).join(" / ");
            return (
              <span key={g.key} className="inline-flex items-center gap-1">
                <span className={cn("h-2.5 w-2.5 rounded-sm", g.tone.swatch)} />
                <span className={cn(g.tone.label)}>{label}</span>
              </span>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Legend describing every duty type rendered on the global calendar / staff-in-work
 * view. Lets users verify that Medical examiner sessions (and every other row)
 * are actually included in the filter, and shows what is deliberately excluded.
 */
export function DutyTypeLegend() {
  const [open, setOpen] = useState(false);
  const included: Array<{ label: string; sub: string; swatch: string }> = [
    {
      label: "Theatre lists",
      sub: "All theatre sessions (main, day surgery, private/NHH)",
      swatch: "bg-muted",
    },
    {
      label: "SPA",
      sub: "Supporting professional activities",
      swatch: "bg-emerald-500/40",
    },
    { label: "Admin", sub: "Administrative time", swatch: "bg-sky-500/40" },
    {
      label: "Medical examiner",
      sub: "Morning and afternoon sessions",
      swatch: "bg-violet-500/40",
    },
    {
      label: "Consultant in charge",
      sub: "Site lead for each session",
      swatch: "bg-rose-500/40",
    },
    {
      label: "Obstetrics / Labour ward",
      sub: "First and second on-call",
      swatch: "bg-pink-500/40",
    },
    { label: "ICU", sub: "Consultant and trainee cover", swatch: "bg-cyan-500/40" },
    {
      label: "On-call",
      sub: "General consultant, registrar and SHO",
      swatch: "bg-warning-muted",
    },
    { label: "Tutorials", sub: "Consultant and SAS teaching sessions", swatch: "bg-warning-muted" },
    { label: "NHH 1st on-call", sub: "New Hall Hospital cover", swatch: "bg-purple-500/40" },
    {
      label: "Evenings and nights",
      sub: "All recorded duties by start date, with NHH in its own row",
      swatch: "bg-slate-500/40",
    },
  ];
  const excluded: Array<{ label: string; sub: string }> = [
    { label: "Leave", sub: "Approved/pending leave is shown on staff views, not counted as duty" },
    {
      label: "Non-work markers",
      sub: "A blank cell means no matching entry was found. Check CLWRota before assuming someone is free.",
    },
  ];
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        data-testid="duty-type-legend-trigger"
        className="flex items-center gap-1 text-xs font-medium text-foreground hover:opacity-80 transition-opacity cursor-pointer"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        <span>Duty types shown</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div
          data-testid="duty-type-legend-panel"
          className="mt-1.5 grid gap-3 text-xs sm:grid-cols-2"
        >
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Shown on the calendar
            </div>
            <ul className="space-y-1">
              {included.map((row) => (
                <li
                  key={row.label}
                  className="flex items-start gap-2"
                  data-testid={`duty-legend-included-${row.label}`}
                >
                  <span className={cn("mt-1 h-2.5 w-2.5 rounded-sm shrink-0", row.swatch)} />
                  <span>
                    <span className="font-medium">{row.label}</span>
                    <span className="text-muted-foreground"> — {row.sub}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Not counted as duty
            </div>
            <ul className="space-y-1">
              {excluded.map((row) => (
                <li key={row.label} data-testid={`duty-legend-excluded-${row.label}`}>
                  <span className="font-medium">{row.label}</span>
                  <span className="text-muted-foreground"> — {row.sub}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
