import { beforeEach, it, expect, vi } from "vitest";
import { outOfHoursRows } from "@/features/calendar/out-of-hours";
import { calendarDate, calendarSearch, rotaDay } from "@/features/calendar/navigation";
import { buildSearchTokens, cellMatchesSearch } from "@/lib/calendar-search";
import { toISODateLocal, londonDateISO } from "@/lib/utils";
import { loadStaffMonth } from "@/features/calendar/staff-month";
import { listSpecialtySessions } from "@/features/analytics/specialty-workload";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
const ID = "11111111-1111-4111-a111-111111111111";
const PEER = "22222222-2222-4222-a222-222222222222";
const start = "2026-12-01";
const end = "2026-12-31";
const row = { staff_id: ID, session_date: end, session: "night" as const, duty_type: "sho_oncall" };
const filters: string[] = [];
const orders: string[] = [];
const pages: number[] = [];
beforeEach(() => {
  db.from.mockReset();
  filters.length = orders.length = pages.length = 0;
});
function mockDb(
  options: { lateError?: boolean; settingsError?: boolean; missingProfile?: boolean } = {},
) {
  db.from.mockImplementation((table: string) => {
    const builder = {
      select: () => builder,
      gte: () => builder,
      lte: () => builder,
      limit: () => builder,
      or: (expr: string) => {
        filters.push(expr);
        return builder;
      },
      order: (col: string) => {
        orders.push(table + "." + col);
        return builder;
      },
      in: () => builder,
      maybeSingle: async () => ({
        data: null,
        error: options.settingsError ? new Error("Settings missing") : null,
      }),
      range: async (from: number) => {
        if (table === "profiles")
          return { data: options.missingProfile ? [] : [{ id: ID }, { id: PEER }], error: null };
        if (table === "theatre_sessions")
          return { data: [{ id: "list", specialties: [{ name: "ENT" }] }], error: null };
        pages.push(from);
        if (from === 0)
          return {
            data: Array.from({ length: 1000 }, (_, i) => ({
              ...row,
              id: String(i),
              staff_id: PEER,
            })),
            error: null,
          };
        if (options.lateError) return { data: [], error: { message: "page unavailable" } };
        return {
          data: [
            {
              ...row,
              id: "a",
              staff_id: PEER,
              attending_consultant_ids: [ID],
              theatre_session_id: "list",
              pa_credit: 0.75,
            },
            { ...row, id: "b" },
          ],
          error: null,
        };
      },
    };
    return builder;
  });
}
it("carries a real selected date and view, ignoring malformed input and free text", () => {
  expect(calendarSearch({ date: end, view: "month", late: true, name: "ignored" })).toEqual({
    date: end,
    late: true,
    view: "month",
  });
  expect(calendarDate("2027-02-29")).toBeUndefined();
  expect(calendarDate("2028-02-29")).toBe("2028-02-29");
  expect(calendarSearch({ date: ["a"], view: "summary" }).view).toBeUndefined();
  expect(toISODateLocal(rotaDay("2026-10-25"))).toBe("2026-10-25");
  expect(londonDateISO(new Date("2027-06-30T23:15:00Z"))).toBe("2027-07-01");
});
it("keeps evening and night assignments separate, including SHO, ICU and obstetrics, with NHH separate", () => {
  const staff = new Map([
    [ID, { full_name: "A Example", grade: "trainee" }],
    [PEER, { full_name: "B Example", grade: "consultant" }],
  ]);
  const [eve, night] = outOfHoursRows(
    [
      row,
      row,
      { ...row, duty_type: "nhh_oncall" },
      { ...row, session: "eve", duty_type: "obstetrics" },
      { ...row, duty_type: "icu_trainee" },
      { ...row, staff_id: PEER, duty_type: "general_consultant_oncall" },
      { ...row, session: "am" },
    ],
    staff,
    [start, end],
  );
  expect(eve.cells[0].staff).toEqual([]);
  expect(eve.cells[1].staff.map((p) => p.tag)).toEqual(["Obstetrics"]);
  expect(night.cells[1].staff.map((p) => p.tag)).toEqual([
    "General consultant",
    "SHO",
    "ICU trainee",
  ]);
  const matches = (q: string) =>
    night.cells[1].parts.some((p) => cellMatchesSearch(buildSearchTokens(q), [p]));
  expect(matches("SHO night")).toBe(true);
  expect(matches("ICU consultant")).toBe(false);
  expect(night.cells[1].date).toBe(end);
});
it("scopes work to the selected clinician and attendees, reads page two and keeps recorded PA separate", async () => {
  mockDb();
  const data = await loadStaffMonth(ID, start, end);
  const scope = `staff_id.eq.${ID},attending_consultant_ids.cs.{${ID}}`;
  expect(filters).toEqual([scope, scope]);
  expect(orders.slice(0, 2)).toEqual(["rota_assignments.session_date", "rota_assignments.id"]);
  expect(pages).toEqual([0, 1000]);
  const sessions = listSpecialtySessions(data.rows, data.rules).filter((r) => r.staff_id === ID);
  expect(sessions).toHaveLength(2);
  expect(sessions.find((s) => s.area === "ENT")).toMatchObject({
    recordedPa: 0.75,
    sharedWith: [PEER],
  });
  expect(sessions.find((s) => s.area === "SHO on-call")).toMatchObject({
    recordedPa: null,
    creditedPa: 1.5,
  });
});
it("rejects a malformed staff reference before any query", async () => {
  await expect(loadStaffMonth("bad", start, end)).rejects.toThrow("Invalid staff");
  expect(db.from).not.toHaveBeenCalled();
});
it.each(["lateError", "settingsError", "missingProfile"])(
  "never turns %s into an empty calendar",
  async (problem) => {
    mockDb({ [problem]: true });
    await expect(loadStaffMonth(ID, start, end)).rejects.toBeTruthy();
  },
);
