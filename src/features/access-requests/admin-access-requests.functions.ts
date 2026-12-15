import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AdminClientLike, DecideResult } from "./decide-access-request.server";
import { drainPages } from "@/lib/paged-fetch-core";
import type { AccountCheck } from "./decide-access-request.server";
import { requireAdmin } from "@/lib/require-admin";

export const listAccessRequests = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      const requests = await drainPages(
        (from, to) =>
          supabaseAdmin
            .from("access_requests")
            .select("id, email, full_name, message, status, created_at, decided_at, decision_notes")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        { pageSize: 200, maxRows: 5000, label: "Access requests" },
      );
      return { requests };
    } catch {
      throw new Error("The access requests could not be loaded in full.");
    }
  });

export const checkAccessAccount = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d) => z.object({ id: z.string().guid() }).strict().parse(d))
  .handler(async ({ data }): Promise<AccountCheck> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { checkRequestAccount, supabaseDecideDeps } =
      await import("./decide-access-request.server");
    try {
      return await checkRequestAccount(
        supabaseDecideDeps(supabaseAdmin as unknown as AdminClientLike),
        data.id,
      );
    } catch {
      return "unavailable";
    }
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
    const { data: removed, error } = await supabaseAdmin
      .from("access_requests")
      .delete()
      .eq("id", data.id)
      .neq("status", "pending")
      .select("id")
      .maybeSingle();
    if (!error && !removed) return { error: "This history entry has changed. Refresh the list." };
    if (error) {
      console.error("[access-requests] delete failed:", error.code);
      return { error: "The request could not be removed. Please try again." };
    }
    return { ok: true };
  });
