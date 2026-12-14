import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireActiveMember } from "@/lib/require-admin";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { submission } from "./model";
import { inbox, submit, withdraw } from "./service.server";

export const getPlanningRequests = createServerFn({ method: "POST" })
  .middleware([requireActiveMember])
  .handler(({ context }) => inbox(supabaseAdmin, context));
export const sendPlanningRequests = createServerFn({ method: "POST" })
  .middleware([requireActiveMember])
  .inputValidator(submission)
  .handler(({ context, data }) => submit(supabaseAdmin, context, data));
export const withdrawPlanningRequest = createServerFn({ method: "POST" })
  .middleware([requireActiveMember])
  .inputValidator(z.object({ staffId: z.string().uuid(), id: z.string().uuid() }).strict())
  .handler(({ context, data }) => withdraw(supabaseAdmin, context, data));
