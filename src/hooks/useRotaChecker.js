import { useCallback, useEffect, useRef, useState } from "react";
const defaultWorker = () =>
  new Worker(new URL("../workers/rota-checker.worker.js", import.meta.url), { type: "module" });
export function useRotaChecker(createWorker = defaultWorker) {
  const worker = useRef(null),
    pending = useRef(new Map()),
    sequence = useRef(0),
    [busy, setBusy] = useState(null),
    [error, setError] = useState("");
  const stop = useCallback((message = "Processing cancelled") => {
    worker.current?.terminate();
    worker.current = null;
    for (const item of pending.current.values()) {
      clearTimeout(item.timer);
      item.reject(Error(message));
    }
    pending.current.clear();
    setBusy(null);
  }, []);
  useEffect(
    () => () => {
      worker.current?.terminate();
      for (const item of pending.current.values()) {
        clearTimeout(item.timer);
        item.reject(Error("The checker was closed."));
      }
      pending.current.clear();
    },
    [],
  );
  const run = useCallback(
    (kind, payload = {}, transfer = []) => {
      setError("");
      if (pending.current.size)
        return Promise.reject(Error("Wait for the current operation to finish."));
      if (!worker.current) {
        if (typeof Worker === "undefined")
          return Promise.reject(Error("This browser cannot run the spreadsheet checker."));
        worker.current = createWorker();
        worker.current.onmessage = (event) => {
          const { id, ok, result, error: message } = event.data,
            item = pending.current.get(id);
          if (!item) return;
          clearTimeout(item.timer);
          pending.current.delete(id);
          setBusy(null);
          if (ok) item.resolve(result);
          else {
            setError(message);
            item.reject(Error(message));
          }
        };
        worker.current.onerror = () => {
          setError("The spreadsheet processor could not start. Reload and try again.");
          stop("The spreadsheet processor could not start.");
        };
      }
      const id = ++sequence.current;
      setBusy(kind);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          setError("Processing took too long. Try a smaller rota-only workbook.");
          stop("Processing timed out. Select the workbook again.");
        }, 30000);
        pending.current.set(id, { resolve, reject, timer });
        worker.current.postMessage({ id, kind, payload }, transfer);
      });
    },
    [stop, createWorker],
  );
  return { run, busy, error, setError, cancel: stop };
}
export function downloadWorkbook({ buffer, filename }) {
  const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
