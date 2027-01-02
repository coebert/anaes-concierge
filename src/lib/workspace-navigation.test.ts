import { describe, expect, it } from "vitest";
import { filterNavForUser, NAV_ITEMS, type AppRole } from "./navigation";
import {
  groupWorkspaces,
  mobileDestination,
  recentToolIds,
  workspaceFor,
} from "./workspace-navigation";

function visible(role: AppRole, grade: string) {
  return filterNavForUser({ hasRole: (r) => r === role, grade });
}
describe("workspace navigation", () => {
  it("keeps every existing destination in exactly one workspace", () => {
    const grouped = [...groupWorkspaces(NAV_ITEMS).values()].flat().map((x) => x.id);
    expect(grouped.sort()).toEqual(NAV_ITEMS.map((x) => x.id).sort());
  });
  it.each(["admin", "rota_coordinator", "staff"] as const)(
    "keeps shortcuts within allowed destinations for %s",
    (role) => {
      const items = visible(role, "consultant");
      for (const w of ["home", "rota", "planning", "insights"] as const)
        expect(items).toContain(mobileDestination(items, w, false));
      expect(items.some((i) => i.id === "cover-planning")).toBe(role !== "staff");
      expect(workspaceFor(items.find((i) => i.id === "rota-intelligence")!)).toBe("home");
      expect(items.some((i) => i.id === "workload-equity")).toBe(role !== "staff");
      expect(items.some((i) => i.id === "training-opportunities")).toBe(role !== "staff");
    },
  );
  it("hides personal appraisal year from non-coordinator trainees and groups permitted appraisal reports", () => {
    const trainee = visible("staff", "trainee");
    expect(trainee.some((i) => i.id === "appraisal-year")).toBe(false);
    expect(trainee.some((i) => i.id === "chat")).toBe(false);
    const consultant = visible("staff", "consultant");
    for (const id of ["practice-summary", "appraisal-year", "icu-evidence"])
      expect(workspaceFor(consultant.find((i) => i.id === id)!)).toBe("insights");
  });
  it("keeps Excel tools together in planning and filters previous tool IDs after role changes", () => {
    const items = visible("staff", "trainee");
    expect(workspaceFor(items.find((i) => i.id === "excel-rota-checker")!)).toBe("planning");
    expect(recentToolIds(["chat", "cover-planning", "rota-me"], "home", items)).toEqual([
      "home",
      "rota-me",
    ]);
  });
});
