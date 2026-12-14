import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRota, detectMapping } from "../../src/features/rota-checker/import-model.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import {
  canSwapDoctors,
  suggestRotaChanges,
  checkCandidate,
  applyCandidate,
  slotCoverageSignature,
} from "../../src/features/rota-checker/solver.js";
function fixture(bCohort = "SHO") {
  const grid = [
      ["Doctor", "Date", "Start", "Finish", "Rota group"],
      ["A", "2026-12-14", "20:00", "08:00", "SHO"],
      ["A", "2026-12-15", "08:00", "17:00", "SHO"],
      ["B", "2026-12-18", "08:00", "17:00", bCohort],
    ],
    data = normalizeRota(grid, detectMapping(grid), []);
  data.firstDate = "2026-12-14";
  data.lastDate = "2026-12-27";
  const options = { completeWindow: true },
    report = analyzeRota(data, options);
  return { data, options, report };
}
test("SHO and registrar swaps are always rejected even if they would fix timing", () => {
  const f = fixture("Registrar"),
    a = f.data.people[0],
    b = f.data.people[1];
  assert.equal(canSwapDoctors(a, b), false);
  assert.equal(
    checkCandidate(
      f.data,
      f.report,
      [{ shiftId: f.data.shifts[1].id, fromPersonId: a.id, toPersonId: b.id }],
      f.options,
    ),
    null,
  );
  const result = suggestRotaChanges(f.data, f.report, f.options);
  assert.equal(result.suggestions.filter((p) => p.timingChecked).length, 0);
});
test("missing rota groups disable swaps; a training grade is never used as a substitute", () => {
  const f = fixture();
  f.data.people.forEach((p) => {
    p.rotaCohort = null;
    p.grade = "ST3";
  });
  const result = suggestRotaChanges(f.data, f.report, f.options);
  assert.equal(result.missingCohorts.length, 2);
  assert.equal(result.suggestions.filter((p) => p.timingChecked).length, 0);
});
test("a same-SHO proposal removes the clash without new timing breaches or lost SHO cover", () => {
  const f = fixture(),
    result = suggestRotaChanges(f.data, f.report, f.options, {
      budgetMs: 10000,
      maxCandidates: 50,
    }),
    proposal = result.suggestions.find((p) => p.timingChecked);
  assert.ok(proposal);
  assert.equal(proposal.cohort, "sho");
  assert.equal(proposal.coveragePreserved, true);
  const next = applyCandidate(f.data, proposal.changes);
  assert.equal(slotCoverageSignature(f.data, f.options), slotCoverageSignature(next, f.options));
  assert.ok(analyzeRota(next, f.options).summary.errors < f.report.summary.errors);
});
test("proposed duties cannot be assigned during the recipient's recorded leave", () => {
  const f = fixture();
  f.data.unavailable = [{ personId: "b", date: "2026-12-15", kind: "annual_leave" }];
  const change = { shiftId: f.data.shifts[1].id, fromPersonId: "a", toPersonId: "b" };
  assert.equal(checkCandidate(f.data, f.report, [change], f.options), null);
});
test("a fix that merely transfers the night-to-day breach to the other SHO is rejected", () => {
  const f = fixture();
  const extra = { ...f.data.shifts[0], id: "b-night", personId: "b", personName: "B" };
  f.data.shifts.push(extra);
  f.report = analyzeRota(f.data, f.options);
  assert.equal(
    checkCandidate(
      f.data,
      f.report,
      [{ shiftId: f.data.shifts[1].id, fromPersonId: "a", toPersonId: "b" }],
      f.options,
    ),
    null,
  );
});
test("a reciprocal swap cannot hide a new clash outside the selected reporting dates", () => {
  const f = fixture(),
    night = {
      ...f.data.shifts[0],
      id: "later-a-night",
      date: "2026-12-17",
      startMs: f.data.shifts[0].startMs + 3 * 86400000,
      endMs: f.data.shifts[0].endMs + 3 * 86400000,
    };
  f.data.shifts.push(night);
  const options = { ...f.options, windowStart: "2026-12-15", windowEnd: "2026-12-15" },
    report = analyzeRota(f.data, options),
    changes = [
      { shiftId: f.data.shifts[1].id, fromPersonId: "a", toPersonId: "b" },
      { shiftId: f.data.shifts[2].id, fromPersonId: "b", toPersonId: "a" },
    ];
  assert.equal(checkCandidate(f.data, report, changes, options), null);
});
test("incomplete inputs generate targeted manual actions instead of timing-tested swaps", () => {
  const f = fixture();
  const result = suggestRotaChanges(f.data, f.report, { completeWindow: false });
  assert.equal(result.requiresCompleteInput, true);
  assert.ok(result.suggestions.length);
  assert.ok(result.suggestions.every((p) => !p.timingChecked));
  assert.ok(result.suggestions.some((p) => p.description.includes("no earlier than")));
});
test("a night into a day gives one manual correction using the longest applicable rest", () => {
  const { data, report } = fixture("Registrar");
  const findings = report.issues.filter((x) => ["daily_rest", "night_rest"].includes(x.rule));
  assert.equal(findings.length, 2);
  assert.deepEqual(
    findings.map((x) => x.requiredHours).sort((a, b) => a - b),
    [11, 46],
  );
  assert.ok(findings.every((x) => x.earliestStartMs === Date.parse("2026-12-17T06:00:00Z")));
  const manual = suggestRotaChanges(data, report, { completeWindow: false }).suggestions.filter(
    (x) => x.description.includes("no earlier than"),
  );
  assert.equal(manual.length, 1);
  assert.match(manual[0].description, /17 Dec 2026, 06:00/);
  assert.deepEqual(new Set(manual[0].issueIds), new Set(findings.map((x) => x.id)));
});
