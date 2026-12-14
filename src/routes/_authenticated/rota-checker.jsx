import { createFileRoute } from "@tanstack/react-router";
import RotaChecker from "@/components/rota-checker/RotaChecker";
export const Route = createFileRoute("/_authenticated/rota-checker")({
  head: () => ({ meta: [{ title: "Excel rota checker · Anaesthesia Rota Ally" }] }),
  ssr: false,
  component: RotaChecker,
});
