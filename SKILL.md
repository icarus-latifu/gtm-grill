---
name: role-grill
description: Relentlessly interview a candidate about a target role to test true motivation, AI-resilient skill direction, and hidden dealbreakers, then emit a verified JSON role-fit scorecard. Use when evaluating a job offer, role pivot, fractional mandate, or trigger phrases like 'grill this role' or 'should I take this job'.
version: 1.0.0
forked-from: mattpocock/skills (skills/productivity/grill-me and skills/productivity/grilling)
---

# Purpose Grill

Interview the candidate relentlessly until both of you see the truth about whether they actually want this role, not whether the title sounds impressive.

This skill forks Matt Pocock's round-based frontier questioning method from `grill-me` and `grilling` and binds it to the deterministic rubric in `rubric.json`.

## Step 1: Gather facts first

Finding facts is your job, never the candidate's.

Before asking Round 1:
1. Read `rubric.json` and `schemas/role-eval.schema.json`.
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

-> <your blunt recommended hypothesis based on the facts so far>

---

**Q2 — <short title>**: <sharp question testing the real trade-off>

-> <your blunt recommended hypothesis based on the facts so far>
```

Word each question so replying `"yes"` confirms your recommended hypothesis.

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

Confirm shared understanding of the six scores and any triggered dealbreakers before writing the final scorecard.

## Step 5: Emit and verify the scorecard

Write a JSON scorecard file matching `schemas/role-eval.schema.json` using the exact dimension `id`, `label`, and `weight` values from `rubric.json`.

Then run the deterministic eval script to verify schema compliance, compute the authoritative `weightedScore`, and lock the verdict (`GO`, `NEGOTIATE`, or `WALK_AWAY`):

```bash
node evals/run-eval.mjs <path-to-scorecard.json>
```

Never override a `WALK_AWAY` verdict in prose to soften bad news. If the candidate wants to revisit a `NEGOTIATE` verdict, list the exact dimensions scoring `3` or lower as concrete pre-offer negotiation asks.
