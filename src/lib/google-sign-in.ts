/** The original Lovable OAuth broker is a relative route implemented only on
 * its hosting platform. Base44 continues to use the same Supabase identity
 * project, so initiate OAuth there instead of trying a missing Lovable route.
 * An exact HTTPS callback must still be allowed by the existing auth project.
 */
export function googleSignInSurface(url: string, framed: boolean) {
  const u = new URL(url);
  const isBase44 =
    u.protocol === "https:" &&
    (u.hostname.endsWith(".base44-preview.app") || u.hostname.endsWith(".base44.app"));
  if (!isBase44) return { mode: "lovable" as const, callback: u.origin };
  const callback = u.origin + "/login";
  return { mode: framed ? ("standalone" as const) : ("supabase" as const), callback };
}
