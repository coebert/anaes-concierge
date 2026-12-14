import { useRotaChecker } from "./useRotaChecker";
const createWorker = () =>
  new Worker(new URL("../workers/rota-generator.worker.js", import.meta.url), { type: "module" });
export function useRotaGenerator() {
  return useRotaChecker(createWorker);
}
