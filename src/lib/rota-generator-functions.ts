import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireActiveMember } from "@/lib/require-admin";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { loadLiveGeneratorSeed } from "@/lib/rota-generator-seed.server";
import { planningPeriod } from "@/features/rota-generator/planning-period.js";
import { fetchGeneratorBankHolidays } from "@/features/rota-generator/bank-holidays.js";
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid calendar date.");
const windowSchema = z
  .object({ from: date, to: date })
  .strict()
  .refine((value) => {
    try {
      planningPeriod({ startDate: value.from, endDate: value.to });
      return true;
    } catch {
      return false;
    }
  }, "Choose valid planning dates spanning at most 26 weeks.");
export const getGeneratorSourceData = createServerFn({ method: "GET" })
  .middleware([requireActiveMember])
  .inputValidator(windowSchema)
  .handler(async ({ context, data }) => {
    return loadLiveGeneratorSeed(supabaseAdmin, context.roles, data);
  });
export const getGeneratorBankHolidays = createServerFn({ method: "GET" })
  .middleware([requireActiveMember])
  .handler(() => fetchGeneratorBankHolidays());
