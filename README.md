# Purpose Grill and role-fit eval suite

Purpose Grill helps a candidate test whether they genuinely want a target role in Sales, GTM, or Marketing before accepting an offer or committing to a pivot. It pairs an adversarial agent interview skill with a deterministic Node evaluation runner.

## Attribution

`SKILL.md` forks Matt Pocock's round-based frontier questioning method from [`mattpocock/skills`](https://github.com/mattpocock/skills) (`grill-me` and `grilling`) and specializes the decision tree around career purpose, AI-resilient skill direction, and hard dealbreakers. The upstream MIT notice is reproduced in `LICENSE`.

## Files in this package

- `SKILL.md` defines the agent interview protocol.
- `rubric.json` defines the six weighted dimensions, scoring anchors, thresholds, and five hard dealbreakers.
- `schemas/role-eval-input.schema.json` defines the scorecard the agent writes (`weightedScore` and `verdict` optional).
- `schemas/role-eval.schema.json` defines the normalized scorecard the runner emits.
- `evals/run-eval.mjs` validates input scorecards, computes the deterministic weighted score, and outputs `GO`, `NEGOTIATE`, or `WALK_AWAY` with a reason. It exits `1` on invalid input and `2` when a declared verdict or score disagrees with the computed one.
- `evals/fixtures/` contains three reference scorecards (`strong-fit.json`, `status-trap.json`, `borderline.json`).
- `evals/run-eval.test.mjs` verifies verdicts, boundaries, dealbreaker and intrinsic-dimension overrides, validation errors, and CLI output.

## Rubric weights and verdict rules

| Dimension | Weight | What it tests |
| --- | --- | --- |
| `purpose-alignment` | 25% | Match between the weekly problem and your two-year direction |
| `ai-resilience` | 20% | Systems and judgment ownership versus shrinking manual output |
| `autonomy-leverage` | 20% | Control over roadmap, priorities, and measurable outcomes |
| `energy-truth` | 15% | Honest desire for the unglamorous Tuesday afternoon work |
| `compensation-tradeoff` | 10% | Reward relative to hours, travel, and opportunity cost |
| `org-trust` | 10% | Manager candor, committed budget, and concrete 90-day scope |

`purpose-alignment` and `energy-truth` are **intrinsic**: no offer change can fix them. `autonomy-leverage`, `compensation-tradeoff`, and `org-trust` are **negotiable** with the employer. Both lists live in `rubric.json`.

Verdict rules in `evals/run-eval.mjs`, applied in order:
1. Any triggered dealbreaker forces `WALK_AWAY`, even if the numeric score is high.
2. An intrinsic dimension scored `1`, or both intrinsic dimensions scored `2` or lower, forces `WALK_AWAY`.
3. Any weighted score below `55` yields `WALK_AWAY`.
4. A weighted score of `75` or higher with every dimension scored at least `3` yields `GO`.
5. All remaining cases yield `NEGOTIATE`.

Every report prints the reason for its verdict. Negotiable dimensions scored `3` or lower are listed as pre-offer negotiation levers. Every other dimension scored `3` or lower is listed separately as a concern you have to resolve yourself, because the employer cannot negotiate it away.

## Using the skill

Clone or copy this **whole directory** into your agent skills folder (for example `~/.claude/skills/role-grill/`). `SKILL.md` alone is not enough: it reads `rubric.json` and `schemas/`, and runs `evals/run-eval.mjs`, all relative to its own directory. Then prompt your agent with a job description and your personal career criteria notes:

```text
Run role-grill on this job description and my Context/ notes before I reply to the recruiter.
```

At the end of the rounds, the agent writes a JSON scorecard to `role-grill-scorecards/` in your working directory and verifies it with `run-eval.mjs`.

## Running the eval CLI and tests

Requires Node 22 or newer with zero npm dependencies.

```bash
# Score a fixture or your own scorecard JSON
node evals/run-eval.mjs evals/fixtures/status-trap.json

# Emit machine-readable JSON output
node evals/run-eval.mjs evals/fixtures/strong-fit.json --json

# Run unit and CLI tests
npm test

# Run the 100-scorecard benchmark
node evals/run-eval.mjs --bench 100
```

## License

MIT. See `LICENSE`.
