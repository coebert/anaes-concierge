import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
export function rangeIssue(start: string, end: string, maxDays?: number) {
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) return "Choose a valid start and end date.";
  if (start > end) return "Choose an end date on or after the start date.";
  if (maxDays && (Date.parse(end) - Date.parse(start)) / 86400000 + 1 > maxDays)
    return "Choose up to " + maxDays + " days, including the start and end dates.";
  return null;
}
export function reportShortcuts(today: string) {
  const firstMonth = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3;
  const from = today.slice(0, 4) + "-" + String(firstMonth + 1).padStart(2, "0") + "-01";
  const next = new Date(Date.UTC(Number(today.slice(0, 4)), firstMonth + 3, 1))
    .toISOString()
    .slice(0, 10);
  return {
    last30: { label: "Last 30 days", from: addDaysIso(today, -29), to: today },
    last90: { label: "Last 90 days", from: addDaysIso(today, -89), to: today },
    next30: { label: "Next 30 days", from: today, to: addDaysIso(today, 29) },
    next60: { label: "Next 60 days", from: today, to: addDaysIso(today, 59) },
    quarter: { label: "This quarter", from, to: addDaysIso(next, -1) },
  };
}
