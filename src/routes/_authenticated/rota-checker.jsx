import { createFileRoute } from "@tanstack/react-router";
import RotaChecker from "@/components/rota-checker/RotaChecker";
import { useAuth } from "@/lib/auth-context";
import { createElement, useEffect, useState } from "react";

// Keep a workbook within the signed-in session that opened it. A browser
// can restore a whole page (including React state) from its history cache.
function CheckerPage() {
  const { user } = useAuth();
  const [revision, reset] = useState(0);
  useEffect(() => {
    const restored = (e) => {
      if (e.persisted) reset((n) => n + 1);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
  return user ? createElement(RotaChecker, { key: user.id + ":" + revision }) : null;
}
export const Route = createFileRoute("/_authenticated/rota-checker")({
  head: () => ({ meta: [{ title: "Excel rota checker · Anaesthesia Rota Ally" }] }),
  ssr: false,
  component: CheckerPage,
});
