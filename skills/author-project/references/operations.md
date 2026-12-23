# Project operations

Resolve the installed `setup-author-toolkit` skill root as `<setup-skill-root>` and read shared runtime contracts from its `assets/references/` payload. Use `<setup-skill-root>/assets/references/terminology.md` for shared names, contract values, and boundaries. If a required contract or script is missing, report an incomplete installation and stop; never copy contracts into the writing project.

After each logical shared-state operation, refresh the navigation cache per [Digest](read-operations.md#digest). For backup-index inconsistencies, use read-only `check-index --explain` in [Validation](read-operations.md#validation); it does not refresh the cache.

Use bounded reads (projection, scope, tracker sections, named artifacts) for routine inspection; reserve full manifest reads for diagnosing inconsistencies. State-writing CLIs use the shared write lock. Check exit codes and results: a failed verification can follow a completed write. Argument errors exit 2; state, validation, and filesystem failures exit 1. Run `node <setup-skill-root>/scripts/<cli>.mjs --help` for full option lists.

## Paths and manifest identity

The canonical manifest is `<project-root>/.author-toolkit/project.json`. Accept only `schema_version: "3.1.0"` (metadata, `manuscript_root`, shared `paths` including `paths.creation` defaulting to `.author-toolkit/creation/`, optional `current_scope` and `pending_action`, with no `workflow`, `current_stage`, or `stages`). Report other versions as unsupported without converting them.

Store portable forward-slash project-relative paths only; reject absolute paths, backslashes, URI schemes, `~`, and `..`. Exclude `paths.creation` from manuscript inventory. Shared runtime contracts stay in `<setup-skill-root>/assets/references/` with no manifest field. One manifest represents one book.

`write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and `revise-request` share one manifest, tracker, reports, sessions, backups, and handoffs; never create strategy-specific subdirectories or a second tracker. Switching at a stable operation gate preserves state without auto-resuming writes.

Valid pending-action operations are `intake`, `story-bible`, `draft-baseline`, `structure`, `characters`, `diagnostics`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, `current-scope-review`, `final-review`, `creation-baseline`, `writing-plan`, `chapter-creation`, `chapter-review`, `creation-commit`, `creation-import`, and `milestone-review`. Creation operations stay outside report v2 `stage`.

## Shared scope and evidence

A scope records `scope_id`, `description`, ordered manuscript `files` with `sha256`, `excluded_files`, `proposed` or `confirmed` status and `created_at`. A new book may lack a scope. Initial scopes and membership, order or exclusion changes require a new ID, proposal and explicit author confirmation. Only verified version-only revision updates may carry confirmation forward. Reports retain their original scope ID and versions.

Before reuse check tracker and reports per [Task-based reading](../../revise-fiction/references/state-and-findings.md#task-based-reading). Whole reports require matching operation, scope, inputs, coverage, subchecks and dependencies. Only full local coverage units transfer via the coverage index; preserve source scope and rebuild target synthesis. Creation evidence never satisfies `chapter-revision`. Preserve history unless [Evidence retention](#evidence-retention) applies.

Before writing, rehash existing targets, require create targets absent and stop on mismatch.

## Tracker and approvals

For [Evidence retention](#evidence-retention), refresh superseded pending artifacts via `set-pending` first. Read scope and pending action from the manifest, ignoring historical tracker summaries.

| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |
|---|---|---|---|---|---|---|---|
| EDIT-001 | edit | chapter-revision | scope-001 | `manuscript/1.md` | approved | Author approved the exact chapter edit; action=modify; input_sha256=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef. | 2026-12-09T00:00:00Z |

Approval statuses are `approved`, `deferred`, `cancelled`, and `superseded`. For manuscript revision, cite explicit decisions under the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) in `Reason`. Supersede changed unexecuted batches with new approval IDs.

Allocate unused approval IDs for uppercase `<PREFIX>` (`EDIT`, `PLAN`, `SCOPE`, `RESTORE`, etc.):

```bash
node <setup-skill-root>/scripts/writes.mjs next-approval-id <PREFIX> --manifest <project-root>/.author-toolkit/project.json [--count <N>]
```

This command is read-only (without acquiring the write lock), defaults `--count` to `1`, and returns `{ prefix, count, next_id, ids }` after the highest occupied number (minimum 3-digit zero-padding).

Record an explicit author decision via CLI to append one row to the `## Approvals` table in the tracker registered through `paths.audit_tracker`:

```bash
node <setup-skill-root>/scripts/writes.mjs record-approval --manifest <project-root>/.author-toolkit/project.json --approval-id <ID> --type <type> --operation <operation> --scope-id <scope-id> --path <project-relative-path> [--path <project-relative-path>...] --reason <text> [--status <approved|deferred|cancelled|superseded>] [--supersede <ID>...] [--updated-at <UTC-timestamp>]
```

`--status` defaults to `approved`; `--updated-at` defaults to current UTC. Repeat `--path` and `--supersede` (marks named rows `superseded` without altering other content), and record the approved per-file `action` and `input_sha256` in `Reason` so they match the subsequent batch exactly.

Format `Paths` as comma-separated code spans with commas outside the spans, escape a literal `|` as `\|`, and use one more backtick than the path's longest backtick run as the code-span delimiter. When a path starts or ends with a backtick, pad both inner edges of the code span with one space.

Analysis, plan drafts and automatic adoption of a revision plan create no approvals. Creation acceptance records manuscript and resulting-scope approvals separately. Restores require a separate approval ID.

An edit approval remains `approved` after its batch runs. Its post-write execution receipt proves completion; do not invent an `executed` approval status or treat a backup as execution evidence. A completed restoration record is the execution receipt for a restore approval.

## Finding allocation and ingestion

Before assigning IDs, allocate one consecutive block for the full planned report or review batch using an uppercase `<PREFIX>` (for example, `DIAG`, `STRUCT`, or `STANDARD`):

```bash
node <setup-skill-root>/scripts/findings.mjs next-finding-id <PREFIX> --manifest <project-root>/.author-toolkit/project.json --count <N>
```

Read-only; returns JSON `ids` after the highest occupied number across tracker findings, `Finding history`, and every readable report-v2 envelope beneath `paths.reports` (including stale reports). Pass the exact block to reviewers/callees—isolated reviewers must not pick starting numbers or fixed 1xx/2xx blocks. Allocation does not reserve across concurrent processes; assign before dispatch and reconcile conflicts on ingestion.

After finding-identity reconciliation, prefer `scaffold-report.mjs --record-findings` to publish and ingest a single report (including clean reports) in one locked invocation; for multi-report batches or standalone ingestion, ingest the complete new report set via CLI:

```bash
node <setup-skill-root>/scripts/findings.mjs record-findings --manifest <project-root>/.author-toolkit/project.json --report <report-path> [--report <report-path>...]
```

Reports must lie beneath `paths.reports` (relative `--report` resolves against project root). New findings enter as `open` with `No author decision recorded.` Existing IDs update only location and current report pointer, preserving status, author reason, and updated timestamp. Historical reports stay immutable; reruns use new files.

Each report upserts one `Audit runs` row keyed by project-relative path (`stage`, `scope_id`, path, engine/version/`degraded`, language coverage, `Run at`, `operation_coverage=<full|partial|skipped>; findings=<count>`). Clean reports record `findings=0` with no finding rows. Requires the standard `Audit runs` table (repair legacy trackers first); manual tracker edits are recovery-only. Does not match semantic identity, reopen decided findings, record decisions, prove currency/completion, or refresh the review brief or cache.

## Recording finding decisions

Record explicit decisions or evidence changes: invalidation to `stale`, or restoration of previously undecided rows to `open` only under [Revalidating stale findings](../../revise-fiction/references/state-and-findings.md#revalidating-stale-findings). Ingestion, planning and candidate selection alone never supply a disposition:

```bash
node <setup-skill-root>/scripts/findings.mjs decide --manifest <project-root>/.author-toolkit/project.json --finding-id <ID> --status <open|resolved|deferred|dismissed|stale> --reason <text> [--report <report-path>] [--updated-at <UTC-timestamp>]
```

`--status` is case-sensitive. `--reason` is required, non-empty, stored trimmed verbatim, and must round-trip in one table cell (no line breaks; no `\` before a closing code-span delimiter; pipes/backticks use code spans). Optional single `--report` must exist beneath `paths.reports`; `--updated-at` defaults to current UTC.

The finding ID must already exist in `Findings`; `decide` never creates a row and refuses IDs present only in `Finding history`. It modifies only `Status`, `Updated`, `Decision or stale reason`, and (if `--report` given) `Current report`, leaving all other content byte-identical. JSON output returns `finding_id`, `previous_status`, `status`, `updated`, `report`, and `reason`.

Does not reconcile semantic identity, check reopen rules, judge currency, or refresh brief/cache/sessions. After success, run `node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>` (`--tracker` is only for `--review-brief` or `--report`), refresh [Review brief](#review-brief), log evidence changes under `Work performed` or actual decisions under `Author decisions` in the session note, and refresh the navigation cache.

## Intake inventory

Run the read-only inventory CLI with one project selector:

```bash
node <setup-skill-root>/scripts/intake-inventory.mjs --project-root <project-root>
node <setup-skill-root>/scripts/intake-inventory.mjs --manifest <project-root>/.author-toolkit/project.json
```

Requires a valid v3.1 manifest; does not require `current_scope`, inspect the tracker, or establish completion. Returns JSON `{ valid, manuscript_root, files, excluded_files }`. Each file entry has `path`, `characters` (all decoded UTF-8 Unicode code points including whitespace, markup, BOM), `sha256` (raw bytes), and pacing metrics: `lines` (1-based, `0` if empty), `paragraphs`, and `quartiles: { p25_line, p50_line, p75_line }` (`null` if empty).

Output is in deterministic inventory order, not confirmed reading order. When the active operation requires manuscript content, use each file entry's `characters` count to decide between a full-file read and bounded reads; do not repeat byte-size or line-count probes solely for that decision. Measure bytes or lines separately only when the current operation specifically needs those values. Reuse an exact, current confirmed scope. For new or changed scopes, `record-scope` rehashes under the write lock.

## Scaffold report

Create every shared report v2 through the scaffold CLI rather than hand-assembling its envelope:

```bash
node <setup-skill-root>/scripts/scaffold-report.mjs --manifest <project-root>/.author-toolkit/project.json (--output <project-relative-report-path> | --output-dir <project-relative-report-dir>) --body <body-file> --envelope <envelope-file> [--created-at <UTC-timestamp>] [--preset <stage> --scope-id <scope-id> [--input <path>...]] [--dependency <path>...] [--no-baseline-dependency] [--record-findings] [--cleanup-inputs] [--json]
```

Choose `--output` or `--output-dir` beneath `paths.reports`; both are create-only and create missing parent directories automatically (no separate `mkdir -p` needed). Follow [Report envelope](../../revise-fiction/references/state-and-findings.md#report-envelope). `envelope.report_id` is optional when a valid `stage` or `--preset` is provided. The CLI fills `skill.version` from installed `SKILL.md` and rejects conflicts.

With `--preset <stage> --scope-id <scope-id>` (matching `current_scope`), repeat `--input` for an ordered subset or omit for all scope files. Repeat `--dependency <path>` to hash regular non-scope project files into `inputs`. With `--preset diagnostics` or `--preset characters`, if `draft-baseline.md` exists at the project root and is absent from inputs, the CLI fails fast unless `--dependency draft-baseline.md` or `--no-baseline-dependency` is passed (rejected if already in inputs). Omit `created_at`/`--created-at` for current UTC (RFC 3339 if explicit). Use returned `path` and `report_id`: automatic names may add `-002`, `-003`, … after `Z` within a second. Before writing, the CLI verifies each finding's nonempty `location.quote` verbatim (or ordered `…`/`...` fragments) against matching current-hash `sha256` inputs.

For `revise-draft` `--preset intake`, omit `--input`: the CLI checks scope membership/hashes and validates the body's Manuscript inventory table (order, code points, hashes).

Pass `--record-findings` to publish and ingest the report into the tracker (findings + `Audit runs`) under one shared write lock (`record_findings` in JSON); if ingestion fails, only the newly created report is removed (surfacing any rollback deletion failure with the leftover path) and the tracker stays unchanged. Place invocation-only body/envelope files under `<project-root>/.author-toolkit/.tmp/`. `--cleanup-inputs` removes them on success (after ingestion when `--record-findings` is set) only when each is a regular non-symlink file strictly within `<project-root>/.author-toolkit/.tmp/` (`cleaned_inputs` in JSON); it removes nothing when validation or publication fails.

`findings: []` is a structural default, not proof of a clean review. Non-intake presets copy recorded hashes without proving currency and do not update review jobs, coverage indexes, or syntheses.

## Coverage index

Compose the living coverage index from full local coverage units (`coverage-unit-schema.json`; read full schema only on validation errors) and full-target synthesis:

```json
{
  "schema_version": "1.0.0",
  "unit_id": "diagnostics-ch01",
  "source_report": "reports/diagnostics/2026-01-18T000000Z_diagnostics.md",
  "scope_id": "scope-1",
  "operation": "diagnostics",
  "kind": "local",
  "paths": [{ "path": "manuscript/1.md", "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" }],
  "subchecks": ["scene-causality", "local-pacing"],
  "dependencies": [{ "path": "draft-baseline.md", "sha256": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210" }],
  "coverage": "full",
  "created_at": "2026-01-18T00:00:00Z"
}
```

Supply one complete operation entry per call (under `.author-toolkit/.tmp/`):

```json
{
  "operation": "prose",
  "units": [
    { "unit_id": "prose-chapter-01", "path": "reports/coverage/prose-chapter-01.json" }
  ],
  "synthesis_report": "reports/prose/synthesis.md",
  "synthesis_coverage": "full"
}
```

```bash
node <setup-skill-root>/scripts/coverage-index.mjs --manifest <project-root>/.author-toolkit/project.json --entry <project-relative-entry-path> [--updated-at <UTC-timestamp>] [--cleanup-inputs] [--json]
```

Or use `--scaffold-unit` (mutually exclusive with `--entry`/`--cleanup-inputs`) to derive one `kind: "local"`, `coverage: "full"` unit from `--source-report` beneath `<paths.reports>` and optionally register it in one call:

```bash
node <setup-skill-root>/scripts/coverage-index.mjs --manifest <project-root>/.author-toolkit/project.json --scaffold-unit --source-report <project-relative-report-path> --unit-id <unit-id> --unit-out <project-relative-unit-path> --subcheck <name> [--subcheck <name>...] [--path <path>...] [--dependency <path>...] [--created-at <UTC-timestamp>] [--register [--synthesis-report <path>] [--synthesis-coverage full|partial|skipped] [--updated-at <UTC-timestamp>]] [--json]
```

`--scaffold-unit` copies scope `paths` and non-scope `dependencies` from `--source-report` `sha256` inputs (or subsets via `--path`/`--dependency`), defaults `created_at` to the report's `created_at`, and writes `--unit-out` beneath `<paths.reports>` (never overwriting `coverage-index.json`). `--register` also registers the single-unit entry (defaulting `--synthesis-report` to `--source-report` and `--synthesis-coverage` to `full`, rolling back the unit file if registration fails). Both unit writes and index registration create missing parent directories automatically (no separate `mkdir -p` needed).

Registration updates `<paths.reports>/coverage-index.json` for only the supplied operation, requires a confirmed current scope and paths beneath `paths.reports`, and verifies unit `dependencies` against source report `inputs`. Reusable units keep their original `scope_id` while the index records the target scope. In a single-file scope, the same full report may serve as both the `kind: "local"` full local coverage unit's `source_report` and the operation entry's `synthesis_report`. `--cleanup-inputs` removes `--entry` after success only if strictly inside `<project-root>/.author-toolkit/.tmp/` (`cleaned_inputs` in JSON).

The semantic skill still decides reuse, subchecks, dependencies, and actual coverage. When refreshing the review brief in the same operation, run `review-brief.mjs` serially before `check --full` (never in parallel); `check --full` runs read-only selected-evidence validation (skip a separate preceding `validate.mjs` call when running `check --full`) and cannot be combined with `--digest`—refresh the navigation cache afterward (via `set-pending --digest` at a stopping point).

## Evidence retention

Run `node <setup-skill-root>/scripts/evidence-retention.mjs --project-root <project-root> [--operation <operation>]` for a read-only preview. Unenabled projects require explicit author confirmation and `--enable --apply`. Once enabled, `--apply` removes only superseded audit reports, unreferenced coverage units, completed review chains, and closed session summaries, protecting current coverage, source/synthesis reports, tracker findings, full-check roots, pending artifacts, incomplete review jobs, fresh reader-state, and recovery references (unknown/unreadable candidates fail closed).

In bounded mode, `Finding history` supplies retired IDs for allocation and conflict checks. Retention never deletes manuscript, backups, write batches, creation records, or restores.

## Review brief

Regenerate the disposable decision summary via CLI after relevant tracker changes:

```bash
node <setup-skill-root>/scripts/review-brief.mjs --project-root <project-root> [--tracker <project-relative-tracker-path>] [--out <project-relative-brief-path>] [--updated-at <UTC-timestamp>] [--json]
```

Defaults: `paths.audit_tracker` and `<paths.reports>/review_brief.md`. Lists every `resolved` and `dismissed` finding with location, reason, and current report; grants no approval and alters no decisions or manuscript. The default `<paths.reports>/review_brief.md` is not a navigation-cache input: the cache's latest-report selection excludes that path, and its finding counts come from the tracker. Regenerating the brief at its default path therefore needs no additional Digest refresh; the single refresh after the logical shared-state operation that changed the tracker still applies. Run `review-brief.mjs` serially before `check --full` (never in parallel, so `check --full` validates the refreshed brief rather than marking it `not_applicable`); `check --full` is read-only and cannot be combined with `--digest`—refresh the navigation cache afterward (via `set-pending --digest` at a stopping point).

For explicit report validation, `node <setup-skill-root>/scripts/validate.mjs --report <path>...` checks duplicate/conflicting IDs; add `--tracker <path>` or `--manifest <path>` for tracker/project history (relative paths resolve against selected project root or cwd; never mix reports from separate projects).

## Initialize

For a new project, run `scaffold-project.mjs --project-root <project-root> --language <selected-language> --json` (see `--help` for options). That CLI is the only new-project scaffolding implementation; it reads sibling `author-project` templates, creates only missing directories/skeletons, refuses existing manifests, and validates before succeeding (do not repeat validation).

For an existing manifest, run `initialize.mjs --project-root <project-root> --json` per [Existing-project initialization](read-operations.md#existing-project-initialization). That CLI is the only existing-project initialization implementation. Backup, restoration, and execution receipts belong in the backup index; legacy indexes without `executions` remain readable with unverified edits until reconciled.

Neither command populates creative content, sets an entry operation, or invokes a strategy. Read/validation/status/cache procedures live in [`read-operations.md`](read-operations.md).

## Record scope

Scope IDs match `^[A-Za-z0-9][A-Za-z0-9._-]*$` (e.g., `scope-1`). Propose a scope:

```bash
node <setup-skill-root>/scripts/record-scope.mjs --manifest <project-root>/.author-toolkit/project.json --scope-id <scope-id> --description <description> --status proposed --file <project-relative-path> [--file <project-relative-path> ...] [--exclude <project-relative-path> ...] [--created-at <UTC-timestamp>]
```

`--file` preserves reading order and hashes current bytes under lock; `--exclude` names non-manuscript inventory exclusions. Retain a confirmed ID only for text-only edits; membership, order, or exclusion changes require a new ID.

After explicit author confirmation of that exact proposal:

```bash
node <setup-skill-root>/scripts/record-scope.mjs --manifest <project-root>/.author-toolkit/project.json --scope-id <scope-id> --confirm [--updated-at <UTC-timestamp>]
```

Updates only `status` and manifest `updated_at`; stops if any hash or exclusion changed (never refreshes hashes; text changes require a new proposal). See [Author approvals](../../revise-fiction/references/state-and-findings.md#author-approvals) for confirmation/creation approval rules. Both forms always emit JSON without a `--json` option.

## Set pending

```bash
node <setup-skill-root>/scripts/set-pending.mjs --project-root <project-root> --operation <operation> --status <status> --reason <reason> [--scope-id <scope-id>] [--artifact <path>...] [--updated-at <UTC-timestamp>] [--session-note-file <path> [--cleanup-inputs] | --session-note-stdin] [--digest]
```

Use [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes) for `in_progress`, `awaiting_author` or `blocked` and a nonempty reason. The CLI keeps up to 8 unique inline artifacts; longer lists use `.author-toolkit/pending-artifacts.json` via `artifact_index`. Legacy long inline lists remain valid.

Use `--session-note-file <path>` (regular non-symlink UTF-8 file relative to `--project-root`) or `--session-note-stdin` (strict non-empty UTF-8 stdin; incompatible with `--cleanup-inputs`). The CLI creates and registers `<paths.sessions>/<YYYY-MM-DDTHHMMSSZ>_<operation>.md` create-only and rolls it back on update failure. Omit `--updated-at` for current UTC with same-second suffixes after `Z`; use the returned `session_note: { path }`. The command always emits JSON without a `--json` option. `--cleanup-inputs` removes the file input on success only inside `<project-root>/.author-toolkit/.tmp/` (`cleaned_inputs`). Pass `--digest` to also refresh `PROJECT_STATE.md`. Recover an existing note via `--artifact` with `--digest`.

At a stopping point, run `set-pending.mjs ... --session-note-stdin --digest` (or `--session-note-file <path> [--cleanup-inputs] --digest`). Use the same call at automatic transitions, as in this single-quoted heredoc excerpt without shell expansion:

```bash
node <setup-skill-root>/scripts/set-pending.mjs --project-root <project-root> --operation characters --status in_progress --scope-id scope-1 --reason 'Audit character continuity' --artifact <report-path> --session-note-stdin --digest <<'EOF'
- Operation: characters
- Work performed: 已验证 `diagnostics` 报告和覆盖度。
- Next action: 核对人物连续性。
EOF
```

Every `--artifact` must name a project input or evidence file that already exists when the pending action is updated. Each `--artifact` must also reference a persistent project file outside `.author-toolkit/.tmp/` (keep temporary staging paths in `--reason`; the CLI rejects `.author-toolkit/.tmp/` paths). Before creation, keep a planned target in `reason` and the exact approved batch; register it as an artifact only after it exists. The CLI rejects missing artifact paths.

A pending action never authorizes a write.

## Publish baseline

After source-fidelity review and project-aware validation, run:

```bash
node <setup-skill-root>/scripts/writes.mjs publish-baseline --manifest <project-root>/.author-toolkit/project.json --proposal <path> [--json]
```

Supply the project-relative `Status: proposed` input under `.author-toolkit/proposals/`. The CLI checks the confirmed current scope, exact ordered manuscript paths and SHA-256 hashes, and reviewed proposal. It writes only the project-root `draft-baseline.md` as `Status: derived` with automatic UTC `Updated at`, preserving a previous valid `confirmed` or `derived` file under `.author-toolkit/baseline-history/<sha256>.md`. Stop on a destination conflict. Use the returned `target`, `scope_id`, `action`, `output_sha256`, and `updated_at` for dependency and session tracking. This automatic evidence update requires no approval, backup batch, or execution receipt. Preserve historical approvals and their execution evidence.

## Backup and creation commit

Before a manuscript or Story Bible edit, require an `edit` approval ID for the write's actual operation, scope ID, paths, actions and input versions with status `approved`.

Batch JSON: only `files` with `path`, `action`, `input_sha256` (null for `create`, expected absent) and optional publication fields (`content`, `content_file`, `output_sha256`) for `complete-write`. The CLI ignores those publication fields during backup while still rejecting any unrecognized fields.

```bash
node <setup-skill-root>/scripts/writes.mjs record-backup --manifest <project-root>/.author-toolkit/project.json --operation <operation> --scope-id <scope-id> --approval-id <approval-id> --batch <batch-file>
```

Relative `--batch` resolves against project root. Backs up existing targets under `<paths.backups>/<backup-id>/` and appends `pending_backups` (including create-only absence evidence). The gate is project-wide: an unverified approval from another batch, or an already-started unverified current batch, rejects every new backup, including create-only batches.

For `creation-commit`, follow [`../../write-fiction/references/creation-state.md`](../../write-fiction/references/creation-state.md): write `<paths.creation>/batches/<commit-id>.json` before touching manuscript text, update after every transition, and stop interrupted writes for reconciliation and required author decisions. Record IDs and paths in the session note; Git is not a substitute.

## Complete write

After `record-backup`, supply the approved publication batch JSON (`files` with `path`, `action`, `input_sha256`, plus either inline UTF-8 `content` with `output_sha256` or, for non-delete actions, `content_file` instead of `content` with an optional `output_sha256`—a distinct regular UTF-8 file inside the project root, auto-hashed when omitted; `delete` requires null `content`/`output_sha256` and rejects `content_file`):

```bash
node <setup-skill-root>/scripts/writes.mjs complete-write --manifest <project-root>/.author-toolkit/project.json --operation <operation> --scope-id <scope-id> --approval-id <approval-id> --batch <publication-batch-file> [--commit <creation-commit-journal>] [--cleanup-inputs] [--verify] [--propose-scope] [--auto-confirm-scope]
```

For `chapter-revision`, `prose` or `ai-cleanup` batches that only `modify` manuscript files in the matching confirmed scope, use `--verify --propose-scope --auto-confirm-scope` without `--commit`. For an author-requested pause or check before scope confirmation, omit `--auto-confirm-scope`. Ineligible batches omit both scope flags. For authorized membership, reading-order or exclusion changes, publish without `--verify`, reconcile actual outputs against the receipt, then propose the new scope and run the checks below. Follow [Revision scope after edits](#revision-scope-after-edits) for manuscript revision.

Relative `--batch` and `--commit` resolve against project root. The CLI rechecks inputs and pending backups, publishes files atomically, verifies outputs, preserves immutable evidence under `<paths.backups>/executions/`, and records one linked receipt per approval in `<paths.backups>/index.json`. Require exit 0 and, with `--verify`, `verification.valid: true`.

`--cleanup-inputs` removes `--batch` and referenced `content_file` inputs on success only if regular non-symlink files strictly inside `<project-root>/.author-toolkit/.tmp/` (`cleaned_inputs`; rejected on `record-backup` and all other `writes.mjs` subcommands). Current scope exclusions are retained. The writing skill supplies decided content but performs no manuscript-write counterpart. Per-file writes are atomic, but multi-file publication is not one filesystem transaction; preserve interrupted batches for reconciliation. With `--commit`, the journal records written/verified transitions and stays `in_progress` while story state/scope publish.

Prefer `--verify` on `complete-write` (rejected on all other `writes.mjs` subcommands) to run post-write project validation and the strict scoped execution-gate check in one invocation (attaching `verification` to JSON output and exiting 1 on failure while still printing complete JSON). Without `--verify`, run these installed post-write checks:

```bash
node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>
node <setup-skill-root>/scripts/status.mjs --manifest <project-root>/.author-toolkit/project.json --scope-id <scope-id> --require-execution --json
```

The approval remains `approved`, while the receipt supplies execution evidence. `complete-write` already verifies each published file's output SHA-256 on write, so no separate post-write `shasum` probe is needed. For interruption recovery, historical execution receipts, or legacy reconciliation, see [Execution recovery and reconciliation](#execution-recovery-and-reconciliation).

## Revision scope after edits

- `--auto-confirm-scope` requires `--verify --propose-scope`. Only after evidence, receipt and successful verification may the CLI carry confirmation forward: same ID, description, ordered paths and exclusions, only verified output hashes substituted, all other hashes unchanged. Require exit 0, linked receipt, `verification.valid: true`, `scope_proposal.valid: true` and `scope_proposal.current_scope.status` of `confirmed`. Record the refresh without another prompt.
- `--verify --propose-scope` alone leaves a proposal. Retries with evidence or a receipt are read-only for scope. On failure, missing result or unexpected drift, retain inputs, block dependent work and inspect execution and live scope. Never republish to repair scope. Reconcile discrepancies first. For a missing proposal use [Record scope](#record-scope); membership, order or exclusion changes require a new ID. For a `proposed` scope, explain its ordered files, exclusions and version changes; require explicit author confirmation before `record-scope --confirm`. Revalidate project and strict execution after recovery.
- With verified execution and confirmed scope, apply [stale propagation](../../revise-fiction/references/state-and-findings.md#stale-propagation), refresh required baseline evidence and resume authorized work unless paused.

## Execution recovery and reconciliation

Inspect approval, backups, outputs and evidence first. Retry `complete-write` only with the same authorized batch; a `written` unverified journal entry requires explicit reconciliation. For revision, recheck [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) authorization before any remaining write. Follow [Revision scope after edits](#revision-scope-after-edits) even after receipt recovery. For other preserved post-write evidence from interrupted or historical work:

```bash
node <setup-skill-root>/scripts/writes.mjs record-execution --manifest <project-root>/.author-toolkit/project.json --evidence <project-relative-evidence-path>
```

For legacy projects, preview via `--diagnose` or dry-run `reconcile-executions`, then append accepted candidates with `--write`:

```bash
node <setup-skill-root>/scripts/writes.mjs reconcile-executions --manifest <project-root>/.author-toolkit/project.json --evidence <path>... [--write]
```

Reconciliation accepts only preserved post-write evidence proving the exact completed batch and output hashes (never backups, approvals, session statements, or later manuscript text). Rejected evidence never creates receipts; unsupported approvals stay `unverified`; repeating the same evidence is idempotent, and linked evidence is immutable. With zero reconcilable evidence, follow the shared author decision to locate evidence or end recovery without establishing current-draft revision convergence; do not loop reconciliation or bypass the backup gate. Restore safety backups do not require a prior execution receipt.

## Restore

Restores require separate explicit author approval naming the backup or creation commit and exact files. Back up current versions under a new safety backup ID first; move created files into the safety backup before removing them from the manuscript, preserving exact bytes and both paths. Restore snapshots only after every safety backup succeeds, and reverse accepted creation-state differences per the creation recovery procedure.

Append a `restorations` record to the backup index (timestamp, source backup/commit ID, restored/removed files and hashes, approval ID, scope ID, safety backup ID); this record is the restore execution receipt (a safety backup alone is not execution evidence). Retain all backup manifests, safety copies, and commit journals, and log the restore in the session note.

Apply stale propagation, establish a new confirmed scope if membership, reading order, or exclusions changed (else retain ID with reconciled hashes), and validate shared state before returning.
