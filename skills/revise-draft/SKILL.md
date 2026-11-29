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
2. Read each needed callee's installed `SKILL.md` and applicable references unless the selected procedure below explicitly excludes an entry file. Execute its procedure directly. A user-invoked entry starts only through its author-facing command, never as an internal callee.
3. Run `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --require-sibling author-project --require-sibling revise-fiction` once. Its single JSON result supplies the bounded projection, project validation, ordinary status, and refreshed navigation cache, with installation and entry-file checks included; use this result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls for this startup. On success, use `projection.schema_version`, `projection.language`, `projection.current_scope`, and `projection.pending_action` for schema, language, scope, and pending-action navigation; this also satisfies step 1's schema-version check without rereading the manifest. If it reports an incomplete toolkit installation, stop and report the missing installed files; do not deploy contracts into the project. If another check fails, rerun it once with `--diagnose` instead of `--digest`, report the failure, and stop at the applicable author gate. For a first new scope before confirmation, including an unchanged recorded confirmation gate, use this projection directly and skip `PROJECT_STATE.md`. Read `PROJECT_STATE.md` first for every other branch, then read only the tracker sections, sessions, current plan, current scope, pending action, and relevant evidence needed for the requested work. Do not read the full tracker or backup index for routine navigation. For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Switching from `revise-fiction` preserves the shared project state and changes no scope or status.
4. On the first run for a new scope, follow this first-scope gate:
   - Resume an existing gate when `projection.current_scope.status` is `proposed` and `projection.pending_action` has operation `intake`, status `awaiting_author`, and the same `scope_id`. With no new author decision, present the exact recorded scope for confirmation and stop after the successful startup check; do not rerun `intake-inventory`, `record-scope`, `set-pending`, the session-note write, or another navigation-cache refresh. When the author has just confirmed that exact record, continue at `After explicit scope confirmation` below; when the author requests scope changes, apply the `record-scope` proposal rules instead of confirming it.
   - Before scope confirmation, use this bounded first-scope reading route instead of the general whole-reference rule for noncontiguous ranges. Resolve every relative reference and template path below from the installed directory containing this `revise-draft/SKILL.md`. Run `node <setup-skill-root>/scripts/markdown-sections.mjs --file <resolved-path> [--preamble] [--section <exact-heading>]...` once per reference below instead of heading searches and line-range calculations. Pass each named section's exact target heading text as a `--section` value; the CLI returns selected sections in document order through the next heading of the same or a higher level. Include `--preamble` for `stage-gates.md`, `operations.md`, and `state-and-findings.md` to read from the first line through the content before the first level-two heading; omit it for `read-operations.md`. The opening project-operation rules link identifies the `operations.md` preamble rather than another section argument. Read exactly these selections, using parallel calls for the four files:
     - `references/stage-gates.md`: [1. Intake](references/stage-gates.md#1-intake).
     - `../author-project/references/operations.md` for `intake-inventory`, `record-scope`, and `set-pending`: [opening project-operation rules](../author-project/references/operations.md#project-operations), [Paths and manifest identity](../author-project/references/operations.md#paths-and-manifest-identity), [Shared scope and evidence](../author-project/references/operations.md#shared-scope-and-evidence), [Intake inventory](../author-project/references/operations.md#intake-inventory), [Record scope](../author-project/references/operations.md#record-scope), and [Set pending](../author-project/references/operations.md#set-pending).
     - `../author-project/references/read-operations.md` for writing the session note before the final cache refresh: [Digest](../author-project/references/read-operations.md#digest) only, following its linked session-note template.
     - `../revise-fiction/references/state-and-findings.md` for the author gate, scope record, and stopping point: [Task-based reading](../revise-fiction/references/state-and-findings.md#task-based-reading), [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop), [Author approvals](../revise-fiction/references/state-and-findings.md#author-approvals), [Scope and input currency](../revise-fiction/references/state-and-findings.md#scope-and-input-currency), and [Pending actions and session writes](../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes).

     Keep every extraction from these four references within the selected preambles and sections; defer Draft baseline, Diagnostics and unrelated operation sections to their own branches. This route is the complete pre-confirmation reading procedure. On this branch, `author-project` and `revise-fiction` supply only the shared reference sections linked here; their entry `SKILL.md` files and other strategies are outside this procedure.
   - Before asking for scope confirmation, complete the read-only `intake` inventory. Use only the inventory results, `projection.language`, and author-supplied choices to propose scope membership, reading order, and exclusions; defer manuscript-content reads and semantic intake fields until after explicit scope confirmation.
   - End the read-only phase with a dedicated author-visible progress message, sent before the next tool phase, that reports the actual inventory coverage, the proposed scope ID and its membership, reading order, and exclusions, and the pending `intake` operation with `awaiting_author` status. List every upcoming write in that message: `record-scope`, `set-pending`, the session note, and one navigation-cache refresh. Sending this message is the completion condition for the read-only phase.
   - After that report, record the proposed scope through `author-project` with `record-scope`. Record the gate as `awaiting_author` through `set-pending` with `--operation intake` and the active scope decision in `pending_action.reason`; write the session note with `Operation: intake` and refresh the navigation cache once. Then stop for confirmation of the proposed scope. Defer the intake-report template and all intake-report preparation, including the Report envelope, until after explicit scope confirmation.
   - After explicit scope confirmation, follow [First scope after confirmation](references/stage-gates.md#first-scope-after-confirmation).

   On later runs, select the author-requested operation or the earliest missing, partial, or stale evidence in the sequence below and read only the relevant section in the same gates.
5. Record the operation through `author-project` with `set-pending`. Run one operation and stop at its gate with `awaiting_author` or `blocked`. When the author says to continue, advance to the next applicable operation whose evidence is not current. Do not require an outline, total chapter count, planned ending, or full-book structure audit at any gate. When execution evidence is unverified, run preflight once with `--diagnose` and use its execution-recovery audit before choosing a recovery route.

The current-draft sequence is `intake`, `draft-baseline`, `diagnostics`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `current-scope-review`. Clean-audit continuation within `prose` follows `prose-mechanics` and does not advance to another operation.

## Author interaction

At every author gate, follow the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) before presenting questions or approval requests. This applies within an operation as well as at its final gate.

## Operation routing

For each diagnostic callee, supply the operation identifier, destination report path, named inputs and versions, `scope_id`, BCP 47 language, tracker path, and resolved `<setup-skill-root>`. Require `<setup-skill-root>/assets/references/workflow-reporting.md` and finding v2, and supply `../revise-fiction/references/state-and-findings.md` resolved from the callee's installed skill directory as the shared state reference. Record actual operation coverage and subchecks; unknown future story is not a finding by itself.

| Operation | Delegation |
|---|---|
| `intake` | `author-project` with `intake-inventory`, current scope, and semantic intake fields |
| `draft-baseline` | Execute the local [Draft baseline](references/stage-gates.md#2-draft-baseline) procedure with `assets/draft-baseline-template.md`; optional editorial reference: [developmental editing](../fiction-workshop/references/developmental-editing.md) |
| `diagnostics` | `fiction-workshop` Developmental Editor, scene and chapter scope only |
| `characters` | Character Consultant and Continuity Tracker; `character-archetypes` when requested or when profiles already exist |
| `revision-plan` | Consolidate accepted findings using the shared plan template |
| `chapter-revision` | `fiction-workshop`, scoped to the approved plan |
| `prose` | `prose-mechanics`, audits 1-18 in upstream order |
| `ai-cleanup` | Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` |
| `current-scope-review` | `author-review` with `review_mode=current-scope` |

`diagnostics` excludes full-book act-level landmark placement, percentage timing, ending completeness, and missing future beats. It may diagnose observable scene causality, chapter function, information release, local pacing, chapter transitions, and current climactic turns. Local split, merge, reorder, cut, or scene rewrite proposals are allowed after approval; describe their local purpose and uncertainty rather than claiming an optimal whole-book structure.

`characters` uses the same character and continuity capabilities as `revise-fiction`, evaluated against current text. Motivation, voice, choices, current arc trends, timeline, relationships, knowledge states, and world facts are in scope. Future arc resolution and full-cast readiness are not prerequisites. Reports list actual subchecks so their evidence is not mistaken for full-book character coverage.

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

Finish each invocation with the current operation and scope, actual coverage, stale evidence, artifact paths, approvals or backups, unknowns, current-draft revision convergence status and blockers, and the exact next action. Use `author-handoff` for session transfer after shared state is current.
