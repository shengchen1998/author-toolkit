---
name: revise-draft
description: Coordinate an existing manuscript through nine evidence-gated revision operations without requiring a full-book outline, structure, or ending.
disable-model-invocation: true
version: 3.1.0
---

# Revise Draft

Coordinate revision of existing manuscript from the same shared project evidence as `revise-fiction`. This skill mirrors its guided sequence while allowing an unfinished manuscript and undecided future plot. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values.

## Start or resume

1. Locate `.author-toolkit/project.json`. If it is absent, display the host command for user-invoked `setup-author-toolkit` and stop. Use the same setup command forms as `revise-fiction`. Setup is identical for all five workflow entries. If the manifest has any schema version other than `3.1.0`, report that it is unsupported and stop without changing it.
2. Defer callee loading until the startup check and branch selection below identify the applicable procedure. Then read each needed callee's installed `SKILL.md` and applicable references unless the selected procedure explicitly excludes an entry file. Each first-scope route is the complete callee contract for its branch and excludes callee entry `SKILL.md` files; use only its bounded reference selections. Execute its procedure directly. A user-invoked entry starts only through its author-facing command, never as an internal callee.
3. Run `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --require-sibling author-project --require-sibling revise-fiction` once. Its single JSON result supplies the bounded projection, project validation, ordinary status, and refreshed navigation cache, with installation and entry-file checks included; use this result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls for this startup. On success, use `projection.schema_version`, `projection.language`, `projection.current_scope`, and `projection.pending_action` for schema, language, scope, and pending-action navigation; this also satisfies step 1's schema-version check without rereading the manifest. Use the author's stated language for subsequent author-visible progress and summaries, defaulting to `projection.language` when no preference is stated; preserve machine identifiers, enum values, and verbatim CLI output. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. If another check fails, rerun it once with `--diagnose` instead of `--digest`, report the failure, and stop at the applicable author gate. For a first new scope before confirmation, including an unchanged recorded confirmation gate, use this projection directly and skip `PROJECT_STATE.md`. Read `PROJECT_STATE.md` first for every other branch, then read only the tracker sections, sessions, current plan, current scope, pending action, and relevant evidence needed for the requested work. Do not read the full tracker or backup index for routine navigation. For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Switching from `revise-fiction` preserves the shared project state and changes no scope or status.
4. On the first run for a new scope, follow this first-scope gate:
   - Resume an existing gate when `projection.current_scope.status` is `proposed` and `projection.pending_action` has operation `intake`, status `awaiting_author`, and the same `scope_id`. With no new author decision and no known missing session note, present the exact recorded scope for confirmation and stop after the successful startup check; do not rerun `intake-inventory`, `record-scope`, `set-pending`, the session-note write, or another navigation-cache refresh. When the author has just confirmed that exact record in this new invocation, including after restarting `/revise-draft` or resuming in a new session, continue at [New invocation](references/stage-gates.md#new-invocation); when the author requests scope changes, apply the `record-scope` proposal rules instead of confirming it.
   - Recover an interrupted proposal from its recorded state. With a `proposed` current scope, retain that exact record unless the author requests scope changes; complete only the missing `set-pending`, session-note, and final cache-refresh writes instead of repeating `intake-inventory` or `record-scope`. Use the prior stopping evidence to identify a missing session note. If the complete gate above is present and no missing note is identified, use its no-repeat rule. Without a proposed scope, continue with the normal procedure below.
   - Before scope confirmation, read only [First scope before confirmation](references/stage-gates.md#first-scope-before-confirmation) from `stage-gates.md`; follow its bounded reading route instead of the general whole-reference rule for noncontiguous ranges.
   - Before asking for scope confirmation, complete the read-only `intake` inventory. Use only the inventory results, `projection.language`, and author-supplied choices to propose scope membership, reading order, and exclusions; defer manuscript-content reads and semantic intake fields until after explicit scope confirmation.
   - End the read-only phase with an author-visible progress message that reports the actual inventory coverage, the proposed scope ID and its membership, reading order, and exclusions, and the pending `intake` operation with `awaiting_author` status. List every upcoming write in that message: `record-scope`, `set-pending`, the session note, and one navigation-cache refresh. Include it immediately before those write calls in the same response when the host preserves that ordering; otherwise send it separately first. It requires no author confirmation. Sending this message is the completion condition for the read-only phase.
   - After that report, record the proposed scope through `author-project` with `record-scope`. Record the gate as `awaiting_author` through `set-pending` with `--operation intake` and the active scope decision in `pending_action.reason`; write the session note with `Operation: intake` and refresh the navigation cache once. Then stop for confirmation of the proposed scope. Defer the intake-report template and all intake-report preparation, including the Report envelope, until after explicit scope confirmation.
   - After explicit scope confirmation, when the same `/revise-draft` activation completed the before-confirmation route, follow [Same-invocation continuation](references/stage-gates.md#same-invocation-continuation). The first routing tool call that reads this section is this step's completion condition; send any confirmation receipt in the same turn as that call.

   On later runs, select the author-requested operation or the earliest missing, partial, or stale evidence in the sequence below and read only the relevant section in the same gates.
5. Record the operation through `author-project` with `set-pending`. Run one operation and stop at its gate with `awaiting_author` or `blocked`. When the author says to continue, advance to the next applicable operation whose evidence is not current. Do not require an outline, total chapter count, planned ending, or full-book structure audit at any gate. When execution evidence is unverified, run preflight once with `--diagnose` and use its execution-recovery audit before choosing a recovery route.

The current-draft sequence is `intake`, `draft-baseline`, `diagnostics`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `current-scope-review`. Clean-audit continuation within `prose` follows `prose-mechanics` and does not advance to another operation.

## Author interaction

At every author gate, follow the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) before presenting questions or approval requests. This applies within an operation as well as at its final gate.

## Operation routing

When selecting or delegating any operation beyond the pre-confirmation `intake` steps, read [Operation routing](references/stage-gates.md#operation-routing).

## Branch-specific rules

Read only the rule applicable to the selected branch:
- [Direct entry and skips](references/stage-gates.md#direct-entry-and-skips) for diagnosis-only work, direct `prose` or `ai-cleanup`, limited review, or skipped operations.
- [Strategy switching and evidence reuse](references/stage-gates.md#strategy-switching-and-evidence-reuse) when switching at a stable operation gate to `write-fiction`, `revise-fiction`, `revise-increment`, or `revise-request`, or when reusing local coverage.
- [Unrecoverable execution evidence](references/stage-gates.md#unrecoverable-execution-evidence) when the strict execution gate fails and the recovery audit cannot reconcile every unverified approval.
- [Current-draft revision convergence and reports](references/stage-gates.md#current-draft-revision-convergence-and-reports) before claiming that state or finalizing operation reports.

## Approval and backup gate

For manuscript changes, first diagnose without editing. Read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Then show affected paths, exact intended changes, and checked local context. Record explicit author approval in the shared tracker, then run `author-project` with `record-backup` for every affected file and the approval ID. Run `complete-write` with the exact approved content to publish it, preserve evidence, and record the execution receipt in one invocation; an interrupted batch has no execution receipt until reconciliation and remains unverified. Restore requires separate explicit approval and a safety backup.

Baseline writes distinguish text-established facts, interpretations, and unknowns. Interpretations remain labeled until the author turns them into creative decisions. Only affected baseline differences are presented after an edit; unknowns never become automatic blockers.

Publishing or changing `draft-baseline.md` or another registered baseline path uses its own `edit` approval with operation `draft-baseline`; a Story Bible write uses operation `story-bible`. A plan or baseline decision does not authorize that write. Split batches when their operations differ, and give each its own backup and execution receipt.

## Reports and invocation summary

Follow [Task-based reading](../revise-fiction/references/state-and-findings.md#task-based-reading) before writing a report, changing finding or approval status, propagating stale evidence, or recording a stopping point. Reports use the shared `reports/` directories and report v2; there is no separate `revise-draft` state tree. Record `scope_id`, `operation_coverage`, and applicable `subchecks` in `engine.notes`.

Finish each invocation with the current operation and scope, actual coverage, stale evidence, artifact paths, approvals or backups, unknowns, current-draft revision convergence status and blockers, and the exact next action. Describe actual coverage by operation, distinguishing metadata inventory, language-only sampling, and semantic manuscript reading. Use `author-handoff` for session transfer after shared state is current.
