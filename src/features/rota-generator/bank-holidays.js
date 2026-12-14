import { plainDate } from "../rota-checker/time.js";
const unavailable = () =>
  Error("The GOV.UK bank holiday feed is unavailable. Enter and confirm the dates manually.");
export async function fetchGeneratorBankHolidays(fetcher = fetch) {
  let response;
  try {
    response = await fetcher("https://www.gov.uk/bank-holidays.json", {
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
      headers: { Accept: "application/json" },
    });
  } catch {
    throw unavailable();
  }
  // Manual redirects work in the deployed Workers runtime and keep this request pinned to GOV.UK.
  if (!response.ok) throw unavailable();
  const text = await response.text();
  if (text.length > 200000) throw Error("The bank holiday response is too large.");
  let events;
  try {
    events = JSON.parse(text)?.["england-and-wales"]?.events;
  } catch {
    throw Error("The bank holiday feed could not be verified.");
  }
  if (!Array.isArray(events) || !events.length || events.length > 500)
    throw Error("The bank holiday feed could not be verified.");
  try {
    for (const event of events) plainDate(event.date);
  } catch {
    throw Error("The bank holiday feed contains an invalid date.");
  }
  return {
    source: "https://www.gov.uk/bank-holidays",
    fetchedAt: new Date().toISOString(),
    holidays: events.map((e) => ({
      date: e.date,
      name: String(e.title ?? "Bank holiday").slice(0, 100),
    })),
    years: [...new Set(events.map((e) => e.date.slice(0, 4)))].sort(),
  };
}
