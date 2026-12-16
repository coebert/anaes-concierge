import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, it, expect, vi } from "vitest";
import { dayAssignments } from "./day-assignments";
import type { DayAssignment } from "./daily-lists";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
afterEach(() => {
  from.mockReset();
});

function assignment(id: string): DayAssignment {
  return {
    id,
    staff_id: "synthetic",
    session_date: "2026-12-14",
    session: "night",
    duty_type: "sho_oncall",
    role_on_list: "on_call",
    theatre_session_id: null,
    list: null,
  };
}

function fixture(fail = false) {
  const pages: number[] = [];
  const filters: string[] = [];
  const order: string[] = [];
  const builder = {
    select: () => builder,
    gte: (k: string, v: string) => {
      filters.push(k + ">=" + v);
      return builder;
    },
    lte: (k: string, v: string) => {
      filters.push(k + "<=" + v);
      return builder;
    },
    or: (v: string) => {
      filters.push(v);
      return builder;
    },
    order: (k: string) => {
      order.push(k);
      return builder;
    },
    range: async (start: number, end: number) => {
      pages.push(start);
      if (fail && start > 0) return { data: null, error: { message: "Second page unavailable" } };
      const count = start ? 1 : end - start + 1;
      return {
        data: Array.from({ length: count }, (_, i) => assignment("row-" + (i + start))),
        error: null,
      };
    },
  };
  from.mockReturnValue(builder);
  return { pages, filters, order };
}
describe("Daily rota paged reads", () => {
  it("includes the prior night and orders by date and unique ID on every page", async () => {
    const q = new QueryClient();
    const { pages, filters, order } = fixture();
    const rows = await q.fetchQuery(dayAssignments("2027-01-01"));
    expect(pages).toEqual([0, 1000]);
    expect(rows.at(-1)?.id).toBe("row-1000");
    expect(filters).toEqual(
      Array(2)
        .fill([
          "session_date>=2026-12-31",
          "session_date<=2027-01-01",
          "session_date.eq.2027-01-01,session.eq.night",
        ])
        .flat(),
    );
    expect(order).toEqual(["session_date", "id", "session_date", "id"]);
    q.clear();
  });
  it("cannot replace a full snapshot with a partial result if page two fails", async () => {
    const q = new QueryClient();
    const opts = dayAssignments("2026-12-14");
    const lastComplete = [assignment("previous")];
    q.setQueryData(opts.queryKey, lastComplete);
    fixture(true);
    await expect(q.fetchQuery({ ...opts, staleTime: 0 })).rejects.toThrow();
    expect(q.getQueryData(opts.queryKey)).toEqual(lastComplete);
    q.clear();
  });
});
