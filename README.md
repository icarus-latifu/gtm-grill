# Purpose Grill and role-fit eval suite

Purpose Grill helps a candidate test whether they genuinely want a target role in Sales, GTM, or Marketing before accepting an offer or committing to a pivot. It pairs an adversarial agent interview skill with a deterministic Node evaluation runner.

## Attribution

`SKILL.md` forks Matt Pocock's round-based frontier questioning method from [`mattpocock/skills`](https://github.com/mattpocock/skills) (`grill-me` and `grilling`) and specializes the decision tree around career purpose, AI-resilient skill direction, and hard dealbreakers.

## Files in this package

- `SKILL.md` defines the agent interview protocol.
- `rubric.json` defines the six weighted dimensions, scoring anchors, thresholds, and five hard dealbreakers.
- `evals/run-eval.mjs` validates scorecards against `schemas/role-eval.schema.json`, computes the deterministic weighted score, and outputs `GO`, `NEGOTIATE`, or `WALK_AWAY`.
- `evals/fixtures/` contains three reference scorecards (`strong-fit.json`, `status-trap.json`, `borderline.json`).
- `evals/run-eval.test.mjs` verifies verdicts, dealbreaker overrides, validation errors, CLI output, and throughput.

## Rubric weights and verdict rules

| Dimension | Weight | What it tests |
| --- | --- | --- |
| `purpose-alignment` | 25% | Match between the weekly problem and your two-year direction |
| `ai-resilience` | 20% | Systems and judgment ownership versus shrinking manual output |
| `autonomy-leverage` | 20% | Control over roadmap, priorities, and measurable outcomes |
| `energy-truth` | 15% | Honest desire for the unglamorous Tuesday afternoon work |
| `compensation-tradeoff` | 10% | Reward relative to hours, travel, and opportunity cost |
| `org-trust` | 10% | Manager candor, committed budget, and concrete 90-day scope |

Verdict rules in `evals/run-eval.mjs`:
1. Any triggered dealbreaker forces `WALK_AWAY`, even if the numeric score is high.
2. Any weighted score below `55` yields `WALK_AWAY`.
3. A weighted score of `75` or higher with every dimension scored at least `3` yields `GO`.
4. All remaining cases yield `NEGOTIATE` and list every dimension scored `3` or lower as a pre-offer negotiation ask.

## Using the skill

Copy `SKILL.md` into your agent skills folder (or reference it directly from this repository) and prompt your agent with a job description and your personal career criteria notes:

```text
Run role-grill on this job description and my Context/ notes before I reply to the recruiter.
```

At the end of the rounds, the agent writes a JSON scorecard and verifies it with `run-eval.mjs`.

## Running the eval CLI and tests

Requires Node 22 or newer with zero npm dependencies.

```bash
# Score a fixture or your own scorecard JSON
node evals/run-eval.mjs evals/fixtures/status-trap.json

# Emit machine-readable JSON output
node evals/run-eval.mjs evals/fixtures/strong-fit.json --json

# Run unit and CLI tests
node --test evals/run-eval.test.mjs

# Run the 100-scorecard benchmark
node evals/run-eval.mjs --bench 100
```
