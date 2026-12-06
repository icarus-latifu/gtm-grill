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
const SCHEMA = JSON.parse(readFileSync(resolve(ROOT, "schemas/role-eval.schema.json"), "utf8"));

const INPUT_SCHEMA = JSON.parse(
  readFileSync(resolve(ROOT, "schemas/role-eval-input.schema.json"), "utf8")
);
const SCRIPT_PATH = resolve(HERE, "run-eval.mjs");

function loadFixture(name) {
  return JSON.parse(readFileSync(resolve(FIXTURES_DIR, name), "utf8"));
}

function runCli(scorecard, extraArgs = [], { bom = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "role-grill-"));
  try {
    const file = join(dir, "scorecard.json");
    writeFileSync(file, (bom ? "\uFEFF" : "") + JSON.stringify(scorecard, null, 2), "utf8");
    return spawnSync(process.execPath, [SCRIPT_PATH, file, ...extraArgs], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
  assert.throws(() => evaluateScorecard(badScore), /dimensions\[0\]\.score: value 6 > maximum 5/);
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

test("malformed dealbreakersTriggered never silently yields GO", () => {
  for (const [desc, mutate, pattern] of [
    ["string", (f) => (f.dealbreakersTriggered = "phantom-mandate"), /dealbreakersTriggered: expected type array/],
    ["object", (f) => (f.dealbreakersTriggered = { id: "phantom-mandate" }), /expected type array/],
    ["missing key", (f) => delete f.dealbreakersTriggered, /missing required property "dealbreakersTriggered"/],
    [
      "misnamed key",
      (f) => {
        f.dealbreakers = f.dealbreakersTriggered;
        delete f.dealbreakersTriggered;
      },
      /unexpected property "dealbreakers"/
    ],
    ["non-string item", (f) => (f.dealbreakersTriggered = [42]), /dealbreakersTriggered\[0\]: expected type string/]
  ]) {
    const fixture = loadFixture("strong-fit.json");
    mutate(fixture);
    assert.throws(() => evaluateScorecard(fixture), pattern, desc);
  }
});

test("unknown top-level keys and wrong field types are rejected", () => {
  const extra = loadFixture("strong-fit.json");
  extra.notes = "free text";
  assert.throws(() => evaluateScorecard(extra), /unexpected property "notes"/);

  const wrongType = loadFixture("strong-fit.json");
  wrongType.roleTitle = 42;
  assert.throws(() => evaluateScorecard(wrongType), /roleTitle: expected type string/);
});

test("placeholder dealbreakers are rejected; custom: dealbreakers force WALK_AWAY", () => {
  for (const placeholder of ["none", "N/A", "", "custom:", "custom:   "]) {
    const fixture = loadFixture("strong-fit.json");
    fixture.dealbreakersTriggered = [placeholder];
    assert.throws(() => evaluateScorecard(fixture), /dealbreaker|minLength/, placeholder);
  }

  const custom = loadFixture("strong-fit.json");
  custom.dealbreakersTriggered = ["custom:Requires relocation away from family"];
  delete custom.verdict;
  delete custom.weightedScore;
  const result = evaluateScorecard(custom);
  assert.equal(result.scorecard.verdict, "WALK_AWAY");
  assert.deepEqual(result.dealbreakerDetails, [
    {
      id: "custom:Requires relocation away from family",
      label: "Requires relocation away from family",
      description: "Candidate-defined dealbreaker triggered."
    }
  ]);

  const duplicate = loadFixture("strong-fit.json");
  duplicate.dealbreakersTriggered = ["phantom-mandate", "phantom-mandate"];
  assert.throws(() => evaluateScorecard(duplicate), /Duplicate dealbreaker/);
});

test("weight, label, rubricVersion, and date mismatches are rejected", () => {
  const stringWeight = loadFixture("strong-fit.json");
  stringWeight.dimensions[0].weight = "abc";
  assert.throws(() => evaluateScorecard(stringWeight), /dimensions\[0\]\.weight: expected type number/);

  const wrongWeight = loadFixture("strong-fit.json");
  wrongWeight.dimensions[0].weight = 0.3;
  assert.throws(() => evaluateScorecard(wrongWeight), /does not match rubric weight 0\.25/);

  const wrongLabel = loadFixture("strong-fit.json");
  wrongLabel.dimensions[0].label = "Vibes";
  assert.throws(() => evaluateScorecard(wrongLabel), /label "Vibes" does not match rubric label/);

  const wrongVersion = loadFixture("strong-fit.json");
  wrongVersion.rubricVersion = "0.9.0";
  assert.throws(() => evaluateScorecard(wrongVersion), /does not match rubric version/);

  for (const badDate of ["2026-99-99", "2026-02-30", "06/12/2026"]) {
    const fixture = loadFixture("strong-fit.json");
    fixture.evaluatedAt = badDate;
    assert.throws(() => evaluateScorecard(fixture), /calendar date/, badDate);
  }
});

test("missing or too-short evidence is rejected", () => {
  const missing = loadFixture("strong-fit.json");
  delete missing.dimensions[1].evidence;
  assert.throws(() => evaluateScorecard(missing), /dimensions\[1\]: missing required property "evidence"/);

  const short = loadFixture("strong-fit.json");
  short.dimensions[1].evidence = "aaaaa";
  assert.throws(() => evaluateScorecard(short), /evidence: string length 5 < minLength 20/);

  const padded = loadFixture("strong-fit.json");
  padded.dimensions[1].evidence = "   short evidence     ";
  assert.throws(() => evaluateScorecard(padded), /evidence of at least 20 characters/);
});

test("weightedScore and verdict are optional input fields", () => {
  const fixture = loadFixture("strong-fit.json");
  delete fixture.weightedScore;
  delete fixture.verdict;
  delete fixture.dimensions[0].label;
  delete fixture.dimensions[0].weight;
  assert.deepEqual(validateAgainstSchema(fixture, INPUT_SCHEMA), []);

  const result = evaluateScorecard(fixture);
  assert.equal(result.scorecard.verdict, "GO");
  assert.equal(result.scorecard.weightedScore, 89);
  assert.equal(result.scorecard.dimensions[0].label, "Purpose alignment");
  assert.equal(result.declaredMismatch, false);
  assert.deepEqual(validateAgainstSchema(result.scorecard, SCHEMA), []);
});

test("UTF-8 BOM input is accepted by the parser and the CLI", () => {
  const fixture = loadFixture("strong-fit.json");
  assert.equal(parseScorecardJson("\uFEFF" + JSON.stringify(fixture)).company, fixture.company);

  const res = runCli(fixture, [], { bom: true });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /VERDICT: GO/);
});

test("CLI --json emits the full machine-readable result", () => {
  const res = runCli(loadFixture("borderline.json"), ["--json"]);
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.scorecard.verdict, "NEGOTIATE");
  assert.equal(parsed.scorecard.weightedScore, 68);
  assert.equal(parsed.declaredMismatch, false);
  assert.ok(Array.isArray(parsed.breakdown) && parsed.breakdown.length === 6);
  assert.ok(Array.isArray(parsed.negotiationLevers));
});

test("CLI exits 1 on invalid input and 2 with a MISMATCH line on declared verdict drift", () => {
  const invalid = loadFixture("strong-fit.json");
  invalid.dealbreakersTriggered = "none";
  const bad = runCli(invalid);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Evaluation error: Scorecard input failed schema validation/);

  const drift = loadFixture("strong-fit.json");
  drift.dealbreakersTriggered = ["phantom-mandate"];
  const text = runCli(drift);
  assert.equal(text.status, 2);
  assert.match(text.stdout, /VERDICT: WALK_AWAY/);
  assert.match(text.stdout, /MISMATCH: input declared GO \/ 89 but scorer computed WALK_AWAY \/ 89/);

  const json = runCli(drift, ["--json"]);
  assert.equal(json.status, 2);
  assert.equal(JSON.parse(json.stdout).declaredMismatch, true);
  assert.match(json.stderr, /MISMATCH:/);
});

function withScores(scores, overrides = {}) {
  const fixture = loadFixture("strong-fit.json");
  fixture.dimensions = fixture.dimensions.map((d, idx) => ({ ...d, score: scores[idx] }));
  delete fixture.weightedScore;
  delete fixture.verdict;
  return { ...fixture, ...overrides };
}

test("exact verdict boundaries at 54/55 and 74/75", () => {
  // Order: purpose, ai, autonomy, energy, compensation, org-trust.
  const cases = [
    [[4, 3, 3, 2, 1, 1], 54, "WALK_AWAY"],
    [[3, 4, 3, 2, 1, 2], 55, "NEGOTIATE"],
    [[4, 3, 4, 4, 4, 3], 74, "NEGOTIATE"],
    [[4, 4, 4, 3, 4, 3], 75, "GO"]
  ];
  for (const [scores, expectedScore, expectedVerdict] of cases) {
    const result = evaluateScorecard(withScores(scores));
    assert.equal(result.scorecard.weightedScore, expectedScore, scores.join(","));
    assert.equal(result.scorecard.verdict, expectedVerdict, scores.join(","));
  }
});

test("all-3s scorecard scores 60 and yields NEGOTIATE", () => {
  const result = evaluateScorecard(withScores([3, 3, 3, 3, 3, 3]));
  assert.equal(result.scorecard.weightedScore, 60);
  assert.equal(result.scorecard.verdict, "NEGOTIATE");
  assert.deepEqual(
    result.negotiationLevers.map((d) => d.id),
    ["autonomy-leverage", "compensation-tradeoff", "org-trust"]
  );
  assert.deepEqual(
    result.concerns.map((d) => d.id),
    ["purpose-alignment", "ai-resilience", "energy-truth"]
  );
});

test("intrinsic dimensions force WALK_AWAY and never appear as negotiation levers", () => {
  const purposeAndEnergyOne = evaluateScorecard(withScores([1, 5, 5, 1, 5, 5]));
  assert.equal(purposeAndEnergyOne.scorecard.weightedScore, 68);
  assert.equal(purposeAndEnergyOne.scorecard.verdict, "WALK_AWAY");
  assert.match(purposeAndEnergyOne.verdictReason, /Intrinsic dimension scored 1: purpose-alignment, energy-truth/);
  assert.deepEqual(purposeAndEnergyOne.negotiationLevers, []);
  assert.deepEqual(
    purposeAndEnergyOne.concerns.map((d) => d.id),
    ["purpose-alignment", "energy-truth"]
  );

  const energyOne = evaluateScorecard(withScores([5, 5, 5, 1, 5, 5]));
  assert.equal(energyOne.scorecard.verdict, "WALK_AWAY");

  const bothTwo = evaluateScorecard(withScores([2, 5, 5, 2, 5, 5]));
  assert.equal(bothTwo.scorecard.weightedScore, 76);
  assert.equal(bothTwo.scorecard.verdict, "WALK_AWAY");
  assert.match(bothTwo.verdictReason, /All intrinsic dimensions scored 2 or lower/);

  const oneWeak = evaluateScorecard(withScores([2, 5, 5, 3, 5, 5]));
  assert.equal(oneWeak.scorecard.verdict, "NEGOTIATE");
  assert.deepEqual(oneWeak.negotiationLevers, []);
  assert.deepEqual(oneWeak.concerns.map((d) => d.id), ["purpose-alignment", "energy-truth"]);
});

test("negotiation levers sort by score ascending, then weight descending", () => {
  const byScore = evaluateScorecard(withScores([4, 4, 3, 4, 2, 1]));
  assert.deepEqual(
    byScore.negotiationLevers.map((d) => d.id),
    ["org-trust", "compensation-tradeoff", "autonomy-leverage"]
  );

  const byWeight = evaluateScorecard(withScores([4, 4, 3, 4, 3, 3]));
  assert.deepEqual(
    byWeight.negotiationLevers.map((d) => d.id),
    ["autonomy-leverage", "compensation-tradeoff", "org-trust"]
  );
});

test("CLI text report prints the verdict reason and concerns separately from levers", () => {
  const res = runCli(withScores([2, 5, 5, 3, 5, 5]));
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Concerns to resolve yourself/);
  assert.doesNotMatch(res.stdout, /Negotiation levers/);
  assert.match(res.stdout, /Reason: Weighted score 79 clears 75, but a dimension scored below 3\./);
});
