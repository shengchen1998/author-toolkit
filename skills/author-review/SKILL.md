---
name: author-review
description: Use when running independent final or current-scope manuscript reviews for intent and consistency, writing standards, and a fresh target reader, or preparing separate review handoffs when subagents are unavailable.
version: 3.2.0
---

# Author Review

Produce independent findings only. Accept `all`, one perspective (`intent`, `standards`, or `fresh`), or `collect`, plus a project root, review job, or review handoff. Respect the authorized perspectives, units and `review_mode=final|current-scope|request`; default to `final` only for whole-book work. `collect` alone evaluates existing evidence.

The calling strategy owns shared writes and author replies under the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop). For standalone review use its reply rules and deliver the requested drafts outside shared project state until the author requests incorporation.

## Prepare

An isolated reviewer (including a separate-session handoff) uses only assigned inputs and tasks. The caller prepares and reconciles the work.

1. Resolve the project root from the supplied project root, review job, or review handoff. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory. Read `../author-project/SKILL.md` and `../author-project/references/read-operations.md`, then run its `read` and `status` procedures separately. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. Do not run other skills from a reviewer or subagent.
2. Before planning, resuming or collecting, read `<setup-skill-root>/assets/references/terminology.md`, [checklists](references/checklists.md) including review-mode applicability and caller-only intent input checks, and [chunked review](references/chunked-review.md). Read [Report envelope](../revise-fiction/references/state-and-findings.md#report-envelope) and [Finding identity across reruns](../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns); state-write instructions remain the caller's responsibility.
3. Select the review mode and its output identity:

| Review mode | Report directory under `paths.reports` | Report v2 `stage` | Handoff subdirectory under `paths.handoffs` |
|---|---|---|---|
| `final` | `final-review/` | `final-review` | `final-review/` |
| `current-scope` | `current-scope-review/` | `current-scope-review` | `current-scope-review/` |
| `request` | `current-scope-review/` | `current-scope-review` | `current-scope-review/` |

   With default paths, these report destinations are `reports/final-review/` and `reports/current-scope-review/`. Use unique UTC-stamped filenames. Creation callers retain their own operation identity and never add a creation operation to report v2 `stage`. A request report's `operation_coverage` describes the requested perspectives and checks, while its `Review coverage` identifies the actual selected units; neither claims full-target reading.
4. For `collect` alone proceed directly to [Collect and finish](references/chunked-review.md#collect-and-finish). For review work establish one confirmed `scope_id` and one manuscript scope across the requested perspectives. A final review covers the whole book. A current-scope review covers only the confirmed current scope and never claims whole-book final approval. A request review retains the target scope ID but reads only the declared changed and dependency-affected passages with necessary local context; it never claims full-target coverage or current-draft revision convergence. Apply the checklist's skipped-item rules for whole-book and unreviewed-passage questions that do not apply.
5. Create or resume one review job per requested perspective and its chunk -> volume/phase -> book plan from actual manuscript paths, hashes, chapter or scene boundaries, and the available context budget. Store it under `.author-toolkit/reviews/` or the registered `paths.sessions`; record fresh reader-state at its `reviewer_state_path`. Use the installed review-job and reader-state artifact contracts; the handoff carries their paths rather than copying their content.
6. Before dispatch, allocate a consecutive block per prefix (`INTENT`, `STANDARD`, `READER`) through `author-project next-finding-id`. Give each chunk or synthesis a disjoint provisional range in its prompt or handoff. Reviewers return independent observations with judgment confidence and recommendations, without reading tracker decisions, the review brief or prior reports. Status belongs only in the tracker.
7. Preserve input independence as follows:

| Perspective | Permitted inputs |
|---|---|
| Intent and consistency | Manuscript, Story Bible (required for `final`, otherwise as applicable), current `draft-baseline.md` as evidence when supplied, intent checklist and applicable current revision plan or reason for omission (verified no-edit skip or expressly limited review) |
| Writing standards | Manuscript and writing standards checklist only, plus [`references/chinese-writing-standards.md`](references/chinese-writing-standards.md) for Chinese work; exclude previous self-assessments, Story Bible, draft-baseline and other baselines, plans, and prior review reports |
| Fresh reader | Actual manuscript units in sequence, target reader description, fresh-reader questions, and only its own reader-state after the first unit; exclude all other review and baseline inputs |

For `language=zh*` or an actually Chinese manuscript, the standards reviewer must load [`references/chinese-writing-standards.md`](references/chinese-writing-standards.md). If the language label and manuscript disagree, follow the actual manuscript and disclose the mismatch. Include this reference in that reviewer's permitted inputs and handoff; do not give it to the intent or fresh-reader perspectives.

## Run layered reviews

Run the [caller loop](references/chunked-review.md#caller-loop) on entry, resume and after each unit. A null `next_chunk_id` can still leave volume, book and collection work. Dispatch independent perspectives with fresh contexts. `intent` and `standards` chunk work may run in parallel; the `fresh` chain remains strictly sequential with one logical reviewer. Keep perspectives isolated. Automatically advance through authorized units, synthesis and collection in the same turn, recording progress internally. Honor explicit pauses and limits.

For every chunk and synthesis, reviewers return draft body and envelope inputs plus the fresh reader's own state update when applicable. Before publishing any immutable report or ingesting findings, the caller reconciles IDs and decisions under [Review brief and decision reuse](../revise-fiction/references/state-and-findings.md#review-brief-and-decision-reuse), then runs `author-project scaffold-report --record-findings` even for clean reports. Include human-readable scope, `Language coverage`, `Review coverage`, and exactly one report v2 JSON envelope. Mark inapplicable whole-book items `skipped` with reasons in current-scope mode; in request mode, mark checks requiring unread passages `skipped` with `outside request review` and disclose all gaps.

For Chinese standards, `Language coverage` must itemize the Chinese subchecks in the loaded reference as actually performed, with `full`, `partial`, or `skipped` status and reasons for gaps. Claim `full` only when every applicable Chinese subcheck covers the requested actual manuscript scope; a sampled, translated, unread, or unexecuted check cannot be folded into `full`. Keep `Review coverage` tied to actual manuscript units and syntheses.

Use `engine.name: "conversational"` and record the actual execution path, version or `unknown`, and degradation. Every report's `engine.notes` contains:

- `scope_id=<actual-scope-id>`;
- `review_mode=final|current-scope|request`;
- actual `operation_coverage=full|partial|skipped`;
- `subchecks=intent`, `subchecks=standards`, or `subchecks=fresh` for one perspective;
- a language coverage summary with the actual status, for example `Language coverage: full (zh-CN)` or `coverage=full`.

For a consolidated report containing all perspectives, use `subchecks=intent,standards,fresh` and the same scope ID. Preserve every finding ID and disagreement. `collect` validates the review job and coverage, including all units and syntheses and the fresh reader-state chain, before reporting consolidated or remaining coverage.

## Run without subagents

Create resumable handoffs from [`assets/review-handoff-template.md`](assets/review-handoff-template.md) beneath the registered `<paths.handoffs>/<review-mode-directory>/<review-id>/`. Include permitted inputs, review-job path, next unfinished unit, draft paths, provisional range and resume command. Only the fresh handoff names its own reader-state path.

If an independent session is required, give its launch instructions and report the missing unit as a blocker. Resume the caller with the returned drafts; reconcile, publish and ingest each unit before advancing its job and handoff. Continue fresh sessions only through that reviewer's own reader-state. Automatically collect the requested results once available.

## Findings and completion

Use `author-review-intent`, `author-review-standards`, and `author-review-fresh-reader` as audit names. Report concrete observations at verified locations. Linked cross-file findings retain real locations; no broad issue receives an invented single-file location. Produce no manuscript replacements or automatic resolutions.

A perspective is complete only when every required unit and applicable synthesis validates and covers the agreed scope, with all gaps disclosed. `all` is complete only when all three perspectives meet that condition for the same current `scope_id` and review mode. Return report paths, actual coverage and finding counts to the caller. On reruns in every review mode, the caller summarizes new issues, repeats, decisions reused and material changes by ID in the report and names remaining blockers. Keep new findings `open` and prior decisions intact. Return directly to the caller for the next authorized step, including automatic planning with relevant current findings when in scope. Review alone ends with results: summarize the main effects on readers, relevant disagreements and gaps in plain language. Current-scope and milestone evidence cannot supply final review.
