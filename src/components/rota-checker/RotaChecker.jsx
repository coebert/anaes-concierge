import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRotaChecker, downloadWorkbook } from "@/hooks/useRotaChecker";
import ImportSetup from "./ImportSetup";
import CheckSettings from "./CheckSettings";
import CheckResults from "./CheckResults";
import PageHeading from "@/components/rota/PageHeading";
import { RULESET } from "@/features/rota-checker/rules";
const button = "rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40";
const defaults = {
  completeWindow: false,
  fullCycle: false,
  repeats: false,
  referenceConfirmed: false,
  averagingMode: "generic",
  leaveAdjustmentDays: 0,
  profiles: {},
};
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export default function RotaChecker() {
  const { run, busy, error, setError, cancel } = useRotaChecker(),
    [model, setModel] = useState(null),
    [config, updateConfig] = useState(null),
    [definitions, updateDefinitions] = useState([]),
    [dirty, setDirty] = useState(false),
    [imported, setImported] = useState(null),
    [sources, setSources] = useState([]),
    [options, updateOptions] = useState(defaults),
    [result, setResult] = useState(null),
    [fileName, setFileName] = useState("");
  const perform = async (task) => {
    try {
      await task();
    } catch (e) {
      setError(e.message ?? "Processing failed.");
    }
  };
  const setConfig = (value) => {
      updateConfig(value);
      setDirty(true);
      setResult(null);
    },
    setDefinitions = (value) => {
      updateDefinitions(value);
      setDirty(true);
      setResult(null);
    },
    setOptions = (value) => {
      updateOptions(value);
      setResult(null);
    };
  const selectModel = (next) => {
    setModel(next);
    updateConfig(next.config);
    updateDefinitions(next.definitions);
    setDirty(false);
    setResult(null);
  };
  const reset = () => {
    setModel(null);
    updateConfig(null);
    updateDefinitions([]);
    setImported(null);
    setSources([]);
    setResult(null);
    updateOptions(defaults);
    setDirty(false);
    setFileName("");
  };
  const acceptImport = (next) => {
    setImported(next.imported);
    setSources(next.sources);
    setResult(null);
    if (next.imported)
      updateOptions((p) => ({
        ...p,
        windowStart:
          !p.windowStart || p.windowStart === imported?.firstDate
            ? (next.imported.firstDate ?? "")
            : p.windowStart,
        windowEnd:
          !p.windowEnd || p.windowEnd === imported?.lastDate
            ? (next.imported.lastDate ?? "")
            : p.windowEnd,
        allClinicalCover: false,
        holidaysConfirmed: false,
        bankHolidays: "",
        profiles: {},
        completeWindow: false,
        fullCycle: false,
        repeats: false,
        referenceConfirmed: false,
      }));
  };
  const load = (file) =>
    perform(async () => {
      if (!file) return;
      if (!/\.xlsx$/i.test(file.name))
        throw Error(
          "Save the rota as an unencrypted .xlsx workbook first. Legacy .xls files are not supported.",
        );
      if (file.size > 5 * 1024 * 1024) throw Error("Use a rota-only workbook no larger than 5 MB.");
      reset();
      const buffer = await file.arrayBuffer(),
        next = await run("load", { buffer }, [buffer]);
      selectModel(next);
      setFileName(file.name);
    });
  const add = () =>
    perform(async () => {
      const next = await run("preview", { sheetName: model.sheetName, config, definitions });
      acceptImport(next);
      setDirty(false);
    });
  const switchSheet = (name) =>
    perform(async () => {
      if (dirty && sources.some((p) => p.name === model.sheetName))
        throw Error(
          "Update this included worksheet before switching, so your changes are checked.",
        );
      selectModel(await run("sheet", { name }));
    });
  const refresh = () =>
    perform(async () => {
      const next = await run("codes", { sheetName: model.sheetName, config }),
        prior = new Map(definitions.map((d) => [d.code, d]));
      setDefinitions(next.definitions.map((d) => prior.get(d.code) ?? d));
    });
  const remove = (name) =>
    perform(async () => {
      acceptImport(await run("remove-sheet", { name }));
    });
  const analyze = () =>
    perform(async () => {
      if (dirty && sources.some((p) => p.name === model.sheetName))
        throw Error("Update the current worksheet before running the analysis.");
      setResult(await run("analyze", { sheetName: model.sheetName, options }));
    });
  const demo = () =>
    perform(async () => {
      reset();
      selectModel(await run("demo", { today: today() }));
      setFileName("Demonstration rota — synthetic doctors");
    });
  const currentIncluded = sources.some((p) => p.name === model?.sheetName);
  return (
    <>
      <PageHeading
        title="Excel rota checker"
        description="Find rota clashes, assess working-time rules and explore changes within the same SHO or registrar rota group."
      />
      <p className="text-sm">
        <Link to="/rota-generator" className="text-primary underline">
          Generate a new junior rota
        </Link>{" "}
        using LTFT patterns, future leave and not-on-call requests.
      </p>
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div>
          <h2 className="text-lg font-semibold">Choose your workbook</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            The spreadsheet is processed in your browser and is not uploaded or saved by this
            checker. Include handover and all work commitments. Close the page or clear the workbook
            to discard it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className={button + " cursor-pointer"}>
            Choose Excel file
            <input
              className="sr-only"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={!!busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                load(file);
              }}
            />
          </label>
          <button
            type="button"
            disabled={!!busy}
            className={button}
            onClick={() =>
              perform(async () => downloadWorkbook(await run("template", { today: today() })))
            }
          >
            Download template
          </button>
          <button type="button" disabled={!!busy} className={button} onClick={demo}>
            Try a demonstration
          </button>
          {model && (
            <button
              type="button"
              disabled={!!busy}
              className={button}
              onClick={() =>
                perform(async () => {
                  await run("clear");
                  reset();
                })
              }
            >
              Clear workbook
            </button>
          )}
        </div>
        {fileName && <p className="text-sm font-medium">{fileName}</p>}
        <p className="text-xs text-muted-foreground">
          Up to 5 MB, 20 sheets and 100,000 cells. The rules are based on {RULESET.version}; missing
          evidence is reported as unassessed. The report does not certify full compliance.
        </p>
      </section>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-950"
        >
          {error}
        </div>
      )}
      {busy && (
        <div
          role="status"
          className="flex items-center justify-between rounded-lg bg-accent p-4 text-sm"
        >
          <span>Processing spreadsheet…</span>
          <button
            type="button"
            className="underline"
            onClick={() => {
              cancel();
              reset();
              setError("Processing cancelled. Choose the workbook again to restart.");
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {model && (
        <fieldset disabled={!!busy} className="min-w-0 w-full space-y-5 disabled:opacity-70">
          <ImportSetup
            model={model}
            config={config}
            setConfig={setConfig}
            definitions={definitions}
            setDefinitions={setDefinitions}
            onSheet={switchSheet}
            onRefresh={refresh}
            busy={!!busy}
          />
          <section className="space-y-3 rounded-xl border bg-card p-5">
            <button type="button" className={button + " bg-accent"} onClick={add}>
              {currentIncluded ? "Update included worksheet" : "Add this worksheet to the analysis"}
            </button>
            <p className="text-xs text-muted-foreground">
              Add the SHO and registrar worksheets separately if they are on different tabs. All
              included sheets are checked together for clashes; proposed swaps stay within the same
              confirmed group. Only added or updated mappings are used.
            </p>
            {dirty && (
              <p className="text-sm text-amber-700">
                This mapping has changes that have not been added to the analysis.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {sources.map((p) => (
                <span
                  className="inline-flex items-center gap-3 rounded-lg border px-3 py-2 text-sm"
                  key={p.name}
                >
                  {p.name}
                  <button
                    type="button"
                    className="underline"
                    aria-label={"Remove " + p.name + " from analysis"}
                    onClick={() => remove(p.name)}
                  >
                    Remove
                  </button>
                </span>
              ))}
            </div>
          </section>
          {imported && (
            <>
              <CheckSettings imported={imported} options={options} setOptions={setOptions} />
              <button
                type="button"
                className="rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground disabled:opacity-40"
                disabled={!sources.length || (dirty && currentIncluded)}
                onClick={analyze}
              >
                Check included rotas
              </button>
            </>
          )}
        </fieldset>
      )}
      {result && (
        <CheckResults
          key={JSON.stringify([result.report.window, options])}
          result={result}
          busy={!!busy}
          onExport={() => perform(async () => downloadWorkbook(await run("export")))}
        />
      )}
    </>
  );
}
