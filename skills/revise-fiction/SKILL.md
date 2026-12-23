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
3. Run `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --require-sibling author-project --require-sibling revise-fiction` once. Its single JSON result supplies the bounded projection, project validation, ordinary status, and refreshed navigation cache, with installation and entry-file checks included; use this result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls for this startup. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. If another check fails, rerun it once with `--diagnose` instead of `--digest`, report the blocker and reconcile it before dependent work. Read `PROJECT_STATE.md` first, then read only the tracker sections, relevant session notes, current revision plan, current scope, pending action, base-scope coverage units and index, review jobs, and other evidence needed for the requested work. Do not read the full tracker or backup index for routine navigation. For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Report validation errors or missing required inputs before editing.
4. On a new full-book revision, inventory the complete manuscript and verify that the confirmed base scope is a full-manuscript scope that has reached [Current-draft revision convergence](references/state-and-findings.md#current-draft-revision-convergence). Run `author-project status` with the base scope ID and `--require-execution`; a recorded statement of that state does not replace this check. Open findings, missing or stale required coverage, unverified approvals, and scope or hash mismatches prevent entry. On strict failure, record `blocked` and follow execution recovery first. For other unmet conditions, stop at the entry gate. Show `revise-increment` when creation or import grew the scope; otherwise show `revise-draft`. Record the verified base scope ID in the session note.
5. On resume, locate the active full-book revision in the latest session and any current plan. Treat its verified base scope as historical evidence: the revision's own approved edits may stale that base scope without reopening the entry gate. Rederive current evidence and the target scope instead of requiring the edited manuscript to match the base scope. Reconcile external manuscript changes and any interrupted write or commit before dependent work. If no active full-book revision with a verified base scope can be established, apply the new-revision entry gate.
6. Recheck the request and evidence against the [Author decision loop](references/state-and-findings.md#author-decision-loop), including legacy finding queues and next-operation waits. Resume the first unfinished authorized step. Read the relevant [operation gate](references/stage-gates.md) before each operation; reuse reports only for matching operations, scope, input versions, requested coverage, subchecks and dependencies.
7. Follow [Pending actions and session writes](references/state-and-findings.md#pending-actions-and-session-writes). Record the next authorized operation `in_progress` via `author-project set-pending`, report progress briefly and proceed in the same turn, including after decisions. Honor explicit limits and pauses; return results at the end of authorized work.

The full-book sequence is `intake`, `story-bible`, `structure`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `final-review`.

## Author interaction

Carry current in-scope `open` findings into planning automatically. Ask only for required creative choices, candidate review, scope decisions or authorizations. For multi-item concrete edit proposals, review one active item at a time by default (queuing remaining items as context) with three-way choices—accept, revise/rewrite with feedback, or reject/defer—supporting partial acceptance and batch splitting unless the author explicitly requests batch handling.

## Operation routing

For each diagnostic callee, supply the operation identifier, destination report path, named input list and versions, `scope_id`, BCP 47 language, tracker path, and resolved `<setup-skill-root>`. Require the callee to use `<setup-skill-root>/assets/references/workflow-reporting.md` and finding v2 for this run, and supply `../revise-fiction/references/state-and-findings.md` resolved from the callee's installed skill directory as the shared state reference. The callee returns findings and proposed creative changes; the orchestrator retains approval, pending-action writes, and backup control.

| Operation | Delegation |
|---|---|
| `intake` | `author-project` with `intake-inventory`, current scope, and semantic intake fields |
| `story-bible` | `fiction-workshop`, Story Bible Building |
| `structure` | `story-structure`, Audit mode over the full selected scope |
| `characters` | `character-archetypes` plus `fiction-workshop` Character Consultant and Continuity Tracker |
| `revision-plan` | Draft proposed batches for current open findings and accepted work using the shared plan template |
| `chapter-revision` | `fiction-workshop`, scoped to the current revision plan |
| `prose` | `prose-mechanics`, audits 1-18 in their upstream order; AI-Isms stays in the next operation |
| `ai-cleanup` | Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` |
| `final-review` | `author-review` with `review_mode=final` |

Treat callee results as inputs to this sequence. Apply the callee's evidence and safety requirements; the active strategy owns transitions and author decisions.

## Approval and backup gate

For manuscript changes, first obtain a diagnosis without editing. Read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Separate per-item content selection from the final write gate: combine only the author-accepted edits into the exact file candidate, complete the combined context-fit replacement read, and then show the affected paths, exact accepted change batch, and checked local context to obtain explicit author `edit` approval. Record the approval in the shared tracker with its `approval_id`, operation, `scope_id`, paths, and reason. After approval and before the first write, run `author-project` with `record-backup` for every affected file and that `approval_id`. Recheck hashes and create-target absence; stop on mismatch. Run `complete-write` to publish exact content, preserve evidence and record its execution receipt. For text-only changes use `--verify --propose-scope`; otherwise propose updated scope via `record-scope`. Require explicit [post-edit scope confirmation](../author-project/references/operations.md#revision-scope-after-edits) before dependent work.

A restore requires separate explicit approval naming the backup ID and files. Run `author-project` with `record-restore`, which preserves the current text in a safety backup before restoring. Never treat an earlier edit approval as restore approval.

Story Bible changes require author confirmation and remain consistent with the current revision plan. Their writes use a separate `edit` approval with operation `story-bible`; plan or Story Bible decisions do not authorize the write. `author-project` handles state and backups only; it never supplies creative content.

## Reports and shared state

Follow [Task-based reading](references/state-and-findings.md#task-based-reading) before writing a report, changing finding or approval status, propagating stale evidence, or recording a stopping point. Every workflow report is Markdown with exactly one JSON envelope conforming to `<setup-skill-root>/assets/references/report-schema-v2.json` and the finding v2 schema it references. Record `scope_id`, `operation_coverage`, and applicable `subchecks` in `engine.notes`.

Block `prose` on structural or character-fact instability unless explicitly overridden. Record an approved `prose-override` in the tracker with reason, scope, versions and unresolved state. It cannot make evidence current; structural or input changes supersede it.

## Strategy switching and evidence reuse

`write-fiction`, `revise-draft`, `revise-increment`, and `revise-request` read and write this same project state. When the author requests a switch at a stable operation gate, show the exact command for the selected strategy; only the author may start it. Switching never resets scope, reports, findings, approvals, staged drafts, or backups. Display any pending approval, interrupted write, or commit before starting new work; never resume it merely because another entry was invoked.

Reuse full local coverage units only when source-report identity, operation, paths and hashes, subchecks, and dependencies still match. Keep the unit's original scope for provenance and use the target scope for the composed index and synthesis. Reevaluate every applicable whole-book synthesis after membership, reading-order, text, or dependency changes; unchanged local units do not keep that synthesis current. A current-scope diagnostic does not satisfy the full-book structure gate merely because it exists, and a current-scope review does not satisfy final review. Creation evidence does not satisfy `chapter-revision`. When the author wants current-draft revision convergence after incremental creation, show the `revise-increment` command. When the current scope is a full-manuscript scope that has reached current-draft revision convergence and the author wants a new revision of existing content, show the `revise-request` command.

Standalone calls to the underlying skills leave shared state untouched. If the author explicitly asks to incorporate standalone work, register the source artifact, convert its findings to v2 with stable IDs, and record the author's decision in the shared project.

When the author requests a session transfer, or a long task must stop because context is exhausted, run `author-handoff` with `create` after the manifest, tracker, and session note are current. The handoff contains pointers and unresolved decisions, not manuscript or baseline content.

Summarize operation, base and target scope IDs, coverage and gaps, stale evidence, artifacts, approvals and backups, and any decision, blocker or end reason.
