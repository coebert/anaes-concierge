import { describe, it, expect, vi, beforeEach } from "vitest";

// Synthetic staff only. A tiny fake of the query builder that honours the
// eq / lte / gte / in filters used by the cover calculations, and can fail a
// chosen table.
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
const failing = new Set<string>();
const reads: Record<string, number> = {};

function chain(table: string) {
  reads[table] = (reads[table] ?? 0) + 1;
  const filters: Array<(r: Row) => boolean> = [];
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.order = () => c;
  c.range = () => c;
  c.limit = () => c;
  c.eq = (col: string, v: unknown) => (filters.push((r) => !(col in r) || r[col] === v), c);
  c.lte = (col: string, v: string) => (filters.push((r) => !(col in r) || String(r[col]) <= v), c);
  c.gte = (col: string, v: string) => (filters.push((r) => !(col in r) || String(r[col]) >= v), c);
  c.in = (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), c);
  c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
    Promise.resolve(
      failing.has(table)
        ? { data: null, error: { message: `synthetic ${table} failure` } }
        : {
            data: (db[table] ?? []).filter((r) => filters.every((f) => f(r))),
            error: null,
          },
    ).then(ok, bad);
  return c;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => chain(t) },
}));

import {
  computeRobustness,
  computeListCoverage,
  computeCoverageReport,
  computeRobustnessComparison,
  loadDayDetail,
  type HalfBreakdown,
} from "./robustness";

const DATE = "2030-01-07"; // Monday
const prof = (id: string, grade: string | null, training_level: string | null = null) => ({
  id,
  full_name: `Synth ${id}`,
  grade,
  training_level,
  ltft_days_off: [],
  active: true,
});
const asn = (
  id: string,
  staff_id: string,
  session: string,
  duty_type: string,
  ts: string | null = null,
) => ({
  id,
  staff_id,
  session_date: DATE,
  session,
  duty_type,
  theatre_session_id: ts,
  role_on_list: ts ? "solo" : null,
});

beforeEach(() => {
  failing.clear();
  for (const key of Object.keys(reads)) delete reads[key];
  db.duty_type_pool_rules = [
    { duty_type: "theatre", category: "clinical_list" },
    { duty_type: "spa", category: "flex" },
    { duty_type: "admin", category: "excluded" },
  ];
  db.specialties = [
    { id: "sp-g", name: "General" },
    { id: "sp-em", name: "Emergency" },
  ];
  db.theatres = [{ id: "th1", name: "Theatre 1", active: true }];
  db.theatre_sessions = [
    {
      id: "ts1",
      session_date: DATE,
      session: "am",
      specialty_id: "sp-g",
      surgical_consultant: null,
      theatre_id: "th1",
    },
    {
      id: "ts2",
      session_date: DATE,
      session: "pm",
      specialty_id: "sp-g",
      surgical_consultant: null,
      theatre_id: "th1",
    },
    {
      id: "ts3",
      session_date: DATE,
      session: "am",
      specialty_id: "sp-em",
      surgical_consultant: null,
      theatre_id: "th1",
    },
  ];
  db.profiles = [
    prof("c1", "consultant"),
    prof("c2", "consultant"),
    prof("c3", "consultant"), // no rota entry → not on duty
    prof("c4", "consultant"), // only an emergency list → not rostered for planned cover
    prof("t8", "trainee", "ST8"),
    prof("t5", "trainee", "ST5"),
    prof("s1", "sas"),
    prof("u1", null),
    prof("t7", "trainee", "ST7"), // on leave
  ];
  db.rota_assignments = [
    asn("a1", "c1", "am", "theatre", "ts1"),
    asn("a2", "c2", "am", "spa"),
    asn("a3", "c4", "am", "theatre", "ts3"),
    asn("a4", "t8", "pm", "theatre", "ts2"),
    asn("a5", "t5", "am", "admin"),
    asn("a6", "s1", "am", "spa"),
    asn("a7", "u1", "pm", "spa"),
    asn("a8", "t7", "am", "spa"),
  ];
  db.leave_requests = [
    {
      id: "l1",
      staff_id: "t7",
      type: "annual",
      status: "approved",
      start_date: DATE,
      end_date: DATE,
    },
  ];
  db.trainee_targets = [];
});

const soloIn = (b: HalfBreakdown) => b.entries.filter((e) => e.countsToSolo).length;
const cat = (b: HalfBreakdown, id: string) => b.entries.find((e) => e.staffId === id)?.category;

describe("leave and LTFT in the staffing overview and breakdown", () => {
  const record = (staff_id: string, id: string, markers: Row = {}) => ({
    staff_id,
    id,
    status: "approved",
    type: "annual",
    start_date: DATE,
    end_date: DATE,
    ...markers,
  });
  it.each([0, 1, 2, 3, 4])("uses the staff editor's Monday-first weekday %i", async (i) => {
    const date = "2030-01-" + String(7 + i).padStart(2, "0");
    db.profiles = [
      { ...prof("c1", "consultant"), ltft_days_off: [i] },
      { ...prof("c2", "consultant"), ltft_days_off: [i + 1] },
    ];
    db.rota_assignments = ["c1", "c2"].map((id) => ({
      ...asn(id, id, "am", "spa"),
      session_date: date,
    }));
    const day = await loadDayDetail(date);
    expect(day.ltftOff.map((p) => p.staffId)).toEqual(["c1"]);
    expect(day.am.consultantsOnSpa).toBe(1);
    expect(day.consultantsOnSpa.am.map((p) => p.staffId)).toEqual(["c2"]);
    expect(cat(day.amBreakdown, "c1")).toBe("ltft_off");
    expect(cat(day.pmBreakdown, "c2")).toBe("free_consultant");
  });
  it("keeps AM SPA when leave is PM only and shows both parts correctly", async () => {
    db.leave_requests = [record("c2", "a", { half_day_start: "pm" })];
    const day = await loadDayDetail(DATE);
    expect(day.am.onLeave).toBe(0);
    expect(day.pm.onLeave).toBe(1);
    expect(day.am.consultantsOnSpa).toBe(1);
    expect(cat(day.amBreakdown, "c2")).toBe("on_spa");
    expect(cat(day.pmBreakdown, "c2")).toBe("on_leave");
    expect(day.onLeave[0]).toMatchObject({ staffId: "c2", period: "PM only" });
  });
  it("does not infer a free afternoon from a morning row that clashes with leave", async () => {
    db.leave_requests = [record("c2", "a", { half_day_end: "am" })];
    const day = await loadDayDetail(DATE);
    expect(day.am.onLeave).toBe(1);
    expect(day.pm.onLeave).toBe(0);
    expect(day.consultantsOnSpa.am).toEqual([]);
    expect(cat(day.amBreakdown, "c2")).toBe("on_leave");
    expect(cat(day.pmBreakdown, "c2")).toBe("not_rostered");
    expect(soloIn(day.pmBreakdown)).toBe(day.pm.soloCapable);
  });
  it("unions complementary and duplicate requests and leaves pending requests out", async () => {
    db.leave_requests = [
      record("c2", "a", { half_day_end: "am" }),
      record("c2", "b", { type: "study", half_day_start: "pm" }),
      record("c2", "c", { half_day_end: "am" }),
      record("c1", "d", { status: "pending" }),
    ];
    const day = await loadDayDetail(DATE);
    expect(day.am.onLeave).toBe(1);
    expect(day.pm.onLeave).toBe(1);
    expect(day.onLeave).toHaveLength(1);
    expect(day.onLeave[0].period).toBe("All day");
    expect(day.onLeave[0].type).toContain("annual");
    expect(day.onLeave[0].type).toContain("study");
  });
  it("does not double-count a simulated absence for someone already on approved leave", async () => {
    db.leave_requests = [record("c2", "a", { half_day_end: "am" })];
    const { days } = await computeRobustness(DATE, DATE, [{ staffId: "c2" }]);
    expect(days[0].am.onLeave).toBe(1);
    expect(days[0].pm.onLeave).toBe(1);
  });
  it("clips multi-day requests without losing the original boundary halves", async () => {
    db.leave_requests = [
      record("c2", "a", {
        end_date: "2030-01-09",
        half_day_start: "pm",
        half_day_end: "am",
      }),
    ];
    const { days } = await computeRobustness(DATE, "2030-01-09");
    expect(days.map((d) => [d.am.onLeave, d.pm.onLeave])).toEqual([
      [0, 1],
      [1, 1],
      [1, 0],
    ]);
  });
});

describe("cover rules — one set of semantics across overview and day detail", () => {
  it("day-detail breakdown rolls up to exactly the overview's solo-capable count (AM and PM)", async () => {
    const { days } = await computeRobustness(DATE, DATE);
    const d = await loadDayDetail(DATE);
    expect(days[0].am.soloCapable).toBe(1); // ST8 free in the AM
    // PM: c1 (AM list only) and c2 (AM SPA only) are rostered and free.
    expect(days[0].pm.soloCapable).toBe(2);
    expect(d.am.soloCapable).toBe(days[0].am.soloCapable);
    expect(soloIn(d.amBreakdown)).toBe(days[0].am.soloCapable);
    expect(soloIn(d.pmBreakdown)).toBe(days[0].pm.soloCapable);
    expect(d.amBreakdown.entries.filter((e) => e.category === "on_spa").length).toBe(
      days[0].am.consultantsOnSpa,
    );
  });

  it("ST8 is solo-capable in both views; ST5 and SAS are not", async () => {
    const d = await loadDayDetail(DATE);
    expect(cat(d.amBreakdown, "t8")).toBe("free_senior_trainee");
    expect(d.amBreakdown.entries.find((e) => e.staffId === "t8")?.countsToSolo).toBe(true);
    expect(cat(d.amBreakdown, "s1")).toBe("free_sas");
    expect(cat(d.amBreakdown, "t5")).toBe("on_excluded_duty");
  });

  it("people with no rota entry (or only an emergency list) are not rostered, not free", async () => {
    const d = await loadDayDetail(DATE);
    expect(cat(d.amBreakdown, "c3")).toBe("not_rostered");
    expect(cat(d.amBreakdown, "c4")).toBe("not_rostered");
    expect(cat(d.pmBreakdown, "u1")).toBe("free_other");
    expect(cat(d.amBreakdown, "t7")).toBe("on_leave");
  });

  it("emergency lists are flagged and not counted as planned demand", async () => {
    const { days } = await computeRobustness(DATE, DATE);
    const d = await loadDayDetail(DATE);
    expect(days[0].am.required).toBe(1);
    expect(d.sessions.find((s) => s.id === "ts3")?.emergency).toBe(true);
    expect(d.sessions.find((s) => s.id === "ts1")?.emergency).toBe(false);
  });
});

describe("duty_type_pool_rules — failure vs successful empty config", () => {
  it("a failed read is an error (Retry), never a number from built-in defaults", async () => {
    failing.add("duty_type_pool_rules");
    await expect(computeRobustness(DATE, DATE)).rejects.toThrow(
      /Duty categories couldn't be loaded/,
    );
    await expect(loadDayDetail(DATE)).rejects.toThrow(/Duty categories couldn't be loaded/);
  });

  it("a successful empty config uses the built-in categories and says so", async () => {
    db.duty_type_pool_rules = [];
    const r = await computeRobustness(DATE, DATE);
    expect(r.poolRulesSource).toBe("defaults");
    // Built-in: admin is excluded, spa is flex, theatre is a clinical list.
    expect(r.days[0].am.consultantsOnSpa).toBe(1);
    expect(r.days[0].am.soloCapable).toBe(1);
  });

  it("configured rules are reported as configured", async () => {
    expect((await computeRobustness(DATE, DATE)).poolRulesSource).toBe("configured");
  });

  it("other reads in the same calculations also fail loudly", async () => {
    failing.add("theatres");
    await expect(computeRobustness(DATE, DATE)).rejects.toThrow(/theatres/);
    failing.clear();
    failing.add("trainee_targets");
    await expect(loadDayDetail(DATE)).rejects.toThrow(/trainee_targets/);
    failing.clear();
    failing.add("leave_requests");
    await expect(loadDayDetail(DATE)).rejects.toThrow();
  });
});

describe("eligible recorded cover — overview, list report, day detail and simulations", () => {
  const leave = (staff_id: string, markers: Row = {}) => ({
    id: "test-leave",
    staff_id,
    type: "maternity",
    status: "approved",
    start_date: DATE,
    end_date: DATE,
    ...markers,
  });
  const check = async (am: number, pm: number) => {
    const base = (await computeRobustness(DATE, DATE)).days[0];
    const report = (await computeListCoverage(DATE, DATE))[0];
    const drill = await loadDayDetail(DATE);
    for (const [half, expected] of [
      ["am", am],
      ["pm", pm],
    ] as const) {
      expect(base[half].unfilled).toBe(expected);
      expect(report[half].unfilled).toBe(expected);
      expect(report[half].total).toBe(base[half].required);
      expect(report[half].soloCapable + report[half].supervised + report[half].unfilled).toBe(
        report[half].total,
      );
      expect(drill[half].unfilled).toBe(expected);
      expect(
        drill.sessions.filter((s) => !s.emergency && s.session === half && s.unfilled),
      ).toHaveLength(expected);
    }
    return { base, report, drill };
  };
  it("excludes a recorded list on full-day maternity leave, but shows the conflicting entry", async () => {
    db.leave_requests = [leave("c1")];
    const { drill } = await check(1, 0);
    expect(drill.sessions.find((s) => s.id === "ts1")?.assignments[0]).toMatchObject({
      staffName: "Synth c1",
      coverageConflict: "Overlaps approved leave",
    });
    expect(cat(drill.pmBreakdown, "c1")).toBe("on_leave");
  });
  it("half-day leave only affects the matching session", async () => {
    db.rota_assignments = [
      asn("aa", "c1", "am", "theatre", "ts1"),
      asn("pp", "c1", "pm", "theatre", "ts2"),
    ];
    db.leave_requests = [leave("c1", { half_day_end: "am" })];
    const { drill } = await check(1, 0);
    expect(
      drill.sessions.find((s) => s.id === "ts2")?.assignments[0].coverageConflict,
    ).toBeUndefined();
  });
  it("pending requests don't block cover", async () => {
    db.leave_requests = [leave("c1", { status: "pending" })];
    await check(0, 0);
  });
  it("fixed LTFT day removes the assignment as cover and explains why", async () => {
    db.profiles = db.profiles.map((p) => (p.id === "c1" ? { ...p, ltft_days_off: [0] } : p));
    const { drill } = await check(1, 0);
    expect(drill.sessions.find((s) => s.id === "ts1")?.assignments[0].coverageConflict).toBe(
      "Fixed LTFT non-working day",
    );
  });
  it("does not exclude a Monday assignment for a Tuesday LTFT day", async () => {
    db.profiles = db.profiles.map((p) => (p.id === "c1" ? { ...p, ltft_days_off: [1] } : p));
    await check(0, 0);
  });
  it("valid junior cover keeps the list occupied but does not replace solo-capable cover", async () => {
    db.leave_requests = [leave("c1")];
    db.rota_assignments = db.rota_assignments.filter((a) => a.id !== "a5");
    db.rota_assignments.push(asn("extra", "t5", "am", "theatre", "ts1"));
    const { report, drill } = await check(0, 0);
    expect(report.am).toMatchObject({ soloCapable: 0, supervised: 1, unfilled: 0 });
    expect(
      drill.sessions.find((s) => s.id === "ts1")?.assignments.filter((a) => !a.coverageConflict),
    ).toHaveLength(1);
  });
  it("a substitute active consultant preserves valid coverage", async () => {
    db.leave_requests = [leave("c1")];
    db.rota_assignments.push(asn("sub", "c3", "am", "theatre", "ts1"));
    const { report } = await check(0, 0);
    expect(report.am.soloCapable).toBe(1);
  });
  it("a mismatched AM/PM link cannot fill the other session", async () => {
    db.rota_assignments = [
      asn("wrong", "c1", "pm", "theatre", "ts1"),
      asn("valid", "t8", "pm", "theatre", "ts2"),
    ];
    const { drill } = await check(1, 0);
    expect(drill.sessions.find((s) => s.id === "ts1")?.assignments[0].coverageConflict).toMatch(
      /date and session/,
    );
  });
  it("unknown or inactive profiles do not provide eligible cover", async () => {
    db.profiles = db.profiles.map((p) => (p.id === "c1" ? { ...p, active: false } : p));
    db.rota_assignments.push(asn("unknown", "u1", "am", "theatre", "ts1"));
    const { drill } = await check(1, 0);
    expect(
      drill.sessions.find((s) => s.id === "ts1")?.assignments.map((a) => a.coverageConflict),
    ).toEqual(["No active staff profile", "Staff grade not verified"]);
  });
  it("configured clinical-list duties are handled identically in all reports", async () => {
    db.duty_type_pool_rules.push({ duty_type: "pain_clinic", category: "clinical_list" });
    db.rota_assignments = db.rota_assignments.map((a) =>
      a.id === "a1" ? { ...a, duty_type: "pain_clinic" } : a,
    );
    await check(0, 0);
  });
  it("named simulated absences remove assigned cover but do not change baseline", async () => {
    const sim = (await computeRobustness(DATE, DATE, [{ staffId: "c1" }])).days[0];
    expect(sim.am.unfilled).toBe(1);
    expect(sim.pm.unfilled).toBe(0);
    const base = await check(0, 0);
    expect(base.base.am.unfilled).toBe(0);
  });
  it("anonymous absence only subtracts from the free pool as documented", async () => {
    const sim = (await computeRobustness(DATE, DATE, [{ grade: "consultant", count: 1 }])).days[0];
    expect(sim.am.unfilled).toBe(0);
    expect(sim.pm.unfilled).toBe(0);
    expect(sim.pm.consultantsAvailable).toBe(1);
  });
});

describe("coherent report inputs", () => {
  it("home coverage and headroom are derived from one read per core table", async () => {
    const report = await computeCoverageReport(DATE, DATE);
    expect(report.days[0].am.unfilled).toBe(report.listCoverage[0].am.unfilled);
    expect(report.days[0].pm.unfilled).toBe(report.listCoverage[0].pm.unfilled);
    for (const table of [
      "profiles",
      "leave_requests",
      "theatre_sessions",
      "rota_assignments",
      "duty_type_pool_rules",
    ]) {
      expect(reads[table]).toBe(1);
    }
  });
  it("scenario and baseline share one input read and compare the same demand", async () => {
    const result = await computeRobustnessComparison(DATE, DATE, [{ staffId: "c1" }]);
    expect(result.base[0].am.required).toBe(result.scenario[0].am.required);
    expect(result.base[0].am.unfilled).toBe(0);
    expect(result.scenario[0].am.unfilled).toBe(1);
    expect(reads.rota_assignments).toBe(1);
    expect(reads.leave_requests).toBe(1);
  });
  it("day drilldown derives coverage and decoded assignments from a single read", async () => {
    const day = await loadDayDetail(DATE);
    expect(day.am.unfilled).toBe(
      day.sessions.filter((s) => s.session === "am" && !s.emergency && s.unfilled).length,
    );
    expect(reads.rota_assignments).toBe(1);
    expect(reads.profiles).toBe(1);
    expect(reads.leave_requests).toBe(1);
  });
});
