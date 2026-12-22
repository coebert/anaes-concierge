import { useSyncExternalStore } from "react";
import { CloudOff } from "lucide-react";

function watchNetwork(update: () => void) {
  window.addEventListener("offline", update);
  window.addEventListener("online", update);
  return () => {
    window.removeEventListener("offline", update);
    window.removeEventListener("online", update);
  };
}
export function ConnectionNotice() {
  const online = useSyncExternalStore(
    watchNetwork,
    () => navigator.onLine !== false,
    () => true,
  );
  if (online) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-b border-warning/50 bg-warning-muted px-4 py-3 text-sm text-foreground print:hidden"
    >
      <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <strong>You’re offline.</strong> Rota and leave details may be out of date. Reconnect and
        check any changes before relying on them.
      </div>
    </div>
  );
}
