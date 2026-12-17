import { describe, it, expect } from "vitest";
import {
  findSupervisionReviewItems,
  isSeniorRotaGrade,
  type InvestigateAssignment,
  type InvestigateProfile,
  type InvestigateTheatreSession,
} from "./solo-investigate";

/* ---------- shared fixtures ---------- */

const profiles = new Map<string, InvestigateProfile>([
  ["cons-1", { id: "cons-1", grade: "consultant", full_name: "Dr Consultant One" }],
  ["cons-2", { id: "cons-2", grade: "consultant", full_name: "Dr Consultant Two" }],
  ["sas-1", { id: "sas-1", grade: "sas", full_name: "Dr SAS One" }],
  ["train-1", { id: "train-1", grade: "trainee", full_name: "Dr Trainee One" }],
  ["train-2", { id: "train-2", grade: "trainee", full_name: "Dr Trainee Two" }],
  ["other-1", { id: "other-1", grade: "anp", full_name: "Nurse One" }],
]);

const base = {
  session_date: "2026-06-01",
  session: "am",
  role_on_list: "solo",
  duty_type: "theatre",
  locally_modified: false,
  source: "clwrota",
} as const;

function a(
  id: string,
  staff_id: string,
  theatre_session_id: string | null,
  overrides: Partial<InvestigateAssignment> = {},
): InvestigateAssignment {
  return { id, staff_id, theatre_session_id, ...base, ...overrides };
}

/* ---------- unit: helper ---------- */

describe("isSeniorRotaGrade", () => {
  it("treats consultant and sas as supervisor-capable", () => {
    expect(isSeniorRotaGrade("consultant")).toBe(true);
    expect(isSeniorRotaGrade("sas")).toBe(true);
  });
  it("treats other / missing grades as not supervisor-capable", () => {
    expect(isSeniorRotaGrade("trainee")).toBe(false);
    expect(isSeniorRotaGrade("anp")).toBe(false);
    expect(isSeniorRotaGrade(null)).toBe(false);
    expect(isSeniorRotaGrade(undefined)).toBe(false);
  });
});

/* ---------- unit: category 1 (consultant/SAS on same session) ---------- */

describe("findSupervisionReviewItems — category 1: consultant/SAS on same session", () => {
  it("flags a trainee solo when a consultant is on the same theatre_session", () => {
    const assignments = [a("a1", "cons-1", "ts-1"), a("a2", "train-1", "ts-1")];
    const out = findSupervisionReviewItems({
      assignments,
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(1);
    const c = out[0];
    expect(c.assignment_id).toBe("a2");
    expect(c.category).toBe("consultant_or_sas_on_session");
    expect(c).not.toHaveProperty("proposed_supervisor_id");
    expect(c.staff_name).toBe("Dr Trainee One");
  });

  it("returns a single finding when two senior peers are on the same session", () => {
    const out = findSupervisionReviewItems({
      assignments: [
        a("a1", "cons-1", "ts-1"),
        a("a2", "cons-2", "ts-1"),
        a("a3", "train-1", "ts-1"),
      ],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(1);
    expect(out[0]).not.toHaveProperty("proposed_supervisor_id");
  });

  it("flags a trainee solo when only an SAS doctor is on the same session", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "sas-1", "ts-1"), a("a2", "train-1", "ts-1")],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(1);
    expect(out[0].reason).toMatch(/SAS/);
    expect(out[0]).not.toHaveProperty("proposed_supervisor_id");
  });

  it("does NOT flag when no consultant/SAS shares the session", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", "ts-1"), a("a2", "other-1", "ts-1")],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(0);
  });

  it("does NOT flag a non-trainee solo even if a consultant is on the session", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "cons-1", "ts-1"), a("a2", "other-1", "ts-1")],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(0);
  });

  it("does NOT flag locally_modified rows (manual override is sacred)", () => {
    const out = findSupervisionReviewItems({
      assignments: [
        a("a1", "cons-1", "ts-1"),
        a("a2", "train-1", "ts-1", { locally_modified: true }),
      ],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(0);
  });

  it("does NOT flag rows whose role_on_list is not 'solo'", () => {
    const out = findSupervisionReviewItems({
      assignments: [
        a("a1", "cons-1", "ts-1"),
        a("a2", "train-1", "ts-1", { role_on_list: "supervised" }),
      ],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(0);
  });
});

/* ---------- unit: category 2 (unmatched theatre solo) ---------- */

describe("findSupervisionReviewItems — category 2: unmatched_theatre_solo", () => {
  it("flags a trainee theatre row with no theatre_session_id, review-only", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", null, { duty_type: "theatre" })],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe("unmatched_theatre_solo");
  });

  it("does NOT flag non-theatre duties (admin, leave, etc.) with no session id", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", null, { duty_type: "admin_session" })],
      profilesById: profiles,
      theatreSessionsById: new Map(),
    });
    expect(out).toHaveLength(0);
  });
});

/* ---------- unit: category 3 (non-training label) ---------- */

describe("findSupervisionReviewItems — category 3: non_training_label", () => {
  const ts = new Map<string, InvestigateTheatreSession>([
    ["ts-off", { id: "ts-off", specialty_name: "Off Day", surgical_consultant: null, notes: null }],
    [
      "ts-avail",
      { id: "ts-avail", specialty_name: null, surgical_consultant: "Available", notes: null },
    ],
    [
      "ts-real",
      {
        id: "ts-real",
        specialty_name: "Orthopaedics",
        surgical_consultant: "Mr Bone",
        notes: null,
      },
    ],
    [
      "ts-custom",
      { id: "ts-custom", specialty_name: "Teaching", surgical_consultant: null, notes: null },
    ],
  ]);

  it("flags a solo trainee on a session whose specialty looks like 'Off Day'", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", "ts-off")],
      profilesById: profiles,
      theatreSessionsById: ts,
    });
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe("non_training_label");
  });

  it("flags a solo trainee on a session marked 'Available' in surgical_consultant", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", "ts-avail")],
      profilesById: profiles,
      theatreSessionsById: ts,
    });
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe("non_training_label");
  });

  it("respects extraNonWorkingTokens configured by coordinators", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", "ts-custom")],
      profilesById: profiles,
      theatreSessionsById: ts,
      extraNonWorkingTokens: ["teaching"],
    });
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe("non_training_label");
  });

  it("does NOT flag a real clinical session label", () => {
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "train-1", "ts-real")],
      profilesById: profiles,
      theatreSessionsById: ts,
    });
    expect(out).toHaveLength(0);
  });

  it("non_training_label takes precedence over consultant-on-session", () => {
    // Even if a consultant is also on the off-day placeholder row, the
    // label is the dominant signal — the row should not be auto-converted.
    const out = findSupervisionReviewItems({
      assignments: [a("a1", "cons-1", "ts-off"), a("a2", "train-1", "ts-off")],
      profilesById: profiles,
      theatreSessionsById: ts,
    });
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe("non_training_label");
  });
});

/* ---------- integration: mixed batches end-to-end ---------- */

describe("findSupervisionReviewItems — integration: mixed realistic batch", () => {
  const ts = new Map<string, InvestigateTheatreSession>([
    ["ts-ortho-am", { id: "ts-ortho-am", specialty_name: "Orthopaedics" }],
    ["ts-gen-pm", { id: "ts-gen-pm", specialty_name: "General Surgery" }],
    ["ts-off", { id: "ts-off", specialty_name: "Off Day" }],
    ["ts-ent", { id: "ts-ent", specialty_name: "ENT" }],
  ]);

  const assignments: InvestigateAssignment[] = [
    // Consultant and trainee share the orthopaedics list.
    a("ax1", "cons-1", "ts-ortho-am", { session: "am" }),
    a("ax2", "train-1", "ts-ortho-am", { session: "am" }),
    // SAS doctor and trainee share the general surgery list.
    a("ax3", "sas-1", "ts-gen-pm", { session: "pm" }),
    a("ax4", "train-2", "ts-gen-pm", { session: "pm", role_on_list: "unconfirmed" }),
    // 3) trainee solo, no session id — unmatched_theatre_solo
    a("ax5", "train-1", null, { session: "am", session_date: "2026-06-02" }),
    // 4) trainee solo on Off Day label — non_training_label
    a("ax6", "train-2", "ts-off", { session: "am", session_date: "2026-06-03" }),
    // 5) trainee solo on a real ENT list with no supervisor — legitimate, no flag
    a("ax7", "train-1", "ts-ent", { session: "pm", session_date: "2026-06-04" }),
    // 6) trainee supervised already — never flagged
    a("ax8", "train-2", "ts-ent", { role_on_list: "supervised" }),
    // 7) locally_modified solo trainee with consultant on same session — never flagged
    a("ax9", "cons-2", "ts-ortho-am", { session_date: "2026-06-05" }),
    a("ax10", "train-1", "ts-ortho-am", { session_date: "2026-06-05", locally_modified: true }),
  ];

  const findings = findSupervisionReviewItems({
    assignments,
    profilesById: profiles,
    theatreSessionsById: ts,
  });

  it("returns exactly the four expected review items", () => {
    const summary = findings.map((c) => `${c.assignment_id}:${c.category}`).sort();
    expect(summary).toEqual([
      "ax2:consultant_or_sas_on_session",
      "ax4:consultant_or_sas_on_session",
      "ax5:unmatched_theatre_solo",
      "ax6:non_training_label",
    ]);
  });

  it("offers review findings without a suggested supervisor or bulk change", () => {
    for (const finding of findings) {
      expect(finding).not.toHaveProperty("proposed_supervisor_id");
      expect(finding).not.toHaveProperty("auto_applicable");
    }
  });

  it("never flags locally_modified rows even in a mixed batch", () => {
    expect(findings.find((c) => c.assignment_id === "ax10")).toBeUndefined();
  });

  it("never flags rows that are already supervised", () => {
    expect(findings.find((c) => c.assignment_id === "ax8")).toBeUndefined();
  });
});
