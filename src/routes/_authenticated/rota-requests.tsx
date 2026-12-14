import { formatDateGB as uk } from "@/lib/utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { QueryErrorNotice } from "@/components/query-state-notice";
import {
  getPlanningRequests,
  sendPlanningRequests,
  withdrawPlanningRequest,
} from "@/features/rota-requests/functions";
import {
  types,
  emptyEntry,
  londonToday,
  parseList,
  problem,
  type Entry,
  type Kind,
} from "@/features/rota-requests/model";

export const Route = createFileRoute("/_authenticated/rota-requests")({
  head: () => ({ meta: [{ title: "Trainee rota requests · Anaesthesia Rota Ally" }] }),
  ssr: false,
  component: Requests,
});
const field =
  "block min-h-11 mt-1 w-full min-w-0 rounded-md border bg-background px-3 py-2 text-base text-foreground sm:text-sm";
function Requests() {
  const auth = useAuth(),
    enabled = auth.isTrainee() || auth.isCoordinatorOrAdmin();
  const load = useServerFn(getPlanningRequests),
    send = useServerFn(sendPlanningRequests),
    remove = useServerFn(withdrawPlanningRequest);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["rota-requests", auth.user?.id, auth.grade, auth.isCoordinatorOrAdmin()],
    queryFn: () => load(),
    enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const [who, choose] = useState(""),
    [entries, setEntries] = useState<Entry[]>([emptyEntry()]),
    [paste, setPaste] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [issue, setIssue] = useState(""),
    [filter, setFilter] = useState(""),
    [confirm, setConfirm] = useState("");
  if (!enabled) return <p>Only trainees and rota coordinators can use this page.</p>;
  const disabled = busy || isFetching || !!error,
    today = londonToday();
  const staffId = data?.writer ? who : (data?.people[0]?.id ?? "");
  const own = data?.rows.filter((r) => r.staff_id === staffId) ?? [];
  const name = (id: string) =>
    data?.people.find((p) => p.id === id)?.full_name ?? "Unknown trainee";
  const rows = data?.rows.filter((r) => !filter || r.staff_id === filter) ?? [];
  function update(next: Entry[]) {
    setIssue("");
    setNotice("");
    setEntries(next);
  }
  function edit(i: number, changes: Partial<Entry>) {
    update(entries.map((r, j) => (j === i ? { ...r, ...changes } : r)));
  }
  async function action(task: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    setIssue("");
    try {
      await task();
    } catch {
      setIssue(
        "Could not confirm the change. Refresh the submitted list and check it before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title="Trainee rota requests"
        description="Send a list of dates to the rota writer. Requests protect dates for planning. They do not approve leave or change your allowance."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/leave">Formal leave</Link>
            </Button>
            {data?.writer && (
              <Button asChild>
                <Link to="/rota-generator">Open generator</Link>
              </Button>
            )}
          </div>
        }
      />
      {error && (
        <QueryErrorNotice
          what="rota requests"
          error="Please try again."
          onRetry={() => void refetch()}
        />
      )}
      {isFetching && <p role="status">Refreshing requests…</p>}
      {data && !error && (
        <>
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <h2 className="text-lg font-semibold">
              {data.writer ? "Submit on behalf of a trainee" : "Send your dates"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              These are planning requests. Submit formal leave separately. Include both the first
              and last day. Leave protects the whole date, including overnight work. Not on call
              still allows ordinary daytime work. For study leave, include attendance times if
              known.
            </p>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (disabled) return;
                if (!staffId || !data.people.some((p) => p.id === staffId)) {
                  setIssue("Choose an active trainee.");
                  return;
                }
                if (paste.trim()) {
                  setIssue("Review the pasted rows or clear the paste box before sending.");
                  return;
                }
                const items = entries.map((r) => ({ ...r, end_date: r.end_date || r.start_date }));
                const err = problem(items, today, own);
                if (err) {
                  setIssue(err);
                  return;
                }
                void action(async () => {
                  const reply = await send({ data: { staffId, entries: items } });
                  if (reply.problem) {
                    setIssue(reply.problem);
                    await refetch();
                    return;
                  }
                  setEntries([emptyEntry()]);
                  setNotice(
                    items.length +
                      " submitted for " +
                      name(staffId) +
                      ". The rota writer can now see these dates.",
                  );
                  setFilter(staffId);
                  await refetch();
                });
              }}
            >
              <fieldset disabled={disabled} className="min-w-0 space-y-4">
                {data.writer && (
                  <label className="block max-w-sm text-sm font-medium">
                    Trainee
                    <select
                      required
                      className={field}
                      value={who}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next === who) return;
                        if (
                          (paste.trim() ||
                            JSON.stringify(entries) !== JSON.stringify([emptyEntry()])) &&
                          !window.confirm(
                            "Discard the unsent dates and pasted text for " +
                              (who ? name(who) : "this draft") +
                              " before switching trainee?",
                          )
                        )
                          return;
                        setEntries([emptyEntry()]);
                        setPaste("");
                        setConfirm("");
                        choose(next);
                        setIssue("");
                        setNotice("");
                      }}
                    >
                      <option value="">Choose a trainee</option>
                      {data.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <details className="rounded-lg border p-3 text-sm">
                  <summary className="cursor-pointer font-medium">Paste a list from Excel</summary>
                  <p className="mt-3">
                    Copy columns in this order — type, start date, end date, study start, study
                    finish. Use one row per request and four-digit years. Leave out names and
                    reasons.
                  </p>
                  <textarea
                    className={field}
                    rows={4}
                    aria-label="Paste request rows"
                    maxLength={12000}
                    value={paste}
                    onChange={(e) => setPaste(e.target.value)}
                    placeholder={
                      "AL, 15/02/2027, 19/02/2027\nSL, 22/02/2027, 22/02/2027, 09:00, 16:30\nNOC, 26/02/2027"
                    }
                  />
                  <Button
                    type="button"
                    className="mt-2"
                    variant="secondary"
                    disabled={!paste.trim()}
                    onClick={() => {
                      try {
                        const next = [
                          ...entries.filter(
                            (r) => r.start_date || r.end_date || r.study_start || r.study_end,
                          ),
                          ...parseList(paste),
                        ];
                        if (next.length > 50) throw Error("Use up to 50 rows at a time.");
                        update(next);
                        setPaste("");
                      } catch (e) {
                        setIssue((e as Error).message);
                      }
                    }}
                  >
                    Review pasted rows
                  </Button>
                </details>
                {entries.map((r, i) => (
                  <fieldset
                    className="grid min-w-0 grid-cols-1 items-end gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-2 xl:grid-cols-6"
                    key={i}
                  >
                    <legend className="px-1 text-sm font-semibold">Request {i + 1}</legend>
                    <label className="min-w-0 text-sm">
                      Type
                      <select
                        value={r.kind}
                        onChange={(e) =>
                          edit(i, {
                            kind: e.target.value as Kind,
                            study_start: null,
                            study_end: null,
                          })
                        }
                        className={field}
                      >
                        {(Object.keys(types) as Kind[]).map((k) => (
                          <option key={k} value={k}>
                            {types[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="min-w-0 text-sm">
                      First day
                      <input
                        type="date"
                        required
                        min={today}
                        className={field}
                        value={r.start_date}
                        onChange={(e) => edit(i, { start_date: e.target.value })}
                      />
                    </label>
                    <label className="min-w-0 text-sm">
                      Last day or leave blank
                      <input
                        type="date"
                        className={field}
                        min={r.start_date || today}
                        value={r.end_date}
                        onChange={(e) => edit(i, { end_date: e.target.value })}
                      />
                    </label>
                    {r.kind === "study_leave" && (
                      <>
                        {(["study_start", "study_end"] as const).map((k) => (
                          <label className="min-w-0 text-sm" key={k}>
                            {k === "study_start" ? "Study start" : "Study finish"}
                            <input
                              type="time"
                              className={field}
                              value={r[k] ?? ""}
                              onChange={(e) => edit(i, { [k]: e.target.value || null })}
                            />
                          </label>
                        ))}
                      </>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      aria-label={"Remove request " + (i + 1)}
                      onClick={() =>
                        update(
                          entries.length === 1 ? [emptyEntry()] : entries.filter((_, j) => i !== j),
                        )
                      }
                    >
                      {entries.length === 1 ? "Clear row" : "Remove"}
                    </Button>
                  </fieldset>
                ))}
                <div className="flex flex-wrap justify-between gap-3">
                  <Button
                    className="min-h-11"
                    type="button"
                    variant="outline"
                    disabled={entries.length >= 50}
                    onClick={() => update([...entries, emptyEntry()])}
                  >
                    Add another date range
                  </Button>
                  {staffId && (
                    <p role="status" className="self-center text-sm">
                      For <strong>{name(staffId)}</strong> · {entries.length}{" "}
                      {entries.length === 1 ? "request" : "requests"}
                    </p>
                  )}
                  <Button
                    type="submit"
                    className="min-h-11"
                    disabled={!staffId || !!paste.trim() || entries.some((e) => !e.start_date)}
                  >
                    Submit list ({entries.length})
                  </Button>
                </div>
                {paste.trim() && (
                  <p className="text-sm">Review your pasted rows before submitting.</p>
                )}
              </fieldset>
            </form>
          </section>
          {notice && (
            <p role="status" className="rounded-lg bg-accent p-3">
              {notice}
            </p>
          )}
          {issue && (
            <p role="alert" className="rounded-lg border border-destructive p-3 text-destructive">
              {issue}
            </p>
          )}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Upcoming submissions ({rows.length})</h2>
              <Button
                type="button"
                disabled={disabled}
                variant="outline"
                onClick={() => void refetch()}
              >
                Refresh list
              </Button>
            </div>
            {data.writer && (
              <>
                <p className="text-sm text-muted-foreground">
                  Load app staff, leave and requests in the generator for the dates you need. Reload
                  before final review to pick up recent changes.
                </p>
                <select
                  className={field + " max-w-sm"}
                  aria-label="Filter submissions by trainee"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">All trainees</option>
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </>
            )}
            {rows.length === 0 && (
              <p className="rounded-lg border border-dashed p-4 text-sm">
                No upcoming requests in this list.
              </p>
            )}
            <ul className="divide-y">
              {rows.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {data.writer && name(r.staff_id) + " · "}
                      {types[r.kind]}
                    </p>
                    <p>
                      {uk(r.start_date)}
                      {r.start_date !== r.end_date && " – " + uk(r.end_date)}
                    </p>
                    {r.kind === "study_leave" && (
                      <p>
                        {r.study_start
                          ? r.study_start + "–" + r.study_end
                          : "Study times needed before generation"}
                      </p>
                    )}
                  </div>
                  {confirm !== r.id ? (
                    <Button disabled={disabled} variant="outline" onClick={() => setConfirm(r.id)}>
                      Withdraw
                    </Button>
                  ) : (
                    <div className="flex gap-2">
                      <Button variant="outline" onClick={() => setConfirm("")}>
                        Keep
                      </Button>
                      <Button
                        disabled={disabled}
                        variant="destructive"
                        onClick={() =>
                          void action(async () => {
                            await remove({ data: { id: r.id, staffId: r.staff_id } });
                            setConfirm("");
                            setNotice("Planning request withdrawn. Formal leave is unchanged.");
                            await refetch();
                          })
                        }
                      >
                        Confirm withdrawal
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
