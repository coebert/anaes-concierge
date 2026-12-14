import test from "node:test";
import assert from "node:assert/strict";
import {
  detectMapping,
  normalizeRota,
  discoverCodes,
  normalizeCohort,
} from "../../src/features/rota-checker/import-model.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
const records = [
  ["Doctor", "Date", "Start", "Finish", "Rota group"],
  ["A", "14/12/2026", "20:00", "08:00", "SHO"],
  ["A", "15/12/2026", "08:00", "17:00", "SHO"],
];
test("explicit start/finish records take precedence over matrix heuristics and preserve SHO group", () => {
  const c = detectMapping(records);
  assert.equal(c.layout, "records");
  const r = normalizeRota(records, c, []);
  assert.equal(r.shifts.length, 2);
  assert.equal(r.people[0].rotaCohort, "sho");
  assert.ok(analyzeRota(r).issues.some((p) => p.rule === "night_rest"));
});
test("both common matrix orientations preserve source cells and require confirmed shift times", () => {
  for (const [grid, layout] of [
    [
      [
        ["Doctor", "2026-12-14", "2026-12-15"],
        ["A", "N", "D"],
      ],
      "staff-rows",
    ],
    [
      [
        ["Date", "A"],
        ["2026-12-14", "N"],
        ["2026-12-15", "D"],
      ],
      "date-rows",
    ],
  ]) {
    const c = detectMapping(grid);
    assert.equal(c.layout, layout);
    const definitions = discoverCodes(grid, c);
    let r = normalizeRota(grid, c, definitions);
    assert.equal(r.shifts.length, 0);
    assert.equal(r.issues.length, 2);
    const confirmed = definitions.map((d) => ({
      ...d,
      start: d.code === "N" ? "20:00" : "08:00",
      end: d.code === "N" ? "08:00" : "17:00",
      confirmed: true,
    }));
    r = normalizeRota(grid, c, confirmed);
    assert.equal(r.shifts.length, 2);
    assert.ok(r.shifts.every((s) => s.refs[0].address));
    assert.ok(analyzeRota(r).issues.some((p) => p.rule === "night_rest"));
  }
});
test("blank cells remain unresolved until the uploader explicitly declares them rest", () => {
  const grid = [
      ["Doctor", "2026-12-14", "2026-12-15"],
      ["A", "08:00-17:00", null],
    ],
    c = detectMapping(grid),
    defs = discoverCodes(grid, c).map((d) => ({ ...d, confirmed: true }));
  assert.equal(normalizeRota(grid, c, defs).unknownCells.length, 1);
  assert.equal(normalizeRota(grid, { ...c, blankMeansRest: true }, defs).unknownCells.length, 0);
});
test("SHO/registrar labels are explicit; training grades cannot be silently converted to rota groups", () => {
  assert.equal(normalizeCohort("SHO"), "sho");
  assert.equal(normalizeCohort("Reg"), "registrar");
  assert.throws(() => normalizeCohort("ST3"));
  assert.equal(normalizeCohort(""), null);
  const bad = [...records, ["A", "16/12/2026", "08:00", "17:00", "Registrar"]],
    r = normalizeRota(bad, detectMapping(bad), []);
  assert.ok(r.issues.some((p) => p.message.includes("both the SHO and registrar")));
});
test("a missing formula cache remains an import error even when a code supplies fallback times", () => {
  const grid = [
      ["Doctor", "Date", "Start", "Finish", "Code"],
      ["A", "2026-12-14", null, "17:00", "D"],
    ],
    c = detectMapping(grid),
    r = normalizeRota(
      grid,
      c,
      [{ code: "D", kind: "resident", start: "08:00", end: "17:00", confirmed: true }],
      { sheet: "Rota", formulaErrors: ["C2"] },
    );
  assert.ok(r.issues.some((p) => p.refs.some((ref) => ref.address === "C2")));
});
test("approved leave is preserved as unavailability and a night touching it is flagged", () => {
  const grid = [
      ["Doctor", "2026-12-14", "2026-12-15"],
      ["A", "N", "AL"],
    ],
    c = detectMapping(grid),
    defs = discoverCodes(grid, c).map((d) =>
      d.code === "N" ? { ...d, start: "20:00", end: "08:00", confirmed: true } : d,
    ),
    r = normalizeRota(grid, c, defs);
  assert.equal(r.unavailable.length, 1);
  assert.ok(r.issues.some((p) => p.rule === "leave_conflict"));
});
test("invalid dates and unmapped duties do not turn into an empty passing rota", () => {
  const bad = [
      ["Doctor", "Date", "Start", "Finish"],
      ["A", "31/02/2026", "08:00", "17:00"],
    ],
    r = normalizeRota(bad, detectMapping(bad), []),
    result = analyzeRota(r);
  assert.equal(result.overall, "insufficient_data");
  assert.ok(result.summary.errors > 0);
});
