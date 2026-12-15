import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { toast } from "sonner";
import {
  computeLeaveConflicts,
  describeConflict,
  countWorkingDays,
  type LeaveConflict,
} from "@/features/leave/leave-utils";
import { validateHalfDayRange } from "@/features/leave/half-day-validation";
import { useServerFn } from "@tanstack/react-start";
import { notifyLeaveSubmitted } from "@/features/leave/leave-notifications.functions";
import { addDaysIso } from "@/features/leave/leave-count";
import { formatDateGB } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted?: () => void;
}

const TYPES = [
  "annual",
  "study",
  "professional",
  "compassionate",
  "sick",
  "parental",
  "other",
] as const;

export interface ImpactCell {
  before: string;
  after: string;
  changed: boolean;
}
export interface ImpactRow {
  date: string;
  weekend: boolean;
  outOfHours: string[];
  am: ImpactCell;
  pm: ImpactCell;
}

export function buildImpactPreview(
  startDate: string,
  endDate: string,
  halfDayStart: "am" | "pm" | null,
  halfDayEnd: "am" | "pm" | null,
  ownConflicts: LeaveConflict[],
  ready: boolean,
): ImpactRow[] {
  if (!ready || !startDate || !endDate || endDate < startDate) return [];

  const byKey = new Map<string, string[]>();
  for (const c of ownConflicts) {
    const key =
      (c.carryIn ? addDaysIso(c.date, 1) : c.date) +
      "|" +
      (c.session === "am" || c.session === "pm" ? c.session : "other");
    const items = byKey.get(key) ?? [];
    items.push(
      c.session === "am" || c.session === "pm"
        ? c.theatre || c.duty || "Rota session"
        : describeConflict(c),
    );
    byKey.set(key, items);
  }
  const rows: ImpactRow[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay(); // 0 Sun, 6 Sat
    const weekend = dow === 0 || dow === 6;

    // Honour half-day markers: skip halves not covered by the leave.
    const skipAm = iso === startDate && halfDayStart === "pm";
    const skipPm = iso === endDate && halfDayEnd === "am";

    const build = (half: "am" | "pm", skipped: boolean): ImpactCell => {
      const listed = byKey.get(iso + "|" + half);
      if (skipped || (weekend && !listed)) {
        return { before: "—", after: "—", changed: false };
      }
      const before = listed?.join(", ") ?? "No duty recorded";
      return { before, after: "On leave", changed: true };
    };

    rows.push({
      date: iso,
      weekend,
      outOfHours: byKey.get(iso + "|other") ?? [],
      am: build("am", skipAm),
      pm: build("pm", skipPm),
    });
  }
  return rows;
}

function ImpactCellView({ cell }: { cell: ImpactCell }) {
  if (!cell.changed) return <span className="text-muted-foreground">—</span>;
  return (
    <span>
      <span className="text-muted-foreground">{cell.before}</span>
      <span className="mx-1 text-muted-foreground">→</span>
      <span className="font-medium text-destructive">{cell.after}</span>
    </span>
  );
}

export function LeaveRequestDialog({ open, onOpenChange, onSubmitted }: Props) {
  const notify = useServerFn(notifyLeaveSubmitted);
  const { user } = useAuth();
  const [type, setType] = useState<(typeof TYPES)[number]>("annual");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [halfDayStart, setHalfDayStart] = useState<"none" | "am" | "pm">("none");
  const [halfDayEnd, setHalfDayEnd] = useState<"none" | "am" | "pm">("none");
  const [reason, setReason] = useState("");
  const [conflicts, setConflicts] = useState<LeaveConflict[] | null>(null);
  const version = useRef(0);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const invalidateCheck = () => {
    version.current++;
    setConflicts(null);
    setChecking(false);
    setFailed(false);
  };
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      invalidateCheck();
      setReason("");
      setStartDate("");
      setEndDate("");
      setHalfDayStart("none");
      setHalfDayEnd("none");
      setType("annual");
    }
  }, [open]);

  const validate = () => {
    const r = validateHalfDayRange({
      start_date: startDate,
      end_date: endDate,
      half_day_start: halfDayStart === "none" ? null : halfDayStart,
      half_day_end: halfDayEnd === "none" ? null : halfDayEnd,
    });
    if (!r.ok) {
      toast.error(r.errors[0].message);
      return null;
    }
    return r;
  };

  const checkConflicts = async () => {
    if (!user || !startDate || !endDate) return;
    if (!validate()) return;
    const attempt = ++version.current;
    setChecking(true);
    setFailed(false);
    setConflicts(null);
    try {
      const c = await computeLeaveConflicts(
        user.id,
        startDate,
        endDate,
        halfDayStart === "none" ? null : halfDayStart,
        halfDayEnd === "none" ? null : halfDayEnd,
      );
      if (attempt === version.current) setConflicts(c);
    } catch {
      if (attempt === version.current) setFailed(true);
    } finally {
      if (attempt === version.current) setChecking(false);
    }
  };

  const submit = async () => {
    if (!user || !startDate || !endDate) return;
    if (!validate()) return;
    if (saving || checking) return;
    setSaving(true);
    const ownConflicts = (conflicts ?? []).filter((c) => c.type === "rota_assignment");
    const conflictNotes =
      ownConflicts.length > 0
        ? ownConflicts.map(describeConflict).join(" / ")
        : conflicts === null
          ? "Cover not verified. Check before deciding."
          : null;
    try {
      const { data: inserted, error } = await supabase
        .from("leave_requests")
        .insert({
          staff_id: user.id,
          type,
          start_date: startDate,
          end_date: endDate,
          half_day_start: halfDayStart === "none" ? null : halfDayStart,
          half_day_end: halfDayEnd === "none" ? null : halfDayEnd,
          reason: reason || null,
          conflict_notes: conflictNotes,
        })
        .select("id")
        .maybeSingle();
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!inserted?.id) {
        toast.error("Could not confirm submission. Check My leave before retrying.");
        onSubmitted?.();
        return;
      }
      toast.success("Leave request submitted");
      void notify({ data: { leaveId: inserted.id } }).catch((e) =>
        console.error("notify failed", e),
      );
      onOpenChange(false);
      onSubmitted?.();
    } catch {
      toast.error("Could not confirm submission. Check My leave before retrying.");
    } finally {
      setSaving(false);
    }
  };

  const workingDays =
    startDate && endDate && endDate >= startDate
      ? countWorkingDays(
          startDate,
          endDate,
          halfDayStart === "none" ? null : halfDayStart,
          halfDayEnd === "none" ? null : halfDayEnd,
        )
      : 0;

  const ownConflicts = (conflicts ?? []).filter((c) => c.type === "rota_assignment");
  const otherConflicts = (conflicts ?? []).filter((c) => c.type === "other_leave");

  const impactRows = buildImpactPreview(
    startDate,
    endDate,
    halfDayStart === "none" ? null : halfDayStart,
    halfDayEnd === "none" ? null : halfDayEnd,
    ownConflicts,
    conflicts !== null,
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[calc(100dvh-1rem)] max-w-lg flex-col overflow-hidden p-4"
      >
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>Request leave</DialogTitle>
        </DialogHeader>

        <div inert={saving} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label htmlFor="leave-type">Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
                <SelectTrigger id="leave-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((t) => (
                    <SelectItem key={t} value={t} className="capitalize">
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="leave-start">Start date</Label>
              <Input
                id="leave-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  invalidateCheck();
                }}
              />
            </div>
            <div>
              <Label htmlFor="leave-end">End date</Label>
              <Input
                id="leave-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  invalidateCheck();
                }}
              />
            </div>
            <div>
              <Label htmlFor="leave-start-half">Start day</Label>
              <Select
                value={halfDayStart}
                onValueChange={(v) => {
                  setHalfDayStart(v as typeof halfDayStart);
                  invalidateCheck();
                }}
              >
                <SelectTrigger id="leave-start-half">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Full day</SelectItem>
                  <SelectItem value="pm">Afternoon only (skip AM)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="leave-end-half">End day</Label>
              <Select
                value={halfDayEnd}
                onValueChange={(v) => {
                  setHalfDayEnd(v as typeof halfDayEnd);
                  invalidateCheck();
                }}
              >
                <SelectTrigger id="leave-end-half">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Full day</SelectItem>
                  <SelectItem value="am">Morning only (skip PM)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="leave-reason">Reason (optional)</Label>
            <Textarea
              id="leave-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
            />
          </div>

          {workingDays > 0 && (
            <div className="text-sm text-muted-foreground">
              Approx. <strong>{workingDays}</strong> working day(s) (Mon–Fri).
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={checkConflicts}
              disabled={!startDate || !endDate || checking || saving}
            >
              {checking ? "Checking…" : failed ? "Retry check" : "Check conflicts"}
            </Button>
            {conflicts && conflicts.length === 0 && (
              <span className="text-sm text-success">
                No overlap found in recorded duties or approved leave
              </span>
            )}
          </div>

          {failed && (
            <p role="alert" className="text-sm text-destructive">
              Cover could not be checked. Retry or send the request for coordinator review.
            </p>
          )}
          {ownConflicts.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>{ownConflicts.length} affected duties to review</AlertTitle>
              <AlertDescription>
                <ul className="mt-1 list-disc pl-5 text-xs">
                  {ownConflicts.map((c, i) => (
                    <li key={i}>{describeConflict(c)}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {otherConflicts.length > 0 && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Colleagues already on approved leave</AlertTitle>
              <AlertDescription>
                <ul className="mt-1 list-disc pl-5 text-xs">
                  {[
                    ...new Set(
                      otherConflicts.map((c) => `${formatDateGB(c.date)} · ${c.staffName}`),
                    ),
                  ].map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {impactRows.length > 0 && (
            <div className="rounded-md border">
              <div className="border-b px-3 py-2 text-sm font-medium">
                Requested leave and affected duties
              </div>
              <div>
                <table
                  className="w-full table-fixed break-words text-xs"
                  aria-label="Leave impact preview"
                >
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium">Date</th>
                      <th className="px-3 py-1.5 text-left font-medium">AM</th>
                      <th className="px-3 py-1.5 text-left font-medium">PM</th>
                    </tr>
                  </thead>

                  {impactRows.map((row) => (
                    <tbody key={row.date}>
                      <tr className="border-t">
                        <td className="px-1 py-1.5">
                          {formatDateGB(row.date)}
                          {row.weekend && (
                            <span className="block text-muted-foreground">Weekend</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          <ImpactCellView cell={row.am} />
                        </td>
                        <td className="px-3 py-1.5">
                          <ImpactCellView cell={row.pm} />
                        </td>
                      </tr>
                      {row.outOfHours.map((text, i) => (
                        <tr key={i}>
                          <td colSpan={3} className="px-2 py-2 font-medium">
                            {text}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
              <div className="border-t px-3 py-1.5 text-xs text-muted-foreground">
                A dash means no daytime change is shown. Check night handovers and weekend duties
                separately.
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 [&_button]:min-h-11">
          <Button disabled={saving} variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || checking || !startDate || !endDate}>
            {saving ? "Submitting…" : "Submit request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
