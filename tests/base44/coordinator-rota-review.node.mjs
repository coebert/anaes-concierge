import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildRotaReviewQueue,
  filterReviewQueue,
  reviewEnd,
} from "../../src/features/inbox/rota-review-queue.ts";
import { needsPublicationCheck } from "../../src/features/duties/week-publication-check.ts";

const today = "2027-01-02";
const starts = ["2026-12-28", "2027-01-04", "2027-01-11"];

function make(weekStart, state = "current", status = "published", overrides = {}) {
  const week = {
    weekStart,
    state,
    daysTotal: 7,
    daysOk: state === "current" ? 7 : 3,
    daysProblem: state === "attempt_problem" ? 2 : 0,
    lastKnownGoodAt: state === "current" ? "2027-01-02T08:00:00Z" : null,
    latestAttemptAt: "2027-01-02T08:00:00Z",
    latestAttemptOutcome: state === "attempt_problem" ? "partial" : "ok",
    beforeTracking: false,
  };
  const source =
    status === null
      ? undefined
      : {
          weekStart,
          status,
          observedAt: "2027-01-02T08:00:00Z",
          stale: false,
          ...overrides,
        };
  return { week, source, verify: state !== "current" || needsPublicationCheck(source) };
}
const build = (evidence, horizon = 14) =>
  buildRotaReviewQueue(evidence, today, horizon, needsPublicationCheck);

test("inclusive 7/14/28 day windows across year and DST", () => {
  assert.equal(reviewEnd(today, 7), "2027-01-08");
  assert.equal(reviewEnd(today, 14), "2027-01-15");
  assert.equal(reviewEnd(today, 28), "2027-01-29");
  assert.equal(reviewEnd("2027-03-26", 7), "2027-04-01");
});
test("fully current and recently published evidence produces no verification items, not a cover verdict", () => {
  const result = build(starts.map((w) => make(w)));
  assert.equal(result.totalWeeks, 3);
  assert.equal(result.affectedWeeks, 0);
  assert.deepEqual(result.rows, []);
});
test("import and publication remain independent, overlapping weeks counted once", () => {
  const result = build([
    make(starts[2], "stale", "setup"),
    make(starts[0], "attempt_problem"),
    make(starts[1], "current", "mixed"),
  ]);
  assert.equal(result.totalWeeks, 3);
  assert.equal(result.affectedWeeks, 3);
  assert.equal(result.importWeeks, 2);
  assert.equal(result.publicationWeeks, 2);
  assert.deepEqual(
    result.rows.map((r) => r.weekStart),
    starts,
  );
  assert.deepEqual(
    filterReviewQueue(result.rows, "import").map((r) => r.weekStart),
    [starts[0], starts[2]],
  );
  assert.deepEqual(
    filterReviewQueue(result.rows, "publication").map((r) => r.weekStart),
    [starts[1], starts[2]],
  );
  assert.equal(result.rows[0].date, today);
  assert.equal(result.rows[0].weekEnd, "2027-01-03");
  assert.equal(result.rows[2].date, starts[2]);
  assert.equal(result.rows[2].week.daysOk, 3);
});
test("all non-current import states require review even with publication observed", () => {
  for (const state of ["stale", "attempt_problem", "incomplete", "not_tracked"]) {
    const result = build([make(starts[0], state), make(starts[1]), make(starts[2])]);
    assert.equal(result.affectedWeeks, 1, state);
    assert.equal(result.importWeeks, 1);
    assert.equal(result.publicationWeeks, 0);
  }
});
test("absent, unknown, stale or invalid publication evidence cannot pass", () => {
  const examples = [
    make(starts[0], "current", null),
    make(starts[0], "current", "not_observed"),
    make(starts[0], "current", "published", { stale: true }),
    make(starts[0], "current", "published", { observedAt: null }),
    make(starts[0], "current", "published", { observedAt: "invalid" }),
    make(starts[0], "current", "unknown"),
    make(starts[0], "current", "not_setup"),
    make(starts[0], "current", "other"),
  ];
  for (const example of examples) {
    const result = build([example, make(starts[1]), make(starts[2])]);
    assert.equal(result.affectedWeeks, 1);
    assert.equal(result.importWeeks, 0);
    assert.equal(result.publicationWeeks, 1);
  }
});
test("empty, truncated, duplicate, unexpected or mismatched weeks fail closed", () => {
  assert.equal(build([]), null);
  assert.equal(build([make(starts[0])]), null);
  assert.equal(build([make(starts[0]), make(starts[0]), make(starts[2])]), null);
  assert.equal(build([make(starts[0]), make(starts[1]), make("2027-02-01")]), null);
  assert.equal(
    build([
      make(starts[0], "current", "published", { weekStart: starts[1] }),
      make(starts[1]),
      make(starts[2]),
    ]),
    null,
  );
});
test("contradictory upstream verification flag fails closed", () => {
  const row = make(starts[0], "not_tracked");
  assert.equal(build([{ ...row, verify: false }, make(starts[1]), make(starts[2])]), null);
  const current = make(starts[0]);
  assert.equal(build([{ ...current, verify: true }, make(starts[1]), make(starts[2])]), null);
});
test("horizon changes require exactly the intersecting weeks", () => {
  assert.equal(
    build(
      starts.map((w) => make(w)),
      7,
    ),
    null,
  );
  assert.equal(
    build(
      starts.slice(0, 2).map((w) => make(w)),
      7,
    ).totalWeeks,
    2,
  );
  assert.equal(
    build(
      [...starts, "2027-01-18", "2027-01-25"].map((w) => make(w)),
      28,
    ).totalWeeks,
    5,
  );
});
test("a Monday-start window does not include a previous week", () => {
  const dates = ["2027-01-04", "2027-01-11"];
  const result = buildRotaReviewQueue(
    dates.map((w) => make(w)),
    "2027-01-04",
    14,
    needsPublicationCheck,
  );
  assert.equal(result.totalWeeks, 2);
});
test("a filter with no matching items does not discard other types", () => {
  const result = build([make(starts[0], "stale"), make(starts[1]), make(starts[2])]);
  assert.equal(filterReviewQueue(result.rows, "publication").length, 0);
  assert.equal(filterReviewQueue(result.rows, "all").length, 1);
});
