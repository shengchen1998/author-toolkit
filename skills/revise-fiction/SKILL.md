---
name: revise-fiction
description: Coordinate full-book fiction revision from a full-manuscript base scope that reached current-draft revision convergence.
disable-model-invocation: true
version: 3.2.0
---

# Revise Fiction

Coordinate full-book revision from shared project evidence and a full-manuscript base scope that has reached current-draft revision convergence. This skill supplies sequence, gates, approvals, and persistence; the writing skills supply their craft rules. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values.

## Start or resume

1. Locate `.author-toolkit/project.json` at the selected project root. If it is absent, display the host command for user-invoked `setup-author-toolkit` and stop. If the manifest has any schema version other than `3.1.0`, report that it is unsupported and stop without changing it.
2. Read each needed callee's installed `SKILL.md` and applicable references. Execute its procedure directly. A user-invoked entry starts only through its author-facing command, never as an internal callee.
3. Run `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --require-sibling author-project --require-sibling revise-fiction` once. Its single JSON result supplies the bounded projection, project validation, ordinary status, and refreshed navigation cache, with installation and entry-file checks included; use this result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls for this startup. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. If another check fails, rerun it once with `--diagnose` instead of `--digest`, report the failure, and stop at the applicable author gate. Read `PROJECT_STATE.md` first, then read only the tracker sections, relevant session notes, current revision plan, current scope, pending action, base-scope coverage units and index, review jobs, and other evidence needed for the requested work. Do not read the full tracker or backup index for routine navigation. For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Report validation errors or missing required inputs before editing.
4. On a new full-book revision, inventory the complete manuscript and verify that the confirmed base scope is a full-manuscript scope that has reached [Current-draft revision convergence](references/state-and-findings.md#current-draft-revision-convergence). Run `author-project status` with the base scope ID and `--require-execution`; a recorded statement of that state does not replace this check. Open findings, missing or stale required coverage, unverified approvals, and scope or hash mismatches prevent entry. When strict execution status fails, record the affected operation as `blocked`. Show `revise-increment` when creation or import grew the scope; otherwise show `revise-draft`. Stop rather than using full-book revision to bypass unfinished work for the base scope. Record the verified base scope ID in the session note.
5. On resume, locate the active full-book revision in the latest session and any current plan. Treat its verified base scope as historical evidence: the revision's own approved edits may stale that base scope without reopening the entry gate. Rederive current evidence and the target scope instead of requiring the edited manuscript to match the base scope. Reconcile external manuscript changes and any interrupted write or commit before dependent work. If no active full-book revision with a verified base scope can be established, apply the new-revision entry gate.
6. Select the author-requested operation or the earliest operation whose required evidence is missing, incomplete, or stale in the sequence below. Read only the relevant section in [`references/stage-gates.md`](references/stage-gates.md). A report from another orchestration skill is evidence when its operation, scope, input versions, subchecks, and dependencies satisfy the same gate; no report v2 `stage` value alone establishes completion.
7. Run `author-project` with `set-pending` to record the operation as `in_progress`. Run the operation and stop at its gate. Record it as `awaiting_author` or `blocked`, update the tracker and session note, and wait for the author. Do not chain operations automatically.

The full-book sequence is `intake`, `story-bible`, `structure`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `final-review`.

## Author interaction

At every author gate, follow the [Author decision loop](references/state-and-findings.md#author-decision-loop) before presenting questions or approval requests. This applies within an operation as well as at its final gate. For multi-item concrete edit proposals, review one active item at a time by default (queuing remaining items as context) with three-way choices—accept, revise/rewrite with feedback, or reject/defer—supporting partial acceptance and batch splitting unless the author explicitly requests batch handling.

## Operation routing

For each diagnostic callee, supply the operation identifier, destination report path, named input list and versions, `scope_id`, BCP 47 language, tracker path, and resolved `<setup-skill-root>`. Require the callee to use `<setup-skill-root>/assets/references/workflow-reporting.md` and finding v2 for this run, and supply `../revise-fiction/references/state-and-findings.md` resolved from the callee's installed skill directory as the shared state reference. The callee returns findings and proposed creative changes; the orchestrator retains approval, pending-action writes, and backup control.

| Operation | Delegation |
|---|---|
| `intake` | `author-project` with `intake-inventory`, current scope, and semantic intake fields |
| `story-bible` | `fiction-workshop`, Story Bible Building |
| `structure` | `story-structure`, Audit mode over the full selected scope |
| `characters` | `character-archetypes` plus `fiction-workshop` Character Consultant and Continuity Tracker |
| `revision-plan` | Consolidate accepted findings using the shared plan template |
| `chapter-revision` | `fiction-workshop`, scoped to the approved plan |
| `prose` | `prose-mechanics`, audits 1-18 in their upstream order; AI-Isms stays in the next operation |
| `ai-cleanup` | Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` |
| `final-review` | `author-review` with `review_mode=final` |

Honor each callee's stopping point. A pause for an author decision within an operation ends with the same operation `awaiting_author`; the author can then continue it. Sequential clean-audit continuation inside `prose` remains part of that operation, not an automatic transition to another operation.

## Approval and backup gate

For manuscript changes, first obtain a diagnosis without editing. Read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Separate per-item content selection from the final write gate: combine only the author-accepted edits into the exact file candidate, complete the combined context-fit replacement read, and then show the affected paths, exact accepted change batch, and checked local context to obtain explicit author `edit` approval. Record the approval in the shared tracker with its `approval_id`, operation, `scope_id`, paths, and reason. After approval and before the first write, run `author-project` with `record-backup` for every affected file and that `approval_id`. Then run `complete-write` with the exact approved content to publish it, preserve evidence, and record the execution receipt in one invocation; an interrupted batch has no execution receipt until reconciliation and remains unverified.

A restore requires separate explicit approval naming the backup ID and files. Run `author-project` with `record-restore`, which preserves the current text in a safety backup before restoring. Never treat an earlier edit approval as restore approval.

Story Bible changes require author confirmation and remain consistent with the approved plan. Their writes use a separate `edit` approval with operation `story-bible`; plan or Story Bible decisions do not authorize the write. `author-project` handles state and backups only; it never supplies creative content.

## Reports and shared state

Follow [Task-based reading](references/state-and-findings.md#task-based-reading) before writing a report, changing finding or approval status, propagating stale evidence, or recording a stopping point. Every workflow report is Markdown with exactly one JSON envelope conforming to `<setup-skill-root>/assets/references/report-schema-v2.json` and the finding v2 schema it references. Record `scope_id`, `operation_coverage`, and applicable `subchecks` in `engine.notes`.

Prose is blocked while structure is unstable. The author may explicitly override that block for a named scope; record an approved `prose-override` in the shared tracker with the reason, scope, input versions, and unresolved structural state. The override does not make the structure evidence current. A later structural change exhausts it.

## Strategy switching and evidence reuse

`write-fiction`, `revise-draft`, `revise-increment`, and `revise-request` read and write this same project state. At any stable operation gate, show the exact command for the author's selected strategy; do not switch automatically or require the current strategy's full sequence to finish. Switching never resets scope, reports, findings, approvals, staged drafts, or backups. Display any pending approval, interrupted write, or commit before starting new work; never resume it merely because another entry was invoked.

Reuse full local coverage units only when source-report identity, operation, paths and hashes, subchecks, and dependencies still match. Keep the unit's original scope for provenance and use the target scope for the composed index and synthesis. Reevaluate every applicable whole-book synthesis after membership, reading-order, text, or dependency changes; unchanged local units do not keep that synthesis current. A current-scope diagnostic does not satisfy the full-book structure gate merely because it exists, and a current-scope review does not satisfy final review. Creation evidence does not satisfy `chapter-revision`. When the author wants current-draft revision convergence after incremental creation, show the `revise-increment` command. When the current scope is a full-manuscript scope that has reached current-draft revision convergence and the author wants a new revision of existing content, show the `revise-request` command.

Standalone calls to the underlying skills leave shared state untouched. If the author explicitly asks to incorporate standalone work, register the source artifact, convert its findings to v2 with stable IDs, and record the author's decision in the shared project.

When the author requests a session transfer, or a long task must stop because context is exhausted, run `author-handoff` with `create` after the manifest, tracker, and session note are current. The handoff contains pointers and unresolved decisions, not manuscript or baseline content.

Finish each invocation with the current operation, base-scope and target-scope IDs, stale evidence, report or artifact paths, approvals or backups used, unresolved questions, and the exact next action.
