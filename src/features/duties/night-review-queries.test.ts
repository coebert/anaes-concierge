import { QueryClient } from "@tanstack/react-query";
import { vi, expect, it, beforeEach } from "vitest";
import { nightLeave, nightDuties } from "./night-review-queries";
import { verifyWeek } from "./week-evidence";
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const start = "2026-12-28",
  end = "2027-01-03";
const duty = { staff_id: "doc", session_date: start, session: "night", duty_type: "sho_oncall" };
const leave = {
  staff_id: "doc",
  start_date: end,
  end_date: end,
  status: "approved",
  half_day_end: "am",
};
beforeEach(() => {
  from.mockReset();
});
function stub(data: unknown[] = [], fail = false) {
  const track: string[] = [];
  from.mockImplementation((name: string) => {
    track.push(name);
    return {
      select(s: string) {
        track.push(s);
        return this;
      },
      in(k: string, v: string[]) {
        track.push(k + "=" + v.join(","));
        return this;
      },
      eq(k: string, v: string) {
        track.push(k + "=" + v);
        return this;
      },
      gte(k: string, v: string) {
        track.push(k + ">=" + v);
        return this;
      },
      lte(k: string, v: string) {
        track.push(k + "<=" + v);
        return this;
      },
      order(k: string) {
        track.push("order " + k);
        return this;
      },
      async range(start: number) {
        track.push("offset " + start);
        if (fail && start) return { data: null, error: { message: "Page unavailable" } };
        return { data: start ? [] : data, error: null };
      },
    };
  });
  return track;
}
it("limits assignment reads to dated night roles ordered by a stable id", async () => {
  const trace = stub([duty]);
  await new QueryClient().fetchQuery(nightDuties(start, end));
  expect(trace).toContain("session=night");
  expect(trace).toContain("duty_type=sho_oncall,registrar_oncall");
  expect(trace).toContain("session_date>=2026-12-28");
  expect(trace).toContain("session_date<=2027-01-03");
  expect(trace.slice(-3)).toEqual(["order session_date", "order id", "offset 0"]);
});
it("checks approved leave for just the listed doctors through the final morning", async () => {
  const trace = stub([leave]);
  await new QueryClient().fetchQuery(nightLeave(start, end, [duty, duty]));
  expect(trace[1]).not.toMatch(/type|reason|notes/);
  expect(trace).toContain("staff_id=doc");
  expect(trace).toContain("status=approved");
  expect(trace).toContain("start_date<=2027-01-04");
  expect(trace).toContain("end_date>=2026-12-28");
});
it("avoids a leave request without duty ids", async () => {
  const trace = stub();
  expect(await new QueryClient().fetchQuery(nightLeave(start, end, []))).toEqual([]);
  expect(trace).toEqual([]);
});
it("raises a late page error instead of counting an incomplete night list", async () => {
  stub(Array(1000).fill(duty), true);
  await expect(new QueryClient().fetchQuery(nightDuties(start, end))).rejects.toMatchObject({
    code: "PAGE_FETCH_FAILED",
    offset: 1000,
  });
});
it("treats conflicting leave markers as an unavailable check", async () => {
  stub([{ ...leave, half_day_start: "pm" }]);
  await expect(new QueryClient().fetchQuery(nightLeave(start, end, [duty]))).rejects.toThrow(
    /Check leave/,
  );
});
it("keeps unobserved weeks separate from current weeks", () => {
  const weeks = [
    { week: { weekStart: start }, verify: false },
    { week: { weekStart: "2027-01-04" }, verify: true },
  ];
  expect(verifyWeek(weeks, end)).toBe(false);
  expect(verifyWeek(weeks, "2027-01-04")).toBe(true);
  expect(verifyWeek(undefined, start)).toBe(true);
  expect(verifyWeek([], "2026-12-27")).toBe(true);
});
