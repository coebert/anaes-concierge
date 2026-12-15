import { PageHeader } from "@/components/page-header";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Check,
  X,
  Trash2,
  Search,
  UserRoundCheck,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { accountFeedback, describeDecision } from "@/features/access-requests/decision-feedback";
import {
  listAccessRequests,
  checkAccessAccount,
  decideAccessRequest,
  deleteAccessRequest,
} from "@/features/access-requests/admin-access-requests.functions";
import { toast } from "sonner";
import { PageLoading } from "@/components/loading";
import { formatDateTimeGB } from "@/lib/utils";
import { QueryErrorNotice } from "@/components/query-state-notice";

export const Route = createFileRoute("/_authenticated/admin/access-requests")({
  head: () => ({ meta: [{ title: "Access requests — Salisbury Anaesthetics Rota" }] }),
  component: AdminAccessRequestsPage,
});

function AccountStatus({ id, blocked }: { id: string; blocked: boolean }) {
  const check = useServerFn(checkAccessAccount);
  const lookup = useMutation({
    retry: false,
    mutationFn: () => check({ data: { id } }),
  });
  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={blocked || lookup.isPending}
        onClick={() => lookup.mutate()}
      >
        <UserRoundCheck aria-hidden className="size-4" />
        {lookup.isPending ? "Checking…" : "Check account"}
      </Button>
      <p className="max-w-sm text-sm text-muted-foreground" role="status">
        {lookup.isError
          ? accountFeedback.unavailable
          : lookup.data
            ? accountFeedback[lookup.data]
            : ""}
      </p>
    </div>
  );
}

const pageSize = 10;
function Pages({
  page,
  count,
  change,
}: {
  page: number;
  count: number;
  change: (n: number) => void;
}) {
  if (count <= pageSize) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2 border-t pt-3 text-sm">
      <Button variant="outline" size="sm" disabled={!page} onClick={() => change(page - 1)}>
        <ChevronLeft aria-hidden />
        Previous
      </Button>
      <span>
        {page * pageSize + 1}–{Math.min(count, (page + 1) * pageSize)} of {count}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={(page + 1) * pageSize >= count}
        onClick={() => change(page + 1)}
      >
        Next
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}

function AdminAccessRequestsPage() {
  const list = useServerFn(listAccessRequests);
  const decide = useServerFn(decideAccessRequest);
  const remove = useServerFn(deleteAccessRequest);
  const qc = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [filter, setFilter] = useState("");
  const [pendingPage, setPendingPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [historyStatus, setHistoryStatus] = useState("all");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["access-requests"],
    queryFn: () => list(),
  });

  const decideMut = useMutation({
    retry: false,
    mutationFn: (vars: { id: string; decision: "approved" | "declined" }) =>
      decide({ data: { ...vars, notes: notes[vars.id]?.trim() || undefined } }),
    onSuccess: (res, vars) => {
      const fb = describeDecision(res);
      toast[fb.tone](fb.message, { duration: fb.tone === "success" ? 4000 : 12000 });
      if (res.ok || (!res.ok && (res.reason === "already_decided" || res.reason === "not_found"))) {
        setNotes((prev) => {
          const next = { ...prev };
          delete next[vars.id];
          return next;
        });
        setHistoryPage(0);
        setHistoryStatus("all");
      }
    },
    onError: () =>
      toast.error(
        "Couldn't reach the server, so it's unclear whether this was saved. Reload the list before trying again.",
        {
          duration: 12000,
        },
      ),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["access-requests"] });
      setBusyId(null);
    },
  });

  const removeMut = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: (res) => {
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("Request removed");
    },
    onError: () => toast.error("Could not remove request"),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["access-requests"] });
      setBusyId(null);
    },
  });

  const term = filter.trim().toLowerCase();
  const requests = (data?.requests ?? []).filter(
    (r) =>
      !term || r.full_name.toLowerCase().includes(term) || r.email.toLowerCase().includes(term),
  );
  const pending = requests.filter((r) => r.status === "pending");
  const history = requests
    .filter(
      (r) => r.status !== "pending" && (historyStatus === "all" || r.status === historyStatus),
    )
    .sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? ""));
  const p = Math.min(pendingPage, Math.max(0, Math.ceil(pending.length / pageSize) - 1));
  const h = Math.min(historyPage, Math.max(0, Math.ceil(history.length / pageSize) - 1));
  const blocked = busyId !== null || Boolean(error) || isFetching;
  const visible = (rows: typeof requests, page: number) =>
    rows.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <div className="session-record-block space-y-5 p-4 md:p-6">
      <PageHeader
        title="Access requests"
        description="Approval invites new staff. Existing accounts keep their roles and invitation. Check account shows the current status without sending an email."
        actions={
          <Button
            variant="outline"
            disabled={isFetching || busyId !== null}
            onClick={() => void refetch()}
          >
            <RefreshCw aria-hidden />
            Refresh
          </Button>
        }
      />
      {error && (
        <QueryErrorNotice
          what="access requests"
          error={null}
          stale={!!data}
          onRetry={() => void refetch()}
        />
      )}
      {isLoading ? (
        <PageLoading />
      ) : (
        data && (
          <>
            <div className="relative max-w-md">
              <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground" />
              <Input
                type="search"
                className="h-10 pl-9"
                aria-label="Find a request by name or email"
                placeholder="Find a name or email"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPendingPage(0);
                  setHistoryPage(0);
                }}
              />
            </div>
            <Card>
              <CardHeader>
                <CardTitle>Pending ({pending.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {!pending.length && (
                  <p className="text-sm text-muted-foreground">
                    {term ? "No matching pending requests." : "No pending requests."}
                  </p>
                )}
                <ul className="divide-y">
                  {visible(pending, p).map((r) => (
                    <li
                      key={r.id}
                      className="grid min-w-0 items-start gap-4 py-4 first:pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(280px,auto)]"
                    >
                      <div className="min-w-0 space-y-1">
                        <h3 className="break-words font-semibold">{r.full_name}</h3>
                        <p className="break-all text-sm">{r.email}</p>
                        <p className="text-xs text-muted-foreground">
                          Submitted {formatDateTimeGB(r.created_at)}
                        </p>
                        {r.message && (
                          <p className="whitespace-pre-wrap break-words pt-2 text-sm">
                            {r.message}
                          </p>
                        )}
                        <details className="pt-2 text-sm">
                          <summary className="cursor-pointer font-medium text-primary">
                            Add an administrator note
                          </summary>
                          <Textarea
                            className="mt-2"
                            placeholder="Optional decision note"
                            aria-label={"Decision note for " + r.full_name}
                            maxLength={1000}
                            value={notes[r.id] ?? ""}
                            disabled={blocked}
                            onChange={(e) => {
                              const value = e.currentTarget.value;
                              setNotes((prev) => ({ ...prev, [r.id]: value }));
                            }}
                          />
                        </details>
                      </div>
                      <div className="flex flex-col items-start gap-3 lg:items-end">
                        <AccountStatus id={r.id} blocked={blocked} />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            className="min-h-11"
                            disabled={blocked}
                            onClick={() => {
                              setBusyId(r.id);
                              decideMut.mutate({ id: r.id, decision: "approved" });
                            }}
                          >
                            <Check aria-hidden />
                            Approve
                          </Button>
                          <Button
                            className="min-h-11"
                            variant="outline"
                            disabled={blocked}
                            onClick={() => {
                              setBusyId(r.id);
                              decideMut.mutate({ id: r.id, decision: "declined" });
                            }}
                          >
                            <X aria-hidden />
                            Decline
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <Pages page={p} count={pending.length} change={setPendingPage} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <CardTitle>History ({history.length})</CardTitle>
                <select
                  aria-label="Filter decision history"
                  className="rounded-md border bg-background px-3 py-2 text-sm"
                  value={historyStatus}
                  onChange={(e) => {
                    setHistoryStatus(e.target.value);
                    setHistoryPage(0);
                  }}
                >
                  <option value="all">All decisions</option>
                  <option value="approved">Approved</option>
                  <option value="declined">Declined</option>
                </select>
              </CardHeader>
              <CardContent>
                {!history.length && (
                  <p className="text-sm text-muted-foreground">
                    {term || historyStatus !== "all"
                      ? "No matching decisions."
                      : "No prior decisions."}
                  </p>
                )}
                <ul className="divide-y">
                  {visible(history, h).map((r) => (
                    <li
                      key={r.id}
                      className="flex min-w-0 flex-wrap items-start gap-4 py-4 first:pt-0"
                    >
                      <div className="min-w-0 flex-1 basis-56 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-words font-medium">{r.full_name}</span>
                          <Badge variant={r.status === "approved" ? "default" : "secondary"}>
                            {r.status === "approved" ? "Approved" : "Declined"}
                          </Badge>
                        </div>
                        <p className="break-all text-sm">{r.email}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.decided_at
                            ? formatDateTimeGB(r.decided_at)
                            : "Decision time unavailable"}
                        </p>
                        {r.decision_notes && (
                          <details className="text-sm">
                            <summary className="cursor-pointer text-muted-foreground">
                              Administrator note
                            </summary>
                            <p className="mt-1 whitespace-pre-wrap break-words">
                              {r.decision_notes}
                            </p>
                          </details>
                        )}
                      </div>
                      {r.status === "approved" && <AccountStatus id={r.id} blocked={blocked} />}
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={blocked}
                        aria-label={"Remove history entry for " + r.full_name}
                        onClick={() => {
                          if (
                            !window.confirm(
                              "Remove this decision from the request history? The staff account and permissions will stay unchanged.",
                            )
                          )
                            return;
                          setBusyId(r.id);
                          removeMut.mutate(r.id);
                        }}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
                <Pages page={h} count={history.length} change={setHistoryPage} />
              </CardContent>
            </Card>
          </>
        )
      )}
    </div>
  );
}
