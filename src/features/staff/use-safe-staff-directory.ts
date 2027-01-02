import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getActiveMembership } from "@/lib/app-membership";
import { useAuth } from "@/lib/auth-context";
import { listActiveStaffSafe, listStaffByIdsSafe } from "./staff-directory.functions";
import { canReadSafeProfilesDirectly, readSafeProfiles } from "./safe-profile-reads";

/** Use existing RLS-authorised safe reads where possible, independently of
 * the host's privileged server-function runtime. Other members' cross-staff
 * directory queries retain the existing protected server path. */
export function useSafeStaffDirectory() {
  const { user, membership } = useAuth();
  const listActive = useServerFn(listActiveStaffSafe);
  const lookup = useServerFn(listStaffByIdsSafe);

  async function member() {
    if (!user || membership !== "active") throw Error("Could not verify your access.");
    return { userId: user.id, ...(await getActiveMembership(supabase, user.id)) };
  }

  return {
    async listActive() {
      const { roles, userId } = await member();
      const scope = { activeOnly: true } as const;
      if (canReadSafeProfilesDirectly(roles, userId, scope)) {
        return readSafeProfiles(supabase, scope);
      }
      return listActive();
    },
    async lookup(ids: string[]) {
      const { roles, userId } = await member();
      const scope = { ids };
      if (canReadSafeProfilesDirectly(roles, userId, scope)) {
        return readSafeProfiles(supabase, scope);
      }
      return lookup({ data: { ids } });
    },
  };
}
