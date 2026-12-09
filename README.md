# GTM Grill — Go-To-Market Strategy Stress-Test & Eval Suite

GTM Grill helps founders, marketing leaders, and GTM teams stress-test whether a go-to-market strategy is grounded in real buyer pain, repeatable distribution, and honest funnel math—before committing budget or headcount. It pairs an adversarial agent interview skill with a deterministic Node evaluation runner.

## Attribution

`SKILL.md` forks Matt Pocock's round-based frontier questioning method from [`mattpocock/skills`](https://github.com/mattpocock/skills) (`grill-me` and `grilling`) and specializes the decision tree around B2B GTM readiness, buyer proof, funnel truth, and hard dealbreakers. The upstream MIT notice is reproduced in `LICENSE`.

## Files in this package

- `SKILL.md` defines the adversarial GTM interview protocol.
- `rubric.json` defines the six weighted dimensions, scoring anchors, thresholds, and five hard dealbreakers.
- `schemas/gtm-eval-input.schema.json` defines the scorecard the agent writes (`weightedScore` and `verdict` optional).
- `schemas/gtm-eval.schema.json` defines the normalized scorecard the runner emits.
- `evals/run-eval.mjs` validates input scorecards, computes the deterministic weighted score, and outputs `SHIP`, `REWORK`, or `STOP` with a reason. It exits `1` on invalid input and `2` when a declared verdict or score disagrees with the computed one.
- `evals/fixtures/` contains three reference scorecards (`ready-to-ship.json`, `slideware-trap.json`, `needs-rework.json`).
- `evals/run-eval.test.mjs` verifies verdicts, boundaries, dealbreaker and foundational-dimension overrides, validation errors, and CLI output.

## Rubric weights and verdict rules

| Dimension | Weight | What it tests |
| --- | --- | --- |
| `icp-pain-proof` | 25% | Narrow buyer segment, verified trigger events, and real willingness to pay |
| `positioning-differentiation` | 20% | Why a buyer switches from their current workaround or incumbent right now |
| `channel-repeatability` | 20% | Specific, testable acquisition motion with real unit-cost math |
| `funnel-conversion-truth` | 15% | Bottom-up pipeline math backed by observed conversion rates and cycle times |
| `ai-and-ops-leverage` | 10% | Data hygiene and AI workflows that compound relevance instead of scaling spam |
| `resourcing-and-measurement` | 10% | Single accountable owner, funded 90-day plan, and explicit kill criteria |

`icp-pain-proof` and `positioning-differentiation` are **foundational**: you cannot out-spend a vague ICP or zero differentiation. `channel-repeatability`, `funnel-conversion-truth`, `ai-and-ops-leverage`, and `resourcing-and-measurement` are **fixable** tactical levers. Both lists live in `rubric.json`.

Verdict rules in `evals/run-eval.mjs`, applied in order:
1. Any triggered dealbreaker forces `STOP`, even if the numeric score is high.
2. A foundational dimension scored `1`, or both foundational dimensions scored `2` or lower, forces `STOP`.
3. Any weighted score below `55` yields `STOP`.
4. A weighted score of `75` or higher with every dimension scored at least `3` yields `SHIP`.
5. All remaining cases yield `REWORK`.

Every report prints the reason for its verdict. Fixable dimensions scored `3` or lower are listed as concrete pre-spend rework levers. Weak foundational dimensions are listed separately as core strategy gaps that must be proven with buyers before scaling spend.

## Using the skill

Clone or copy this **whole directory** into your agent skills folder (for example `~/.claude/skills/gtm-grill/`). `SKILL.md` alone is not enough: it reads `rubric.json` and `schemas/`, and runs `evals/run-eval.mjs`, all relative to its own directory. Then prompt your agent with your GTM plan, deck, or funnel metrics:

```text
Run gtm-grill on our Q2 GTM plan and CRM funnel notes before we lock paid media budget.
```

At the end of the rounds, the agent writes a JSON scorecard to `gtm-grill-scorecards/` in your working directory and verifies it with `run-eval.mjs`.

## Running the eval CLI and tests

Requires Node 22 or newer with zero npm dependencies.

```bash
# Score a fixture or your own scorecard JSON
node evals/run-eval.mjs evals/fixtures/slideware-trap.json

# Emit machine-readable JSON output
node evals/run-eval.mjs evals/fixtures/ready-to-ship.json --json

# Run unit and CLI tests
npm test

# Run the 100-scorecard benchmark
node evals/run-eval.mjs --bench 100
```

## License

MIT. See `LICENSE`.
