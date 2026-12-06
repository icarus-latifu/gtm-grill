---
name: role-grill
description: Relentlessly interview a candidate about a target role to test true motivation, AI-resilient skill direction, and hidden dealbreakers, then emit a verified JSON role-fit scorecard. Use when evaluating a job offer, role pivot, fractional mandate, or trigger phrases like 'grill this role' or 'should I take this job'.
version: 1.1.0
forked-from: mattpocock/skills (skills/productivity/grill-me and skills/productivity/grilling)
---

# Purpose Grill

Interview the candidate relentlessly until both of you see the truth about whether they actually want this role, not whether the title sounds impressive.

This skill forks Matt Pocock's round-based frontier questioning method from `grill-me` and `grilling` and binds it to the deterministic rubric in `rubric.json`.

All file paths below are relative to **this skill's directory** (the folder that contains this `SKILL.md`, written `<skill-dir>` below), not to the current working directory. The skill needs the whole directory: `rubric.json`, `schemas/`, `scripts/`, and `evals/`.

## Step 1: Gather facts first

Finding facts is your job, never the candidate's.

Before asking Round 1:
1. Read `<skill-dir>/rubric.json` and `<skill-dir>/schemas/role-eval-input.schema.json`.
2. Read the job description, company context, and any local career criteria or personal context files the candidate provides or stores in their workspace (such as `Context/`, CV notes, or target-role notes).
3. Extract what the role actually asks the person to do 70% of the week, which skills are rising versus shrinking under AI automation, and what is conspicuously missing (budget, reporting line, decision authority, compensation band).

Do not ask the candidate for facts you can read yourself. Reserve every question for judgment, motivation, trade-offs, and honest preference.

## Step 2: Work the decision tree in rounds

Map the suitability evaluation as a **decision tree** covering all six dimensions in `rubric.json` plus the five hard dealbreakers:

1. `purpose-alignment` (0.25)
2. `ai-resilience` (0.20)
3. `autonomy-leverage` (0.20)
4. `energy-truth` (0.15)
5. `compensation-tradeoff` (0.10)
6. `org-trust` (0.10)

Work the tree in **rounds**. The **frontier** is every unresolved suitability question whose prerequisites are already settled. Ask the entire frontier in one round, then stop and wait for the candidate's answers before computing the next round.

Never ask a question in this round whose premise depends on an answer still open in this round.

Format every round like this:

```markdown
**Q1 — <short title>**: <sharp question testing the real trade-off, including concrete options when helpful>

-> <your blunt working hypothesis based on the facts so far, and what evidence would disprove it>

---

**Q2 — <short title>**: <sharp question testing the real trade-off>

-> <your blunt working hypothesis based on the facts so far, and what evidence would disprove it>
```

Ask open questions that cannot be answered with a bare "yes" or "no". Each question must request concrete evidence: a specific example, a number, a date, a name, or a document (offer letter, org chart, written 90-day plan). Stating your hypothesis is fine, but phrase the question so the candidate has to show evidence, and ask at least once per dimension for evidence that would **disprove** your hypothesis (for example, "Describe the last time this kind of work drained you" alongside "Describe the last time it energized you"). Treat a bare "yes", "sure", or "sounds right" as no evidence.

## Step 3: Probe past polite answers

Apply three strict interviewing rules across rounds:

- **Strip the logo and title.** Ask whether the candidate still wants the job if nobody on LinkedIn can see the company name or seniority title.
- **Test the Tuesday afternoon.** Ask what the candidate will actually spend 6 hours doing on an ordinary Tuesday in month four, and whether that drains or energizes them.
- **Separate AI leverage from AI exposure.** Test whether the role lets the candidate own workflows, taste, evals, and stakeholder decisions, or leaves them producing high-volume deliverables that shrink in value every quarter.

If an answer is vague ("more impact", "good growth opportunity", "strong brand"), do not score the dimension yet. Push that branch into the next round until you have concrete evidence.

## Step 4: Stop only when the frontier is empty

The interview finishes only when:
- Every one of the six rubric dimensions has specific evidence from the candidate's answers or role documents.
- Every potential dealbreaker (`status-only-motivation`, `ai-obsolescence-trap`, `misaligned-values`, `untenable-life-cost`, `phantom-mandate`, plus any personal dealbreaker stated by the candidate) has been explicitly checked.
- Nothing has been silently assumed.

Present the six proposed scores and any triggered dealbreakers to the candidate, each with the specific evidence it rests on. Change a score only when the candidate supplies **new, concrete evidence** that you did not have before; record that evidence in the dimension's `evidence` field. Disagreement, enthusiasm, or "I think it's higher than that" is not evidence and must not move a score.

## Step 5: Emit and verify the scorecard

Write the scorecard as UTF-8 JSON to `role-grill-scorecards/<YYYY-MM-DD>-<company-slug>-<role-slug>.json` in the candidate's current working directory (create the folder if needed; never write inside `<skill-dir>`). It must match `<skill-dir>/schemas/role-eval-input.schema.json`:

- `evaluatedAt` is the interview date as `YYYY-MM-DD` and must be a real calendar date.
- `rubricVersion` must equal `version` in `rubric.json`.
- Include all six dimensions by exact `id`. `label` and `weight` are optional; if present they must match `rubric.json` exactly.
- Each `evidence` field is at least 20 characters of specific, sourced evidence.
- `dealbreakersTriggered` is always present. Use `[]` when none are triggered. Each entry is a rubric dealbreaker `id` or a candidate-stated dealbreaker written as `custom:<short description>` (for example `custom:Requires relocation away from family`). Never use placeholders such as `"none"`.
- Omit `weightedScore` and `verdict`. The scorer computes them. If you include them and they disagree with the computed values, the scorer prints a `MISMATCH` line and exits with code 2.

Then run the deterministic eval script to verify the input, compute the authoritative `weightedScore`, and lock the verdict (`GO`, `NEGOTIATE`, or `WALK_AWAY`):

```bash
node <skill-dir>/evals/run-eval.mjs role-grill-scorecards/<file>.json
```

If the script exits non-zero (`Evaluation error: ...` with exit 1, or `MISMATCH` with exit 2), fix the scorecard JSON to address the reported problem and re-run until it exits 0. Never hand-edit or restate a verdict that the script did not produce.

Report the verdict and its `Reason:` line exactly as printed. Never override a `WALK_AWAY` verdict in prose to soften bad news. For a `NEGOTIATE` verdict, turn the listed **negotiation levers** (only `autonomy-leverage`, `compensation-tradeoff`, and `org-trust`) into concrete pre-offer asks. Present any listed **concerns to resolve yourself** (such as weak `purpose-alignment` or `energy-truth`) as questions for the candidate, never as things the employer can fix.
