import { describe, expect, it } from "vitest";
import { computeTraineeMetrics, type MetricAssignment } from "./trainee-metrics";

describe("computeTraineeMetrics for unconfirmed supervision", () => {
  const specSession = new Map<string, string | null>();
  const specNames = new Map<string, string>();

  const baseAssignment = (overrides: Partial<MetricAssignment> = {}): MetricAssignment => ({
    role_on_list: "solo",
    session: "am",
    duty_type: "theatre",
    theatre_session_id: "ts-1",
    session_date: "2025-06-02",
    ...overrides,
  });

  it("counts a shared list as exposure while leaving supervision unconfirmed", () => {
    const assignments = [
      baseAssignment({ theatre_session_id: "ts-with-consultant" }),
      baseAssignment({ theatre_session_id: "ts-genuinely-alone", session_date: "2025-06-03" }),
    ];
    const supervisorSessionIds = new Set<string>(["ts-with-consultant"]);

    const m = computeTraineeMetrics(
      assignments,
      "2025-01-01",
      specSession,
      specNames,
      new Date("2025-06-10").getTime(),
      null,
      false,
      false, // senior — not junior
      supervisorSessionIds,
    );

    expect(m.soloLists).toBe(1);
    expect(m.supervisedLists).toBe(0);
    expect(m.unconfirmedDaytimeLists).toBe(1);
    expect(m.soloDaytimeLists).toBe(1);
    expect(m.confirmedDaytimeLists).toBe(1);
    expect(m.warnings).toContainEqual(
      expect.objectContaining({
        code: "low_real_list_count",
        message: expect.stringMatching(/Only 1 daytime list/),
      }),
    );
    expect(m.totalClinical).toBe(2);
  });

  it("leaves senior counts unchanged when no supervisor set is supplied", () => {
    const assignments = [
      baseAssignment({ theatre_session_id: "ts-a" }),
      baseAssignment({ theatre_session_id: "ts-b", session_date: "2025-06-03" }),
    ];

    const m = computeTraineeMetrics(
      assignments,
      "2025-01-01",
      specSession,
      specNames,
      new Date("2025-06-10").getTime(),
      null,
      false,
      false,
    );

    expect(m.soloLists).toBe(2);
    expect(m.supervisedLists).toBe(0);
  });

  it("shows no solo percentage when a junior trainee has only an unconfirmed role", () => {
    const assignments = [baseAssignment()];
    const m = computeTraineeMetrics(
      assignments,
      "2025-01-01",
      specSession,
      specNames,
      new Date("2025-06-10").getTime(),
      null,
      false,
      true, // junior
      null,
    );
    expect(m.soloLists).toBe(0);
    expect(m.supervisedLists).toBe(0);
    expect(m.soloDaytimePct).toBeNull();
    expect(m.totalClinical).toBe(1);
  });

  it("preserves a locally confirmed role and counts new unconfirmed imports as exposure", () => {
    const m = computeTraineeMetrics(
      [
        baseAssignment({ locally_modified: true }),
        baseAssignment({ role_on_list: "supervised" }),
        baseAssignment({ role_on_list: "unconfirmed" }),
      ],
      null,
      specSession,
      specNames,
      0,
      null,
      false,
      true,
      new Set(["ts-1"]),
    );
    expect(m).toMatchObject({
      soloLists: 1,
      supervisedLists: 1,
      unconfirmedDaytimeLists: 1,
      confirmedDaytimeLists: 2,
      soloDaytimePct: 50,
      totalClinical: 3,
    });
  });
});
