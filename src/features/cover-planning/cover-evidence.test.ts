import { describe, expect, it } from "vitest";
import {
  credentialEvidence,
  linkedSpecialty,
  reviewCandidates,
  type CoverEvidence,
} from "./cover-evidence";
import {
  groupDutyCommitments,
  groupByStaff,
  matrixCell,
  type MatrixDuty,
  type MatrixPerson,
  type MatrixLeave,
} from "./matrix";

const date = "2027-01-04",
  last = "2026-12-04";
const doctor = (id: string, grade = "consultant"): MatrixPerson => ({
  id,
  full_name: "Synthetic " + id,
  grade,
  ltft_days_off: [],
  start_date: null,
  rotation_end_date: null,
  training_level: null,
});
const original = doctor("original");
const target: MatrixDuty = {
  id: "target",
  staff_id: original.id,
  session_date: date,
  session: "am",
  duty_type: "theatre",
  role_on_list: "solo",
  theatre_session_id: "target-session",
};
const prior = (id: string, overrides: Partial<MatrixDuty> = {}): MatrixDuty => ({
  ...target,
  id: "past-" + id,
  staff_id: id,
  session_date: last,
  theatre_session_id: "past-session",
  ...overrides,
});
const evidence: CoverEvidence = {
  groups: [],
  history: [prior("a"), prior("a", { id: "duplicate" }), prior("b")],
  sessions: [
    {
      id: "target-session",
      session_date: date,
      session: "am",
      specialty_id: "specialty",
      theatre_id: "theatre",
    },
    {
      id: "past-session",
      session_date: last,
      session: "am",
      specialty_id: "specialty",
      theatre_id: "theatre",
    },
  ],
  specialties: [{ id: "specialty", name: "Synthetic specialty" }],
  requirements: [
    {
      id: "req",
      specialty_id: "specialty",
      competency_id: "comp",
      requirement: "required",
      applies_to_role: "solo",
    },
  ],
  competencies: [{ id: "comp", name: "Synthetic sign-off", active: true }],
  holdings: [
    {
      id: "holding",
      staff_id: "a",
      competency_id: "comp",
      level: "independent",
      granted_at: "2026-01-01",
      expires_at: date,
      revoked_at: null,
    },
  ],
  historyStart: "2026-10-01",
  historyEnd: "2027-01-02",
};
const base = {
  target,
  original,
  people: [original, doctor("a"), doctor("b"), doctor("c")],
  commitments: groupDutyCommitments([]),
  leave: groupByStaff<MatrixLeave>([]),
  evidence,
  verify: () => false,
};
describe("cover evidence comparison", () => {
  it("matches exact linked specialty and role, deduplicates historical slots and does not promote missing sign-off", () => {
    const [a, b, c] = reviewCandidates(base);
    expect(a).toMatchObject({
      person: { id: "a" },
      category: "review-first",
      priorSlots: 1,
      credential: { state: "matched" },
    });
    expect(b).toMatchObject({
      person: { id: "b" },
      category: "check",
      credential: { state: "missing" },
      priorSlots: 1,
    });
    expect(c).toMatchObject({ person: { id: "c" }, category: "check", priorSlots: 0 });
    expect(a.commitment).toMatch(/availability not confirmed/);
  });
  it("requires an independent sign-off on the target date, including grant, revocation and expiry", () => {
    const h = evidence.holdings[0];
    for (const overrides of [
      { level: "aware" },
      { level: "supervised" },
      { level: null },
      { expires_at: "2027-01-03" },
      { granted_at: "2027-01-05" },
      { revoked_at: date },
    ] as const) {
      expect(
        credentialEvidence(
          doctor("a"),
          target,
          { ...evidence, holdings: [{ ...h, ...overrides }] },
          "specialty",
        ).state,
      ).toBe("missing");
    }
    expect(
      credentialEvidence(doctor("a"), target, { ...evidence, requirements: [] }, "specialty").state,
    ).toBe("unknown");
    expect(
      credentialEvidence(doctor("a"), target, { ...evidence, competencies: [] }, "specialty").state,
    ).toBe("unknown");
  });
  it("never maps an unmatched session or role into positive history", () => {
    expect(
      linkedSpecialty(
        { ...target, session: "pm" },
        new Map(evidence.sessions.map((s) => [s.id, s])),
      ),
    ).toBeNull();
    const [a] = reviewCandidates({
      ...base,
      evidence: { ...evidence, history: [prior("a", { role_on_list: "supervised" })] },
    }).filter((c) => c.person.id === "a");
    expect(a).toMatchObject({ priorSlots: 0, category: "check" });
  });
  it("blocks review-first when source evidence or adjacent dates need checking", () => {
    for (const verifyDate of ["2027-01-03", date, "2027-01-05"])
      expect(
        reviewCandidates({ ...base, verify: (d) => d === verifyDate }).every(
          (c) => c.category !== "review-first",
        ),
      ).toBe(true);
  });
  it("treats attending/supervisor references as commitments without turning them into primary duty history", () => {
    const linked = {
      ...target,
      id: "linked",
      staff_id: "someone",
      supervisor_id: "a",
      attending_consultant_ids: ["a", "b"],
    };
    const commitments = groupDutyCommitments([linked]);
    expect(commitments.get("a")).toHaveLength(1);
    expect(
      matrixCell(doctor("a"), date, "am", commitments.get("a")!, [], () => false).label,
    ).toContain("linked");
    expect(
      reviewCandidates({ ...base, commitments }).find((c) => c.person.id === "a")?.category,
    ).toBe("conflict");
    const results = reviewCandidates({
      ...base,
      evidence: { ...evidence, history: [prior("someone", { attending_consultant_ids: ["a"] })] },
    });
    expect(results.find((c) => c.person.id === "a")?.priorSlots).toBe(0);
  });
  it("honours pending and approved half-day leave, prior night and subsequent early duty", () => {
    const leave: MatrixLeave = {
      id: "leave",
      staff_id: "a",
      start_date: date,
      end_date: date,
      half_day_start: "am",
      half_day_end: "am",
      status: "approved",
    };
    expect(
      reviewCandidates({ ...base, leave: groupByStaff([leave]) }).find((c) => c.person.id === "a")
        ?.category,
    ).toBe("conflict");
    expect(
      reviewCandidates({ ...base, leave: groupByStaff([{ ...leave, status: "pending" }]) }).find(
        (c) => c.person.id === "a",
      )?.category,
    ).toBe("check");
    const previousNight: MatrixDuty = {
      ...target,
      id: "night",
      staff_id: "a",
      session_date: "2027-01-03",
      session: "night",
    };
    expect(
      reviewCandidates({ ...base, commitments: groupDutyCommitments([previousNight]) }).find(
        (c) => c.person.id === "a",
      )?.category,
    ).toBe("check");
    const oncall: MatrixDuty = {
      ...target,
      duty_type: "icu_consultant_oncall",
      session: "night",
      theatre_session_id: null,
    };
    const history = [prior("a", { duty_type: oncall.duty_type, session: "night" })];
    const nextAm = { ...target, staff_id: "a", session_date: "2027-01-05" };
    expect(
      reviewCandidates({
        ...base,
        target: oncall,
        evidence: { ...evidence, history },
        commitments: groupDutyCommitments([nextAm]),
      }).find((c) => c.person.id === "a")?.category,
    ).toBe("check");
  });
  it("only matches the exact on-call role and slot; no inferred SHO/SpR substitution", () => {
    const oncall: MatrixDuty = {
      ...target,
      duty_type: "sho_oncall",
      session: "night",
      theatre_session_id: null,
    };
    const history = [
      prior("a", { duty_type: "registrar_oncall", session: "night" }),
      prior("b", { duty_type: "sho_oncall", session: "night" }),
      prior("c", { duty_type: "sho_oncall", session: "eve" }),
    ];
    const results = reviewCandidates({
      ...base,
      target: oncall,
      evidence: { ...evidence, history },
    });
    expect(results.find((c) => c.person.id === "a")?.priorSlots).toBe(0);
    expect(results.find((c) => c.person.id === "b")?.priorSlots).toBe(1);
    expect(results.find((c) => c.person.id === "b")?.credential.state).toBe("unknown");
    expect(results.find((c) => c.person.id === "c")?.priorSlots).toBe(0);
  });
  it("never promotes a different or unconfirmed current on-call group even with exact prior duty history", () => {
    const oncall: MatrixDuty = {
      ...target,
      duty_type: "sho_oncall",
      session: "night",
      theatre_session_id: null,
    };
    const history = ["a", "b", "c"].map((id) =>
      prior(id, { duty_type: "sho_oncall", session: "night" }),
    );
    const groups = [
      { staff_id: "a", duty_date: date, duty_group: "sho_oncall" as const },
      { staff_id: "b", duty_date: date, duty_group: "registrar_oncall" as const },
    ];
    const results = reviewCandidates({
      ...base,
      target: oncall,
      evidence: { ...evidence, history, groups },
    });
    expect(results.find((c) => c.person.id === "a")).toMatchObject({
      category: "review-first",
      groupEvidence: "Exact group confirmed for this date",
    });
    expect(results.find((c) => c.person.id === "b")?.category).toBe("conflict");
    expect(results.find((c) => c.person.id === "c")?.category).toBe("check");
  });
  it("keeps a same-day commitment out of Review first even when the target slot is blank", () => {
    const oncall: MatrixDuty = {
      ...target,
      duty_type: "icu_consultant_oncall",
      session: "pm",
      theatre_session_id: null,
    };
    const history = [prior("a", { duty_type: oncall.duty_type, session: "pm" })];
    const args = { ...base, target: oncall, evidence: { ...evidence, history } };
    expect(reviewCandidates(args).find((c) => c.person.id === "a")?.category).toBe("review-first");
    expect(
      reviewCandidates({
        ...args,
        commitments: groupDutyCommitments([{ ...target, staff_id: "a", session: "am" }]),
      }).find((c) => c.person.id === "a"),
    ).toMatchObject({
      category: "check",
      commitment: "No entry in target slot; other duty on this date",
    });
  });
  it("marks a recorded departure as a conflict on the target date", () => {
    const a = { ...doctor("a"), left_at: "2027-01-03" };
    expect(reviewCandidates({ ...base, people: [original, a] })[0].category).toBe("conflict");
  });
  it("does not promote a junior trainee to solo cover despite matching history and sign-off", () => {
    const a = { ...doctor("a", "trainee"), training_level: "ST3" };
    expect(reviewCandidates({ ...base, people: [original, a] })[0]).toMatchObject({
      gradeMatch: false,
      category: "check",
    });
  });
});
