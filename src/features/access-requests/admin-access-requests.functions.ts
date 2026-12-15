import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AdminClientLike, DecideResult } from "./decide-access-request.server";
import { requireAdmin } from "@/lib/require-admin";

export const listAccessRequests = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("access_requests")
      .select("id, email, full_name, message, status, created_at, decided_at, decision_notes")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      console.error("[access-requests] list failed:", error.code);
      throw new Error("The access requests could not be loaded.");
    }
    return { requests: data ?? [] };
  });

const DecideSchema = z.object({
  id: z.string().guid(),
  decision: z.enum(["approved", "declined"]),
  notes: z.string().trim().max(1000).optional(),
});

export const decideAccessRequest = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d) => DecideSchema.parse(d))
  .handler(async ({ data, context }): Promise<DecideResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decideAccessRequestCore, supabaseDecideDeps } =
      await import("./decide-access-request.server");
    try {
      const result = await decideAccessRequestCore(
        supabaseDecideDeps(supabaseAdmin as unknown as AdminClientLike),
        { id: data.id, decision: data.decision, notes: data.notes, adminId: context.userId },
      );
      if (!result.ok || result.outcome === "invite_failed") {
        // Codes only: no email, name or backend message.
        console.error(
          "[access-requests] decision not completed:",
          result.ok ? `invite_failed/${result.cause}` : result.reason,
        );
      }
      return result;
    } catch {
      console.error("[access-requests] decision failed unexpectedly");
      return { ok: false, reason: "unavailable" };
    }
  });

export const deleteAccessRequest = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d) => z.object({ id: z.string().guid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("access_requests").delete().eq("id", data.id);
    if (error) {
      console.error("[access-requests] delete failed:", error.code);
      return { error: "The request could not be removed. Please try again." };
    }
    return { ok: true };
  });
