import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireActiveMember } from "@/lib/require-admin";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { drainPages } from "@/lib/paged-fetch-core";
import { generatorSeed } from "@/features/rota-generator/source-model.js";
import { addDays, plainDate } from "@/features/rota-checker/time.js";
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
    if (!context.roles.has("admin") && !context.roles.has("rota_coordinator"))
      throw Error("Forbidden: rota coordinator access required");
    const profiles = await drainPages(
      (from, to) =>
        supabaseAdmin
          .from("profiles")
          .select("id,full_name,grade,active,left_at,start_date,rotation_end_date,ltft_days_off")
          .eq("grade", "trainee")
          .eq("active", true)
          .is("left_at", null)
          .order("id")
          .range(from, to),
      { maxRows: 200, label: "generator.trainees" },
    );
    const ids = profiles.map((p) => p.id);
    if (!ids.length) return generatorSeed([], [], [], data.from, data.to, false);
    const [allowances, leave] = await Promise.all([
      drainPages(
        (from, to) =>
          supabaseAdmin
            .from("leave_allowances")
            .select("id,staff_id,leave_year_start,ltft_fraction")
            .in("staff_id", ids)
            .order("id")
            .range(from, to),
        { maxRows: 5000, label: "generator.allowances" },
      ),
      drainPages(
        (from, to) =>
          supabaseAdmin
            .from("leave_requests")
            .select("id,staff_id,type,status,start_date,end_date")
            .in("staff_id", ids)
            .in("status", ["approved", "pending"])
            .lte("start_date", addDays(data.to, 3))
            .gte("end_date", addDays(data.from, -14))
            .order("id")
            .range(from, to),
        { maxRows: 5000, label: "generator.leave" },
      ),
    ]);
    return generatorSeed(profiles, allowances, leave, data.from, data.to, false);
  });
export const getGeneratorBankHolidays = createServerFn({ method: "GET" })
  .middleware([requireActiveMember])
  .handler(() => fetchGeneratorBankHolidays());
