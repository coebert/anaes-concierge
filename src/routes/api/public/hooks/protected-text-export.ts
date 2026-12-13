import { createFileRoute } from "@tanstack/react-router";
import { PROTECTED_EXPORT_CONFIG } from "@/lib/protected-export-config";
import { protectedExportReply } from "@/lib/protected-export-protocol";
export const Route = createFileRoute("/api/public/hooks/protected-text-export")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        protectedExportReply(request, {
          config: PROTECTED_EXPORT_CONFIG,
          decrypt: async (cipher: string) => {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data, error } = await supabaseAdmin.rpc("admin_decrypt_text", {
              p_cipher: "\\x" + cipher,
            });
            if (error) throw new Error("Source protected export unavailable");
            return data;
          },
        }),
    },
  },
});
