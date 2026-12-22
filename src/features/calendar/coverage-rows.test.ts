import { it, expect } from "vitest";
import { loadCoverageRows } from "./coverage-rows";
function mock(count: number, fail = false) {
  const orders: string[][] = [];
  const offsets: number[] = [];
  const client = {
    from(table: string) {
      const order: string[] = [];
      orders.push(order);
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
        order(field: string) {
          order.push(field);
          return this;
        },
        range(from: number, to: number) {
          const isRota = table === "rota_assignments";
          if (isRota) offsets.push(from);
          if (isRota && fail && from === 1000)
            return Promise.resolve({ data: null, error: { message: "interrupted" } });
          const size = Math.max(0, Math.min(isRota ? count : 1001, to + 1) - from);
          return Promise.resolve({
            error: null,
            data: Array.from({ length: size }, (_, i) =>
              isRota
                ? { session_date: "2026-09-02", staff_id: String(from + i) }
                : { id: String(from + i), full_name: "Test", active: true },
            ),
          });
        },
      };
    },
  };
  return {
    orders,
    offsets,
    run: () =>
      loadCoverageRows(
        client as unknown as Parameters<typeof loadCoverageRows>[0],
        "2026-09-01",
        "2026-09-02",
      ),
  };
}
it("reads staff and assignments past the first 1,000 in stable date and ID order", async () => {
  const m = mock(2501);
  const rows = await m.run();
  expect(rows.profiles).toHaveLength(1001);
  expect(rows.assignments).toHaveLength(2501);
  expect(rows.assignments.at(-1)?.staff_id).toBe("2500");
  expect(m.orders).toContainEqual(["session_date", "id"]);
  expect(m.offsets).toEqual([0, 1000, 2000]);
});
it("checks for another page at an exact boundary", async () => {
  const m = mock(1000);
  expect((await m.run()).assignments).toHaveLength(1000);
  expect(m.offsets).toEqual([0, 1000]);
});
it("rejects incomplete calendar results on a later-page error", async () => {
  await expect(mock(2000, true).run()).rejects.toThrow("interrupted");
});
