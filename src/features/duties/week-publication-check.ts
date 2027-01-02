import type { WeekStatusEntry } from "@/features/audit/rota-week-status";

export function needsPublicationCheck(source: WeekStatusEntry | undefined) {
  return (
    source?.status !== "published" ||
    source.stale ||
    !source.observedAt ||
    !Number.isFinite(Date.parse(source.observedAt))
  );
}
