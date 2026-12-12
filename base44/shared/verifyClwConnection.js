export async function verifyClwConnection(req, dependencies) {
  const json = (body, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const base44 = dependencies.createClientFromRequest(req);
    const user = await base44.auth
      .me()
      .catch((error) => (error.status === 401 ? null : Promise.reject(error)));
    if (!user) return json({ error: "Unauthorized" }, 401);
    if (user.role !== "admin") return json({ error: "Forbidden" }, 403);
    const apiKey = dependencies.getSecret("CLWROTA_API_KEY");
    const baseUrl = dependencies.getSecret("CLWROTA_BASE_URL");
    if (!apiKey || !baseUrl)
      return json({ ok: false, error: "CLWRota connection is not configured" }, 503);
    if (baseUrl.replace(/\/+$/, "") !== "https://sftcr.rotamap.net")
      return json({ ok: false, error: "Unexpected CLWRota host" }, 503);
    const response = await dependencies.fetcher(
      "https://sftcr.rotamap.net/central_api/query/services?fields=id_name",
      {
        headers: { "X-Auth": apiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      },
    );
    const isJson = (response.headers.get("content-type") || "").includes("json");
    if (!response.ok || !isJson) {
      await response.body?.cancel();
      return json({ ok: false, upstreamStatus: response.status, validJsonResponse: false }, 502);
    }
    // Validate the payload without disclosing services, staff or raw provider errors.
    const payload = await response.json();
    if (payload === null || typeof payload !== "object")
      return json({ ok: false, upstreamStatus: response.status, validJsonResponse: false }, 502);
    return json({
      ok: true,
      upstreamStatus: response.status,
      validJsonResponse: true,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return json({ ok: false, error: "CLWRota verification failed" }, 502);
  }
}
