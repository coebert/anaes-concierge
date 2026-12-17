import { generateRota } from "../features/rota-generator/generate.js";
import {
  importGeneratorWorkbook,
  exportGeneratorInputs,
  exportGeneratedRota,
  demonstrationPlan,
} from "../features/rota-generator/workbook.js";
let last = null;
self.onmessage = async (event) => {
  const { id, kind, payload = {} } = event.data;
  try {
    let result;
    if (kind === "load") {
      result = { input: await importGeneratorWorkbook(payload.buffer) };
      // An incomplete replacement can still be declined in the browser.
      // Keep the previous export until the user accepts it and sends clear.
      if (!result.input.missingSheets?.length && !result.input.missingSettings?.length) last = null;
    } else if (kind === "demo") {
      last = null;
      result = { input: demonstrationPlan(payload.startDate) };
    } else if (kind === "generate") {
      last = null;
      const report = generateRota(payload.input);
      last = { input: payload.input, result: report };
      result = report;
    } else if (kind === "inputs")
      result = {
        buffer: await exportGeneratorInputs(payload.input),
        filename: "rota-generator-inputs.xlsx",
      };
    else if (kind === "export") {
      if (!last) throw Error("Generate a draft before exporting.");
      result = {
        buffer: await exportGeneratedRota(last.input, last.result),
        filename: "generated-junior-rota-draft.xlsx",
      };
    } else if (kind === "clear") {
      last = null;
      result = { cleared: true };
    } else throw Error("Unknown generator action.");
    self.postMessage(
      { id, ok: true, result },
      result?.buffer instanceof ArrayBuffer ? [result.buffer] : [],
    );
  } catch (error) {
    self.postMessage({ id, ok: false, error: error.message ?? "Generation failed." });
  }
};
