import { describe, expect, it } from "vitest";
import {
  buildReviewDays,
  digestDays,
  REVIEW_DAYS,
  type OwnDutyRow,
  type OwnProfile,
} from "./model";
import type { MatrixLeave } from "@/features/cover-planning/matrix";
import { compareReview, markReviewed, parseBaseline } from "./review-storage";
const me = "11111111-1111-1111-1111-111111111111",
  other = "22222222-2222-2222-2222-222222222222",
  today = "2027-01-04";
const now = Date.parse("2027-01-04T12:00:00Z");
const profile: OwnProfile = {
  grade: "trainee",
  start_date: "2026-08-01",
  rotation_end_date: "2027-02-01",
  ltft_days_off: [],
};
const duty = (p: Partial<OwnDutyRow> = {}): OwnDutyRow => ({
  id: "d",
  staff_id: me,
  supervisor_id: null,
  attending_consultant_ids: [],
  session_date: today,
  session: "am",
  duty_type: "theatre",
  role_on_list: "supervised",
  theatre_session_id: "list",
  list: {
    id: "list",
    session_date: today,
    session: "am",
    theatre: { name: "Theatre 1" },
    specialty: { name: "ENT" },
  },
  ...p,
});
const leave = (p: Partial<MatrixLeave> = {}): MatrixLeave => ({
  id: "l",
  staff_id: me,
  start_date: today,
  end_date: today,
  half_day_start: "pm",
  half_day_end: "pm",
  status: "approved",
  ...p,
});
const days = (rows: OwnDutyRow[] = [], leaves: MatrixLeave[] = [], p = profile) =>
  buildReviewDays(rows, leaves, p, me, today);
const digests = async (rows: OwnDutyRow[] = []) => digestDays(days(rows), me);
describe("own rota review model", () => {
  it("includes only explicit primary, attending and supervisor links; distinguishes roles", () => {
    const r = days([
      duty(),
      duty({ id: "linked", staff_id: other, attending_consultant_ids: [me], role_on_list: "solo" }),
      duty({ id: "supervision", staff_id: other, supervisor_id: me }),
    ])[0];
    expect(r.slots.am.map((x) => x.relationship)).toEqual(
      expect.arrayContaining(["Primary · supervised", "Named attending", "Named supervisor"]),
    );
    expect(
      r.slots.am.find((x) => x.relationship === "Named attending")?.relationship,
    ).not.toContain("solo");
    expect(() => days([duty({ staff_id: other })])).toThrow(/unrelated/);
    expect(() => days([], [leave({ staff_id: other })])).toThrow(/unrelated/);
  });
  it("deduplicates import-generated IDs, detects semantic differences and excludes labels from fingerprints", async () => {
    const original = await digests([duty()]);
    expect(await digests([duty({ id: "new" }), duty()])).toEqual(original);
    const updated = await digests([duty({ role_on_list: "solo" })]);
    expect(updated[0].slots.am).not.toBe(original[0].slots.am);
    expect(JSON.stringify(original)).not.toMatch(/Theatre 1|ENT|supervised|list/);
    expect(original).toHaveLength(REVIEW_DAYS);
  });
  it("does not use mismatched linked list details and exposes source check", () => {
    const r = days([duty({ list: { ...duty().list!, session: "pm" } })])[0];
    expect(r.slots.am[0].label).toBe("Theatre");
    expect(r.concerns).toContainEqual(expect.objectContaining({ kind: "list", slot: "am" }));
  });
  it("checks exact half-day leave, pending requests and LTFT patterns", () => {
    expect(days([duty()], [leave()])[0].concerns).toEqual([]);
    const r = days(
      [duty()],
      [leave({ half_day_start: "am", half_day_end: "am", status: "pending" })],
      { ...profile, ltft_days_off: [0] },
    )[0];
    expect(r.concerns.map((c) => c.kind)).toEqual(
      expect.arrayContaining(["pending-leave", "pattern"]),
    );
    expect(r.approvedHalves).toEqual([]);
    expect(r.pendingHalves).toEqual(["am"]);
  });
  it("checks prior night continuation, next morning leave and AM duty without claiming timing", () => {
    const night = duty({
      id: "night",
      session_date: "2027-01-03",
      session: "night",
      duty_type: "sho_oncall",
      theatre_session_id: null,
      list: null,
    });
    const r = days([night, duty()], [leave({ half_day_start: "am", half_day_end: "am" })])[0];
    expect(r.nightEnding).toBe(true);
    expect(r.concerns.map((x) => x.kind)).toEqual(
      expect.arrayContaining(["approved-leave", "night"]),
    );
    expect(r.slots.night).toEqual([]);
    const later = days(
      [{ ...night, session_date: today }],
      [
        leave({
          start_date: "2027-01-05",
          end_date: "2027-01-05",
          half_day_end: "am",
          half_day_start: "am",
        }),
      ],
    )[0];
    expect(later.concerns.find((c) => c.kind === "approved-leave")?.text).toContain(
      "following morning",
    );
  });
  it("flags multiple records and recorded placement boundary, not a definitive compliance result", () => {
    const r = days([duty(), duty({ duty_type: "spa", theatre_session_id: null, list: null })], [], {
      ...profile,
      rotation_end_date: "2027-01-03",
    })[0];
    expect(r.concerns.map((x) => x.kind)).toEqual(
      expect.arrayContaining(["multiple", "placement"]),
    );
  });
  it("rejects invalid date/slot or malformed leave rather than show a blank", () => {
    expect(() => days([duty({ session_date: "2026-02-30" })])).toThrow(/Invalid rota/);
    expect(() => days([], [leave({ half_day_start: "night" })])).toThrow(/Invalid/);
  });
});
describe("review baseline", () => {
  it("classifies additions, removals and changed roles only for overlapping verified dates", async () => {
    const prior = await digests([
      duty(),
      duty({ id: "p", session: "pm", duty_type: "spa", theatre_session_id: null, list: null }),
    ]);
    const baseline = markReviewed(me, null, prior, today, () => true, now);
    const current = await digests([
      duty({ role_on_list: "solo" }),
      duty({
        session: "eve",
        duty_type: "general_consultant_oncall",
        theatre_session_id: null,
        list: null,
      }),
    ]);
    const comparison = compareReview(baseline, current, () => true, now + 1000);
    expect(comparison.changes.map((c) => [c.slot, c.kind])).toEqual([
      ["am", "changed"],
      ["pm", "removed"],
      ["eve", "added"],
    ]);
    expect(comparison.compared).toBe(28);
    const bad = compareReview(baseline, current, (d) => d !== today, now + 1000);
    expect(bad.changes).toEqual([]);
    expect(bad.unverified).toBe(1);
  });
  it("does not turn first visit, newly entering dates or unknown coverage into no-change claims", async () => {
    const current = await digests([duty()]);
    expect(compareReview(null, current, () => true, now)).toMatchObject({
      compared: 0,
      unreviewed: 28,
      changes: [],
    });
    const baseline = markReviewed(me, null, current, today, (d) => d === today, now);
    expect(baseline.days).toHaveLength(1);
    const otherDate = compareReview(baseline, current.slice(1), () => true, now + 1000);
    expect(otherDate.compared).toBe(0);
  });
  it("preserves last verified fingerprint when subsequent source is uncertain, prunes elapsed days", async () => {
    const old = await digests([duty()]),
      current = await digests([]);
    const b = markReviewed(me, null, old, today, () => true, now);
    const updated = markReviewed(me, b, current, today, (d) => d !== today, now + 1000);
    expect(updated.days[0]).toEqual(b.days[0]);
    expect(updated.days[1].reviewedAt).not.toBe(b.days[1].reviewedAt);
    expect(
      markReviewed(me, b, current, "2027-01-05", () => true, now + 1000).days.some(
        (d) => d.date === today,
      ),
    ).toBe(false);
  });
  it("rejects wrong-account, corrupt, duplicate, future or expired fingerprints", async () => {
    const baseline = markReviewed(me, null, await digests([duty()]), today, () => true, now);
    expect(parseBaseline(JSON.stringify(baseline), other, now)).toBeNull();
    expect(parseBaseline("bad", me, now)).toBeNull();
    expect(
      parseBaseline(
        JSON.stringify({ ...baseline, days: [baseline.days[0], baseline.days[0]] }),
        me,
        now,
      ),
    ).toBeNull();
    expect(parseBaseline(JSON.stringify(baseline), me, now + 31 * 86400000)?.days).toEqual([]);
    expect(
      parseBaseline(
        JSON.stringify({ ...baseline, days: [{ ...baseline.days[0], reviewedAt: "2030-01-01" }] }),
        me,
        now,
      )?.days,
    ).toEqual([]);
  });
});
