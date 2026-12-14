import { it, expect } from "vitest";
import { successfulAssignmentCounts } from "./sync-counts";
it("counts only persisted rows after a partial CLWRota sync", () => {
  expect(successfulAssignmentCounts(new Set(["new", "old"]), new Set(["old", "failed"]))).toEqual({
    assignmentsInserted: 1,
    assignmentsUpdated: 1,
  });
});
it("never classifies unknown preflight records as new", () => {
  expect(successfulAssignmentCounts(new Set(["unknown"]), null)).toEqual({
    assignmentsInserted: 0,
    assignmentsUpdated: 0,
  });
});
