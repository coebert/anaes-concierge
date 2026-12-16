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
import { formatDateGB, formatShortDayMonthGB, cn } from "@/lib/utils";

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
  limit = Infinity,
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
  for (let d = new Date(start); d <= end && rows.length < limit; d.setUTCDate(d.getUTCDate() + 1)) {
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
  // Follow the start date until a separate end date is explicitly chosen.
  const [customEnd, setCustomEnd] = useState<string | null>(null);
  const endDate = customEnd ?? startDate;
  const singleDay = !!startDate && startDate === endDate;
  const [halfDayStart, setHalfDayStart] = useState<"none" | "am" | "pm">("none");
  const [halfDayEnd, setHalfDayEnd] = useState<"none" | "am" | "pm">("none");
  const [reason, setReason] = useState("");
  const [conflicts, setConflicts] = useState<LeaveConflict[] | null>(null);
  const version = useRef(0);
  const submitting = useRef(false);
  const [previewLimit, setPreviewLimit] = useState(14);
  const feedback = useRef<HTMLDivElement>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checkedFor, setCheckedFor] = useState<string>();
  const checked = !!user && checkedFor === user.id && conflicts !== null;
  const review = !!user && checkedFor === user.id && failed;
  const [checking, setChecking] = useState(false);
  const invalidateCheck = () => {
    version.current++;
    setCheckedFor(undefined);
    setPreviewLimit(14);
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
      setCustomEnd(null);
      setUnconfirmed(false);
      setHalfDayStart("none");
      setHalfDayEnd("none");
      setType("annual");
    }
  }, [open]);

  useEffect(() => {
    if ((checked || review || unconfirmed) && !checking) {
      feedback.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [checked, review, checking, unconfirmed]);

  const range = {
    start_date: startDate,
    end_date: endDate,
    half_day_start: halfDayStart === "none" ? null : halfDayStart,
    half_day_end: halfDayEnd === "none" ? null : halfDayEnd,
  };
  const validation = validateHalfDayRange(range);
  const singleChoice =
    halfDayStart === "pm" && halfDayEnd === "am"
      ? null
      : halfDayStart === "pm"
        ? "pm"
        : halfDayEnd === "am"
          ? "am"
          : "full";
  function pickSingle(choice: "full" | "am" | "pm") {
    setHalfDayStart(choice === "pm" ? "pm" : "none");
    setHalfDayEnd(choice === "am" ? "am" : "none");
    invalidateCheck();
  }

  const checkConflicts = async () => {
    if (!user || !startDate || !endDate) return;
    if (!validation.ok || checking || submitting.current || unconfirmed) return;
    const attempt = ++version.current;
    setCheckedFor(user.id);
    setChecking(true);
    setFailed(false);
    setConflicts(null);
    try {
      const c = await computeLeaveConflicts(
        user.id,
        startDate,
        endDate,
        range.half_day_start,
        range.half_day_end,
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
    if (!validation.ok || checking || submitting.current || unconfirmed || (!checked && !review))
      return;
    submitting.current = true;
    setSaving(true);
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
          ...range,
          reason: reason || null,
          conflict_notes: conflictNotes,
        })
        .select("id")
        .maybeSingle();
      if (error) {
        toast.error("Could not submit the request. Please check the dates and try again.");
        return;
      }
      if (!inserted?.id) {
        setUnconfirmed(true);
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
      setUnconfirmed(true);
      onSubmitted?.();
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const workingDays = validation.ok
    ? countWorkingDays(startDate, endDate, range.half_day_start, range.half_day_end)
    : 0;

  const ownConflicts = (conflicts ?? []).filter((c) => c.type === "rota_assignment");
  const otherConflicts = (conflicts ?? []).filter((c) => c.type === "other_leave");

  const impactRows = buildImpactPreview(
    startDate,
    endDate,
    range.half_day_start,
    range.half_day_end,
    ownConflicts,
    checked,
    previewLimit,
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

        <div inert={saving} className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-1">
          <div className="grid grid-cols-2 gap-x-2 gap-y-3 [&>div]:min-w-0 [&_input[type=date]]:min-w-0 [&_input[type=date]]:w-full [&_input[type=date]]:px-1.5 [&_input[type=date]]:h-11 [&_button]:h-11">
            <div className="col-span-2">
              <Label htmlFor="leave-type">Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
                <SelectTrigger id="leave-type" className="w-full capitalize">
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
                min={startDate || undefined}
                type="date"
                value={endDate}
                onChange={(e) => {
                  setCustomEnd(e.target.value);
                  invalidateCheck();
                }}
              />
            </div>
            {singleDay ? (
              <fieldset className="col-span-2 min-w-0">
                <legend className="mb-1 text-sm font-medium">Time off</legend>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                  {(["full", "am", "pm"] as const).map((choice) => (
                    <label
                      key={choice}
                      className={cn(
                        "flex min-h-10 cursor-pointer items-center justify-center rounded-md px-1 text-center text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        singleChoice === choice
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground",
                      )}
                    >
                      <input
                        type="radio"
                        className="sr-only"
                        name="leave-period"
                        value={choice}
                        checked={singleChoice === choice}
                        onChange={() => pickSingle(choice)}
                      />
                      {choice === "full" ? "Full day" : choice === "am" ? "AM only" : "PM only"}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : startDate && endDate ? (
              <>
                <div>
                  <Label htmlFor="leave-start-half">Start day</Label>
                  <Select
                    value={halfDayStart}
                    onValueChange={(v) => {
                      setHalfDayStart(v as typeof halfDayStart);
                      invalidateCheck();
                    }}
                  >
                    <SelectTrigger id="leave-start-half" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Full day</SelectItem>
                      <SelectItem value="pm">PM start</SelectItem>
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
                    <SelectTrigger id="leave-end-half" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Full day</SelectItem>
                      <SelectItem value="am">AM finish</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : null}
          </div>

          {startDate && endDate && !validation.ok && (
            <p role="alert" className="text-sm text-destructive">
              {singleDay ? "Choose full day, AM only or PM only." : validation.errors[0].message}
            </p>
          )}
          {validation.ok && (
            <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm" role="status">
              <p className="font-medium">
                {formatShortDayMonthGB(startDate)}
                {singleDay ? (
                  singleChoice === "am" ? (
                    " · AM only"
                  ) : singleChoice === "pm" ? (
                    " · PM only"
                  ) : (
                    " · Full day"
                  )
                ) : (
                  <>
                    {halfDayStart === "pm" ? " PM" : ""} – {formatShortDayMonthGB(endDate)}
                    {halfDayEnd === "am" ? " AM" : ""}
                  </>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                Estimated {workingDays} working {workingDays === 1 ? "day" : "days"} (Mon–Fri).
              </p>
              {workingDays === 0 && (
                <p className="mt-1 text-xs">
                  Check weekend and overnight duties before submitting.
                </p>
              )}
            </div>
          )}

          <div>
            <Label htmlFor="leave-reason">Reason (optional)</Label>
            <Textarea
              id="leave-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
            />
          </div>

          <div ref={feedback} aria-live="polite" className="space-y-2">
            {unconfirmed ? (
              <p role="alert" className="text-sm text-destructive">
                Submission could not be confirmed. Check My leave before trying again.
              </p>
            ) : review ? (
              <div
                role="alert"
                className="rounded-md border border-warning/50 bg-warning-muted/40 p-3 text-sm"
              >
                <p>
                  The rota check failed. You can retry or send this request to the coordinator with
                  the check marked incomplete.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-2 h-10"
                  onClick={checkConflicts}
                  disabled={saving}
                >
                  Retry check
                </Button>
              </div>
            ) : checked && conflicts.length === 0 ? (
              <p className="text-sm text-success">
                No overlap found in recorded duties or approved leave.
              </p>
            ) : checked ? (
              <p className="text-sm font-medium">Review the overlaps below before submitting.</p>
            ) : null}
          </div>
          {checked && ownConflicts.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>
                {ownConflicts.length} affected {ownConflicts.length === 1 ? "duty" : "duties"} to
                review
              </AlertTitle>
              <AlertDescription>
                <ul className="mt-1 list-disc pl-5 text-xs">
                  {ownConflicts.map((c, i) => (
                    <li key={i}>{describeConflict(c)}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {checked && otherConflicts.length > 0 && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Colleagues already on approved leave</AlertTitle>
              <AlertDescription>
                <ul className="mt-1 list-disc pl-5 text-xs">
                  {[
                    ...new Set(
                      otherConflicts.map(
                        (c) =>
                          `${formatDateGB(c.date)} · ${c.session === "all_day" ? "Full day" : c.session.toUpperCase()} · ${c.staffName}`,
                      ),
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
              <div className="border-b px-3 py-2 text-sm font-medium">If approved</div>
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
              {impactRows.at(-1)?.date !== endDate && (
                <Button
                  variant="link"
                  className="h-11 w-full"
                  onClick={() => setPreviewLimit((count) => count + 14)}
                >
                  Show more dates
                </Button>
              )}
              <div className="border-t px-3 py-1.5 text-xs text-muted-foreground">
                A dash means no daytime change is shown. Check night handovers and weekend duties
                separately.
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-col gap-2 border-t pt-3 sm:flex-col">
          {checked && !unconfirmed && (
            <div className="text-xs text-muted-foreground">
              {ownConflicts.length > 0 ? (
                <strong className="text-destructive">
                  {ownConflicts.length} affected {ownConflicts.length === 1 ? "duty" : "duties"}{" "}
                  ·{" "}
                </strong>
              ) : null}
              {otherConflicts.length > 0 ? "Colleague leave overlaps · " : null}
              The coordinator confirms cover.
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 [&_button]:min-h-11">
            <Button disabled={saving} variant="ghost" onClick={() => onOpenChange(false)}>
              {unconfirmed ? "Close" : "Cancel"}
            </Button>
            {!unconfirmed && (
              <Button
                onClick={checked || review ? submit : checkConflicts}
                disabled={!user || saving || checking || !validation.ok}
              >
                {saving
                  ? "Submitting…"
                  : checking
                    ? "Checking…"
                    : checked
                      ? "Submit request"
                      : review
                        ? "Send for review"
                        : "Check dates"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
