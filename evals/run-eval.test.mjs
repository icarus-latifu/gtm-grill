import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { evaluateScorecard, loadRubric, runBenchmark, parseScorecardJson } from "./run-eval.mjs";
import { validateAgainstSchema } from "../scripts/validate-schema.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const FIXTURES_DIR = resolve(HERE, "fixtures");
const SCHEMA = JSON.parse(readFileSync(resolve(ROOT, "schemas/gtm-eval.schema.json"), "utf8"));
const SCRIPT_PATH = resolve(HERE, "run-eval.mjs");

function loadFixture(name) {
  return JSON.parse(readFileSync(resolve(FIXTURES_DIR, name), "utf8"));
}

function runCli(scorecard, extraArgs = [], { bom = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gtm-grill-"));
  try {
    const file = join(dir, "scorecard.json");
    writeFileSync(file, (bom ? "\uFEFF" : "") + JSON.stringify(scorecard, null, 2), "utf8");
    return spawnSync(process.execPath, [SCRIPT_PATH, file, ...extraArgs], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("ready-to-ship.json conforms to schema and yields SHIP", () => {
  const fixture = loadFixture("ready-to-ship.json");
  assert.deepEqual(validateAgainstSchema(fixture, SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "SHIP");
  assert.equal(result.scorecard.weightedScore, 89);
  assert.equal(result.declaredMismatch, false);
  assert.equal(result.dealbreakerDetails.length, 0);
});

test("slideware-trap.json conforms to schema and yields STOP with dealbreakers", () => {
  const fixture = loadFixture("slideware-trap.json");
  assert.deepEqual(validateAgainstSchema(fixture, SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "STOP");
  assert.equal(result.scorecard.weightedScore, 41);
  assert.equal(result.declaredMismatch, false);
  assert.deepEqual(
    result.dealbreakerDetails.map((d) => d.id),
    ["unvalidated-icp", "spreadsheet-fantasy"]
  );
});

test("needs-rework.json conforms to schema and yields REWORK with concrete levers", () => {
  const fixture = loadFixture("needs-rework.json");
  assert.deepEqual(validateAgainstSchema(fixture, SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "REWORK");
  assert.equal(result.scorecard.weightedScore, 68);
  assert.equal(result.declaredMismatch, false);
  assert.equal(result.reworkLevers[0].id, "channel-repeatability");
  assert.equal(result.reworkLevers[0].score, 2);
});

test("any triggered dealbreaker forces STOP even on a high numeric score", () => {
  const highWithDealbreaker = loadFixture("ready-to-ship.json");
  highWithDealbreaker.dealbreakersTriggered = ["unfunded-mandate"];

  const result = evaluateScorecard(highWithDealbreaker);
  assert.equal(result.scorecard.weightedScore, 89);
  assert.equal(result.scorecard.verdict, "STOP");
  assert.equal(result.declaredMismatch, true);
});

test("a single critical weak fixable dimension (score <= 2) downgrades a >=75 score from SHIP to REWORK", () => {
  const highWithWeakDim = loadFixture("ready-to-ship.json");
  highWithWeakDim.dimensions = highWithWeakDim.dimensions.map((d) =>
    d.id === "resourcing-and-measurement" ? { ...d, score: 2 } : d
  );

  const result = evaluateScorecard(highWithWeakDim);
  assert.equal(result.scorecard.weightedScore, 83);
  assert.equal(result.scorecard.verdict, "REWORK");
});

test("foundational dimensions force STOP when 1 or both <= 2, and never appear as rework levers", () => {
  const oneFoundationalFatal = loadFixture("ready-to-ship.json");
  delete oneFoundationalFatal.verdict;
  delete oneFoundationalFatal.weightedScore;
  oneFoundationalFatal.dimensions = oneFoundationalFatal.dimensions.map((d) =>
    d.id === "icp-pain-proof" ? { ...d, score: 1 } : d
  );
  const res1 = evaluateScorecard(oneFoundationalFatal);
  assert.equal(res1.scorecard.verdict, "STOP");
  assert.equal(res1.foundationalGaps[0].id, "icp-pain-proof");
  assert.ok(!res1.reworkLevers.some((l) => l.id === "icp-pain-proof"));

  const bothWeak = loadFixture("ready-to-ship.json");
  delete bothWeak.verdict;
  delete bothWeak.weightedScore;
  bothWeak.dimensions = bothWeak.dimensions.map((d) =>
    d.id === "icp-pain-proof" || d.id === "positioning-differentiation" ? { ...d, score: 2 } : d
  );
  const res2 = evaluateScorecard(bothWeak);
  assert.equal(res2.scorecard.verdict, "STOP");
});

test("missing required rubric dimensions throw a validation error", () => {
  const broken = loadFixture("ready-to-ship.json");
  broken.dimensions = broken.dimensions.filter((d) => d.id !== "channel-repeatability");

  assert.throws(
    () => evaluateScorecard(broken),
    /Missing required rubric dimensions: channel-repeatability/
  );
});

test("unknown dimensions, duplicates, and out-of-range scores throw validation errors", () => {
  const duplicate = loadFixture("ready-to-ship.json");
  duplicate.dimensions.push({ ...duplicate.dimensions[0] });
  assert.throws(() => evaluateScorecard(duplicate), /Duplicate rubric dimension/);

  const unknown = loadFixture("ready-to-ship.json");
  unknown.dimensions[0] = { ...unknown.dimensions[0], id: "brand-vibes" };
  assert.throws(() => evaluateScorecard(unknown), /Unknown rubric dimension/);

  const badScore = loadFixture("ready-to-ship.json");
  badScore.dimensions[0] = { ...badScore.dimensions[0], score: 6 };
  assert.throws(() => evaluateScorecard(badScore), /dimensions\[0\]\.score: value 6 > maximum 5/);
});

test("rubric weights sum to 1.0 and benchmark returns deterministic verdict counts", () => {
  const rubric = loadRubric();
  const weightSum = rubric.dimensions.reduce((s, d) => s + d.weight, 0);
  assert.ok(Math.abs(weightSum - 1) < 1e-6);

  const bench = runBenchmark(100);
  assert.equal(bench.count, 100);
  assert.deepEqual(bench.counts, { SHIP: 34, REWORK: 33, STOP: 33 });
  assert.ok(Number.isFinite(bench.elapsedMs) && bench.elapsedMs >= 0);
});

test("benchmark rejects a non-positive count", () => {
  assert.throws(() => runBenchmark(0), /positive integer/);
  for (const bad of ["0", "-5", "abc"]) {
    const res = spawnSync(process.execPath, [SCRIPT_PATH, "--bench", bad], { encoding: "utf8" });
    assert.equal(res.status, 1, `--bench ${bad} should exit 1`);
    assert.match(res.stderr, /positive integer/);
  }
});

test("CLI prints dimension breakdown, weighted score, dealbreakers, and STOP for slideware-trap.json", () => {
  const fixturePath = resolve(FIXTURES_DIR, "slideware-trap.json");
  const output = execFileSync(process.execPath, [SCRIPT_PATH, fixturePath], {
    encoding: "utf8"
  });

  assert.match(output, /Dimension breakdown:/);
  assert.match(output, /Weighted score: 41\.0 \/ 100/);
  assert.match(output, /unvalidated-icp/);
  assert.match(output, /spreadsheet-fantasy/);
  assert.match(output, /VERDICT: STOP/);
});

test("placeholder dealbreakers are rejected; custom: dealbreakers force STOP", () => {
  for (const placeholder of ["none", "N/A", "", "custom:", "custom:   "]) {
    const fixture = loadFixture("ready-to-ship.json");
    fixture.dealbreakersTriggered = [placeholder];
    assert.throws(() => evaluateScorecard(fixture), /dealbreaker|minLength/, placeholder);
  }

  const custom = loadFixture("ready-to-ship.json");
  custom.dealbreakersTriggered = ["custom:No FCA approval for UK financial ads"];
  delete custom.verdict;
  delete custom.weightedScore;
  const result = evaluateScorecard(custom);
  assert.equal(result.scorecard.verdict, "STOP");
  assert.deepEqual(result.dealbreakerDetails, [
    {
      id: "custom:No FCA approval for UK financial ads",
      label: "No FCA approval for UK financial ads",
      description: "User-defined GTM dealbreaker triggered."
    }
  ]);
});

test("CLI handles BOM, --json, invalid input (exit 1), and declared mismatch (exit 2)", () => {
  const clean = loadFixture("ready-to-ship.json");
  delete clean.verdict;
  delete clean.weightedScore;
  assert.equal(parseScorecardJson("\uFEFF" + JSON.stringify(clean)).company, clean.company);

  const ok = runCli(clean, ["--json"], { bom: true });
  assert.equal(ok.status, 0);
  const parsed = JSON.parse(ok.stdout);
  assert.equal(parsed.scorecard.verdict, "SHIP");

  const mismatch = loadFixture("ready-to-ship.json");
  mismatch.verdict = "STOP";
  const mm = runCli(mismatch);
  assert.equal(mm.status, 2);
  assert.match(mm.stdout, /MISMATCH:/);

  const invalid = loadFixture("ready-to-ship.json");
  invalid.strategyName = 42;
  const bad = runCli(invalid);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Evaluation error:/);
});
