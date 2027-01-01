import type { NavItem } from "./navigation";

export type WorkspaceId = "home" | "rota" | "planning" | "insights" | "more";
export const WORKSPACES: { id: WorkspaceId; label: string; defaultOpen: boolean }[] = [
  { id: "home", label: "Home", defaultOpen: true },
  { id: "rota", label: "Rota", defaultOpen: true },
  { id: "planning", label: "Planning", defaultOpen: false },
  { id: "insights", label: "Insights", defaultOpen: false },
  { id: "more", label: "More", defaultOpen: false },
];

export function workspaceFor(item: NavItem): WorkspaceId {
  if (item.id === "home" || item.id === "coordinator-inbox" || item.id === "rota-intelligence")
    return "home";
  if (["rota-me", "leave-calendar", "rota-theatre", "rota-grid", "rota-duties"].includes(item.id))
    return "rota";
  if (
    [
      "leave-mine",
      "leave-entitlements",
      "trainee-rota-requests",
      "excel-rota-checker",
      "junior-rota-generator",
      "staff-working-patterns",
      "cover-planning",
    ].includes(item.id) ||
    item.group === "leave_admin" ||
    (item.group === "robustness" && item.id !== "last-minute-changes")
  )
    return "planning";
  if (
    [
      "practice-summary",
      "my-competencies",
      "supervision",
      "last-minute-changes",
      "leave-fairness",
      "wellbeing-admin",
    ].includes(item.id) ||
    item.group === "analytics" ||
    item.group === "compliance"
  )
    return "insights";
  return "more";
}

/** Presentation only: role-filtering remains canonical in navigation.ts. */
export function groupWorkspaces(items: readonly NavItem[]) {
  const groups = new Map(WORKSPACES.map((w) => [w.id, [] as NavItem[]]));
  for (const item of items) groups.get(workspaceFor(item))!.push(item);
  // Keep frequent personal and planning functions above specialist reports.
  const priority = [
    "home",
    "rota-intelligence",
    "coordinator-inbox",
    "rota-me",
    "leave-calendar",
    "cover-planning",
    "leave-mine",
    "leave-approve",
    "excel-rota-checker",
    "junior-rota-generator",
    "practice-summary",
    "appraisal-year",
    "icu-evidence",
    "trainees",
  ];
  for (const list of groups.values()) {
    const rank = (item: NavItem) => {
      const i = priority.indexOf(item.id);
      return i < 0 ? priority.length : i;
    };
    list.sort((a, b) => rank(a) - rank(b));
  }
  return groups;
}

export function mobileDestination(
  items: readonly NavItem[],
  workspace: WorkspaceId,
  trainee: boolean,
) {
  const preferred: Record<WorkspaceId, string[]> = {
    home: ["home"],
    rota: ["rota-me", "leave-calendar"],
    planning: ["cover-planning", "leave-mine", "excel-rota-checker"],
    insights: trainee ? ["trainees", "practice-summary"] : ["practice-summary", "appraisal-year"],
    more: [],
  };
  return (
    preferred[workspace].map((id) => items.find((item) => item.id === id)).find(Boolean) ??
    (workspace === "more" ? undefined : items.find((item) => workspaceFor(item) === workspace))
  );
}

export function recentToolIds(
  previous: readonly string[],
  current: string,
  allowed: readonly NavItem[],
) {
  const valid = new Set(allowed.map((i) => i.id));
  return [current, ...previous.filter((id) => id !== current)]
    .filter((id) => valid.has(id))
    .slice(0, 5);
}
