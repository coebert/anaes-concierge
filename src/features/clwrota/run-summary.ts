/** Last recorded task only. Coverage and publication come from the separate week feeds. */
export function runSummary(
  run?: {
    last_status: string | null;
    last_sync_at: string | null;
    last_error: string | null;
  } | null,
) {
  if (!run?.last_sync_at || !Number.isFinite(Date.parse(run.last_sync_at)))
    return { label: "Unknown", ok: false };
  const labels: Record<string, string> = {
    success: "Completed",
    rota_success: "Rota imported",
    staff_success: "Staff imported",
    leave_success: "Leave imported",
  };
  if (run.last_error?.trim() || !run.last_status || !Object.hasOwn(labels, run.last_status))
    return {
      label:
        run.last_status === "rota_success_with_warnings"
          ? "Rota imported with warnings"
          : "Check import",
      ok: false,
    };
  return { label: labels[run.last_status], ok: true };
}
