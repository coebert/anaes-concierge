/**
 * Stored ICU source records are evidence and are never deleted. This decides
 * whether a later VERIFIED check covering that date failed to see a record, so
 * screens can label it as old instead of presenting it as current.
 */
import { drainPages } from "@/lib/paged-fetch-core";

export interface VerifiedIcuRun {
  window_start: string;
  window_end: string;
  created_at: string;
  duration_ms: number | null;
}

// Clock difference between the app and the database.
const SLACK_MS = 60_000;

export function isTraceSuperseded(
  trace: { session_date: string; detected_at: string },
  runs: readonly VerifiedIcuRun[],
): boolean {
  const seen = Date.parse(trace.detected_at);
  return runs.some(
    (r) =>
      r.window_start <= trace.session_date &&
      r.window_end >= trace.session_date &&
      seen < Date.parse(r.created_at) - (r.duration_ms ?? 0) - SLACK_MS,
  );
}

type RunQuery = {
  eq(c: string, v: unknown): RunQuery;
  lte(c: string, v: unknown): RunQuery;
  gte(c: string, v: unknown): RunQuery;
  order(c: string, o: { ascending: boolean }): RunQuery;
  range(from: number, to: number): PromiseLike<{ data: VerifiedIcuRun[] | null; error: unknown }>;
};

export async function loadVerifiedIcuRuns(
  client: unknown,
  startIso: string,
  endIso: string,
): Promise<VerifiedIcuRun[]> {
  const db = client as { from(t: string): { select(c: string): RunQuery } };
  return drainPages<VerifiedIcuRun>(
    (from, to) =>
      db
        .from("icu_sync_runs")
        .select("window_start,window_end,created_at,duration_ms")
        .eq("ok", true)
        .lte("window_start", endIso)
        .gte("window_end", startIso)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    { label: "verified ICU checks" },
  );
}
