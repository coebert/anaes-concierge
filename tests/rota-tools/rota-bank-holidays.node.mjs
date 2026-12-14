import test from "node:test";
import assert from "node:assert/strict";
import { fetchGeneratorBankHolidays } from "../../src/features/rota-generator/bank-holidays.js";
const payload = {
  "england-and-wales": { events: [{ date: "2026-12-25", title: "Christmas Day" }] },
};
test("bank holiday fetch works with Workers-supported manual redirects", async () => {
  let calls = 0;
  const result = await fetchGeneratorBankHolidays(async (url, options) => {
    calls++;
    assert.equal(url, "https://www.gov.uk/bank-holidays.json");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Accept, "application/json");
    return new Response(JSON.stringify(payload));
  });
  assert.equal(calls, 1);
  assert.deepEqual(result.holidays, [{ date: "2026-12-25", name: "Christmas Day" }]);
});
test("bank holiday redirects are rejected without a follow-up request", async () => {
  let calls = 0;
  await assert.rejects(
    fetchGeneratorBankHolidays(async () => {
      calls++;
      return new Response(null, { status: 302, headers: { Location: "https://example.org" } });
    }),
    /unavailable/,
  );
  assert.equal(calls, 1);
});
test("bank holiday network failures give an actionable fallback", async () => {
  await assert.rejects(
    fetchGeneratorBankHolidays(async () => {
      throw Error("runtime failure");
    }),
    /Enter and confirm the dates manually/,
  );
});
test("bank holiday malformed and oversized responses fail closed", async () => {
  for (const body of [
    "<html>error</html>",
    "x".repeat(200001),
    JSON.stringify({}),
    JSON.stringify({ "england-and-wales": { events: [] } }),
  ])
    await assert.rejects(fetchGeneratorBankHolidays(async () => new Response(body)));
});
test("bank holiday impossible dates cannot enter a plan", async () => {
  await assert.rejects(
    fetchGeneratorBankHolidays(
      async () =>
        new Response(JSON.stringify({ "england-and-wales": { events: [{ date: "2026-02-30" }] } })),
    ),
    /invalid date/,
  );
});
