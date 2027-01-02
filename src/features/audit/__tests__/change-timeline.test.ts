import { describe, expect, it } from "vitest";
import { buildChangeTimeline, eventInBucket } from "../change-timeline";

const e = (id: string, date: string, action = "update") => ({ id, sessionDate: date, action });

describe("recorded rota change timeline", () => {
  it("sorts dates and separates added, updated, removed and unknown events", () => {
    const rows = [
      e("5", "2027-01-03", "unexpected"),
      e("4", "2027-01-02", "delete"),
      e("3", "2027-01-02"),
      e("2", "2027-01-02", "insert"),
      e("1", "2027-01-01"),
    ];
    const out = buildChangeTimeline(rows, "2027-01-01", "2027-01-07")!;
    expect(out.granularity).toBe("day");
    expect(out.buckets.map((b) => b.start)).toEqual(["2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(out.buckets[1]).toMatchObject({ added: 1, updated: 1, removed: 1, other: 0, total: 3 });
    expect(out.buckets[2].other).toBe(1);
    expect(out.peak).toBe(3);
    expect(out.total).toBe(rows.length);
  });

  it("returns no buckets for a successful empty read without filling unobserved dates", () => {
    expect(buildChangeTimeline([], "2027-01-01", "2027-01-07")).toEqual({
      granularity: "day",
      buckets: [],
      total: 0,
      peak: 0,
    });
  });

  it("groups longer windows into partial Monday-start weeks, with exact drill-down boundaries", () => {
    const rows = [
      e("a", "2026-12-31"),
      e("b", "2027-01-03"),
      e("c", "2027-01-04"),
      e("d", "2027-02-03"),
    ];
    const out = buildChangeTimeline(rows, "2026-12-31", "2027-02-03")!;
    expect(out.granularity).toBe("week");
    expect(out.buckets.map((b) => [b.start, b.end, b.total])).toEqual([
      ["2026-12-31", "2027-01-03", 2],
      ["2027-01-04", "2027-01-10", 1],
      ["2027-02-01", "2027-02-03", 1],
    ]);
    for (const bucket of out.buckets) {
      expect(rows.filter((r) => eventInBucket(r.sessionDate, bucket))).toHaveLength(bucket.total);
    }
  });

  it("uses calendar months for a long range, including leap-day month boundaries", () => {
    const rows = [e("a", "2028-02-29"), e("b", "2028-03-01"), e("c", "2028-08-05")];
    const out = buildChangeTimeline(rows, "2028-02-10", "2028-08-05")!;
    expect(out.granularity).toBe("month");
    expect(out.buckets.map((b) => [b.start, b.end])).toEqual([
      ["2028-02-10", "2028-02-29"],
      ["2028-03-01", "2028-03-31"],
      ["2028-08-01", "2028-08-05"],
    ]);
  });

  it("rejects duplicate log identities, invalid dates and wrong-range records", () => {
    expect(
      buildChangeTimeline([e("x", "2027-01-01"), e("x", "2027-01-02")], "2027-01-01", "2027-01-07"),
    ).toBeNull();
    expect(buildChangeTimeline([e("x", "2027-01-32")], "2027-01-01", "2027-01-07")).toBeNull();
    expect(buildChangeTimeline([e("x", "2027-01-08")], "2027-01-01", "2027-01-07")).toBeNull();
    expect(buildChangeTimeline([], "2027-01-08", "2027-01-01")).toBeNull();
    expect(buildChangeTimeline([], "invalid", "2027-01-01")).toBeNull();
  });

  it("does not collapse distinct log rows for the same duty/date", () => {
    const out = buildChangeTimeline(
      [e("a", "2027-01-02"), e("b", "2027-01-02"), e("c", "2027-01-02")],
      "2027-01-02",
      "2027-01-02",
    )!;
    expect(out.buckets[0].updated).toBe(3);
    expect(out.total).toBe(3);
  });
});
