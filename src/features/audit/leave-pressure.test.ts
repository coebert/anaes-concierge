import { expect, it, vi } from "vitest";
import { loadLeaveData } from "./leave-pressure";
import { forecastDays } from "./leave-forecast";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));

const date = "2026-12-23";
function fixture(fail?: "rows" | "profiles") {
  const rows = Array.from({ length: 1001 }, (_, n) => ({
    id: String(n),
    staff_id: "p" + (n % 201),
    start_date: date,
    end_date: date,
    status: "approved",
    type: "annual",
    half_day_start: n === 1000 ? "pm" : "am",
    half_day_end: null,
  }));
  const chunks: number[] = [];
  const offsets: number[] = [];
  from.mockImplementation((table: string) => {
    let ids: string[] = [];
    const order: string[] = [];
    return {
      select() {
        return this;
      },
      gte() {
        return this;
      },
      lte() {
        return this;
      },
      in(key: string, values: string[]) {
        if (key === "id") ids = values;
        return this;
      },
      order(key: string) {
        order.push(key);
        return this;
      },
      async range(start: number, end: number) {
        if (table === "leave_requests") {
          expect(order).toEqual(["start_date", "id"]);
          offsets.push(start);
          if (start && fail === "rows")
            return { data: null, error: { message: "Leave unavailable" } };
          return { data: rows.slice(start, end + 1), error: null };
        }
        expect(table).toBe("profiles");
        expect(order).toEqual(["id"]);
        chunks.push(ids.length);
        if (chunks.length === 2 && fail === "profiles")
          return { data: null, error: { message: "Directory unavailable" } };
        return {
          data: ids.map((id) => ({ id, full_name: "Test", grade: "consultant" })),
          error: null,
        };
      },
    };
  });
  return { chunks, offsets };
}

it("includes a distinct PM entry after 1,000 records and batches the staff lookup", async () => {
  const { offsets, chunks } = fixture();
  const result = await loadLeaveData(date, date);
  expect(offsets).toEqual([0, 1000]);
  expect(chunks).toEqual([200, 1]);
  expect(result.staff.size).toBe(201);
  const days = forecastDays(result, date, date, { includePending: false, grade: "consultant" });
  expect(days.get(date)).toMatchObject({ people: 201, am: 201, pm: 1, total: 101 });
});
it("rejects a second-page failure instead of showing an incomplete forecast", async () => {
  const { chunks } = fixture("rows");
  await expect(loadLeaveData(date, date)).rejects.toMatchObject({
    code: "PAGE_FETCH_FAILED",
    offset: 1000,
  });
  expect(chunks).toEqual([]);
});
it("rejects a failed second staff lookup instead of losing a grade", async () => {
  fixture("profiles");
  await expect(loadLeaveData(date, date)).rejects.toMatchObject({
    code: "PAGE_FETCH_FAILED",
    label: "profiles",
  });
});
