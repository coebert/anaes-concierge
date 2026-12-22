import { useEffect, useState } from "react";
import { londonDateISO } from "@/lib/utils";

// Staff often keep a tab open overnight, or reopen it after a shift.
// Only the implicit date follows the hospital clock. A picked date stays put.
export function useLondonToday() {
  const [today, setToday] = useState(() => londonDateISO());
  useEffect(() => {
    const refresh = () => setToday(londonDateISO());
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}
