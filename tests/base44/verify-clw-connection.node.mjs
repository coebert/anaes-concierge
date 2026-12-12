import test from "node:test";
import assert from "node:assert/strict";
import { verifyClwConnection } from "../../base44/shared/verifyClwConnection.js";

function dependencies(overrides = {}) {
  return {
    createClientFromRequest: () => ({ auth: { me: async () => ({ role: "admin" }) } }),
    getSecret: (name) =>
      ({ CLWROTA_API_KEY: "synthetic-api-key", CLWROTA_BASE_URL: "https://sftcr.rotamap.net/" })[
        name
      ],
    fetcher: async () => Response.json([{ id_name: "synthetic-service" }]),
    ...overrides,
  };
}
const request = () =>
  new Request("https://app.invalid/functions/verifyClwConnection", { method: "POST" });

test("rejects anonymous requests before accessing credentials or the provider", async () => {
  const response = await verifyClwConnection(
    request(),
    dependencies({
      createClientFromRequest: () => ({
        auth: {
          me: async () => {
            throw { status: 401 };
          },
        },
      }),
      getSecret: () => assert.fail("credentials read before authentication"),
      fetcher: () => assert.fail("provider called before authentication"),
    }),
  );
  assert.equal(response.status, 401);
});

test("rejects non-administrators before reading credentials", async () => {
  const response = await verifyClwConnection(
    request(),
    dependencies({
      createClientFromRequest: () => ({ auth: { me: async () => ({ role: "user" }) } }),
      getSecret: () => assert.fail("credentials read by non-admin"),
    }),
  );
  assert.equal(response.status, 403);
});

test("uses only the pinned host, sends the key as a header, and does not return provider records", async () => {
  const response = await verifyClwConnection(
    request(),
    dependencies({
      fetcher: async (url, options) => {
        assert.equal(url, "https://sftcr.rotamap.net/central_api/query/services?fields=id_name");
        assert.equal(options.headers["X-Auth"], "synthetic-api-key");
        assert.equal(options.redirect, "error");
        return Response.json([{ id_name: "synthetic-service" }]);
      },
    }),
  );
  const output = await response.text();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(JSON.parse(output).ok, true);
  assert.ok(!output.includes("synthetic-api-key"));
  assert.ok(!output.includes("synthetic-service"));
});

test("rejects an unexpected configured host without sending the key", async () => {
  const response = await verifyClwConnection(
    request(),
    dependencies({
      getSecret: (name) =>
        name === "CLWROTA_API_KEY" ? "synthetic-api-key" : "https://other.invalid",
      fetcher: () => assert.fail("key sent to unapproved host"),
    }),
  );
  assert.equal(response.status, 503);
});

test("does not accept an HTML sign-in page as a successful connection", async () => {
  const response = await verifyClwConnection(
    request(),
    dependencies({
      fetcher: async () =>
        new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } }),
    }),
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).validJsonResponse, false);
});

test("fails on a rejected key without echoing provider errors", async () => {
  const response = await verifyClwConnection(
    request(),
    dependencies({
      fetcher: async () => new Response("Private provider error", { status: 403 }),
    }),
  );
  assert.equal(response.status, 502);
  assert.ok(!(await response.text()).includes("Private provider error"));
});

test("validates claimed JSON and suppresses credential-bearing network errors", async () => {
  for (const fetcher of [
    async () => new Response("not-json", { headers: { "content-type": "application/json" } }),
    async () => {
      throw new Error("synthetic-api-key");
    },
  ]) {
    const response = await verifyClwConnection(request(), dependencies({ fetcher }));
    assert.equal(response.status, 502);
    assert.ok(!(await response.text()).includes("synthetic-api-key"));
  }
});

test("requires a configured key and a POST request", async () => {
  const missing = await verifyClwConnection(
    request(),
    dependencies({ getSecret: () => undefined }),
  );
  assert.equal(missing.status, 503);
  const wrongMethod = await verifyClwConnection(
    new Request("https://app.invalid"),
    dependencies({
      createClientFromRequest: () => assert.fail("authenticated before method guard"),
    }),
  );
  assert.equal(wrongMethod.status, 405);
});
