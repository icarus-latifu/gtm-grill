import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { validateAgainstSchema } from "../scripts/validate-schema.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const DEFAULT_RUBRIC_PATH = resolve(ROOT, "rubric.json");
const GTM_EVAL_SCHEMA_PATH = resolve(ROOT, "schemas/gtm-eval.schema.json");
const GTM_EVAL_INPUT_SCHEMA_PATH = resolve(ROOT, "schemas/gtm-eval-input.schema.json");
const MIN_EVIDENCE_LENGTH = 20;
const CUSTOM_DEALBREAKER_PREFIX = "custom:";

const schemaCache = new Map();

function loadSchema(schemaPath) {
  if (!schemaCache.has(schemaPath)) {
    schemaCache.set(schemaPath, JSON.parse(readFileSync(schemaPath, "utf8")));
  }
  return schemaCache.get(schemaPath);
}

function loadGtmEvalSchema() {
  return loadSchema(GTM_EVAL_SCHEMA_PATH);
}

function loadGtmEvalInputSchema() {
  return loadSchema(GTM_EVAL_INPUT_SCHEMA_PATH);
}

export function parseScorecardJson(text) {
  return JSON.parse(text.replace(/^\uFEFF/, ""));
}

export function loadRubric(rubricPath = DEFAULT_RUBRIC_PATH) {
  const rubric = JSON.parse(readFileSync(rubricPath, "utf8"));
  if (!Array.isArray(rubric.dimensions) || rubric.dimensions.length === 0) {
    throw new Error("Rubric must define a non-empty dimensions array.");
  }
  const totalWeight = rubric.dimensions.reduce((sum, d) => sum + d.weight, 0);
  if (Math.abs(totalWeight - 1) > 1e-6) {
    throw new Error(`Rubric dimension weights must sum to 1.0, got ${totalWeight}`);
  }
  const dimensionIds = new Set(rubric.dimensions.map((d) => d.id));
  for (const key of ["foundationalDimensions", "fixableDimensions"]) {
    if (!Array.isArray(rubric[key]) || rubric[key].some((id) => !dimensionIds.has(id))) {
      throw new Error(`Rubric ${key} must be an array of rubric dimension ids.`);
    }
  }
  return rubric;
}

export function computeWeightedScore(dimensions) {
  const raw = dimensions.reduce((sum, dim) => sum + dim.weight * (dim.score / 5) * 100, 0);
  return Math.round(raw * 10) / 10;
}

export function determineVerdict(weightedScore, dimensions, dealbreakersTriggered, rubric) {
  const { thresholds } = rubric;
  if (dealbreakersTriggered.length > 0) {
    return { verdict: "STOP", reason: `Dealbreaker triggered: ${dealbreakersTriggered.join(", ")}.` };
  }
  const foundational = dimensions.filter((d) => rubric.foundationalDimensions.includes(d.id));
  const fatal = foundational.filter((d) => d.score <= thresholds.foundationalStopScore);
  if (fatal.length > 0) {
    return {
      verdict: "STOP",
      reason: `Foundational dimension scored ${thresholds.foundationalStopScore}: ${fatal
        .map((d) => d.id)
        .join(", ")}. ICP truth and differentiation cannot be fixed with channel spend.`
    };
  }
  if (
    foundational.length > 1 &&
    foundational.every((d) => d.score <= thresholds.foundationalBothWeakMaxScore)
  ) {
    return {
      verdict: "STOP",
      reason: `All foundational dimensions scored ${thresholds.foundationalBothWeakMaxScore} or lower: ${foundational
        .map((d) => d.id)
        .join(", ")}. ICP truth and differentiation cannot be fixed with channel spend.`
    };
  }
  if (weightedScore < thresholds.reworkMinScore) {
    return {
      verdict: "STOP",
      reason: `Weighted score ${weightedScore} is below ${thresholds.reworkMinScore}.`
    };
  }
  const minDimScore = Math.min(...dimensions.map((d) => d.score));
  if (weightedScore >= thresholds.shipMinScore && minDimScore >= thresholds.shipMinDimensionScore) {
    return {
      verdict: "SHIP",
      reason: `Weighted score ${weightedScore} is at least ${thresholds.shipMinScore} and every dimension is ${thresholds.shipMinDimensionScore} or higher.`
    };
  }
  return {
    verdict: "REWORK",
    reason:
      weightedScore < thresholds.shipMinScore
        ? `Weighted score ${weightedScore} is at least ${thresholds.reworkMinScore} but below ${thresholds.shipMinScore}.`
        : `Weighted score ${weightedScore} clears ${thresholds.shipMinScore}, but a dimension scored below ${thresholds.shipMinDimensionScore}.`
  };
}

export function evaluateScorecard(input, rubric = loadRubric()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Scorecard input must be a JSON object.");
  }
  const inputErrors = validateAgainstSchema(input, loadGtmEvalInputSchema());
  if (inputErrors.length > 0) {
    throw new Error(`Scorecard input failed schema validation:\n${inputErrors.join("\n")}`);
  }
  if (input.rubricVersion !== rubric.version) {
    throw new Error(
      `Scorecard rubricVersion "${input.rubricVersion}" does not match rubric version "${rubric.version}".`
    );
  }

  const rubricById = new Map(rubric.dimensions.map((d) => [d.id, d]));
  const seenIds = new Set();
  const normalizedDimensions = [];

  for (const dim of input.dimensions) {
    const spec = rubricById.get(dim.id);
    if (!spec) {
      throw new Error(`Unknown rubric dimension "${dim.id}".`);
    }
    if (seenIds.has(dim.id)) {
      throw new Error(`Duplicate rubric dimension "${dim.id}".`);
    }
    seenIds.add(dim.id);

    if (dim.weight !== undefined && Math.abs(dim.weight - spec.weight) > 1e-6) {
      throw new Error(`Dimension "${dim.id}" weight ${dim.weight} does not match rubric weight ${spec.weight}.`);
    }
    if (dim.label !== undefined && dim.label !== spec.label) {
      throw new Error(`Dimension "${dim.id}" label "${dim.label}" does not match rubric label "${spec.label}".`);
    }
    if (dim.evidence.trim().length < MIN_EVIDENCE_LENGTH) {
      throw new Error(
        `Dimension "${dim.id}" must include evidence of at least ${MIN_EVIDENCE_LENGTH} characters.`
      );
    }

    normalizedDimensions.push({
      id: spec.id,
      label: spec.label,
      weight: spec.weight,
      score: dim.score,
      evidence: dim.evidence.trim()
    });
  }

  const missingDimensions = rubric.dimensions
    .filter((d) => !seenIds.has(d.id))
    .map((d) => d.id);

  if (missingDimensions.length > 0) {
    throw new Error(`Missing required rubric dimensions: ${missingDimensions.join(", ")}`);
  }

  const dealbreakerCatalog = new Map((rubric.dealbreakers || []).map((d) => [d.id, d]));
  const dealbreakersTriggered = [];
  for (const flag of input.dealbreakersTriggered) {
    const isCustom =
      flag.startsWith(CUSTOM_DEALBREAKER_PREFIX) &&
      flag.slice(CUSTOM_DEALBREAKER_PREFIX.length).trim().length > 0;
    if (!dealbreakerCatalog.has(flag) && !isCustom) {
      throw new Error(
        `Unknown dealbreaker "${flag}". Use a rubric id (${[...dealbreakerCatalog.keys()].join(", ")}) ` +
          `or "${CUSTOM_DEALBREAKER_PREFIX}<description>". Use an empty array when none are triggered.`
      );
    }
    if (dealbreakersTriggered.includes(flag)) {
      throw new Error(`Duplicate dealbreaker "${flag}".`);
    }
    dealbreakersTriggered.push(flag);
  }

  const weightedScore = computeWeightedScore(normalizedDimensions);
  const { verdict, reason: verdictReason } = determineVerdict(
    weightedScore,
    normalizedDimensions,
    dealbreakersTriggered,
    rubric
  );

  const scorecard = {
    strategyName: input.strategyName,
    company: input.company,
    evaluatedAt: input.evaluatedAt,
    rubricVersion: rubric.version,
    dimensions: normalizedDimensions,
    dealbreakersTriggered,
    weightedScore,
    verdict,
    rationale: input.rationale
  };

  const schemaErrors = validateAgainstSchema(scorecard, loadGtmEvalSchema());
  if (schemaErrors.length > 0) {
    throw new Error(`Scorecard failed schema validation:\n${schemaErrors.join("\n")}`);
  }

  const breakdown = normalizedDimensions.map((dim) => ({
    ...dim,
    weightedPoints: Math.round(dim.weight * (dim.score / 5) * 1000) / 10,
    maxPoints: Math.round(dim.weight * 1000) / 10
  }));

  const weakDimensions = breakdown
    .filter((dim) => dim.score <= rubric.thresholds.weakDimensionMaxScore)
    .sort((a, b) => a.score - b.score || b.weight - a.weight);
  const reworkLevers = weakDimensions.filter((dim) => rubric.fixableDimensions.includes(dim.id));
  const foundationalGaps = weakDimensions.filter((dim) => !rubric.fixableDimensions.includes(dim.id));

  const dealbreakerDetails = dealbreakersTriggered.map((flag) => {
    const match = dealbreakerCatalog.get(flag);
    return match
      ? { id: flag, label: match.label, description: match.description }
      : {
          id: flag,
          label: flag.slice(CUSTOM_DEALBREAKER_PREFIX.length).trim(),
          description: "User-defined GTM dealbreaker triggered."
        };
  });

  return {
    scorecard,
    verdictReason,
    breakdown,
    reworkLevers,
    foundationalGaps,
    dealbreakerDetails,
    declared: { weightedScore: input.weightedScore, verdict: input.verdict },
    declaredMismatch:
      (input.verdict !== undefined && input.verdict !== verdict) ||
      (input.weightedScore !== undefined && Math.abs(input.weightedScore - weightedScore) > 0.1)
  };
}

export function formatReport(result) {
  const { scorecard, verdictReason, breakdown, reworkLevers, foundationalGaps, dealbreakerDetails } = result;
  const lines = [];
  lines.push(`Strategy: ${scorecard.strategyName} @ ${scorecard.company}`);
  lines.push(`Evaluated: ${scorecard.evaluatedAt} | Rubric: v${scorecard.rubricVersion}`);
  lines.push("");
  lines.push("Dimension breakdown:");
  for (const dim of breakdown) {
    const pctWeight = `${Math.round(dim.weight * 100)}%`;
    lines.push(
      `  - ${dim.label} (${pctWeight}): ${dim.score}/5 -> ${dim.weightedPoints.toFixed(1)} / ${dim.maxPoints.toFixed(1)}`
    );
    lines.push(`    Evidence: ${dim.evidence}`);
  }
  lines.push("");
  lines.push(`Weighted score: ${scorecard.weightedScore.toFixed(1)} / 100`);

  if (dealbreakerDetails.length > 0) {
    lines.push("Dealbreakers triggered:");
    for (const flag of dealbreakerDetails) {
      lines.push(`  - [${flag.id}] ${flag.label}: ${flag.description}`);
    }
  } else {
    lines.push("Dealbreakers triggered: none");
  }

  if (scorecard.verdict === "REWORK" && reworkLevers.length > 0) {
    lines.push("Rework levers (fixable dimensions scored 3 or below):");
    for (const lever of reworkLevers) {
      lines.push(`  - ${lever.label} (${lever.score}/5): ${lever.evidence}`);
    }
  }

  if (foundationalGaps.length > 0) {
    lines.push("Foundational gaps to validate with buyers before scaling spend:");
    for (const gap of foundationalGaps) {
      lines.push(`  - ${gap.label} (${gap.score}/5): ${gap.evidence}`);
    }
  }

  lines.push("");
  lines.push(`VERDICT: ${scorecard.verdict}`);
  lines.push(`Reason: ${verdictReason}`);
  lines.push(`Rationale: ${scorecard.rationale}`);
  if (result.declaredMismatch) {
    lines.push(formatMismatch(result));
  }
  return lines.join("\n");
}

export function formatMismatch(result) {
  const { declared, scorecard } = result;
  const declaredScore = declared.weightedScore === undefined ? "(none)" : declared.weightedScore;
  const declaredVerdict = declared.verdict === undefined ? "(none)" : declared.verdict;
  return (
    `MISMATCH: input declared ${declaredVerdict} / ${declaredScore} but scorer computed ` +
    `${scorecard.verdict} / ${scorecard.weightedScore}. Fix the scorecard JSON and re-run; never hand-edit the verdict.`
  );
}

function buildSyntheticScorecards(count, rubric) {
  const scorecards = [];
  for (let i = 0; i < count; i++) {
    const pattern = i % 3;
    const baseScores =
      pattern === 0 ? [5, 4, 4, 4, 4, 4] : pattern === 1 ? [2, 2, 2, 1, 5, 3] : [4, 4, 2, 4, 3, 3];
    scorecards.push({
      strategyName: `Synthetic GTM Plan ${i + 1}`,
      company: `Company ${i + 1}`,
      evaluatedAt: "2026-12-09",
      rubricVersion: rubric.version,
      dimensions: rubric.dimensions.map((spec, idx) => ({
        id: spec.id,
        label: spec.label,
        weight: spec.weight,
        score: baseScores[idx],
        evidence: `Synthetic evidence recorded for ${spec.id} on run ${i + 1}.`
      })),
      dealbreakersTriggered: pattern === 1 ? ["unvalidated-icp"] : [],
      rationale: "Synthetic scorecard generated for deterministic throughput benchmark."
    });
  }
  return scorecards;
}

export function runBenchmark(count = 100) {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`Benchmark count must be a positive integer, got ${count}.`);
  }
  const rubric = loadRubric();
  loadGtmEvalSchema();
  const samples = buildSyntheticScorecards(count, rubric);
  const counts = { SHIP: 0, REWORK: 0, STOP: 0 };

  const start = performance.now();
  for (const sample of samples) {
    const res = evaluateScorecard(sample, rubric);
    counts[res.scorecard.verdict]++;
  }
  const elapsedMs = performance.now() - start;

  return {
    count,
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    avgMs: Math.round((elapsedMs / count) * 1000) / 1000,
    counts
  };
}

function main(argv) {
  if (argv.includes("--bench")) {
    const idx = argv.indexOf("--bench");
    const rawCount = argv[idx + 1];
    let count = 100;
    if (rawCount !== undefined && !rawCount.startsWith("--")) {
      if (!/^[1-9]\d*$/.test(rawCount)) {
        throw new Error(`--bench count must be a positive integer, got "${rawCount}".`);
      }
      count = Number(rawCount);
    }
    const bench = runBenchmark(count);
    console.log(
      `Evaluated ${bench.count} synthetic scorecards in ${bench.elapsedMs.toFixed(2)} ms (${bench.avgMs.toFixed(3)} ms/eval)`
    );
    console.log(
      `Verdicts: SHIP=${bench.counts.SHIP}, REWORK=${bench.counts.REWORK}, STOP=${bench.counts.STOP}`
    );
    return;
  }

  const jsonMode = argv.includes("--json");
  const fileArg = argv.find((arg) => !arg.startsWith("--"));
  if (!fileArg) {
    console.error("Usage: node evals/run-eval.mjs <scorecard.json> [--json]");
    console.error("   or: node evals/run-eval.mjs --bench [count]");
    process.exit(1);
  }

  const raw = parseScorecardJson(readFileSync(resolve(process.cwd(), fileArg), "utf8"));
  const result = evaluateScorecard(raw);
  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatReport(result));
  }
  if (result.declaredMismatch) {
    if (jsonMode) {
      console.error(formatMismatch(result));
    }
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`Evaluation error: ${err.message}`);
    process.exit(1);
  }
}
