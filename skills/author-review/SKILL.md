---
name: author-review
description: Run independent final, current-scope or request reviews for intent and consistency, writing standards and a fresh reader, including separate-session handoffs.
version: 3.2.0
---

# Author Review

Produce independent findings only. Accept `all`, one perspective (`intent`, `standards`, or `fresh`), or `collect`, plus a project root, review job, or review handoff. Respect the authorized perspectives, units and `review_mode=final|current-scope|request`; default to `final` only for whole-book work. `collect` alone evaluates existing evidence.

The calling strategy owns shared writes and author replies under the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop). For standalone review use its reply rules and deliver the requested drafts outside shared project state until the author requests incorporation.

## Prepare

Isolated reviewers, including handoff sessions, use only assigned inputs and tasks. Do not run other skills from a reviewer or subagent.

Before planning, resuming or collecting, the caller resolves the project root from the supplied root, job or handoff. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory. Stop on missing installation files and report them. Run `node <setup-skill-root>/scripts/<script>` here. Read linked sections with `markdown-sections.mjs --file <path> --section "<heading>"`.

1. Read `../author-project/SKILL.md` and `markdown-sections.mjs --file ../author-project/references/read-operations.md --preamble --section "Paths and manifest identity" --section "Read and validate" --section Status`. Run `read` and `status` separately, with doctor before each. Honor the strategy's authorization, execution and recovery gates.
2. Use `terminology.mjs --preset reporting` for `<setup-skill-root>/assets/references/terminology.md`. For missing definitions use `terminology.mjs --section "<heading>"`. Read [Report envelope](../revise-fiction/references/state-and-findings.md#report-envelope) and [Finding identity across reruns](../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns).
3. Run `markdown-sections.mjs --file references/checklists.md --preamble --section "Review-mode applicability"` with the requested perspectives (`--section "Intent and consistency"`, `--section "Writing standards"`, `--section "Fresh reader"`). Apply skipped-item rules and caller-only intent input checks. Give each reviewer only its own checklist.
4. Set report v2 `stage` to `final-review` for `final`, or `current-scope-review` for `current-scope` and `request`. Use unique UTC filenames under that subdirectory of `paths.reports` and `paths.handoffs`. Keep creation operation identity outside `stage`. Request `operation_coverage` describes requested perspectives and checks. `Review coverage` identifies actual units.
5. For `collect` alone run `markdown-sections.mjs --file references/chunked-review.md --preamble --section "Review job and units" --section "Caller loop" --section "Perspective isolation" --section "Collect and finish"`. Return evidence and gaps without dispatch, publication or job updates. Stop there.
6. For new or resumed review work follow [chunked review](references/chunked-review.md) in full. Use one confirmed `scope_id` across perspectives. Cover the book for final review and the current scope for current-scope review. Request review covers only declared changes and affected passages with necessary context. It cannot establish current-draft revision convergence.
7. Create or resume one review job per requested perspective with its chunk -> volume/phase -> book plan. [Initialize fresh reader-state and validate each job](references/chunked-review.md#review-job-and-units) before dispatch. Allocate a consecutive block per prefix (`INTENT`, `STANDARD`, `READER`) through `author-project next-finding-id`. Give each unit a disjoint provisional range. Require independent observations with judgment confidence and recommendations. Withhold the tracker, review brief and prior reports.

| Perspective | Permitted inputs |
|---|---|
| Intent and consistency | Manuscript, Story Bible (required for `final`, otherwise as applicable), current `draft-baseline.md` as evidence when supplied, intent checklist and applicable current revision plan or reason for omission (verified no-edit skip or expressly limited review) |
| Writing standards | Manuscript and writing standards checklist only, plus [`references/chinese-writing-standards.md`](references/chinese-writing-standards.md) for Chinese work; exclude previous self-assessments, Story Bible, draft-baseline and other baselines, plans, and prior review reports |
| Fresh reader | Actual manuscript units in sequence, target reader description, fresh-reader questions, and only its own reader-state after the first unit; exclude all other review and baseline inputs |

For `language=zh*` or an actually Chinese manuscript, the standards reviewer must load [`references/chinese-writing-standards.md`](references/chinese-writing-standards.md). If the language label and manuscript disagree, follow the actual manuscript and disclose the mismatch. Include this reference in that reviewer's permitted inputs and handoff; do not give it to the intent or fresh-reader perspectives.

For intent or standards synthesis add only the verified [`synthesis_input`](references/chunked-review.md#perspective-isolation) from child reports. Never open those reports as a reviewer.

## Run layered reviews

Run the [caller loop](references/chunked-review.md#caller-loop) on entry, resume and after each unit. A null `next_chunk_id` can still leave volume, book and collection work. Automatically advance through authorized units, synthesis and collection in the same turn. Honor explicit pauses and limits.

Unless the author requests a handoff, use authorized [isolated contexts](references/chunked-review.md#perspective-isolation) to dispatch each ready assignment directly. Use new subagents without inherited history when available. Run `intent` and `standards` chunks in parallel when possible, or serially if capacity is limited. Keep `fresh` strictly sequential with one logical reviewer.

Include [Reports and findings](references/chunked-review.md#reports-and-findings) step 1 in each shared review assignment. Require the reviewer to run `stage-review.mjs` and return its JSON unchanged, including the draft path, SHA-256 and original finding count. Use completion notifications when available. Avoid polling for draft files or duplicating active assignments. Validate each result before dispatching dependent work.

Use a [separate-session handoff](#separate-session-handoffs) only when the author requests one, isolation is unavailable or dispatch actually fails and cannot be recovered. Record the specific reason and affected unit in the caller's session note. Continue other authorized independent work.

For every chunk and synthesis include all observations in `findings` (`[]` when clean). Return fresh reader-state updates separately. The caller reconciles IDs and decisions, then runs `author-project scaffold-report --record-findings --review-draft FILE --review-dispositions FILE --review-draft-sha256 HASH --review-draft-count N --cleanup-inputs --json` even for clean reports. Omit cleanup while consolidation or recovery needs these inputs. Supply the original draft separately from the final envelope. Include scope, `Language coverage`, `Review coverage` and the applicable skipped-item reasons.

For Chinese standards itemize every subcheck under `Language coverage` as `full`, `partial` or `skipped` with reasons for gaps. Claim `full` only if every applicable check covered the requested Chinese text itself. Keep `Review coverage` tied to actual manuscript units and syntheses.

Use `engine.name: "conversational"` and record the actual execution path, version or `unknown`, and degradation. Every report's `engine.notes` contains:

- `scope_id=<actual-scope-id>`;
- `review_mode=final|current-scope|request`;
- actual `operation_coverage=full|partial|skipped`;
- `subchecks=intent`, `subchecks=standards`, or `subchecks=fresh` for one perspective;
- `reviewer` and `context_source` per [Perspective isolation](references/chunked-review.md#perspective-isolation) for each chunk and synthesis. Exclude focused rereads from independent coverage.
- a language coverage summary with the actual status, for example `Language coverage: full (zh-CN)` or `coverage=full`.

For consolidation use `subchecks=intent,standards,fresh`, the same scope ID and references to each contributing job's reviewer and context evidence. `collect` validates the review job and coverage, reviewer context and fresh reader-state chain before consolidation.

## Separate-session handoffs

Create resumable handoffs from the [template](assets/review-handoff-template.md) beneath `<paths.handoffs>/<stage>/<review-id>/`. Include only the assigned perspective, with paths for the job and, for fresh only, reader-state.

Give launch instructions for the affected unit. Record a blocker when the host cannot dispatch it. On return, reconcile, publish and ingest each draft before advancing its job and handoff. Resume the caller loop through collection.

## Findings and completion

Use `author-review-intent`, `author-review-standards`, and `author-review-fresh-reader` as audit names. Report concrete observations at verified locations. Linked cross-file findings retain real locations; no broad issue receives an invented single-file location. Produce no manuscript replacements or automatic resolutions.

A perspective is complete only when every required unit and applicable synthesis validates and covers the agreed scope, with all gaps disclosed. `all` is complete only when all three perspectives meet that condition for the same current `scope_id` and review mode. Return report paths, actual coverage and finding counts to the caller. On reruns in every review mode, the caller summarizes new issues, repeats, decisions reused and material changes by ID in the report and names remaining blockers. Keep new findings `open` and prior decisions intact. Return directly to the caller for the next authorized step, including automatic planning with relevant current findings when in scope. Review alone ends with results: summarize the main effects on readers, relevant disagreements and gaps in plain language. Current-scope and milestone evidence cannot supply final review.
