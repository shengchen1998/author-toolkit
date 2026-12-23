---
name: revise-increment
description: Bring added or affected paths to current-draft revision convergence for the target scope while reusing full local coverage units from unchanged paths.
disable-model-invocation: true
version: 3.2.0
---

# Revise Increment

Coordinate revision after incremental manuscript growth. Use the current-draft operations and shared evidence to revise added or affected paths without treating creation acceptance as current-draft revision convergence. One manifest continues to represent one book. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values.

## Start or resume

1. Locate `.author-toolkit/project.json`. If it is absent, display the host command for `setup-author-toolkit` and stop. Use the same setup command forms as `revise-fiction`. If the manifest has any schema version other than `3.1.0`, report that it is unsupported and stop without changing it.
2. Read each needed callee's installed `SKILL.md` and applicable references. Execute its procedure directly. A user-invoked entry starts only through its author-facing command, never as an internal callee.
3. Run `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --require-sibling author-project --require-sibling revise-fiction --require-sibling revise-draft` once. Its single JSON result supplies the bounded projection, project validation, ordinary status, and refreshed navigation cache, with installation and entry-file checks included; use this result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls for this startup. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. On other failures rerun once with `--diagnose` instead of `--digest`; report the blocker and stop dependent work. Read `PROJECT_STATE.md` first, then read only the tracker sections, sessions, current plan and scope, pending action, applicable creation batches and commit journals, coverage units and index, review jobs, and prior revision evidence needed for the requested work. Do not read the full tracker or backup index for routine navigation. For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Reconcile an interrupted write or commit before dependent work.
4. On a new increment, establish the previous scope, the requested target scope, and the change set. Verify that the previous scope has reached current-draft revision convergence, including `author-project status` with the previous scope ID and `--require-execution`; a recorded statement of that state does not replace this check. If it has open findings, unresolved required coverage, or unverified approvals, show the `revise-draft` command and stop rather than skipping unfinished work for the previous scope. Record the affected operation as `blocked` when strict execution status fails. The target scope normally contains every retained chapter from the previous scope plus the selected new chapters. The change set includes every created, modified, deleted, or reordered path and every path whose evidence or dependencies changed. Creation batches can locate changes; their `create` action alone cannot prove that other chapters are unaffected.
5. On resume, locate the active increment in the latest session and any current plan. Treat its verified previous scope as historical evidence: the increment's own approved edits may stale that previous scope without reopening the entry gate. Rederive the current change set, work set, and current-draft revision convergence for the target scope from current evidence instead of requiring the edited manuscript to match the previous scope. Reconcile external manuscript changes and any interrupted write or commit before dependent work. If no active increment with a verified previous scope can be established, apply the new-increment entry gate.
6. Derive the work set from target-scope paths that need new local evidence or edits. Include changed paths, paths with stale dependencies, and paths without a reusable full local coverage unit for a required operation. Unchanged paths remain reusable only when operation, source-report identity, paths and hashes, requested subchecks, and dependencies match. Whole-report evidence for the previous scope does not establish coverage for the expanded target scope.
7. For `intake`, inventory the manuscript and report the previous and target scopes, change set, work set, reusable evidence and gaps. Reuse an exact confirmed target scope. Otherwise propose it through `record-scope`, present it and confirm the unchanged record only after explicit author confirmation. Derive the work set automatically within authorized bounds; obtain confirmation for new or expanded work. Scope confirmation never approves edits. After target confirmation and each confirmed post-edit scope, auto-refresh via `revise-draft:baseline-pub-new` when in scope and resume the authorized work set.
8. Recheck inputs, dependencies and author decisions before resuming. Replace legacy finding queues and next-operation waits with the first unfinished authorized step. Preserve genuine decisions, explicit pauses and narrower limits. After each verified operation or decision, report progress briefly, record the next authorized operation `in_progress` with `author-project set-pending --session-note-stdin --digest`, reason and persistent artifacts, and execute it in the same turn.

The operation sequence is `intake`, `draft-baseline`, `diagnostics`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `current-scope-review`. Follow the [current-draft gates](../revise-draft/references/stage-gates.md) within the requested pass, including `prose-mechanics` audit continuation, with the incremental rules below.

## Incremental operation routing

For each diagnostic callee, supply the operation identifier, destination report path, named inputs and versions, target `scope_id`, BCP 47 language, tracker path, and resolved `<setup-skill-root>`. Require `<setup-skill-root>/assets/references/workflow-reporting.md` and finding v2, and supply `../revise-fiction/references/state-and-findings.md` resolved from the callee's installed skill directory as the shared state reference. Identify the work-set paths in the report notes and record actual operation coverage and subchecks.

| Operation | Incremental work |
|---|---|
| `intake` | Inventory the complete manuscript; establish the previous scope, target scope, change set, work set, and reusable evidence |
| `draft-baseline` | Derive the baseline for the full target scope from current text; recheck affected observations and dependencies before reuse |
| `diagnostics` | Diagnose every work-set chapter and its transitions and dependencies; compose current local coverage for the full target scope |
| `characters` | Recheck affected current arcs, continuity, knowledge states, timeline, and world facts on work-set paths; compose character coverage for the full target scope |
| `revision-plan` | Automatically draft work-set batches from accepted findings and all relevant current in-scope `open` findings, including `diagnostics`, `characters` and applicable `structure`. Preserve IDs and decisions. Inclusion never implies acceptance or triggers `decide` |
| `chapter-revision` | Automatically adopt the verified plan within the authorized work set and proceed directly to candidate review per [Findings and planning](../revise-fiction/references/state-and-findings.md#findings-and-planning); apply only approved work-set edits with current hashes and backups |
| `prose` | Run requested audits on work-set text; compose matching full local coverage units and a new full-target synthesis |
| `ai-cleanup` | Run requested detection or approved rewrites on work-set text; compose language coverage and operation coverage for the full target scope |
| `current-scope-review` | Run `author-review` with `review_mode=current-scope` over the full confirmed target scope and all three perspectives |

The table describes the full route. Respect narrower requests and record gaps. For diagnostics, characters, prose, and AI cleanup, persist full local coverage units for independently covered paths and compose the living coverage index for the target scope. During sequential prose audits, retain every accumulated matching unit when replacing the `prose` entry; keep synthesis partial or unrecorded until the selected queue finishes. Write a new full-target synthesis whenever membership, order, text, dependencies, or child coverage changes. Missing reusable units add the affected old paths to the work set; never relabel old whole-report evidence as target-scope evidence.

The full-target current-scope review has the same scope and actual-reading requirements as `revise-draft`. In particular, the fresh reader must read the full target scope sequentially through one continuous reviewer state. Prior reports from the previous scope do not replace review units or syntheses for the target scope. Limiting edits to the work set does not limit the review's reading scope.

## Current-draft revision convergence loop

Use the shared [Current-draft revision convergence](../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence) definition at every completion check.

Reconcile review findings automatically against the tracker and review brief. Carry current `open` findings into authorized planning without per-finding decisions. An accepted edit returns to `revision-plan` and `chapter-revision`, stales affected evidence, and requires new coverage and another full-target current-scope review. Keep prior decisions visible.

Use the [no-edit skip](../revise-draft/references/stage-gates.md#5-revision-plan) only with current evidence, no relevant current `open` findings and no required edits. Open findings, unexecuted batches and gaps in required evidence prevent current-draft revision convergence. Name explicit limits and actual coverage for a narrowed requested pass.

## Author interaction and manuscript safety

Apply the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) throughout. Match session-note `Operation` to `--operation`; reuse a matching note on recovery. Use `blocked` for concrete blockers. Use `awaiting_author` only for required creative choices, candidates or authorization, or at an end or pause on the current operation with the reason and no question. End analysis-only work with results.

After edits, follow [Revision scope after edits](../author-project/references/operations.md#revision-scope-after-edits). Story Bible writes require separate `story-bible` edit approval, backup and receipt.

Before manuscript changes, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. For multi-item concrete edit proposals, review one active item at a time by default (queuing remaining items as context) with three-way choices—accept, revise/rewrite with feedback, or reject/defer—supporting partial acceptance and batch splitting unless the author explicitly requests batch handling. Separate per-item content selection from the final write gate: combine only the author-accepted edits, complete the combined context-fit replacement read, and then show the exact operation, target scope, work-set paths, actions, input versions, exact accepted candidates, and checked local context to obtain explicit `edit` approval. Record explicit approval in the shared tracker, then run `author-project` with `record-backup` for every affected file and approval ID. Run `complete-write` with the exact approved content to publish it, preserve evidence, and record the execution receipt in one invocation; an interrupted batch has no execution receipt until reconciliation and remains unverified. Restore requires separate explicit approval and a safety backup.

## Strategy switching and shared state

When the author requests a switch at a stable operation gate, display the exact command for the selected strategy (`write-fiction`, `revise-draft`, `revise-fiction` or `revise-request`) and wait for invocation. Switching preserves evidence and never resumes writes. This entry adds no report v2 `stage` value, pending-action operation name, manifest field, or separate state tree.

Follow [Task-based reading](../revise-fiction/references/state-and-findings.md#task-based-reading) before writing a report, changing finding or approval status, propagating stale evidence, or recording a stopping point. Validate newly written reports and artifacts with the installed validator; preserve historical evidence by default or retire only unreferenced audit artifacts under the explicitly enabled bounded policy.

## Finish

Finish each invocation with the previous-scope and target-scope IDs, change-set and work-set paths, reused full local coverage units, new reports and syntheses, actual coverage, approvals and backups, unresolved findings, and the next action or outcome. State whether the target scope has reached current-draft revision convergence and list any blockers. Show a strategy command only for an author-selected next goal. Use `author-handoff` for requested transfer after updating shared state.
