import test from "node:test";
import assert from "node:assert/strict";
import {
  planningPeriod,
  periodProblem,
  requestSummary,
} from "../../src/features/rota-generator/planning-period.js";

test("planning data loads require valid, ordered dates within 26 weeks", () => {
  assert.match(periodProblem("", ""), /both planning dates/);
  assert.match(periodProblem("2027-01-02", "2027-01-01"), /on or after/);
  assert.match(periodProblem("2027-02-29", "2027-03-03"), /valid/);
  assert.equal(planningPeriod({ startDate: "2026-12-14", endDate: "2027-06-13" }).days, 182);
  assert.match(periodProblem("2026-12-14", "2027-06-14"), /26 weeks/);
  assert.equal(periodProblem("2027-03-28", "2027-03-28"), "");
});
test("request counts separate the checked period from surrounding dates and include boundary overlaps", () => {
  const rows = [
    { from: "2026-12-10", to: "2026-12-12" },
    { from: "2026-12-12", to: "2026-12-14" },
    { from: "2027-01-10", to: "2027-01-11" },
    { from: "2027-01-11" },
  ];
  assert.match(requestSummary(rows, "2026-12-14", "2027-01-10"), /^2 overlap.*2 fall outside/);
  assert.equal(requestSummary(rows, "", ""), "");
});
