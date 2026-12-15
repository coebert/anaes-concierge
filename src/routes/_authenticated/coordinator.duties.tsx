import { GroupEditor } from "@/features/duties/GroupEditor";
import { groupKey, canConfirm, onCallGroup } from "@/features/duties/on-call";
import { touchesLeave } from "@/features/duties/display";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { useAuth } from "@/lib/auth-context";
import { drainPages } from "@/lib/paged-fetch-core";
import { queryProblem } from "@/components/query-problem";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import { formatDateLongGB, formatDateGB } from "@/lib/utils";
import { compareBySurname } from "@/lib/name-sort";
import { GlossaryTerm } from "@/components/glossary-tooltip";
import { LocationLineCard } from "@/features/duties/LocationLineCard";

export const Route = createFileRoute("/_authenticated/coordinator/duties")({
  head: () => ({ meta: [{ title: "Coordinator — Duties — Salisbury Anaesthetics Rota" }] }),
  component: DutiesPage,
});

type Slot = "am" | "pm" | "eve" | "night";
type DutyType =
  | "consultant_in_charge"
  | "obstetrics"
  | "obstetrics_2nd"
  | "icu_trainee"
  | "icu_ct2_plus"
  | "icu_consultant_oncall"
  | "general_consultant_oncall"
  | "registrar_oncall"
  | "sho_oncall"
  | "nhh_oncall"
  | "medical_examiner"
  | "spa"
  | "admin"
  | "teaching"
  | "non_clinical";

interface DutyConfig {
  type: DutyType;
  label: string;
  slots: Slot[];
  description?: string;
  readOnly?: boolean;
}

const ALL_SLOTS: Slot[] = ["am", "pm", "eve", "night"];
const DUTY_CONFIG: DutyConfig[] = [
  { type: "consultant_in_charge", label: "Consultant in charge", slots: ["am", "pm"] },
  { type: "obstetrics", label: "Obstetrics", slots: ALL_SLOTS },
  { type: "obstetrics_2nd", label: "2nd Obstetric competent anaesthetist", slots: ALL_SLOTS },
  { type: "icu_trainee", label: "ICU trainees", slots: ALL_SLOTS },
  { type: "icu_ct2_plus", label: "ICU CT2 and above", slots: ALL_SLOTS },
  { type: "icu_consultant_oncall", label: "ICU consultant on-call", slots: ALL_SLOTS },
  { type: "general_consultant_oncall", label: "General consultant on-call", slots: ALL_SLOTS },
  { type: "registrar_oncall", label: "Registrar on-call", slots: ALL_SLOTS },
  { type: "sho_oncall", label: "SHO on-call", slots: ALL_SLOTS },
  { type: "nhh_oncall", label: "New Hall on-call", slots: ALL_SLOTS, readOnly: true },
  { type: "medical_examiner", label: "Medical examiner", slots: ALL_SLOTS, readOnly: true },
  {
    type: "spa",
    label: "SPA (Supporting Professional Activities)",
    slots: ["am", "pm"],
    description: "Non-patient-facing scheduled time",
  },
  {
    type: "admin",
    label: "Admin / management",
    slots: ["am", "pm"],
    description: "Non-patient-facing scheduled time",
  },
  {
    type: "teaching",
    label: "Teaching",
    slots: ["am", "pm"],
    description: "Non-patient-facing scheduled time",
  },
  {
    type: "non_clinical",
    label: "Other non-clinical",
    slots: ["am", "pm"],
    description: "Non-patient-facing scheduled time",
  },
];

const SLOT_LABEL: Record<Slot, string> = { am: "AM", pm: "PM", eve: "Eve", night: "Night" };

function startOfWeek(d: Date) {
  const x = new Date(d);
  const dow = (x.getDay() + 6) % 7; // Monday-start
  x.setDate(x.getDate() - dow);
  x.setHours(0, 0, 0, 0);
  return x;
}
function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function isoLocal(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

interface DutyRow {
  id: string;
  staff_id: string;
  session_date: string;
  session: Slot;
  duty_type: DutyType;
  updated_at: string;
}

interface StaffRow {
  id: string;
  full_name: string;
  grade: string | null;
  start_date: string | null;
  rotation_end_date: string | null;
}

// Radix mounts the options of closed Selects in a detached fragment.
// A full week has hundreds of cells. Only build the active cell's list.
function AssignDoctor({
  label,
  blocked,
  junior,
  candidates,
  onChoose,
}: {
  label: string;
  blocked: boolean;
  junior: boolean;
  candidates: () => (StaffRow & { onLeave: boolean })[];
  onChoose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const people = open && !blocked ? candidates() : [];
  return (
    <Select
      value=""
      open={open && !blocked}
      onOpenChange={setOpen}
      onValueChange={(id) => {
        if (!blocked && people.some((p) => p.id === id && !(junior && p.onLeave))) onChoose(id);
      }}
    >
      <SelectTrigger aria-label={label} disabled={blocked} className="h-11 text-sm">
        <SelectValue placeholder="+ Assign" />
      </SelectTrigger>
      {open && !blocked && (
        <SelectContent>
          {!people.length && (
            <SelectItem value="no-eligible-doctor" disabled>
              {junior ? "No other confirmed doctor" : "No other eligible doctor"}
            </SelectItem>
          )}
          {people.map((person) => (
            <SelectItem key={person.id} value={person.id} disabled={junior && person.onLeave}>
              {person.full_name}
              {person.grade ? ` · ${person.grade}` : ""}
              {person.onLeave ? " · on leave" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      )}
    </Select>
  );
}

function DutiesPage() {
  const auth = useAuth();
  if (auth.loading) return <p role="status">Loading permissions…</p>;
  if (!auth.isCoordinatorOrAdmin()) return <p>Coordinator access required to edit duties.</p>;
  return <DutyEditor />;
}
function DutyEditor() {
  const qc = useQueryClient();
  const [anchor, setAnchor] = useState<Date>(() => startOfWeek(new Date()));

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(anchor, i)), [anchor]);
  const [focus, setFocus] = useState<number | null>(() => (new Date().getDay() + 6) % 7);
  const [filter, setFilter] = useState("all");
  const visibleDays = focus === null ? days : [days[focus]];
  const startIso = isoLocal(days[0]);
  const endIso = isoLocal(days[6]);

  const groups = useQuery({
    queryKey: ["rota-groups", startIso, endIso],
    queryFn: () =>
      drainPages(
        (from, to) =>
          supabase
            .from("rota_group_days")
            .select("staff_id,duty_date,duty_group")
            .gte("duty_date", startIso)
            .lte("duty_date", endIso)
            .order("duty_date")
            .order("staff_id")
            .range(from, to),
        { label: "Confirmed groups", maxRows: 50000 },
      ),
    retry: false,
  });
  const membership = useMemo(
    () => new Map(groups.data?.map((g) => [groupKey(g.staff_id, g.duty_date), g.duty_group])),
    [groups.data],
  );
  const staffQuery = useQuery({
    queryKey: ["duties-staff-active"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("profiles")
            .select("id,full_name,grade,start_date,rotation_end_date")
            .eq("active", true)
            .is("left_at", null)
            .order("full_name")
            .order("id")
            .range(from, to),
        { label: "rota.profiles", maxRows: 50000 },
      );
      return (data ?? []) as StaffRow[];
    },
  });
  const { data: staff } = staffQuery;

  const rowsQuery = useQuery({
    queryKey: ["duty-assignments", startIso, endIso],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("rota_assignments")
            .select("id,staff_id,session_date,session,duty_type,updated_at")
            .neq("duty_type", "theatre")
            .gte("session_date", startIso)
            .lte("session_date", endIso)
            .order("id")
            .range(from, to),
        { label: "rota.rota_assignments", maxRows: 50000 },
      );
      return (data ?? []) as DutyRow[];
    },
  });
  const { data: rows } = rowsQuery;

  const leaveQuery = useQuery({
    queryKey: ["duties-leave", startIso, endIso, "handover"],
    queryFn: async () => {
      const data = await drainPages(
        (from, to) =>
          supabase
            .from("leave_requests")
            .select("staff_id,start_date,end_date,status,half_day_start,half_day_end")
            .eq("status", "approved")
            .lte("start_date", isoLocal(addDays(days[6], 1)))
            .gte("end_date", startIso)
            .order("id")
            .range(from, to),
        { label: "rota.leave_requests", maxRows: 50000 },
      );
      return data ?? [];
    },
  });
  const { data: leave } = leaveQuery;

  const people = useMemo(
    () => [...(staff ?? [])].sort((a, b) => compareBySurname(a.full_name, b.full_name)),
    [staff],
  );
  const names = useMemo(() => new Map(people.map((s) => [s.id, s.full_name])), [people]);
  const staffName = (id: string) => names.get(id) ?? "Staff details unavailable";
  const byCell = useMemo(() => {
    const index = new Map<string, DutyRow[]>();
    for (const row of rows ?? []) {
      const key = [row.duty_type, row.session_date, row.session].join("|");
      const list = index.get(key) ?? [];
      list.push(row);
      index.set(key, list);
    }
    return index;
  }, [rows]);
  const isOnLeave = (staffId: string, dateIso: string, slot: Slot) =>
    (leave ?? []).some(
      (l) => l.staff_id === staffId && touchesLeave(l, { session_date: dateIso, session: slot }),
    );
  const groupUnavailable = !!groups.error || groups.isFetching || !groups.data;
  const eligibleStaff = (duty: DutyConfig, dateIso: string): StaffRow[] => {
    if (!staff) return [];
    return people.filter((s) => {
      if (s.start_date && s.start_date > dateIso) return false;
      // Trainees can't be allocated after their rotation end
      if (s.grade === "trainee" && s.rotation_end_date && s.rotation_end_date < dateIso)
        return false;
      // Grade gating
      switch (duty.type) {
        case "consultant_in_charge":
        case "icu_consultant_oncall":
        case "general_consultant_oncall":
          return s.grade === "consultant";
        case "obstetrics":
        case "obstetrics_2nd":
          return s.grade === "consultant" || s.grade === "sas" || s.grade === "trainee";
        case "icu_trainee":
          return s.grade === "trainee";
        case "icu_ct2_plus":
          return s.grade === "trainee" || s.grade === "sas";
        case "registrar_oncall":
        case "sho_oncall":
          return (
            !groupUnavailable &&
            membership.get(groupKey(s.id, dateIso)) === duty.type &&
            canConfirm(s, duty.type, dateIso)
          );
        default:
          return true;
      }
    });
  };

  const addMut = useMutation({
    mutationFn: async (args: {
      staff_id: string;
      session_date: string;
      session: Slot;
      duty_type: DutyType;
    }) => {
      const date = args.session_date;
      const config = DUTY_CONFIG.find((d) => d.type === args.duty_type);
      if (config?.readOnly) throw Error("This duty is read only.");
      if (!config || !eligibleStaff(config, date).some((p) => p.id === args.staff_id))
        throw Error("Recheck the rota group and eligibility for this doctor.");
      const leaveOverlap = isOnLeave(args.staff_id, date, args.session);
      if (leaveOverlap && onCallGroup(args.duty_type))
        throw Error("Approved leave overlaps this duty or handover.");
      if (
        leaveOverlap &&
        !window.confirm(
          "Approved leave overlaps this duty or handover. Review the shift times. Assign this duty?",
        )
      )
        return false;
      const { data: added, error } = await supabase
        .from("rota_assignments")
        .insert({
          staff_id: args.staff_id,
          session_date: args.session_date,
          session: args.session,
          duty_type: args.duty_type,
          role_on_list: "on_call",
        })
        .select("id")
        .single();
      if (error) throw error;
      if (!added) throw Error("Duty could not be confirmed.");
    },
    onSuccess: (saved) => {
      if (saved === false) return;
      for (const key of [
        "assignments",
        "staff-assigns",
        "duty-assignments",
        "leave-impact",
        "consultant-dashboard",
        "trainee-dashboard",
        "audit-dashboard",
      ])
        void qc.invalidateQueries({ queryKey: [key] });
      toast.success("Duty allocated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMut = useMutation({
    mutationFn: async (row: DutyRow) => {
      const { data, error } = await supabase
        .from("rota_assignments")
        .delete()
        .eq("id", row.id)
        .eq("updated_at", row.updated_at)
        .eq("staff_id", row.staff_id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data?.id) {
        void rowsQuery.refetch();
        throw Error("The duty was not removed. Review the refreshed rota before trying again.");
      }
    },
    onSuccess: () => {
      for (const key of [
        "assignments",
        "staff-assigns",
        "duty-assignments",
        "leave-impact",
        "consultant-dashboard",
        "trainee-dashboard",
        "audit-dashboard",
      ])
        void qc.invalidateQueries({ queryKey: [key] });
      toast.success("Duty cleared");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cellRows = (duty: DutyType, dateIso: string, slot: Slot) =>
    byCell.get([duty, dateIso, slot].join("|")) ?? [];
  const editingBlocked =
    !staff ||
    !rows ||
    !leave ||
    staffQuery.isFetching ||
    rowsQuery.isFetching ||
    leaveQuery.isFetching ||
    addMut.isPending ||
    removeMut.isPending;

  const problem = queryProblem([staffQuery, rowsQuery, leaveQuery], "staff, duties and leave");
  if (problem) return problem;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold">Duties &amp; on-call</h1>
            <CardDescription aria-live="polite">
              Week of {formatDateLongGB(startIso)}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              aria-label="Previous week"
              variant="outline"
              size="icon"
              onClick={() => setAnchor(addDays(anchor, -7))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAnchor(startOfWeek(new Date()));
                setFocus((new Date().getDay() + 6) % 7);
              }}
            >
              This week
            </Button>
            <Button
              aria-label="Next week"
              variant="outline"
              size="icon"
              onClick={() => setAnchor(addDays(anchor, 7))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3 px-4">
          <label className="min-w-0 flex-1 basis-48 text-sm">
            Date or week
            <select
              className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base md:text-sm"
              value={focus ?? "week"}
              onChange={(e) => setFocus(e.target.value === "week" ? null : Number(e.target.value))}
            >
              <option value="week">Full week</option>
              {days.map((d, i) => (
                <option key={i} value={i}>
                  {formatDateLongGB(isoLocal(d))}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 flex-1 basis-48 text-sm">
            Show
            <select
              className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base md:text-sm"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All duties</option>
              <option value="junior">SHO and registrar on call</option>
              {DUTY_CONFIG.map((d) => (
                <option key={d.type} value={d.type}>
                  {d.label}
                </option>
              ))}
              <option value="mri">MRI</option>
            </select>
          </label>
        </CardContent>
      </Card>
      {(filter === "all" || filter === "junior" || onCallGroup(filter)) &&
        (groups.error ? (
          <QueryErrorNotice
            what="confirmed on-call groups"
            error="Junior on-call editing is unavailable until the register loads."
            onRetry={() => void groups.refetch()}
          />
        ) : groups.data ? (
          <GroupEditor
            key={startIso}
            from={startIso}
            to={endIso}
            people={people}
            days={groups.data}
          />
        ) : (
          <p role="status">Checking groups…</p>
        ))}

      {(filter === "all" || filter === "mri") && (
        <LocationLineCard
          locationName="MRI"
          days={visibleDays}
          isoOf={isoLocal}
          staffName={staffName}
        />
      )}

      {DUTY_CONFIG.filter(
        (d) =>
          filter === "all" || d.type === filter || (filter === "junior" && onCallGroup(d.type)),
      ).map((duty) => (
        <Card key={duty.type}>
          <CardHeader>
            <CardTitle className="text-base">
              {duty.type === "spa" ? (
                <>
                  <GlossaryTerm>SPA</GlossaryTerm>{" "}
                  <span className="text-muted-foreground font-normal">
                    (Supporting Professional Activities)
                  </span>
                </>
              ) : (
                duty.label
              )}
            </CardTitle>
            {duty.readOnly && (
              <CardDescription>Read only. Check changes against CLWRota.</CardDescription>
            )}
            {onCallGroup(duty.type) && (
              <CardDescription>
                Imported positions follow CLWRota. “Check group” means the local editing group is
                unconfirmed or differs from the position.
              </CardDescription>
            )}
          </CardHeader>
          <CardContent
            className="overflow-x-auto px-3"
            role="region"
            tabIndex={focus === null ? 0 : undefined}
            aria-label={duty.label + " allocations"}
          >
            {onCallGroup(duty.type) && (
              <p className="mb-2 text-xs text-muted-foreground">
                Only confirmed group members can be added manually. Check blank slots against
                CLWRota.
              </p>
            )}
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-16 bg-card p-2 text-left font-medium text-muted-foreground">
                    Slot
                  </th>
                  {visibleDays.map((d, i) => (
                    <th key={i} className="border-l p-2 text-left font-medium">
                      {/* Weekday-only label ("Mon") — full date is rendered on the next line. */}
                      {/* eslint-disable-next-line no-restricted-syntax */}
                      <div>{d.toLocaleDateString("en-GB", { weekday: "short" })}</div>
                      <div className="text-muted-foreground">
                        {formatDateGB(isoLocal(d)).slice(0, 5)}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {duty.slots.map((slot) => (
                  <tr key={slot} className="border-t">
                    <td className="sticky left-0 z-10 bg-card p-2 align-top text-muted-foreground">
                      {SLOT_LABEL[slot]}
                    </td>
                    {visibleDays.map((d, i) => {
                      const dateIso = isoLocal(d);
                      const items = cellRows(duty.type, dateIso, slot);
                      return (
                        <td key={i} className="border-l p-1 align-top">
                          <div className="space-y-1">
                            {items.map((r) => (
                              <div
                                key={r.id}
                                className="flex items-center justify-between gap-1 rounded bg-muted px-2 py-1"
                              >
                                <span className="min-w-0 break-words">
                                  {staffName(r.staff_id)}
                                  {onCallGroup(duty.type) &&
                                    membership.get(groupKey(r.staff_id, dateIso)) !== duty.type && (
                                      <Badge variant="outline">Check group</Badge>
                                    )}
                                  {isOnLeave(r.staff_id, dateIso, slot) && (
                                    <Badge variant="destructive" className="ml-1 text-[10px]">
                                      leave
                                    </Badge>
                                  )}
                                </span>
                                {!duty.readOnly && (
                                  <button
                                    className="flex size-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                                    disabled={editingBlocked}
                                    onClick={() => {
                                      if (
                                        window.confirm(
                                          "Remove this " +
                                            duty.label +
                                            " duty for " +
                                            staffName(r.staff_id) +
                                            " on " +
                                            formatDateGB(dateIso) +
                                            " (" +
                                            SLOT_LABEL[slot] +
                                            ")?",
                                        )
                                      )
                                        removeMut.mutate(r);
                                    }}
                                    aria-label={
                                      "Remove " +
                                      duty.label +
                                      " for " +
                                      staffName(r.staff_id) +
                                      " on " +
                                      formatDateGB(dateIso) +
                                      " " +
                                      SLOT_LABEL[slot]
                                    }
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                            {!duty.readOnly && (
                              <AssignDoctor
                                key={dateIso}
                                label={`Assign ${duty.label} on ${formatDateGB(dateIso)} ${SLOT_LABEL[slot]}`}
                                blocked={
                                  editingBlocked || (onCallGroup(duty.type) && groupUnavailable)
                                }
                                junior={onCallGroup(duty.type)}
                                candidates={() =>
                                  eligibleStaff(duty, dateIso)
                                    .filter((s) => !items.some((it) => it.staff_id === s.id))
                                    .map((s) => ({ ...s, onLeave: isOnLeave(s.id, dateIso, slot) }))
                                }
                                onChoose={(staff_id) =>
                                  addMut.mutate({
                                    staff_id,
                                    session_date: dateIso,
                                    session: slot,
                                    duty_type: duty.type,
                                  })
                                }
                              />
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
