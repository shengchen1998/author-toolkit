---
name: author-project
description: Use when reading, validating, or updating a neutral author-toolkit v3.1 project, recording its current scope or pending action, and recording manuscript backups, execution receipts, and restores.
version: 3.2.0
---

# Author Project

Manage persistent state for one book. The manifest is `<project-root>/.author-toolkit/project.json`; accept only schema v3.1 without resetting it. The v3.1 schema registers `paths.creation` for shared creation state, batches, staging, and commit journals. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values.

This skill owns state, paths, validation, backup records, execution receipts, and commit bookkeeping. Manuscript prose and Story Bible creative content belong to the writing skills. `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and `revise-request` are explicit author-selected strategies over this same state.

## Operations

Accept one operation per invocation. Return the result to the active strategy, which applies the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) and continues authorized work in the same turn:

| Operation | Required input | Result |
|---|---|---|
| `read` | Project root or manifest path | Return the bounded validated manifest projection, resolved paths, scope hashes, and pending-artifact counts through `read.mjs` |
| `validate` | Project root or manifest path | Run the installed project schema validator and report registered-file and current-scope hash diagnostics |
| `status` | `node <setup-skill-root>/scripts/status.mjs --manifest <project-root>/.author-toolkit/project.json`; add `--scope-id <target-scope-id> --require-execution` for a current-draft revision convergence or previous/base-scope execution gate | Use `--json --summary` for scripted checks. Return current scope, pending action, recorded blockers, and execution evidence; do not infer operation-specific evidence completeness |
| `check --full` | `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --full [--scope-id <scope-id>]` | Run one read-only project, selected-evidence, and strict-execution check; do not infer evidence currency, operation completion, or current-draft revision convergence |
| `check --digest` | `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --summary [--require-sibling NAME ...]` | Run one installation, requested-sibling, entry-file, project-validation, and ordinary-status check; return the bounded validated projection in JSON and refresh the navigation cache |
| `status --digest` | `node <setup-skill-root>/scripts/project-digest.mjs --project-root <project-root>` | Generate the bounded `PROJECT_STATE.md` navigation cache after complete project validation, with a UTC generation-time snapshot, finding counts, current-scope execution evidence, latest pointers, and the recorded next action when execution evidence permits; otherwise show the reconciliation route |
| `inspect` | Manifest and IDs or statuses | [Read findings and decisions](references/read-operations.md#inspect-findings) |
| `next-finding-id` | Uppercase audit prefix and positive count | Return consecutive unused IDs from tracker and report history |
| `review-matches` | Manifest, draft, hash and count | Preview prior observations and decisions for the caller |
| `record-findings` | Manifest and immutable reports | Validate and atomically upsert findings and Audit runs under lock, preserving decisions |
| `decide` | Manifest, finding ID, status, reason, optional report and timestamp | Record one author decision or invalidation under lock |
| `decide-batch` | Manifest with `--preview-stale` or `--batch` | Preview open rows or validate and publish evidence changes, then refresh brief and cache on commit |
| `intake-inventory` | Project root or manifest path | Return every manuscript path, Unicode code-point count, SHA-256 hash, and non-manuscript exclusion as read-only JSON; reading order remains a scope decision |
| `scaffold-report` | Manifest, body, envelope, destination or preview. Reviews require draft, hash, count and dispositions | Fill presets and skill version, map observations, validate and preview review findings or publish create-only |
| `coverage-index` | Project manifest and one complete operation entry | Validate the referenced full local coverage units and reports, preserve other operations, and atomically update the living coverage index |
| `evidence-retention` | Project root; optional operation; explicit enable and apply for migration | Preview bounded audit-evidence retention or migrate and apply it while protecting current and recovery references |
| `review-brief` | Project root, living tracker, and optional output path | Regenerate every resolved and dismissed tracker decision with exact locations, reasons, and report paths; validate and atomically replace the disposable brief |
| `set-pending` | Operation, status, scope ID, reason, and artifacts (add `--inherit-artifacts` to carry all current paths) | Record the strategy's next authorized operation, decision, end, pause or blocker |
| `record-scope` | Scope ID, description, ordered manuscript files, and non-manuscript exclusions for a proposal; matching scope ID for confirmation | Hash and record a proposed current scope; after explicit author confirmation, confirm only that exact unchanged record |
| `record-approval` | Project manifest, approval ID, type, operation, scope ID, one or more portable paths, and non-empty reason; optional status (default `approved`), superseded approval IDs, and UTC timestamp | Under the shared write lock, validate and atomically append one approval row to `## Approvals` and mark any named superseded rows `superseded` while leaving all other tracker content unchanged |
| `publish-baseline` | Project manifest and source-reviewed proposal for the confirmed current scope | Automatically save `draft-baseline.md` as derived evidence, preserving its previous version by hash |
| `record-backup` | Operation, scope ID, approval ID, exact batch file, and optional backup ID | Refuse a new batch while another unverified approval remains; otherwise back up existing files and record expected absence for create targets |
| `complete-write` | Operation, scope ID, approval ID, exact publication batch, and optional creation commit journal | Publish approved content, verify outputs, preserve execution evidence and append its receipt. For eligible text-only revisions use `--verify --propose-scope --auto-confirm-scope`; see [Complete write](references/operations.md#complete-write) and [Revision scope after edits](references/operations.md#revision-scope-after-edits) |
| `record-execution` | One preserved post-write evidence file and receipt timestamp from interrupted or historical recovery | Append one evidence-linked post-write execution receipt and report any remaining unverified approvals |
| `reconcile-executions` | One or more preserved post-write evidence files; explicit `--write` after preview | Add only provable missing receipts, preserve unsupported approvals as unverified, and report rejected evidence |
| `check-index` | Manifest path and `--explain` | Run read-only backup index inspection, including exact backup and approval identity differences, without repairing history |
| `record-restore` | Operation, scope ID, backup or commit ID, files, independent restore approval ID, and safety backup ID | Record an approved restore, including safe removal of batch-created files, and propagate dependency invalidation |

For `validate`, read only [Read and validate](references/read-operations.md#read-and-validate). For `read`, `status`, `check --full`, `check --digest`, `status --digest`, and `check-index`, read [`references/read-operations.md`](references/read-operations.md). Only for `read` and `status` in [author-review](../author-review/SKILL.md#prepare), use its selected sections instead. Setup owns new-project registration through `<setup-skill-root>/scripts/scaffold-project.mjs` and captures `<setup-skill-root>/scripts/initialize.mjs --project-root <project-root>` through `setup-report.mjs` for an existing manifest; this skill has no `scaffold-project` or `initialize` operation. Its assets supply the templates read by the scaffold CLI.

### Operation reference routes

For each operation below, read the [opening project-operation rules](references/operations.md#project-operations) and the linked sections. Use `markdown-sections.mjs --file` with `--preamble` and repeated `--section` for all required sections, even when noncontiguous. Follow an active strategy's explicit bounded route when supplied. Do not read unrelated operation sections during bounded reads. For cache refresh see [Digest](references/read-operations.md#digest).

| Operations | Required sections in `operations.md` |
|---|---|
| `next-finding-id` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Finding allocation and ingestion](references/operations.md#finding-allocation-and-ingestion) |
| `review-matches` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity) and [Review matches](references/operations.md#review-matches) |
| `record-findings` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Finding allocation and ingestion](references/operations.md#finding-allocation-and-ingestion) |
| `decide`, `decide-batch` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Recording finding decisions](references/operations.md#recording-finding-decisions); [Review brief](references/operations.md#review-brief) |
| `intake-inventory` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Intake inventory](references/operations.md#intake-inventory) |
| `scaffold-report` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Scaffold report](references/operations.md#scaffold-report) |
| `coverage-index` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Coverage index](references/operations.md#coverage-index) |
| `evidence-retention` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Tracker and approvals](references/operations.md#tracker-and-approvals); [Evidence retention](references/operations.md#evidence-retention) |
| `review-brief` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Review brief](references/operations.md#review-brief) |
| `set-pending` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Set pending](references/operations.md#set-pending) |
| `record-scope` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Record scope](references/operations.md#record-scope) |
| `record-approval` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Tracker and approvals](references/operations.md#tracker-and-approvals) |
| `publish-baseline` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Publish baseline](references/operations.md#publish-baseline) |
| `record-backup` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Tracker and approvals](references/operations.md#tracker-and-approvals); [Backup and creation commit](references/operations.md#backup-and-creation-commit) |
| `complete-write` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Tracker and approvals](references/operations.md#tracker-and-approvals); [Backup and creation commit](references/operations.md#backup-and-creation-commit); [Complete write](references/operations.md#complete-write); for revision [Revision scope after edits](references/operations.md#revision-scope-after-edits) |
| `record-execution`, `reconcile-executions` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Tracker and approvals](references/operations.md#tracker-and-approvals); [Execution recovery and reconciliation](references/operations.md#execution-recovery-and-reconciliation) |
| `record-restore` | [Paths and manifest identity](references/operations.md#paths-and-manifest-identity); [Shared scope and evidence](references/operations.md#shared-scope-and-evidence); [Tracker and approvals](references/operations.md#tracker-and-approvals); [Restore](references/operations.md#restore) |

## Invocation boundary

This skill calls no other skills. Its `SKILL.md` and applicable references are the procedure, which the agent executes directly. Use the installed CLIs for their operations and `writes.mjs` for approval recording, backups, manuscript publication, execution receipts, execution reconciliation, and backup index inspection rather than manually editing the Approvals table or backup index. Read shared contracts from `<setup-skill-root>/assets/references/`. These CLIs include their runtime dependencies and require no repository checkout or project `npm install`. Git is optional and is never required for state or backups.

## Completion

Return the operation result, manifest path, changed fields, validation result and missing inputs to the caller. Treat CLI output and diagnostics as internal unless requested or needed to resolve a problem. For direct author replies follow the Author decision loop: summarize the outcome and its impact in plain language, ending with the result or the one required decision. At a transition or stopping point, use [`assets/session-note-template.md`](assets/session-note-template.md) with `Operation` matching `--operation`. Reuse the existing note on recovery. For each shared-state operation, refresh the navigation cache once after its state writes, following [Digest](references/read-operations.md#digest). Leave creative files untouched. Setup finishes with shared project state ready for the author to choose `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, or `revise-request`; it does not start a skill or select an entry operation.
