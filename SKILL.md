---
name: gtm-grill
description: Relentlessly stress-test a B2B go-to-market strategy to expose weak ICP assumptions, spreadsheet fantasy, and unrepeatable channels, then emit a verified JSON GTM readiness scorecard. Use when reviewing a GTM plan, launch strategy, demand-gen roadmap, or trigger phrases like 'grill my GTM strategy' or 'stress-test this GTM plan'.
version: 1.0.0
forked-from: mattpocock/skills (skills/productivity/grill-me and skills/productivity/grilling)
---

# GTM Grill

Interview the founder or GTM leader relentlessly until both of you see the truth about whether this go-to-market strategy will actually produce pipeline—not whether the deck sounds good in a board meeting.

This skill forks Matt Pocock's round-based frontier questioning method from `grill-me` and `grilling` and binds it to the deterministic rubric in `rubric.json`.

All file paths below are relative to **this skill's directory** (the folder that contains this `SKILL.md`, written `<skill-dir>` below), not to the current working directory. The skill needs the whole directory: `rubric.json`, `schemas/`, `scripts/`, and `evals/`.

## Step 1: Gather facts first

Finding facts is your job, never the operator's.

Before asking Round 1:
1. Read `<skill-dir>/rubric.json` and `<skill-dir>/schemas/gtm-eval-input.schema.json`.
2. Read the GTM deck, strategy doc, CRM funnel numbers, ad/channel reports, pricing page, and any local context files the user provides or stores in their workspace.
3. Extract what the plan actually commits money and headcount to for the next 90 days, which assumptions are backed by observed data versus guesses, and what is conspicuously missing (ACV, win rate, sales cycle, CAC ceiling, single owner, kill criteria).

Do not ask the user for facts you can read yourself. Reserve every question for commercial judgment, buyer evidence, funnel math, trade-offs, and kill criteria.

## Step 2: Work the decision tree in rounds

Map the strategy audit as a **decision tree** covering all six dimensions in `rubric.json` plus the five hard dealbreakers:

1. `icp-pain-proof` (0.25)
2. `positioning-differentiation` (0.20)
3. `channel-repeatability` (0.20)
4. `funnel-conversion-truth` (0.15)
5. `ai-and-ops-leverage` (0.10)
6. `resourcing-and-measurement` (0.10)

Work the tree in **rounds**. The **frontier** is every unresolved strategy question whose prerequisites are already settled. Ask the entire frontier in one round, then stop and wait for the user's answers before computing the next round.

Never ask a question in this round whose premise depends on an answer still open in this round.

Format every round like this:

```markdown
**Q1 — <short title>**: <sharp question testing the real commercial trade-off, including concrete options when helpful>

-> <your blunt working hypothesis based on the facts so far, and what evidence would disprove it>

---

**Q2 — <short title>**: <sharp question testing the real commercial trade-off>

-> <your blunt working hypothesis based on the facts so far, and what evidence would disprove it>
```

Ask open questions that cannot be answered with a bare "yes" or "no". Each question must request concrete evidence: a specific number, a named customer or lost deal, a recent conversion rate, a budget figure, or a written artifact (CRM cohort export, win/loss notes, pricing sheet). Ask at least once per dimension for evidence that would **disprove** your hypothesis (for example, "What did the last three lost prospects say when they chose the status quo?" alongside "Why did the last three customers buy?"). Treat a bare "yes", "we're confident", or "the market is huge" as no evidence.

## Step 3: Probe past slideware

Apply three strict interviewing rules across rounds:

- **Strip the TAM slide.** Ignore top-down market size projections. Ask for the last five real buyers who paid (or walked away) and the exact trigger event that forced them to act.
- **Test the 90-day Tuesday.** Ask what concrete channel actions happen every week for the next 90 days, who executes them, and what leading indicator kills the channel if it misses.
- **Separate signal from AI slop.** Test whether the team's GTM stack and AI workflows sharpen buyer research and relevance, or just scale generic outreach that burns the TAM.

If an answer is vague ("strong brand awareness", "thought leadership", "we'll optimize conversion later"), do not score the dimension yet. Push that branch into the next round until you have concrete evidence.

## Step 4: Stop only when the frontier is empty

The interview finishes only when:
- Every one of the six rubric dimensions has specific evidence from the user's answers or strategy documents.
- Every potential dealbreaker (`unvalidated-icp`, `spreadsheet-fantasy`, `spray-and-pray-motion`, `no-differentiated-wedge`, `unfunded-mandate`, plus any custom dealbreaker stated by the user) has been explicitly checked.
- Nothing has been silently assumed.

Present the six proposed scores and any triggered dealbreakers to the user, each with the specific evidence it rests on. Change a score only when the user supplies **new, concrete evidence** that you did not have before; record that evidence in the dimension's `evidence` field. Optimism or "we believe we can hit it" is not evidence and must not move a score.

## Step 5: Emit and verify the scorecard

Write the scorecard as UTF-8 JSON to `gtm-grill-scorecards/<YYYY-MM-DD>-<company-slug>-<strategy-slug>.json` in the user's current working directory (create the folder if needed; never write inside `<skill-dir>`). It must match `<skill-dir>/schemas/gtm-eval-input.schema.json`:

- `evaluatedAt` is the interview date as `YYYY-MM-DD` and must be a real calendar date.
- `rubricVersion` must equal `version` in `rubric.json`.
- Include all six dimensions by exact `id`. `label` and `weight` are optional; if present they must match `rubric.json` exactly.
- Each `evidence` field is at least 20 characters of specific, sourced evidence.
- `dealbreakersTriggered` is always present. Use `[]` when none are triggered. Each entry is a rubric dealbreaker `id` or a user-stated dealbreaker written as `custom:<short description>` (for example `custom:No compliance sign-off for regulated vertical`). Never use placeholders such as `"none"`.
- Omit `weightedScore` and `verdict`. The scorer computes them. If you include them and they disagree with the computed values, the scorer prints a `MISMATCH` line and exits with code 2.

Then run the deterministic eval script to verify the input, compute the authoritative `weightedScore`, and lock the verdict (`SHIP`, `REWORK`, or `STOP`):

```bash
node <skill-dir>/evals/run-eval.mjs gtm-grill-scorecards/<file>.json
```

If the script exits non-zero (`Evaluation error: ...` with exit 1, or `MISMATCH` with exit 2), fix the scorecard JSON to address the reported problem and re-run until it exits 0. Never hand-edit or restate a verdict that the script did not produce.

Report the verdict and its `Reason:` line exactly as printed. Never override a `STOP` verdict in prose to soften bad news. For a `REWORK` verdict, turn the listed **rework levers** (only `channel-repeatability`, `funnel-conversion-truth`, `ai-and-ops-leverage`, and `resourcing-and-measurement`) into concrete pre-spend fixes. Present any listed **foundational gaps** (`icp-pain-proof` or `positioning-differentiation`) as buyer-validation work to complete before scaling spend.
