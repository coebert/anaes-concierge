import { describe, expect, it, vi } from "vitest";
import { canReadSafeProfilesDirectly, readSafeProfiles } from "./safe-profile-reads";
import { pagedSelect } from "@/lib/paged-select";

vi.mock("@/lib/paged-select", () => ({ pagedSelect: vi.fn() }));
const page = vi.mocked(pagedSelect);
const client = { from: vi.fn() };
const self = "self";
const other = "other";

describe("safe directory lookup", () => {
  it("permits only own profiles for ordinary staff with direct RLS", () => {
    const roles = new Set(["staff"]);
    expect(canReadSafeProfilesDirectly(roles, self, { ids: [self] })).toBe(true);
    expect(canReadSafeProfilesDirectly(roles, self, { ids: [self, other] })).toBe(false);
    expect(canReadSafeProfilesDirectly(roles, self, { activeOnly: true })).toBe(false);
  });
  it.each(["admin", "rota_coordinator"])("permits existing %s directory RLS", (role) => {
    const roles = new Set([role]);
    expect(canReadSafeProfilesDirectly(roles, self, { ids: [other] })).toBe(true);
    expect(canReadSafeProfilesDirectly(roles, self, { activeOnly: true })).toBe(true);
  });
  it("reads only the granted safe columns and active filter with stable order", async () => {
    page.mockResolvedValueOnce([
      { id: "b", full_name: "Z" },
      { id: "a", full_name: "A" },
    ]);
    const rows = await readSafeProfiles(client, { activeOnly: true });
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
    const [table, columns, opts] = page.mock.lastCall!;
    expect(table).toBe("profiles");
    expect(columns).toBe("id,full_name,grade,training_level,active,start_date");
    expect(opts.client).toBe(client);
    expect(opts.order).toEqual(["id"]);
    const builder = { eq: vi.fn() };
    opts.filter!(builder as never);
    expect(builder.eq).toHaveBeenCalledWith("active", true);
  });
  it("deduplicates and bounds request batches; never loads the complete directory", async () => {
    page.mockClear().mockResolvedValue([]);
    const ids = Array.from({ length: 201 }, (_, i) => String(i));
    await readSafeProfiles(client, { ids: [...ids, ids[0]] });
    expect(page).toHaveBeenCalledTimes(3);
    const batches = page.mock.calls.map(([, , opts]) => {
      const builder = { in: vi.fn() };
      opts.filter!(builder as never);
      return builder.in.mock.calls[0][1] as string[];
    });
    expect(batches.map((b) => b.length)).toEqual([100, 100, 1]);
    expect(batches.flat()).toEqual(ids);
  });
  it("fails closed on a query failure instead of returning partial results", async () => {
    page.mockRejectedValueOnce(new Error("denied"));
    await expect(readSafeProfiles(client, { ids: [self] })).rejects.toThrow("denied");
  });
});
