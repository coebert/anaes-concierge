import { describe, expect, it, vi } from "vitest";
import { checkRotaFeed } from "./connection-check.server";

const baseUrl = "https://reporting.example.test/";
const reportUrl =
  baseUrl +
  "central_api/query/assignments?target_type=service&target_ids=anaes&fields=person.email,date";
const now = new Date("2027-06-30T23:15:00Z");
const date = "2027-07-01";
const request = { baseUrl, reportUrl, apiKey: "fixture-key", now };

describe("CLWRota feed diagnostic", () => {
  it("uses the saved report scope and requests only the current UK date", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        columns: [{ field_name: "date" }],
        rows: [[date]],
      }),
    );
    expect(await checkRotaFeed({ ...request, fetcher })).toMatchObject({ ok: true, status: 200 });
    const [url, options] = fetcher.mock.calls[0];
    expect(new URL(String(url)).searchParams).toEqual(
      new URLSearchParams({
        target_type: "service",
        target_ids: "anaes",
        fields: "date",
        start_date: date,
        end_date: date,
        query_return_type: "json",
      }),
    );
    expect(options).toMatchObject({
      headers: { "X-Auth": request.apiKey, Accept: "application/json" },
      redirect: "manual",
      signal: expect.any(AbortSignal),
    });
  });

  it("also accepts the documented assignment object payload", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        columns: [{ field_name: "date" }],
        assignments: [{ date }],
      }),
    );
    expect(await checkRotaFeed({ ...request, fetcher })).toMatchObject({ ok: true });
  });

  it.each([
    { reportUrl: null },
    { reportUrl: "not a URL" },
    { reportUrl: "https://other.example.test/central_api/query/assignments" },
    { reportUrl: baseUrl + "central_api/query/people" },
    { baseUrl: "http://reporting.example.test/", reportUrl: reportUrl.replace("https:", "http:") },
  ])("rejects missing, foreign or unsupported saved URL settings", async (override) => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await checkRotaFeed({ ...request, ...override, fetcher })).toMatchObject({ ok: false });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ["an HTML sign-in page", () => new Response("<html>Sign in</html>")],
    ["malformed JSON", () => new Response("{broken")],
    ["an API error envelope", () => Response.json({ error: "Request failed" })],
    ["an empty report", () => Response.json({ columns: [{ field_name: "date" }], rows: [] })],
    ["rows for a different day", () => Response.json({ assignments: [{ date: "2027-06-30" }] })],
    ["a redirect", () => Response.redirect("https://reporting.example.test/sign-in")],
    ["a permission error", () => new Response("private upstream details", { status: 403 })],
    ["an upstream outage", () => new Response("private upstream details", { status: 503 })],
  ] as const)("rejects %s without returning the raw response", async (_, makeResponse) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(makeResponse());
    const result = await checkRotaFeed({ ...request, fetcher });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/private upstream details|fixture-key|<html>/);
  });

  it("returns a retry message for a network failure without including the exception", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("private upstream details"));
    expect(await checkRotaFeed({ ...request, fetcher })).toMatchObject({
      ok: false,
      status: 0,
      statusText: "Could not reach CLWRota. Try again.",
    });
  });
});
