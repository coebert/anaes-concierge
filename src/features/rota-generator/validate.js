import { analyzeRota } from "../rota-checker/engine.js";
import { asImported, checkOptions } from "./model.js";
export function validateGenerated(plan, shifts) {
  const report = analyzeRota(asImported(plan, shifts), checkOptions(plan));
  if (plan.referenceConfirmed)
    for (const person of plan.staff) {
      const own = analyzeRota(
        asImported(
          plan,
          shifts.filter((s) => s.personId === person.id),
          [person],
        ),
        {
          ...checkOptions(plan, person),
          windowStart: person.activeFrom <= person.activeTo ? person.activeFrom : plan.startDate,
          windowEnd: person.activeFrom <= person.activeTo ? person.activeTo : plan.endDate,
        },
      );
      report.coverage = report.coverage
        .filter((p) => p.personId !== person.id || p.rule !== "average")
        .concat(own.coverage.filter((p) => p.rule === "average"));
      report.issues.push(...own.issues.filter((p) => p.rule === "average"));
      const stats = report.stats.find((p) => p.personId === person.id),
        individual = own.stats.find((p) => p.personId === person.id);
      if (stats && individual) stats.adjustedAverage = individual.adjustedAverage;
    }
  report.summary.errors = report.issues.filter((p) => p.severity === "error").length;
  report.summary.warnings = report.issues.filter((p) => p.severity === "warning").length;
  report.summary.notAssessed = report.coverage.filter((p) => p.status === "not_assessed").length;
  report.overall = report.summary.errors
    ? "issues_found"
    : report.summary.warnings || report.summary.notAssessed
      ? "review_needed"
      : report.overall;
  return report;
}
