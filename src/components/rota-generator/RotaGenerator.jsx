import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRotaGenerator } from "@/hooks/useRotaGenerator";
import { downloadWorkbook } from "@/hooks/useRotaChecker";
import { useAuth } from "@/lib/auth-context";
import { getGeneratorSourceData, getGeneratorBankHolidays } from "@/lib/rota-generator-functions";
import { periodProblem } from "@/features/rota-generator/period";
import { QueryErrorNotice } from "@/components/query-state-notice";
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
    [failedLoad, setFailedLoad] = useState(null),
    dateProblem = periodProblem(input.startDate, input.endDate),
    { run, busy, error, setError, cancel } = useRotaGenerator(),
    auth = useAuth(),
    session = { data: { canCoordinate: auth.isCoordinatorOrAdmin() } },
    source = useServerFn(getGeneratorSourceData),
    holidays = useServerFn(getGeneratorBankHolidays),
    disabled = !!busy || loading;
  const perform = async (task) => {
      setError("");
      try {
        await task();
      } catch (e) {
        setError(e.message ?? "The draft could not be created.");
      }
    },
    change = (next) => {
      if (input.startDate !== next.startDate || input.endDate !== next.endDate) {
        setError("");
        setNotice(
          input.staff.length || input.holidays.length || input.absences.length || input.fixed.length
            ? "Planning dates changed. Review or reload leave, fixed duties, bank holidays and work-hour budgets for this period."
            : "",
        );
      }
      setInput(next);
      setResult(null);
    };
  const demo = () =>
    perform(async () => {
      const r = await run("demo", { startDate: nextMonday() });
      setFailedLoad(null);
      change(r.input);
      setNotice(
        "Demonstration uses synthetic doctors and sample requests. Load and confirm bank holidays before relying on a generated draft.",
      );
    });
  const load = (file) =>
    perform(async () => {
      if (!file) return;
      if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024)
        throw Error("Choose a generator .xlsx workbook no larger than 5 MB.");
      setResult(null);
      const buffer = await file.arrayBuffer();
      const r = await run("load", { buffer }, [buffer]);
      setFailedLoad(null);
      change(r.input);
      setNotice(
        "Imported generator workbook. Review its current availability and confirm the planning evidence.",
      );
    });
  const loadSource = () =>
    perform(async () => {
      if (dateProblem) throw Error(dateProblem);
      if (
        (input.staff.length || input.fixed.length || input.absences.length) &&
        !window.confirm(
          "Replace staff, requests and fixed duties with the latest app records? Download your inputs first to keep any manual changes.",
        )
      )
        return;
      setLoading(true);
      setNotice("");
      try {
        const r = await source({ data: { from: input.startDate, to: input.endDate } });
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
        setNotice(r.warning);
        setFailedLoad(null);
      } catch {
        setFailedLoad("staff");
      } finally {
        setLoading(false);
      }
    });
  const loadHolidays = () =>
    perform(async () => {
      if (dateProblem) throw Error(dateProblem);
      setLoading(true);
      setNotice("");
      try {
        const r = await holidays(),
          years = [];
        for (
          let year = Number(input.startDate.slice(0, 4));
          year <= Number(input.endDate.slice(0, 4));
          year++
        )
          years.push(String(year));
        if (years.some((y) => !r.years.includes(y)))
          throw Error(
            "The GOV.UK feed does not cover every planning year. Enter and verify bank holidays manually.",
          );
        change({
          ...input,
          holidays: r.holidays.filter((p) => p.date >= input.startDate && p.date <= input.endDate),
          holidaysConfirmed: false,
        });
        setNotice(
          "Loaded England/Wales bank holidays from GOV.UK. Review and confirm the dates below.",
        );
        setFailedLoad(null);
      } catch (err) {
        setFailedLoad("holidays");
        if (err?.message?.startsWith("The GOV.UK feed does not cover")) setNotice(err.message);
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
          <label className={button + " cursor-pointer"}>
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
                await run("clear");
                setFailedLoad(null);
                change(DEFAULTS);
                setNotice("");
              })
            }
          >
            Clear all
          </button>
          {(auth.isTrainee() || auth.isCoordinatorOrAdmin()) && (
            <Link className={button} to="/rota-requests">
              Trainee rota requests
            </Link>
          )}
          <Link className={button} to="/rota-checker">
            Check an existing Excel rota
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">
          Up to 200 doctors and 26 weeks. The bounded search is not an exhaustive optimiser. Use
          Download inputs to keep an editable copy; closing the page discards browser-held inputs.
        </p>
      </section>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-950"
        >
          {error}
        </p>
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
          <p role="status" className="text-sm font-medium">
            {dateProblem}
          </p>
        )}
        {failedLoad && !loading && (
          <div className="space-y-2">
            <QueryErrorNotice
              what={failedLoad === "staff" ? "staff and leave" : "bank holidays"}
              error="Your current inputs have been kept."
              onRetry={dateProblem ? undefined : failedLoad === "staff" ? loadSource : loadHolidays}
            />
            <button
              type="button"
              className={button}
              onClick={() => {
                change({
                  ...input,
                  ...(failedLoad === "staff"
                    ? {
                        availabilityConfirmed: false,
                        budgetsConfirmed: false,
                        referenceConfirmed: false,
                        boundaryConfirmed: false,
                      }
                    : { holidaysConfirmed: false }),
                });
                setFailedLoad(null);
                setNotice("Enter and verify the missing planning data manually before generating.");
              }}
            >
              Enter the data manually
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={button}
            disabled={!!dateProblem || failedLoad === "staff"}
            onClick={loadHolidays}
          >
            Load GOV.UK bank holidays
          </button>
          {session.data?.canCoordinate && (
            <button
              type="button"
              className={button}
              disabled={!!dateProblem || failedLoad === "holidays"}
              onClick={loadSource}
            >
              Load app staff, leave and requests
            </button>
          )}
        </div>
        <GeneratorTables input={input} onChange={change} />
        <GeneratorDeclarations input={input} onChange={change} />
        <button
          type="button"
          className="rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground disabled:opacity-40"
          disabled={!input.staff.length || !!dateProblem || !!failedLoad}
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
        <GeneratorResults
          result={result}
          busy={disabled}
          onExport={() => perform(async () => downloadWorkbook(await run("export")))}
        />
      )}
    </>
  );
}
