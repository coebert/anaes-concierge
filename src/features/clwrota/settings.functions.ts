import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdmin } from "@/lib/require-admin";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { checkRotaFeed } from "./connection-check.server";

/** Shared env accessor used by every CLWRota server function. */
export function getEnv() {
  const apiKey = process.env.CLWROTA_API_KEY;
  const baseUrl = process.env.CLWROTA_BASE_URL;
  if (!apiKey) throw new Error("CLWROTA_API_KEY is not configured");
  if (!baseUrl) throw new Error("CLWROTA_BASE_URL is not configured");
  return { apiKey, baseUrl: baseUrl.replace(/\/+$/, "") };
}

/** Check the saved rota report without triggering an import. */
export const testClwRotaConnection = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .handler(async () => {
    const { apiKey, baseUrl } = getEnv();
    const { data, error } = await supabaseAdmin
      .from("clwrota_sync_state")
      .select("rota_report_url")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error("Could not load the saved CLWRota report. Try again.");
    return checkRotaFeed({ apiKey, baseUrl, reportUrl: data?.rota_report_url ?? null });
  });

/** Load the current sync state row (settings + last run). */
export const getClwRotaSettings = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async ({ context }) => {
    const { data, error } = await supabaseAdmin
      .from("clwrota_sync_state")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return {
      settings: data ?? null,
      hasApiKey: Boolean(process.env.CLWROTA_API_KEY),
      hasBaseUrl: Boolean(process.env.CLWROTA_BASE_URL),
      baseUrl: process.env.CLWROTA_BASE_URL ?? null,
    };
  });

const urlOrNull = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().url().max(8000).nullable(),
);
const SettingsSchema = z.object({
  rota_report_url: urlOrNull,
  leave_report_url: urlOrNull,
  staff_report_url: urlOrNull,
  sync_days_back: z.coerce.number().int().min(0).max(3650).default(30),
  sync_days_ahead: z.coerce.number().int().min(1).max(3650).default(120),
  auto_reclassify_trainee_solo: z.coerce.boolean().default(false),
});

export const saveClwRotaSettings = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((input) => SettingsSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { error } = await supabaseAdmin.from("clwrota_sync_state").upsert({ id: 1, ...data });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
