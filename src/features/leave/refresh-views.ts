import type { QueryClient } from "@tanstack/react-query";

// Keep availability and the personal week in step after submissions, cancellations and decisions.
export function refreshLeaveViews(qc: QueryClient) {
  for (const prefix of [
    "leave-page",
    "my-entitlements",
    "leave-queue",
    "leave-impact",
    "staff-leave",
    "duties-leave",
    "leave-week",
    "leave-pressure",
    "leave-calendar",
    "admin-dashboard-overview",
    "admin-dashboard-annual-leave-monthly",
    "consultant-dashboard",
    "trainee-dashboard",
    "audit-dashboard",
    "summary-leave-today",
    "robustness",
    "robustness-day",
    "robustness-base",
    "robustness-sim",
    "summary-robustness",
    "summary-list-coverage",
  ]) {
    void qc.invalidateQueries({ queryKey: [prefix] });
  }
}
