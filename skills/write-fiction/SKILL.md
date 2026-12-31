---
name: write-fiction
description: Coordinate incremental fiction creation from a full-manuscript base scope that reached current-draft revision convergence.
disable-model-invocation: true
version: 3.2.0
---

# Write Fiction

Coordinate one reviewable creation batch from shared project evidence and a full-manuscript base scope that has reached current-draft revision convergence. This skill owns sequence, staging, approvals, and recovery; `fiction-workshop` supplies the creative process. One manifest continues to represent one book. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values.

## Start or resume

1. Locate `.author-toolkit/project.json`. If it is absent, display the host command for user-invoked `setup-author-toolkit` and stop. If the manifest has any schema version other than `3.1.0`, report that it is unsupported and stop without changing it.
2. Read each needed callee's installed `SKILL.md` and applicable references. Execute its procedure directly. Include the resolved `<setup-skill-root>` in shared workflow context supplied to a callee. A user-invoked entry starts only through its author-facing command, never as an internal callee.
3. Run `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --summary --require-sibling author-project --require-sibling revise-fiction` once. Its single JSON result supplies the bounded projection, project validation, ordinary status, and refreshed navigation cache, with installation and entry-file checks included; use this result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls for this startup. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. On other failures, rerun once with `--diagnose` instead of `--digest`; report and block dependent work until reconciliation and a passing check. Read `PROJECT_STATE.md` first after a passing check, then only the tracker sections, sessions, current scope, Story Bible or draft baseline, story state, active batch, coverage, review jobs and evidence needed for the requested work. Do not read the full tracker or backup index for routine navigation. For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Preserve manuscripts, reports, findings, approvals, scopes, and backups.
4. On a new creation batch, inventory the complete manuscript and verify that the confirmed base scope is a full-manuscript scope that has reached [Current-draft revision convergence](../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence). Run `author-project status` with the base scope ID and `--require-execution`; a recorded statement of that state does not replace this check. Open findings, missing or stale required coverage, unverified approvals, and scope or hash mismatches prevent entry. When strict execution status fails, record the affected operation as `blocked`. Show `revise-increment` when creation or import grew the scope; otherwise show `revise-draft`. Stop rather than using creation to bypass unfinished work for the base scope. Record the verified base scope ID in the session note.
5. On resume, locate the active creation batch in the latest session and its current plan. Treat its verified base scope as historical evidence: the batch's own approved changes and publication may stale that base scope without reopening the entry gate. Reconcile external manuscript changes and any interrupted write or commit before dependent work. If no active creation batch with a verified base scope can be established, apply the new-batch entry gate.
6. Follow [creation recovery](references/creation-state.md) for damaged state or interrupted commits. A pending action is not permission to publish. Recheck authorization, inputs, fingerprints, staging, decisions and receipts. Replace legacy analysis queues or next-operation waits with the first unfinished authorized work; honor explicit pauses and limits.
7. Keep one active creation batch per book. Select `creation-import` for external manuscript changes, `creation-baseline` for a missing foundation or creation state, or `milestone-review` at an author-selected boundary. For a requested batch follow `writing-plan` → `chapter-creation` → `chapter-review` → `creation-commit`. Read the relevant section in [operation gates](references/stage-gates.md) at each step.

## Author interaction

Follow the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) and its reply rules throughout, including on resume. Automatically perform in-scope analysis, verification, derived state updates and plan drafting. After each operation or real decision, validate results, save progress and advance in the same turn. Before a decision, identify the exact text or plan, affected files and actions, limits and risks in plain language. Distinguish permission to stage from permission to publish. Resolve any ambiguity or changed scope first. Obtain explicit plan and file authorization before staging; then review staged content automatically. After exact creation acceptance and separate manuscript and scope approvals, execute `creation-commit` without another approval gate.

Use [Pending actions and session writes](../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes) at transitions and stops. Update the batch and tracker, then use `author-project set-pending --session-note-stdin --digest` with reason and artifacts. Match `Operation` to `--operation`, put completed work in `Work performed` and reuse an existing note via `--artifact` on recovery. Record the next authorized operation `in_progress`, a concrete blocker `blocked`, or an author decision `awaiting_author`. At an explicit pause or end of authorized work keep the current operation `awaiting_author` with the pause or completion reason and no question.

## Operation routing

| Operation | Work |
|---|---|
| `creation-baseline` | Establish the minimum Story Bible foundation and creation state; future plot and ending may remain unknown |
| `writing-plan` | Plan one chapter by default and construct the recorded context package |
| `chapter-creation` | Run `fiction-workshop` to draft into staging, or stage author-supplied text |
| `chapter-review` | Check plan execution, transitions, and continuity; obtain batch acceptance |
| `creation-commit` | Verify versions, back up old text, publish, update state and scope, and preserve recovery records |
| `creation-import` | Reconcile author-added, modified, deleted, or reordered manuscript files |
| `milestone-review` | Summarize the selected volume or story phase and run requested local checks |

AI, author-written, and mixed batches use the same acceptance and state-synchronization rules. New chapters and necessary small continuity patches may share one approved batch. Send structural rewrites and requested full prose or AI cleanup to the appropriate revision entry. After `creation-commit`, explain the practical limit: creation acceptance and publication do not establish current-draft revision convergence for the publication scope. Offer `revise-increment` only when the author seeks the next revision step for added or affected paths; it reuses eligible evidence for unchanged chapters and requires a new full-target current-scope review. Another new creation batch must verify a full-manuscript base scope at current-draft revision convergence again; the committed batch does not supply continued eligibility.

## Strategy switching

`write-fiction`, `revise-draft`, `revise-fiction`, `revise-increment`, and `revise-request` share the same manifest and artifacts. At any stable operation gate, show the exact command for the author's selected next strategy. Do not switch automatically or require the other strategy's full sequence to finish.

A staged draft may remain while the author uses a revision entry. On return, compare its dependency fingerprint with current inputs. Re-review or replan affected drafts; unrelated scope growth alone does not invalidate the staged text. Never publish after an interrupted write or restore until reconciliation is complete.

## Reports and artifacts

Use the artifact contracts and living state rules in [`references/creation-state.md`](references/creation-state.md). Creation batches, commit journals, coverage units, coverage indexes, review jobs, and reader state are distinct artifacts. Story state is human-readable Markdown with one validated JSON envelope. Accepted batch records and review reports are immutable; current story state and the coverage index are living artifacts.

Shared diagnostic and review reports retain report v2 and finding v2. Follow [Task-based reading](../revise-fiction/references/state-and-findings.md#task-based-reading) before writing a report, changing finding or approval status, propagating stale evidence, or recording a stopping point. Do not add creation operations to the closed report v2 stage enum.

Validate newly written artifacts with the installed setup skill's `scripts/validate.mjs` options. Record actual coverage and validation results in the session note.

## Finish

Keep exact operation, batch and scope IDs, versions, paths, approvals, backups, evidence changes and current-draft revision convergence status in project records. Deliver the requested work. Say what was staged or published and where, and identify material gaps or interruptions. Give technical detail only on request or to resolve a problem. End with the result or the current decision. Use `author-handoff` for a requested transfer after shared state is current.
