import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRotaChecker, downloadWorkbook } from "@/hooks/useRotaChecker";
import ImportSetup from "./ImportSetup";
import DetectedRotas from "./DetectedRotas";
import CheckSettings from "./CheckSettings";
import CheckResults from "./CheckResults";
import PageHeading from "@/components/rota/PageHeading";
import { initialCheckDates } from "@/features/rota-checker/draft-period";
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
    [detected, setDetected] = useState(null),
    [expanded, setExpanded] = useState(false),
    [pendingGrid, setPendingGrid] = useState(false),
    [model, setModel] = useState(null),
    [config, updateConfig] = useState(null),
    [definitions, updateDefinitions] = useState([]),
    [dirty, setDirty] = useState(false),
    [imported, setImported] = useState(null),
    [sources, setSources] = useState([]),
    [options, updateOptions] = useState(defaults),
    [result, setResult] = useState(null),
    [fileName, setFileName] = useState(""),
    [reading, setReading] = useState(false),
    feedback = useRef(null),
    report = useRef(null),
    blocked = !!busy || reading;
  useEffect(() => {
    if (error) feedback.current?.focus();
  }, [error]);
  useEffect(() => {
    if (result) {
      report.current?.focus();
      report.current?.scrollIntoView({ block: "start" });
    }
  }, [result]);
  const replace = () =>
    !model ||
    window.confirm(
      "Discard the current workbook, mappings and results if this succeeds? Download your report first to keep it.",
    );
  const perform = async (task) => {
    setError("");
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
    setDetected(null);
    setExpanded(false);
    setPendingGrid(false);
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
    if (!next.imported) updateOptions(defaults);
    else
      updateOptions((p) => ({
        ...defaults,
        profiles: Object.fromEntries(
          next.imported.people.flatMap((person) => {
            const previous = imported?.people.find((old) => old.id === person.id);
            return previous &&
              previous.name === person.name &&
              previous.rotaCohort === person.rotaCohort &&
              Object.hasOwn(p.profiles, person.id)
              ? [[person.id, p.profiles[person.id]]]
              : [];
          }),
        ),
        ...initialCheckDates(next.imported, imported, p),
        allClinicalCover: false,
        holidaysConfirmed: false,
        bankHolidays: (next.imported.draftEvidence?.holidays ?? [])
          .filter((date) => {
            const { windowStart, windowEnd } = initialCheckDates(next.imported, imported, p);
            return date >= windowStart && date <= windowEnd;
          })
          .join(", "),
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
      if (!replace()) return;
      setReading(true);
      try {
        const buffer = await file.arrayBuffer(),
          next = await run("load", { buffer }, [buffer]);
        reset();
        selectModel(next);
        setDetected(next.detected ?? null);
        setFileName(file.name);
      } finally {
        setReading(false);
      }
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
  const checkGrids = () =>
    perform(async () => {
      if (imported && !pendingGrid) {
        setResult(await run("analyze", { sheetName: model.sheetName, options }));
        return;
      }
      const next = await run("preview-grids", detected);
      const dates = initialCheckDates(next.imported, imported, options);
      const settings = {
        ...defaults,
        ...dates,
        bankHolidays: detected.holidays
          .filter((d) => d >= dates.windowStart && d <= dates.windowEnd)
          .join(", "),
      };
      selectModel(next.model);
      setImported(next.imported);
      setSources(next.sources);
      updateOptions(settings);
      setPendingGrid(false);
      setResult(await run("analyze", { sheetName: next.model.sheetName, options: settings }));
    });
  const demo = () =>
    perform(async () => {
      if (!replace()) return;
      const next = await run("demo", { today: today() });
      reset();
      selectModel(next);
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
          <label
            className={button + " cursor-pointer focus-within:ring-2 focus-within:ring-primary"}
          >
            Choose Excel file
            <input
              className="sr-only"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={blocked}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                load(file);
              }}
            />
          </label>
          <button
            type="button"
            disabled={blocked}
            className={button}
            onClick={() =>
              perform(async () => downloadWorkbook(await run("template", { today: today() })))
            }
          >
            Download template
          </button>
          <button type="button" disabled={blocked} className={button} onClick={demo}>
            Try a demonstration
          </button>
          {model && (
            <button
              type="button"
              disabled={blocked}
              className={button}
              onClick={() =>
                perform(async () => {
                  if (!replace()) return;
                  await run("clear");
                  reset();
                })
              }
            >
              Clear workbook
            </button>
          )}
        </div>
        {fileName && <p className="break-all text-sm font-medium">{fileName}</p>}
        <p className="text-xs text-muted-foreground">
          Up to 5 MB, 20 sheets and 100,000 cells. A complete generator workbook also allows up to
          20,000 rows on its values-only duty sheet. The rules are based on {RULESET.version};
          missing evidence is reported as unassessed. The report does not certify full compliance.
        </p>
      </section>
      {error && (
        <div
          ref={feedback}
          tabIndex={-1}
          role="alert"
          className="scroll-mt-24 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm"
        >
          {error}
        </div>
      )}
      {reading && !busy && <p role="status">Reading workbook…</p>}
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
        <fieldset disabled={blocked} className="min-w-0 w-full space-y-5 disabled:opacity-70">
          {detected ? (
            <DetectedRotas
              setup={detected}
              expanded={expanded}
              setExpanded={setExpanded}
              change={(value) => {
                setDetected(value);
                setPendingGrid(true);
                setResult(null);
              }}
              hasImport={!!imported}
              busy={blocked}
              onCheck={checkGrids}
              onManual={() => {
                if (
                  pendingGrid &&
                  !window.confirm(
                    "Switch to individual worksheets and discard pending changes to the combined setup?",
                  )
                )
                  return;
                setPendingGrid(false);
                setDetected(null);
                setResult(null);
              }}
            />
          ) : (
            <>
              <ImportSetup
                model={model}
                config={config}
                setConfig={setConfig}
                definitions={definitions}
                setDefinitions={setDefinitions}
                onSheet={switchSheet}
                onRefresh={refresh}
                busy={blocked}
              />
              <section className="space-y-3 rounded-xl border bg-card p-5">
                <h2 className="text-lg font-semibold">2. Include worksheets</h2>
                <button type="button" className={button + " bg-accent"} onClick={add}>
                  {currentIncluded
                    ? "Update included worksheet"
                    : "Add this worksheet to the analysis"}
                </button>
                <p className="text-xs text-muted-foreground">
                  Add the SHO and registrar worksheets separately if they are on different tabs. All
                  included sheets are checked together for clashes; proposed swaps stay within the
                  same confirmed group. Only added or updated mappings are used.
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
            </>
          )}
          {imported && !pendingGrid && (
            <details
              key={detected ? "combined" : "individual"}
              open={!detected}
              className="space-y-4"
            >
              <summary className="cursor-pointer font-medium">
                {detected
                  ? "Adjust the check period, personal settings and departmental cover"
                  : "Review check settings"}
              </summary>
              <CheckSettings
                key={JSON.stringify(imported.sheets)}
                imported={imported}
                options={options}
                setOptions={setOptions}
              />
              <button
                type="button"
                className="rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground disabled:opacity-40"
                disabled={!sources.length || (dirty && currentIncluded)}
                onClick={analyze}
              >
                Check included rotas
              </button>
            </details>
          )}
        </fieldset>
      )}
      {result && (
        <div ref={report} tabIndex={-1} className="scroll-mt-24">
          <CheckResults
            key={JSON.stringify([result.report.window, options])}
            result={result}
            onReview={
              detected
                ? () => {
                    setExpanded(true);
                    const panel = document.getElementById("detected-rotas");
                    panel?.focus();
                    panel?.scrollIntoView({ block: "start" });
                  }
                : null
            }
            busy={blocked}
            onExport={() => perform(async () => downloadWorkbook(await run("export")))}
          />
        </div>
      )}
    </>
  );
}
