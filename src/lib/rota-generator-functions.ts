import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireActiveMember } from "@/lib/require-admin";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { loadLiveGeneratorSeed } from "@/lib/rota-generator-seed.server";
import { plainDate } from "@/features/rota-checker/time.js";
import { fetchGeneratorBankHolidays } from "@/features/rota-generator/bank-holidays.js";
const date = z
  .string()
  .length(10)
  .refine((value) => {
    try {
      plainDate(value);
      return true;
    } catch {
      return false;
    }
  }, "Choose a valid calendar date.");
const windowSchema = z
  .object({ from: date, to: date })
  .strict()
  .refine(
    (value) =>
      value.to >= value.from && (Date.parse(value.to) - Date.parse(value.from)) / 86400000 < 182,
    "Choose a planning period of at most 26 weeks.",
  );
export const getGeneratorSourceData = createServerFn({ method: "GET" })
  .middleware([requireActiveMember])
  .inputValidator(windowSchema)
  .handler(async ({ context, data }) => {
    return loadLiveGeneratorSeed(supabaseAdmin, context.roles, data);
  });
export const getGeneratorBankHolidays = createServerFn({ method: "GET" })
  .middleware([requireActiveMember])
  .handler(() => fetchGeneratorBankHolidays());
