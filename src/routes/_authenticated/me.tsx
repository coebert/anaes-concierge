import { useLondonToday } from "@/hooks/use-london-today";
import { RouteIndex } from "@/components/route-index";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { calendarDate } from "@/features/calendar/navigation";
import { toISODateLocal } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth-context";
import { useQueryClient } from "@tanstack/react-query";
import { LeaveRequestDialog } from "@/components/leave-request-dialog";
import { refreshLeaveViews } from "@/features/leave/refresh-views";
import { StaffWeekView } from "@/components/rota-views";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Calendar,
  Copy,
  RefreshCw,
  Check,
  FlaskConical,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  getCalendarFeedToken,
  regenerateCalendarFeedToken,
} from "@/features/calendar/calendar-feed.functions";

export const Route = createFileRoute("/_authenticated/me")({
  head: () => ({ meta: [{ title: "My rota — Salisbury Anaesthetics Rota" }] }),
  component: () => (
    <RouteIndex>
      <MyRotaPage />
    </RouteIndex>
  ),
  validateSearch: (raw: Record<string, unknown>): { date?: string } => ({
    date: calendarDate(raw.date),
  }),
});

function MyRotaPage() {
  const { user } = useAuth();
  const { date } = Route.useSearch();
  const today = useLondonToday();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const [requestDate, setRequestDate] = useState<string>();
  if (!user) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">Loading…</CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">My rota</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/rota-intelligence">Review rota changes</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/me/practice-summary">Practice summary for appraisal</Link>
          </Button>
        </div>
      </div>
      <StaffWeekView
        key={user.id}
        staffId={user.id}
        focusDate={date ?? today}
        onWeekChange={(day) =>
          void navigate({ search: { date: toISODateLocal(day) }, resetScroll: false })
        }
        onRequestLeave={setRequestDate}
      />
      {requestDate && (
        <LeaveRequestDialog
          key={user.id + requestDate}
          open
          initialDate={requestDate}
          onOpenChange={(open) => {
            if (!open) setRequestDate(undefined);
          }}
          onSubmitted={() => refreshLeaveViews(qc)}
        />
      )}
      <CalendarSubscribeCard key={"calendar-" + user.id} />
    </div>
  );
}

function CalendarSubscribeCard() {
  const getToken = useServerFn(getCalendarFeedToken);
  const regen = useServerFn(regenerateCalendarFeedToken);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    status: number;
    contentType: string;
    parses: boolean;
    eventCount: number;
    calName?: string;
    error?: string;
    durationMs: number;
  } | null>(null);

  // Always use the published domain — Apple Calendar can't authenticate against
  // the preview host (id-preview--…lovable.app), which would redirect to the
  // Lovable auth bridge and fail. The published site serves /api/public/* without auth.
  const PUBLISHED_ORIGIN = "https://anaes-concierge.lovable.app";
  const httpUrl = token ? `${PUBLISHED_ORIGIN}/api/public/calendar/${token}` : "";

  async function openFeed(action: "copy" | "subscribe") {
    if (busy) return;
    setBusy(true);
    try {
      const active = token ?? (await getToken()).token;
      if (!active) throw new Error("Calendar link is unavailable.");
      setToken(active);
      const url = PUBLISHED_ORIGIN + "/api/public/calendar/" + active;
      if (action === "subscribe") {
        window.location.href = url.replace(/^https?:/, "webcal:");
      } else {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error("Could not copy automatically. Select and copy the private link below.");
        }
      }
    } catch {
      toast.error("Could not prepare your calendar link. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    if (
      !confirm(
        "Regenerate the calendar link? Any existing calendar subscriptions will stop updating.",
      )
    )
      return;
    setBusy(true);
    try {
      const res = await regen();
      setToken(res.token);
      toast.success("New calendar link generated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not regenerate link");
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    setBusy(true);
    setTestResult(null);
    const started = performance.now();
    try {
      let activeToken = token;
      if (!activeToken) {
        const res = await getToken();
        activeToken = res.token;
        setToken(activeToken);
      }
      const url = `${PUBLISHED_ORIGIN}/api/public/calendar/${activeToken}`;
      const resp = await fetch(url, { method: "GET", redirect: "follow" });
      const contentType = resp.headers.get("content-type") ?? "";
      const text = await resp.text();
      const durationMs = Math.round(performance.now() - started);

      // Basic RFC 5545 sanity: must start with BEGIN:VCALENDAR, end with END:VCALENDAR,
      // and have matching BEGIN/END counts for VEVENT.
      const trimmed = text.trim();
      const startsOk = /^BEGIN:VCALENDAR/m.test(trimmed.split(/\r?\n/)[0] ?? "");
      const endsOk = /END:VCALENDAR\s*$/.test(trimmed);
      const beginEvents = (text.match(/^BEGIN:VEVENT/gm) ?? []).length;
      const endEvents = (text.match(/^END:VEVENT/gm) ?? []).length;
      const calNameMatch = text.match(/^X-WR-CALNAME:(.+)$/m);
      const parses = resp.ok && startsOk && endsOk && beginEvents === endEvents;

      setTestResult({
        ok: resp.ok,
        status: resp.status,
        contentType,
        parses,
        eventCount: beginEvents,
        calName: calNameMatch?.[1]?.trim(),
        error: parses
          ? undefined
          : !resp.ok
            ? `HTTP ${resp.status}`
            : !startsOk
              ? "Missing BEGIN:VCALENDAR header"
              : !endsOk
                ? "Missing END:VCALENDAR footer"
                : `Unbalanced VEVENT blocks (${beginEvents} BEGIN / ${endEvents} END)`,
        durationMs,
      });
    } catch (e) {
      setTestResult({
        ok: false,
        status: 0,
        contentType: "",
        parses: false,
        eventCount: 0,
        error: e instanceof Error ? e.message : "Network error",
        durationMs: Math.round(performance.now() - started),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Calendar className="h-4 w-4" /> Subscribe in Apple Calendar
        </CardTitle>
        <CardDescription>
          Adds your rota (sessions, on-call, leave) to Apple Calendar as a live subscription. Apple
          refreshes the feed periodically. Session times are indicative. Check exact hours in
          CLWRota.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void openFeed("subscribe")} disabled={busy}>
            <Calendar className="mr-2 h-4 w-4" />
            {token ? "Open in Apple Calendar" : "Generate & subscribe"}
          </Button>
          <Button variant="secondary" onClick={() => void openFeed("copy")} disabled={busy}>
            {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
            {copied ? "Copied" : "Copy link"}
          </Button>
          {token && (
            <Button variant="ghost" onClick={regenerate} disabled={busy}>
              <RefreshCw className="mr-2 h-4 w-4" /> Regenerate
            </Button>
          )}
          <Button variant="outline" onClick={runTest} disabled={busy}>
            <FlaskConical className="mr-2 h-4 w-4" /> Test feed
          </Button>
        </div>
        {token && (
          <div className="space-y-1">
            <Input
              aria-label="Private calendar link"
              readOnly
              value={httpUrl}
              className="font-mono text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <p className="text-xs text-muted-foreground">
              Keep this link private. Anyone with it can read your rota. On iPhone or iPad, use Open
              in Apple Calendar.
            </p>
          </div>
        )}
        {testResult && (
          <div
            className={`rounded-md border p-3 text-xs space-y-1 ${
              testResult.parses
                ? "border-green-500/40 bg-green-500/5"
                : "border-destructive/40 bg-destructive/5"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              {testResult.parses ? (
                <CheckCircle2 className="h-4 w-4 text-green-600" />
              ) : (
                <XCircle className="h-4 w-4 text-destructive" />
              )}
              {testResult.parses ? "Feed OK" : "Feed failed"}
              <span className="ml-auto font-mono text-muted-foreground">
                {testResult.durationMs}ms
              </span>
            </div>
            <div className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-0.5 font-mono">
              <span className="text-muted-foreground">HTTP status</span>
              <span>{testResult.status || "—"}</span>
              <span className="text-muted-foreground">Content-Type</span>
              <span className="break-all">{testResult.contentType || "—"}</span>
              <span className="text-muted-foreground">VCALENDAR</span>
              <span>{testResult.parses ? "parses ✓" : "invalid ✗"}</span>
              <span className="text-muted-foreground">VEVENT count</span>
              <span>{testResult.eventCount}</span>
              {testResult.calName && (
                <>
                  <span className="text-muted-foreground">Calendar name</span>
                  <span className="break-all">{testResult.calName}</span>
                </>
              )}
              {testResult.error && (
                <>
                  <span className="text-muted-foreground">Error</span>
                  <span className="text-destructive break-all">{testResult.error}</span>
                </>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
