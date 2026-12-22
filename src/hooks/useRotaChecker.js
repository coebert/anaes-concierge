import { useCallback, useEffect, useRef, useState } from "react";
const defaultWorker = () =>
  new Worker(new URL("../workers/rota-checker.worker.js", import.meta.url), { type: "module" });
export function useRotaChecker(createWorker = defaultWorker) {
  const worker = useRef(null),
    closed = useRef(false),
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
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      worker.current?.terminate();
      worker.current = null;
      for (const item of pending.current.values()) {
        clearTimeout(item.timer);
        item.reject(Error("The checker was closed."));
      }
      pending.current.clear();
    };
  }, []);
  const run = useCallback(
    (kind, payload = {}, transfer = []) => {
      if (closed.current) return Promise.reject(Error("The checker was closed."));
      setError("");
      if (pending.current.size)
        return Promise.reject(Error("Wait for the current operation to finish."));
      if (!worker.current) {
        if (typeof Worker === "undefined")
          return Promise.reject(Error("This browser cannot run the spreadsheet checker."));
        const instance = createWorker();
        worker.current = instance;
        instance.onmessage = (event) => {
          if (worker.current !== instance) return;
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
        instance.onerror = instance.onmessageerror = () => {
          if (worker.current !== instance) return;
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
        try {
          worker.current.postMessage({ id, kind, payload }, transfer);
        } catch {
          clearTimeout(timer);
          pending.current.delete(id);
          setBusy(null);
          reject(Error("The workbook could not be sent to the local checker. Please try again."));
        }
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
