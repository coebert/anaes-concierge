import { createFileRoute } from "@tanstack/react-router";
import RotaGenerator from "@/components/rota-generator/RotaGenerator";
export const Route = createFileRoute("/_authenticated/rota-generator")({
  head: () => ({ meta: [{ title: "Junior rota generator · Anaesthesia Rota Ally" }] }),
  ssr: false,
  component: RotaGenerator,
});
