import { createClientFromRequest } from "npm:@base44/sdk@0.8.54";
import { secrets } from "base44:runtime";

export default async function(req) {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(e => e.status === 401 ? null : Promise.reject(e));
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
    if (user.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });
    const apiKey = secrets.get("CLWROTA_API_KEY");
    const baseUrl = secrets.get("CLWROTA_BASE_URL");
    if (!apiKey || !baseUrl) return Response.json({ ok: false, error: "CLWRota connection is not configured" }, { status: 503 });
    if (baseUrl.replace(/\/+$/, "") !== "https://sftcr.rotamap.net") return Response.json({ ok: false, error: "Unexpected CLWRota host" }, { status: 503 });
    const response = await fetch("https://sftcr.rotamap.net/central_api/query/services?fields=id_name", {
      headers: { "X-Auth": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
      redirect: "error"
    });
    const isJson = (response.headers.get("content-type") || "").includes("json");
    if (!response.ok || !isJson) return Response.json({ ok: false, upstreamStatus: response.status, validJsonResponse: isJson }, { status: 502 });
    await response.body?.cancel();
    return Response.json({ ok: true, upstreamStatus: response.status, validJsonResponse: true, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: "CLWRota verification failed" }, { status: 502 });
  }
}
