/**
 * What one ICU check is allowed to claim in `icu_sync_runs`.
 *
 * `ok` means VERIFIED: the report was fetched, every ICU-relevant row was
 * attributed to a staff record and all evidence was saved. Anything less is
 * stored as not ok with a safe (name-free) explanation.
 */
export interface IcuRunOutcome {
  sourceCount: number;
  auditCount: number;
  diverged: boolean;
  coverageVerified: boolean;
  unverified: { rows: number };
  evidence: { attempted: number; saved: number; error: string | null };
}

export function icuRunRecord(result: IcuRunOutcome) {
  const error = result.evidence.error
    ? `Evidence not fully saved (${result.evidence.saved} of ${result.evidence.attempted}).`
    : result.coverageVerified
      ? null
      : `Not fully verified: ${result.unverified.rows} source row(s) could not be attributed.`;
  return {
    source_count: result.sourceCount,
    audit_count: result.auditCount,
    traces_written: result.evidence.saved,
    // Based on the session keys, so equal counts can still differ.
    diverged: result.diverged,
    ok: error === null,
    error,
  };
}

/** Latest run per window decides whether that window still needs work. */
export function latestRunByWindow(
  rows: ReadonlyArray<{
    window_start: string;
    diverged: boolean | null;
    ok: boolean | null;
    created_at: string;
  }>,
): Map<string, { diverged: boolean; ranAt: number }> {
  const runs = new Map<string, { diverged: boolean; ranAt: number }>();
  for (const r of rows) {
    const ranAt = Date.parse(r.created_at);
    const prior = runs.get(r.window_start);
    if (prior && prior.ranAt > ranAt) continue;
    runs.set(r.window_start, { diverged: !r.ok || !!r.diverged, ranAt });
  }
  return runs;
}
