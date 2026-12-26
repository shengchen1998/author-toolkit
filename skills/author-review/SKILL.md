---
name: author-review
description: Use when running independent final or current-scope manuscript reviews for intent and consistency, writing standards, and a fresh target reader, or preparing separate review handoffs when subagents are unavailable.
version: 3.2.0
---

# Author Review

Produce independent findings only. Accept `all`, one perspective (`intent`, `standards`, or `fresh`), or `collect`, plus a project root, review job, or review handoff. Respect the authorized perspectives, units and `review_mode=final|current-scope|request`; default to `final` only for whole-book work. `collect` alone evaluates existing evidence.

The calling strategy owns shared writes and author replies under the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop). For standalone review use its reply rules and deliver the requested drafts outside shared project state until the author requests incorporation.

## Prepare

Isolated reviewers, including handoff sessions, use only assigned inputs and tasks. Do not run other skills from a reviewer or subagent.

Before planning, resuming or collecting, the caller resolves the project root from the supplied root, job or handoff. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory. Stop on missing installation files and report them. Run helpers with `node <setup-skill-root>/scripts/<script>` from this skill's directory. For linked sections use `markdown-sections.mjs --file <path> --section "<heading>"`.

1. Read `../author-project/SKILL.md` and `markdown-sections.mjs --file ../author-project/references/read-operations.md --preamble --section "Paths and manifest identity" --section "Read and validate" --section Status`. Run `read` and `status` separately, with doctor before each. Honor the strategy's authorization, execution and recovery gates.
2. Use `terminology.mjs --preset reporting` for `<setup-skill-root>/assets/references/terminology.md`. For missing definitions use `terminology.mjs --section "<heading>"`. Read [Report envelope](../revise-fiction/references/state-and-findings.md#report-envelope) and [Finding identity across reruns](../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns).
3. Run `markdown-sections.mjs --file references/checklists.md --preamble --section "Review-mode applicability"` with the requested perspectives (`--section "Intent and consistency"`, `--section "Writing standards"`, `--section "Fresh reader"`). Apply skipped-item rules and caller-only intent input checks. Give each reviewer only its own checklist.
4. Select the review mode and its output identity.

| Review mode | Report directory under `paths.reports` | Report v2 `stage` | Handoff subdirectory under `paths.handoffs` |
|---|---|---|---|
| `final` | `final-review/` | `final-review` | `final-review/` |
| `current-scope` | `current-scope-review/` | `current-scope-review` | `current-scope-review/` |
| `request` | `current-scope-review/` | `current-scope-review` | `current-scope-review/` |

Use unique UTC-stamped filenames. Creation callers retain their operation identity outside report v2 `stage`. Request `operation_coverage` describes requested perspectives and checks. `Review coverage` identifies actual selected units.

5. For `collect` alone run `markdown-sections.mjs --file references/chunked-review.md --preamble --section "Review job and units" --section "Caller loop" --section "Perspective isolation" --section "Collect and finish"`. Validate existing evidence and return results and gaps without dispatch, publication or job updates. Stop there.
6. For new or resumed review work follow [chunked review](references/chunked-review.md) in full. Use one confirmed `scope_id` and manuscript scope across perspectives. Cover the whole book for final review or the confirmed current scope for current-scope review. Request review retains the target scope ID and reads only declared changed and dependency-affected passages with necessary local context. It never establishes full-target coverage or current-draft revision convergence.
7. Create or resume one review job per requested perspective with its chunk -> volume/phase -> book plan. Record fresh reader-state at `reviewer_state_path`. Before dispatch allocate a consecutive block per prefix (`INTENT`, `STANDARD`, `READER`) through `author-project next-finding-id`. Give each chunk or synthesis a disjoint provisional range. Require independent observations with judgment confidence and recommendations. Keep tracker decisions, the review brief and prior reports out of reviewer inputs. Status belongs only in the tracker.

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

Create resumable handoffs from [`assets/review-handoff-template.md`](assets/review-handoff-template.md) beneath the registered `<paths.handoffs>/<review-mode-directory>/<review-id>/`. Include permitted inputs, review-job path, next unfinished unit, draft paths, provisional range and resume command. Use paths only for job and state. Only the fresh handoff names its own reader-state path.

If an independent session is required, give its launch instructions and report the missing unit as a blocker. Resume the caller with the returned drafts; reconcile, publish and ingest each unit before advancing its job and handoff. Continue fresh sessions only through that reviewer's own reader-state. Automatically collect the requested results once available.

## Findings and completion

Use `author-review-intent`, `author-review-standards`, and `author-review-fresh-reader` as audit names. Report concrete observations at verified locations. Linked cross-file findings retain real locations; no broad issue receives an invented single-file location. Produce no manuscript replacements or automatic resolutions.

A perspective is complete only when every required unit and applicable synthesis validates and covers the agreed scope, with all gaps disclosed. `all` is complete only when all three perspectives meet that condition for the same current `scope_id` and review mode. Return report paths, actual coverage and finding counts to the caller. On reruns in every review mode, the caller summarizes new issues, repeats, decisions reused and material changes by ID in the report and names remaining blockers. Keep new findings `open` and prior decisions intact. Return directly to the caller for the next authorized step, including automatic planning with relevant current findings when in scope. Review alone ends with results: summarize the main effects on readers, relevant disagreements and gaps in plain language. Current-scope and milestone evidence cannot supply final review.
