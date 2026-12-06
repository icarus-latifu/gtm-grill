import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { evaluateScorecard, loadRubric, runBenchmark } from "./run-eval.mjs";
import { validateAgainstSchema } from "../scripts/validate-schema.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const FIXTURES_DIR = resolve(HERE, "fixtures");
const SCHEMA = JSON.parse(readFileSync(resolve(ROOT, "schemas/role-eval.schema.json"), "utf8"));

function loadFixture(name) {
  return JSON.parse(readFileSync(resolve(FIXTURES_DIR, name), "utf8"));
}

test("strong-fit.json conforms to schema and yields GO", () => {
  const fixture = loadFixture("strong-fit.json");
  assert.deepEqual(validateAgainstSchema(fixture, SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "GO");
  assert.equal(result.scorecard.weightedScore, 89);
  assert.equal(result.declaredMismatch, false);
  assert.equal(result.dealbreakerDetails.length, 0);
});

test("status-trap.json conforms to schema and yields WALK_AWAY with dealbreakers", () => {
  const fixture = loadFixture("status-trap.json");
  assert.deepEqual(validateAgainstSchema(fixture, SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "WALK_AWAY");
  assert.equal(result.scorecard.weightedScore, 41);
  assert.equal(result.declaredMismatch, false);
  assert.deepEqual(
    result.dealbreakerDetails.map((d) => d.id),
    ["status-only-motivation", "ai-obsolescence-trap"]
  );
});

test("borderline.json conforms to schema and yields NEGOTIATE with concrete levers", () => {
  const fixture = loadFixture("borderline.json");
  assert.deepEqual(validateAgainstSchema(fixture, SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "NEGOTIATE");
  assert.equal(result.scorecard.weightedScore, 68);
  assert.equal(result.declaredMismatch, false);
  assert.equal(result.negotiationLevers[0].id, "autonomy-leverage");
  assert.equal(result.negotiationLevers[0].score, 2);
});

test("any triggered dealbreaker forces WALK_AWAY even on a high numeric score", () => {
  const highWithDealbreaker = loadFixture("strong-fit.json");
  highWithDealbreaker.dealbreakersTriggered = ["phantom-mandate"];

  const result = evaluateScorecard(highWithDealbreaker);
  assert.equal(result.scorecard.weightedScore, 89);
  assert.equal(result.scorecard.verdict, "WALK_AWAY");
  assert.equal(result.declaredMismatch, true);
});

test("a single critical weak dimension (score <= 2) downgrades a >=75 score from GO to NEGOTIATE", () => {
  const highWithWeakDim = loadFixture("strong-fit.json");
  highWithWeakDim.dimensions = highWithWeakDim.dimensions.map((d) =>
    d.id === "org-trust" ? { ...d, score: 2 } : d
  );

  const result = evaluateScorecard(highWithWeakDim);
  assert.equal(result.scorecard.weightedScore, 85);
  assert.equal(result.scorecard.verdict, "NEGOTIATE");
});

test("missing required rubric dimensions throw a validation error", () => {
  const broken = loadFixture("strong-fit.json");
  broken.dimensions = broken.dimensions.filter((d) => d.id !== "ai-resilience");

  assert.throws(
    () => evaluateScorecard(broken),
    /Missing required rubric dimensions: ai-resilience/
  );
});

test("unknown dimensions, duplicates, and out-of-range scores throw validation errors", () => {
  const duplicate = loadFixture("strong-fit.json");
  duplicate.dimensions.push({ ...duplicate.dimensions[0] });
  assert.throws(() => evaluateScorecard(duplicate), /Duplicate rubric dimension/);

  const unknown = loadFixture("strong-fit.json");
  unknown.dimensions[0] = { ...unknown.dimensions[0], id: "office-snacks" };
  assert.throws(() => evaluateScorecard(unknown), /Unknown rubric dimension/);

  const badScore = loadFixture("strong-fit.json");
  badScore.dimensions[0] = { ...badScore.dimensions[0], score: 6 };
  assert.throws(() => evaluateScorecard(badScore), /integer between 1 and 5/);
});

test("rubric weights sum to 1.0 and benchmark returns deterministic verdict counts", () => {
  const rubric = loadRubric();
  const weightSum = rubric.dimensions.reduce((s, d) => s + d.weight, 0);
  assert.ok(Math.abs(weightSum - 1) < 1e-6);

  const bench = runBenchmark(100);
  assert.equal(bench.count, 100);
  assert.deepEqual(bench.counts, { GO: 34, NEGOTIATE: 33, WALK_AWAY: 33 });
  assert.ok(Number.isFinite(bench.elapsedMs) && bench.elapsedMs >= 0);
});

test("benchmark rejects a non-positive count", () => {
  assert.throws(() => runBenchmark(0), /positive integer/);
  const scriptPath = resolve(HERE, "run-eval.mjs");
  for (const bad of ["0", "-5", "abc"]) {
    const res = spawnSync(process.execPath, [scriptPath, "--bench", bad], { encoding: "utf8" });
    assert.equal(res.status, 1, `--bench ${bad} should exit 1`);
    assert.match(res.stderr, /positive integer/);
  }
});

test("CLI prints dimension breakdown, weighted score, dealbreakers, and WALK_AWAY for status-trap.json", () => {
  const scriptPath = resolve(HERE, "run-eval.mjs");
  const fixturePath = resolve(FIXTURES_DIR, "status-trap.json");
  const output = execFileSync(process.execPath, [scriptPath, fixturePath], {
    encoding: "utf8"
  });

  assert.match(output, /Dimension breakdown:/);
  assert.match(output, /Weighted score: 41\.0 \/ 100/);
  assert.match(output, /status-only-motivation/);
  assert.match(output, /ai-obsolescence-trap/);
  assert.match(output, /VERDICT: WALK_AWAY/);
});
