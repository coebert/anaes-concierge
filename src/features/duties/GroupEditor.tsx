import { useState } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatDateGB } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmableDays, onCallGroup, type GroupMember, type GroupDay } from "./on-call";
import { dutyName } from "./display";

export function GroupEditor({
  people,
  days,
  from,
  to,
}: {
  people: GroupMember[];
  days: GroupDay[];
  from: string;
  to: string;
}) {
  const [person, setPerson] = useState("");
  const [group, setGroup] = useState("");
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [issue, setIssue] = useState("");
  const qc = useQueryClient();
  const chosen = people.find((p) => p.id === person);
  const selected = days.filter((d) => d.staff_id === person);
  const change = useMutation({
    mutationFn: async (
      args: { kind: "assign"; rows: GroupDay[] } | { kind: "clear"; row: GroupDay },
    ) => {
      const table = supabase.from("rota_group_days");
      const res =
        args.kind === "assign"
          ? await table.insert(args.rows).select("duty_date")
          : await table
              .delete()
              .eq("staff_id", args.row.staff_id)
              .eq("duty_date", args.row.duty_date)
              .eq("duty_group", args.row.duty_group)
              .select("duty_date");
      if (res.error)
        throw Error(
          res.error.code === "23505"
            ? "Some dates are already confirmed. Check them and select only the missing dates."
            : res.error.message,
        );
      if (res.data?.length !== (args.kind === "assign" ? args.rows.length : 1))
        throw Error("Group change unconfirmed. Refresh and check the dates.");
    },
    onSuccess: async () => {
      setIssue("");
      setGroup("");
      await qc.invalidateQueries({ queryKey: ["rota-groups"] });
      toast.success("Rota groups updated");
    },
    onError: (e: Error) => setIssue(e.message),
  });
  const select = "block w-full min-w-0 rounded-md border bg-background px-2 min-h-11";
  return (
    <details className="min-w-0 rounded-lg border bg-card p-3 text-sm">
      <summary className="cursor-pointer py-2 font-semibold">
        Confirm SHO and registrar groups
      </summary>
      <p className="mb-3 text-muted-foreground">
        Only doctors with a confirmed group for the duty date are offered. Check the department rota
        before confirming. This does not assign any shifts.
      </p>
      <fieldset disabled={change.isPending} className="grid min-w-0 gap-3 md:grid-cols-2">
        <label className="min-w-0">
          Doctor
          <select
            className={select}
            value={person}
            onChange={(e) => {
              setPerson(e.target.value);
              setGroup("");
              setStart(from);
              setEnd(to);
              setIssue("");
            }}
          >
            <option value="">Choose doctor</option>
            {people
              .filter((p) => p.grade === "trainee" || p.grade === "sas")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} · {p.grade}
                </option>
              ))}
          </select>
        </label>
        <label>
          Confirmed group
          <select className={select} value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Choose group</option>
            {chosen?.grade === "trainee" && <option value="sho_oncall">SHO</option>}
            <option value="registrar_oncall">Registrar</option>
          </select>
        </label>
        <label>
          From
          <Input
            type="date"
            className="h-11"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Through
          <Input
            type="date"
            className="h-11"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <Button
          className="min-h-11"
          disabled={!chosen || !onCallGroup(group)}
          onClick={() => {
            if (!chosen || !onCallGroup(group)) return;
            try {
              const rows = confirmableDays(chosen, group, start, end);
              if (
                window.confirm(
                  "Confirm " +
                    chosen.full_name +
                    " for " +
                    dutyName(group) +
                    " from " +
                    formatDateGB(start) +
                    " through " +
                    formatDateGB(end) +
                    "?",
                )
              )
                change.mutate({ kind: "assign", rows });
            } catch (e) {
              setIssue(e instanceof Error ? e.message : "Check the dates.");
            }
          }}
        >
          Confirm dates
        </Button>
      </fieldset>
      {issue && (
        <p role="alert" className="mt-2 text-destructive">
          {issue}
        </p>
      )}
      {chosen && (
        <div className="mt-3">
          <strong>Confirmed this week · {chosen.full_name}</strong>
          {!selected.length && <p>No group confirmed this week.</p>}
          {selected.map((d) => (
            <div
              key={d.duty_date}
              className="flex flex-wrap items-center justify-between border-t py-1"
            >
              <span>
                {formatDateGB(d.duty_date)} · {dutyName(d.duty_group)}
              </span>
              <Button
                variant="outline"
                disabled={change.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "Clear the group for " +
                        chosen.full_name +
                        " on " +
                        formatDateGB(d.duty_date) +
                        "?",
                    )
                  )
                    change.mutate({ kind: "clear", row: d });
                }}
              >
                Clear date
              </Button>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}
