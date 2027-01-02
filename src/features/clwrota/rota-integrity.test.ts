/**
 * Runs the real ICU check, ICU jobs, rota import and staff import against an
 * in-memory database and a stubbed feed. Every name, ID and date is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type FakeDb, type Row } from "@/test-utils/fake-db";

let db: FakeDb;
let feed: string;
let feedError: string | null = null;

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (t: string) => db.from(t),
    rpc: () => db.rpc(),
  },
}));
vi.mock("./settings.functions", () => ({ getEnv: () => ({ apiKey: "synthetic" }) }));
vi.mock("./parsing", async (orig) => ({
  ...(await orig<typeof import("./parsing")>()),
  fetchReportRaw: vi.fn(async () => {
    if (feedError) throw new Error(feedError);
    return feed;
  }),
}));

import { verifyIcuWindow } from "@/features/analytics/icu-verify.server";
import { runIcuSyncJob } from "@/features/analytics/icu-sync-job.server";
import { runIcuWeeklyAuditJob } from "@/features/analytics/icu-weekly-job.server";
import { performRotaSync, performStaffSync } from "./sync.functions";

const D1 = "2031-01-13";
const D2 = "2031-01-14";

const profile = (id: string, ext: string, grade: string, over: Row = {}): Row => ({
  id,
  clwrota_external_id: ext,
  grade,
  training_level: grade === "trainee" ? "ST4" : null,
  email: `${id}@example.test`,
  full_name: `Dr ${id} Synthetic`,
  active: true,
  left_at: null,
  ...over,
});

const stored = (id: string, staff: string, date: string, session: string, over: Row = {}): Row => ({
  id,
  staff_id: staff,
  session_date: date,
  session,
  duty_type: "icu_ct2_plus",
  source: "clwrota",
  locally_modified: false,
  attending_consultant_ids: [staff],
  clwrota_external_id: `${id}-key`,
  ...over,
});

const feedRow = (
  ext: string | null,
  date: string,
  session: string,
  place: string,
  over: Row = {},
) => ({
  date,
  session: { rota_label: session },
  person: ext ? { local_id: ext } : {},
  place: { name: place },
  ...over,
});
const icuRow = (ext: string, date: string, session = "AM") =>
  feedRow(ext, date, session, "Intensive care ward");

beforeEach(() => {
  feedError = null;
  process.env["CLWROTA_API_KEY"] = "synthetic";
  db = createFakeDb({
    clwrota_sync_state: [
      {
        id: 1,
        rota_report_url: "https://feed.example/rota.json?start_date=x&end_date=y",
        staff_report_url: "https://feed.example/staff.json",
        sync_days_back: 30,
        sync_days_ahead: 120,
      },
    ],
    duty_type_mappings: [
      {
        duty_type: "icu_ct2_plus",
        pattern: "intensive care",
        match_type: "substring",
        grade_filter: null,
        trainee_seniority_filter: null,
        priority: 10,
        active: true,
      },
      {
        duty_type: "teaching",
        pattern: "tutorial",
        match_type: "substring",
        grade_filter: null,
        trainee_seniority_filter: null,
        priority: 20,
        active: true,
      },
      {
        duty_type: "spa",
        pattern: "spa",
        match_type: "word",
        grade_filter: null,
        trainee_seniority_filter: null,
        priority: 30,
        active: true,
      },
    ],
    profiles: [
      profile("cons", "10", "consultant"),
      profile("sas", "20", "sas"),
      profile("reg", "30", "trainee"),
      profile("gone", "40", "consultant", { active: false }),
    ],
    theatres: [{ id: "th-ds", name: "Day Surgery" }],
  });
});

const rota = () => db.rows("rota_assignments").map((r) => ({ ...r }));
const rotaWrites = () => db.writes.filter((w) => w.table === "rota_assignments");
const deletes = () => db.writes.filter((w) => w.op === "delete");

describe("ICU check is comparison only", () => {
  const seed = () => {
    db.rows("rota_assignments").push(
      stored("a1", "cons", D1, "am"),
      // Not in this download, not locally edited: used to be deleted.
      stored("a2", "sas", D1, "am"),
      stored("a3", "reg", D1, "pm", { duty_type: "icu_trainee" }),
      stored("a4", "cons", D2, "pm", { locally_modified: true }),
    );
    db.rows("icu_detection_matches").push({
      id: "t-old",
      staff_id: "sas",
      session_date: D1,
      session: "am",
      detected_at: "2030-01-01T00:00:00Z",
    });
  };

  it("reports extra and missing keys and leaves every duty and old record in place", async () => {
    seed();
    const before = rota();
    // Same number of sessions, different people and halves.
    feed = JSON.stringify([
      icuRow("10", D1),
      icuRow("10", D2, "AM"),
      icuRow("20", D2),
      icuRow("40", D2),
    ]);
    const result = await verifyIcuWindow({ startIso: D1, endIso: D2 });
    expect(rota()).toEqual(before);
    expect(rotaWrites()).toEqual([]);
    expect(deletes()).toEqual([]);
    expect(result.diverged).toBe(true);
    expect(result.extraInAudit.map((e) => [e.staffId, e.note])).toEqual([
      ["sas", undefined],
      ["cons", "edited in the app"],
    ]);
    expect(result.missingFromAudit).toHaveLength(3);
    expect(result.unseenTraceCount).toBe(1);
    expect(db.rows("icu_detection_matches").some((t) => t["id"] === "t-old")).toBe(true);
    // Exactly matched inactive consultant: kept as evidence and flagged.
    expect(result.needsConfirmation.map((k) => k.staffId)).toEqual(["gone"]);
  });

  it("equal counts with different sessions are still a divergence", async () => {
    db.rows("rota_assignments").push(stored("a1", "cons", D1, "am"));
    feed = JSON.stringify([icuRow("10", D2)]);
    const result = await verifyIcuWindow({ startIso: D1, endIso: D2 });
    expect([result.sourceCount, result.auditCount, result.diverged]).toEqual([1, 1, true]);
  });

  it("does not attribute a conflicting ID by name or email, and says coverage is unverified", async () => {
    feed = JSON.stringify([
      icuRow("10", D1),
      feedRow("999", D1, "PM", "Intensive care ward", {
        person: { local_id: "999", email: "cons@example.test", rota_name: "Dr cons Synthetic" },
      }),
    ]);
    const result = await verifyIcuWindow({ startIso: D1, endIso: D2 });
    expect(result.coverageVerified).toBe(false);
    expect(result.unverified).toEqual({ rows: 1, dates: [D1], reasons: { conflicting_id: 1 } });
    expect(result.sourceCount).toBe(1);
  });

  it.each([
    ["an empty download", "[]"],
    ["an unreadable download", '{"unexpected":true}'],
  ])("fails on %s without touching anything", async (_label, body) => {
    seed();
    const before = rota();
    feed = body;
    await expect(verifyIcuWindow({ startIso: D1, endIso: D2 })).rejects.toThrow();
    expect(rota()).toEqual(before);
    expect(db.writes).toEqual([]);
  });

  it("fails when staff records cannot be read", async () => {
    feed = JSON.stringify([icuRow("10", D1)]);
    db.failures["profiles:select"] = "synthetic read failure";
    await expect(verifyIcuWindow({ startIso: D1, endIso: D2 })).rejects.toThrow(/synthetic/);
  });
});

describe("ICU run records do not claim success they did not have", () => {
  const state = () => {
    db.rows("icu_sync_state").push({ id: 1, enabled: true, slice_days: 3 });
    feed = JSON.stringify([icuRow("10", D1)]);
    vi.useFakeTimers({ now: new Date(`${D1}T06:00:00Z`), toFake: ["Date"] });
  };
  const runs = () => db.rows("icu_sync_runs");

  it("evidence that will not save is a failed run", async () => {
    state();
    db.failures["icu_detection_matches:upsert"] = "synthetic write failure";
    const result = await runIcuSyncJob();
    expect(result.status).toBe("failed");
    expect(runs()).toEqual([
      expect.objectContaining({ ok: false, traces_written: 0, source_count: 1 }),
    ]);
    vi.useRealTimers();
  });

  it("a fetch failure is recorded by the daily and the weekly job", async () => {
    state();
    db.rows("icu_audit_job_state").push({ id: 1, enabled: true, slice_days: 14 });
    feedError = "synthetic outage";
    expect((await runIcuSyncJob()).status).toBe("failed");
    expect((await runIcuWeeklyAuditJob({ force: true })).status).toBe("failed");
    expect(runs().map((r) => r["ok"])).toEqual([false, false]);
    vi.useRealTimers();
  });

  it("unattributed rows make the run not ok, and a failed history read stops the job", async () => {
    state();
    feed = JSON.stringify([icuRow("10", D1), icuRow("999", D1, "PM")]);
    await runIcuSyncJob();
    expect(runs()[0]).toMatchObject({ ok: false, error: expect.stringContaining("Not fully") });
    db.failures["icu_sync_runs:select"] = "synthetic history failure";
    await expect(runIcuSyncJob()).rejects.toThrow(/synthetic history/);
    vi.useRealTimers();
  });
});

describe("rota import", () => {
  const run = () => performRotaSync({ from: D1, to: D2 });

  it("keeps the stored duty when the row's ID cannot be trusted, and records partial coverage", async () => {
    // An ST1-style row whose ID nobody holds, carrying a consultant's email.
    db.rows("rota_assignments").push(
      stored("s1", "sas", D1, "am", { clwrota_external_id: `777|${D1}|AM` }),
    );
    feed = JSON.stringify([
      feedRow("777", D1, "AM", "Intensive care ward", {
        person: { local_id: "777", email: "sas@example.test" },
      }),
      // The slot holder's own different duty must not evict the held one.
      feedRow("20", D1, "AM", "Day Surgery", { id: "row-sas-ds" }),
      icuRow("10", D1),
    ]);
    const result = await run();
    expect(deletes()).toEqual([]);
    expect(db.rows("rota_assignments").find((r) => r["id"] === "s1")).toMatchObject({
      staff_id: "sas",
      duty_type: "icu_ct2_plus",
    });
    expect(result.warnings.map((w) => w.label)).toEqual(
      expect.arrayContaining(["Duties held for identity review", "Import not fully verified"]),
    );
    expect(db.rows("clwrota_sync_windows")).toEqual([
      expect.objectContaining({ outcome: "partial" }),
    ]);
    expect(result.ok).toBe(false);
    expect(db.rows("clwrota_sync_state")[0]).toMatchObject({ last_status: "rota_partial" });
    expect(db.rows("clwrota_sync_state")[0]?.["last_successful_rota_sync_at"]).toBeUndefined();
    expect(db.rows("clwrota_sync_metrics")).toEqual([
      expect.objectContaining({
        ok: false,
        rows_failed: 1,
        notes: expect.stringContaining("Import not fully verified"),
      }),
    ]);
  });

  it("does not advance a previous clean timestamp on a partial run and recovers on a later clean import", async () => {
    const prior = "2030-01-01T00:00:00Z";
    db.rows("clwrota_sync_state")[0]["last_successful_rota_sync_at"] = prior;
    feed = JSON.stringify([icuRow("10", D1), icuRow("999", D2)]);
    expect((await run()).ok).toBe(false);
    expect(db.rows("clwrota_sync_state")[0]?.["last_successful_rota_sync_at"]).toBe(prior);
    feed = JSON.stringify([icuRow("10", D1), icuRow("10", D2)]);
    expect((await run()).ok).toBe(true);
    expect(db.rows("clwrota_sync_state")[0]?.["last_successful_rota_sync_at"]).not.toBe(prior);
    expect(db.rows("clwrota_sync_windows").map((r) => r["outcome"])).toEqual(["partial", "ok"]);
    expect(db.rows("clwrota_sync_metrics").map((r) => r["ok"])).toEqual([false, true]);
  });

  it("reports an internal date gap as partial without deleting a duty on that date", async () => {
    db.rows("rota_assignments").push(stored("held", "sas", D2, "am"));
    feed = JSON.stringify([icuRow("10", D1), icuRow("10", "2031-01-15")]);
    const result = await performRotaSync({ from: D1, to: "2031-01-15" });
    expect(result.ok).toBe(false);
    expect(result.warnings.map((w) => w.label)).toContain("Import date gaps");
    expect(db.rows("clwrota_sync_windows")).toEqual([
      expect.objectContaining({ outcome: "partial", write_errors: 1 }),
    ]);
    expect(db.rows("clwrota_sync_metrics")).toEqual([
      expect.objectContaining({ ok: false, notes: expect.stringContaining("Import date gaps") }),
    ]);
    expect(db.rows("rota_assignments").find((r) => r["id"] === "held")).toBeDefined();
  });

  it("stores an exact match to an inactive person and asks for confirmation, changing nothing else", async () => {
    feed = JSON.stringify([
      feedRow("40", D1, "AM", "Intensive care ward", {
        // Reused email and name of an active colleague: the ID still wins.
        person: { local_id: "40", email: "cons@example.test", rota_name: "Dr cons Synthetic" },
      }),
    ]);
    const result = await run();
    expect(rota()).toEqual([expect.objectContaining({ staff_id: "gone" })]);
    expect(result.warnings.map((w) => w.label)).toContain("Coordinator confirmation needed");
    expect(db.rows("profiles").find((p) => p["id"] === "gone")?.["active"]).toBe(false);
  });

  it("takes the night role from the place, not the grade, on the starting date", async () => {
    feed = JSON.stringify([
      feedRow("30", D1, "Night", "SHO on call", {
        place_category: { name: "Oncall" },
        role: { name: "Registrar" },
        start_time: `${D1}T20:00:00+00:00`,
        end_time: `${D2}T08:00:00+00:00`,
      }),
    ]);
    await run();
    expect(rota()).toEqual([
      expect.objectContaining({ session_date: D1, session: "night", duty_type: "sho_oncall" }),
    ]);
  });

  it("keeps the losing row of two duties in one half, even with separate source IDs", async () => {
    feed = JSON.stringify([
      feedRow("10", D1, "PM", "Day Surgery", { id: "row-list" }),
      feedRow("10", D1, "PM", "Seminar room", { id: "row-teach", slot_titles: "Tutorial" }),
    ]);
    await run();
    expect(rota()).toEqual([expect.objectContaining({ duty_type: "teaching" })]);
    const details = db.rows("rota_assignment_source_details");
    expect(details[0]?.["collapsed_rows"]).toEqual([
      expect.objectContaining({ duty_type: "theatre", place_name: "Day Surgery" }),
    ]);
  });
});

describe("staff import", () => {
  it("does not overwrite a CLWRota ID or move an email", async () => {
    feed = JSON.stringify([
      { local_id: "888", email: "sas@example.test", rota_name: "Dr sas Synthetic", grade: "ST1" },
      { local_id: "10", email: "moved@example.test", rota_name: "Dr cons Synthetic" },
    ]);
    const result = await performStaffSync();
    const byId = (id: string) => db.rows("profiles").find((p) => p["id"] === id);
    expect(byId("sas")).toMatchObject({ clwrota_external_id: "20", grade: "sas" });
    expect(byId("cons")).toMatchObject({ email: "cons@example.test" });
    expect(db.rows("profiles")).toHaveLength(4);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      expect.stringContaining("different CLWRota ID"),
      expect.stringContaining("email differs"),
    ]);
  });
});
