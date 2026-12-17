import { londonDateISO } from "@/lib/utils";
import { normaliseDate, parseRows } from "./parsing";

export async function checkRotaFeed(input: {
  baseUrl: string;
  reportUrl: string | null;
  apiKey: string;
  now?: Date;
  fetcher?: typeof fetch;
}) {
  const { baseUrl, reportUrl, apiKey, now = new Date(), fetcher = fetch } = input;
  const started = Date.now();
  const result = (ok: boolean, status: number, statusText: string) => ({
    ok,
    status,
    statusText,
    elapsedMs: Date.now() - started,
  });
  if (!reportUrl) return result(false, 0, "Save the CLWRota rota report URL first.");

  // Test the saved assignments report against the existing CLWRota host.
  // Preserve its scope and filters, asking for just one day's dates.
  let url: URL;
  try {
    url = new URL(reportUrl);
    const reportPath = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
    if (
      url.origin !== new URL(baseUrl).origin ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      reportPath !== "/central_api/query/assignments"
    ) {
      return result(
        false,
        0,
        "Use a Central Reporting assignments URL from the configured CLWRota host.",
      );
    }
  } catch {
    return result(false, 0, "The saved CLWRota report URL is invalid.");
  }
  const date = londonDateISO(now);
  url.searchParams.set("start_date", date);
  url.searchParams.set("end_date", date);
  url.searchParams.set("fields", "date");
  url.searchParams.set("query_return_type", "json");
  const signal = AbortSignal.timeout(15_000);
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { "X-Auth": apiKey, Accept: "application/json" },
      redirect: "manual",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) {
        return result(false, response.status, "CLWRota refused access to the saved rota report.");
      }
      if (response.status >= 300 && response.status < 400) {
        return result(false, response.status, "CLWRota redirected the report request.");
      }
      return result(false, response.status, "CLWRota could not return the saved rota report.");
    }
    const payload = await response.json();
    const { rows, parseError } = parseRows(JSON.stringify(payload));
    if (parseError) {
      return result(false, response.status, "CLWRota returned an unexpected report format.");
    }
    if (!rows.some((row) => typeof row.date === "string" && normaliseDate(row.date) === date)) {
      return result(false, response.status, "The report returned no assignment dates for today.");
    }
    return result(true, response.status, "Today's rota report is available.");
  } catch (error) {
    if (signal.aborted) return result(false, 0, "CLWRota took too long to respond. Try again.");
    if (error instanceof SyntaxError)
      return result(false, 0, "CLWRota did not return a JSON report.");
    return result(false, 0, "Could not reach CLWRota. Try again.");
  }
}
