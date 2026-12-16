import { useEffect, useRef, useState } from "react";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { periodProblem } from "@/features/rota-generator/period";
import { planningPeriod, holidayRows } from "@/features/rota-generator/planning-period";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRotaGenerator } from "@/hooks/useRotaGenerator";
import { downloadWorkbook } from "@/hooks/useRotaChecker";
import { useAuth } from "@/lib/auth-context";
import { getGeneratorSourceData, getGeneratorBankHolidays } from "@/lib/rota-generator-functions";
import { DEFAULTS } from "@/features/rota-generator/config";
import { addDays, dayNumber } from "@/features/rota-checker/time";
import PageHeading from "@/components/rota/PageHeading";
import GeneratorSettings from "./GeneratorSettings";
import GeneratorTables from "./GeneratorTables";
import GeneratorDeclarations from "./GeneratorDeclarations";
import GeneratorResults from "./GeneratorResults";
const button = "rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40";
const nextMonday = () => {
  const d = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return addDays(d, (8 - dayNumber(d)) % 7);
};
export default function RotaGenerator() {
  const [input, setInput] = useState(DEFAULTS),
    [result, setResult] = useState(null),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(false),
    [retry, setRetry] = useState(null),
    [unavailable, setUnavailable] = useState(null),
    dateProblem = periodProblem(input.startDate, input.endDate),
    [sourcePeriod, setSourcePeriod] = useState(null),
    feedback = useRef(null),
    report = useRef(null),
    { run, busy, error, setError, cancel } = useRotaGenerator(),
    auth = useAuth(),
    canCoordinate = auth.isCoordinatorOrAdmin(),
    source = useServerFn(getGeneratorSourceData),
    holidays = useServerFn(getGeneratorBankHolidays),
    disabled = !!busy || loading,
    hasRows = !!(input.staff.length || input.absences.length || input.fixed.length),
    periodChanged =
      sourcePeriod &&
      (sourcePeriod.startDate !== input.startDate || sourcePeriod.endDate !== input.endDate);
  useEffect(() => {
    if (error) feedback.current?.focus();
  }, [error]);
  useEffect(() => {
    if (result) report.current?.focus();
  }, [result]);
  const replace = (action) =>
    (!hasRows && !input.holidays.length && input === DEFAULTS) ||
    window.confirm(
      action +
        " This replaces your current inputs and draft in this browser. Download the inputs first to keep a copy.",
    );
  const perform = async (task) => {
      setError("");
      setRetry(null);
      try {
        await task();
      } catch (e) {
        setError(e.message ?? "The draft could not be created.");
      }
    },
    change = (next) => {
      if (
        next === DEFAULTS ||
        (next.staff !== input.staff &&
          next.absences !== input.absences &&
          next.fixed !== input.fixed)
      )
        setUnavailable(null);
      setInput(next);
      setResult(null);
      setNotice("");
      setRetry(null);
      setError("");
    };
  const demo = () =>
    perform(async () => {
      if (!replace("Load the demonstration?")) return;
      const r = await run("demo", { startDate: nextMonday() });
      change(r.input);
      setSourcePeriod(null);
      setNotice(
        "Demonstration uses synthetic doctors and sample requests. Load and confirm bank holidays before relying on a generated draft.",
      );
    });
  const load = (file) =>
    perform(async () => {
      if (!file) return;
      if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024)
        throw Error("Choose a generator .xlsx workbook no larger than 5 MB.");
      if (!replace("Import this workbook?")) return;
      setLoading(true);
      let r;
      try {
        const buffer = await file.arrayBuffer();
        r = await run("load", { buffer }, [buffer]);
      } finally {
        setLoading(false);
      }
      // Preserve explicit review of incomplete templates without dropping support for older exports.
      const warnings = [
        r.input.missingSheets?.length &&
          "Missing worksheets will be empty. Review " + r.input.missingSheets.join(", ") + ".",
        r.input.missingSettings?.length &&
          "Default values will be used for " + r.input.missingSettings.join(", ") + ".",
      ]
        .filter(Boolean)
        .join(" ");
      if (warnings && !window.confirm(warnings + " Import and review these inputs manually?"))
        return;
      if (warnings) await run("clear");
      change(r.input);
      setSourcePeriod(null);
      setNotice(
        (warnings ? warnings + " " : "") +
          "Imported generator workbook. Review its current availability and confirm the planning evidence.",
      );
    });
  const loadSource = () =>
    perform(async () => {
      const period = planningPeriod(input);
      if (
        hasRows &&
        !window.confirm(
          "Replace doctors, requests and fixed duties with app data? This clears manual changes and fixed duties. Download your inputs first to keep a copy.",
        )
      )
        return;
      setLoading(true);
      setNotice("");
      try {
        const r = await source({ data: { from: period.startDate, to: period.endDate } });
        if (!r.staff.length)
          throw Error("No active trainees returned. Your current tables are unchanged.");
        change({
          ...input,
          staff: r.staff,
          absences: r.absences,
          fixed: r.fixed,
          availabilityConfirmed: false,
          boundaryConfirmed: false,
          budgetsConfirmed: false,
          referenceConfirmed: false,
        });
        setUnavailable(null);
        setSourcePeriod(period);
        setNotice(r.warning);
      } catch (e) {
        setResult(null);
        setUnavailable("staff");
        setRetry("staff");
        throw e;
      } finally {
        setLoading(false);
      }
    });
  const loadHolidays = () =>
    perform(async () => {
      const period = planningPeriod(input);
      if (
        input.holidays.length &&
        !window.confirm("Replace the bank holiday table with GOV.UK dates for this period?")
      )
        return;
      setLoading(true);
      setNotice("");
      try {
        const rows = holidayRows(period, await holidays());
        setUnavailable(null);
        change({ ...input, holidays: rows, holidaysConfirmed: false });
        setNotice(
          "Loaded " +
            rows.length +
            " England/Wales bank holidays from GOV.UK. Review and confirm the dates below.",
        );
      } catch (e) {
        setResult(null);
        setUnavailable("holidays");
        setRetry("holidays");
        throw e;
      } finally {
        setLoading(false);
      }
    });
  return (
    <>
      <PageHeading
        title="Junior rota generator"
        description="Build a reviewable draft around separate SHO and registrar cover, LTFT work schedules and future requests."
      />
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <p className="text-sm">
          Enter or import the junior doctors, leave and requests, then generate a draft. The search
          preserves hard constraints and reports uncovered periods when it cannot find safe cover.
          Rota generation runs in your browser; input workbooks and generated duties are not
          uploaded or saved by this feature.
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={button} disabled={disabled} onClick={demo}>
            Try a demonstration
          </button>
          <button
            type="button"
            className={button}
            disabled={disabled}
            onClick={() => perform(async () => downloadWorkbook(await run("inputs", { input })))}
          >
            Download inputs / blank template
          </button>
          <label
            className={button + " cursor-pointer focus-within:ring-2 focus-within:ring-primary"}
          >
            Import generator workbook
            <input
              className="sr-only"
              type="file"
              accept=".xlsx"
              disabled={disabled}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                load(file);
              }}
            />
          </label>
          <button
            type="button"
            className={button}
            disabled={disabled}
            onClick={() =>
              perform(async () => {
                if (!replace("Clear all?")) return;
                await run("clear");
                setSourcePeriod(null);
                change(DEFAULTS);
                setNotice("");
              })
            }
          >
            Clear all
          </button>
          {(auth.isTrainee() || canCoordinate) && (
            <Link className={button} to="/rota-requests">
              Trainee rota requests
            </Link>
          )}
          <Link className={button} to="/rota-checker">
            Check an existing Excel rota
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">
          Up to 200 doctors, 26 weeks and 20,000 duties per draft. The bounded search is not an
          exhaustive optimiser. Use Download inputs to keep an editable copy; closing the page
          discards browser-held inputs.
        </p>
      </section>
      {error && (
        <div ref={feedback} tabIndex={-1} className="scroll-mt-24">
          {retry ? (
            <QueryErrorNotice
              error={error}
              what={retry === "staff" ? "app staff and leave" : "bank holidays"}
              stale={retry === "staff" ? hasRows : !!input.holidays.length}
              onRetry={disabled ? undefined : retry === "staff" ? loadSource : loadHolidays}
            />
          ) : (
            <p
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm"
            >
              {error}
            </p>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-lg border bg-accent p-4 text-sm">
          {notice}
        </p>
      )}
      {disabled && (
        <div role="status" className="flex justify-between rounded-lg bg-accent p-4 text-sm">
          <span>
            {loading ? "Loading planning data…" : "Generating or processing the workbook…"}
          </span>
          {busy && (
            <button
              type="button"
              className="underline"
              onClick={() => {
                cancel();
                setResult(null);
              }}
            >
              Cancel
            </button>
          )}
        </div>
      )}
      <fieldset disabled={disabled} className="min-w-0 w-full space-y-5 disabled:opacity-70">
        <GeneratorSettings input={input} onChange={change} />
        {dateProblem && (
          <p className="text-sm font-medium" role="status">
            {dateProblem}
          </p>
        )}
        {unavailable && (
          <div className="rounded-lg border p-3 text-sm space-y-2">
            <p>
              Generation is paused because{" "}
              {unavailable === "staff" ? "staff and requests" : "bank holidays"} could not be
              loaded. Retry the load or explicitly review the inputs manually.
            </p>
            <button
              type="button"
              className={button}
              onClick={() => {
                setUnavailable(null);
                change({
                  ...input,
                  availabilityConfirmed: false,
                  holidaysConfirmed: false,
                  referenceConfirmed: false,
                  budgetsConfirmed: false,
                  boundaryConfirmed: false,
                });
                setNotice(
                  "Review the tables and confirm the planning evidence before relying on the draft.",
                );
              }}
            >
              Use manual inputs and reset confirmations
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={button}
            disabled={!!dateProblem || unavailable === "staff"}
            onClick={loadHolidays}
          >
            Load GOV.UK bank holidays
          </button>
          {canCoordinate && (
            <button
              type="button"
              className={button}
              disabled={!!dateProblem || unavailable === "holidays"}
              onClick={loadSource}
            >
              Load app staff, leave and requests
            </button>
          )}
        </div>
        {sourcePeriod && (
          <p role="status" className="rounded-lg border bg-accent p-3 text-sm">
            {periodChanged
              ? "The planning dates changed. Reload staff and leave or review the whole new period manually before confirming availability."
              : "App data is a copy for these planning dates. Reload to include later changes."}
          </p>
        )}
        <GeneratorTables input={input} onChange={change} />
        <GeneratorDeclarations input={input} onChange={change} />
        <button
          type="button"
          className="rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground disabled:opacity-40"
          disabled={!input.staff.length || !!dateProblem || !!unavailable}
          onClick={() =>
            perform(async () => {
              setResult(null);
              setResult(await run("generate", { input }));
            })
          }
        >
          Generate junior rota draft
        </button>
      </fieldset>
      {result && (
        <div ref={report} tabIndex={-1} className="scroll-mt-24">
          <GeneratorResults
            result={result}
            busy={disabled}
            onExport={() => perform(async () => downloadWorkbook(await run("export")))}
          />
        </div>
      )}
    </>
  );
}
