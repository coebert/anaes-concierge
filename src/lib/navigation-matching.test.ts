import { it, expect } from "vitest";
import { activeTool, detailLabel, filterNavForUser, toolSearchValue } from "./navigation";
const admin = filterNavForUser({ hasRole: (r) => r === "admin" });
const trainee = filterNavForUser({ hasRole: () => false, grade: "trainee" });
it("marks only the closest allowed entry, even with a trailing slash", () => {
  expect(activeTool(admin, "/leave/entitlements/")?.id).toBe("leave-entitlements");
  expect(activeTool(trainee, "/me/competencies")?.id).toBe("my-competencies");
  expect(activeTool(admin, "/admin/analytics/short-notice")?.id).toBe("hr-analytics");
  expect(activeTool(trainee, "/admin/analytics/short-notice")).toBeUndefined();
  expect(activeTool(admin, "/leave-unknown")).toBeUndefined();
});
it("finds rota tools by clinical shorthand", () => {
  expect(toolSearchValue(activeTool(trainee, "/rota-checker")!)).toContain("night cover");
  expect(toolSearchValue(activeTool(admin, "/rota-generator")!)).toContain("builder");
});
it("never puts staff and message IDs in detail labels", () => {
  expect(detailLabel("/chat/abc123")).toBe("Conversation");
  expect(detailLabel("/calendar/staff/abc123")).toBe("Staff rota");
  expect(detailLabel("/trainees/abc123")).toBe("Trainee details");
});
