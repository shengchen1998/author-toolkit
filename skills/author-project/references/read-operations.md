# Project inspection

Use this reference for `inspect`, `read`, `validate`, `status`, `check --full`, `check --digest`, `status --digest`, and `check-index`. For a new manifest or an operation that records or changes project state, follow [`operations.md`](operations.md) instead.

Resolve the installed `setup-author-toolkit` skill's root as `<setup-skill-root>` and read shared runtime contracts directly from its `assets/references/` payload. Use its `terminology.md` for shared terms and exact contract values. A missing setup skill, required contract, or script is an incomplete toolkit installation; stop shared work and report the failure. Shared contracts remain installed with the setup skill, not in the writing project.

## Paths and manifest identity

The canonical manifest is `<project-root>/.author-toolkit/project.json`. Accept only `schema_version: "3.1.0"`; report other versions as unsupported without conversion. A v3.1 manifest stores project metadata, `manuscript_root`, shared `paths`, optional `current_scope` and `pending_action`, and no `workflow`, `current_stage`, or `stages`. Its `paths.creation` registers creation state, defaulting to `.author-toolkit/creation/`.

Stored paths are project-relative with forward slashes. Reject absolute paths, backslashes, URI schemes, home paths, and `..` segments. Resolve every registered path against the project root and exclude `paths.creation` from manuscript inventory. One manifest represents one book.

## Inspect findings

Use these read-only queries for the caller. Keep results out of independent review assignments.

```bash
node <setup-skill-root>/scripts/findings.mjs inspect --manifest FILE --finding-id STANDARD-004 --finding-id STANDARD-017
node <setup-skill-root>/scripts/findings.mjs inspect --manifest FILE --status open --status stale --stage current-scope-review --path manuscript/scene.md
```

Choose distinct IDs in request order or statuses in tracker order. With statuses, optionally filter by `stage` and exact `location.file`. Pass `next_offset` as `--offset` with unchanged filters until `omitted_count` reaches zero. For `unlocated_count`, omit the path filter to see records without retained observations.

Compare the stable `issue`, original reviewer wording in `observed_issues`, status, reason and report links. The tracker's `current_report` may verify a fix while `report` points to the last registered observation. A null observation or trace leaves a gap. Check the reports, session decisions, scope and input versions before reuse.

## Existing-project initialization

Setup captures the installed initialization CLI through its report renderer; no skill invocation or manual initialization procedure is involved:

```bash
node <setup-skill-root>/scripts/setup-report.mjs capture --report-store <report-store> --kind initialize -- --project-root <project-root>
```

Capture appends `--json`, relays the result, and preserves the initialization exit status.

The command validates the v3.1 schema and complete project state, preserves the manifest, historical records, and existing paths, restores missing registered directories, and creates only a missing `<paths.backups>/index.json` through the shared write lock and a verified atomic write. A file where a required directory belongs is preserved and fails validation. It returns the bounded projection, registered paths, current scope, pending action, backup-index status, and validation result. When later project-state validation fails, its projection is `recorded_unverified`, its bounded diagnosis supplies backup-index differences without requiring a separate `read` or `check-index` call, and it exits 3. Continue setup's entry-file repair on that distinct result while treating project validation as failed. Unsupported or schema-invalid manifests create nothing and exit 1. Argument errors exit 2; other failures exit 1. After setup's diagnostic check accepts the cache as a reusable snapshot, read `PROJECT_STATE.md` for navigation only; when the cache is stale or unchecked, use the bounded command results instead. Even a reusable cache supplies no evidence, approval, or verified strategy route.

Setup's entry-file repair follows an accepted v3.1 schema even when later project-state validation fails. It captures `install-entry-files.mjs --project-root <project-root> --json` through `setup-report.mjs`. The captured command checks both agent targets before writing, preserves correct entries, and atomically replaces other regular files or symlinks without inspecting project state.

The same invocation creates a missing `START_HERE.md` (`created`) and leaves a current copy in place (`unchanged`). It atomically updates a regular file with one hard link only when the SHA-256 of its raw bytes matches a known older template (`replaced`). For custom or unrecognized content, symlinks, files with multiple hard links, directories and other paths, it reports `preserved` and leaves the path intact. Setup then points the author to `AGENTS.md#routing`. Neither installation nor project validation requires this navigation file to exist or match the template.

Initialization does not refresh the navigation cache, establish an entry operation, or invoke a strategy. A legacy index without `executions` remains readable; its approved edits have no execution evidence until reconciled receipts are appended.

## Read and validate

Run the installed doctor before each `read`, `validate`, or `status` operation:

```bash
node <setup-skill-root>/scripts/doctor.mjs
```

This checks the installed setup payload against `assets/payload-manifest.json`. JSON returns the toolkit version as `payload.version`. Setup separately supplies `--project-root` when checking project entry files. Stop on an installed-payload failure.

To combine that payload check, project validation, and ordinary status after initialization, run:

```bash
node <setup-skill-root>/scripts/preflight.mjs --project-root <project-root>
```

`node <setup-skill-root>/scripts/check.mjs` accepts the same arguments and is the stable local alias for this combined check, including the strict execution mode below. It is a thin preflight entry point, not a second implementation.

For routine strategy start or resume, run one combined inspection and cache refresh:

```bash
node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --summary [--require-sibling NAME ...]
```

On success `--summary` replaces individual `stale_findings` with project-wide `stale_by_operation` counts. Keep the total, scoped blockers, execution status and drift warnings. Omit `--summary` for individual rows. Failures retain diagnostics.

After every read-only check passes and the cache refresh succeeds, the JSON result's `projection` field returns the same validated bounded manifest projection as `read.mjs`, including registered paths, current-scope hashes, and pending-artifact counts. Other preflight modes leave `projection` null, and the default text output remains a bounded summary without the projection. This single call supplies installation and entry-file checks, project validation, ordinary status, and the refreshed cache; use its result instead of separate doctor, `read`, `validate`, `status`, or standalone digest-generation calls during routine startup. The active strategy supplies its required siblings through repeated `--require-sibling NAME` options. Their checked files and any failures appear under `payload.siblings` and `payload.sibling_failures`; a failure marks installation failed, invalidates the result, withholds cached routes, and prevents digest generation. Retain the same sibling options when replacing a failed `--digest` call with `--diagnose`. Standalone commands remain available for targeted projections, independent artifact validation, strict execution gates, and detailed diagnostics. On failure, follow the single `--diagnose` recovery route below rather than repeating those commands.

### Revision evidence

```bash
node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --full
```

This read-only check enforces strict execution for the current scope or `--scope-id`. It excludes `--digest`. It checks installation, project, brief against tracker, coverage index and units, latest reports per `stage` and audit, jobs, fresh reader-state, linked reports and historical identities. For job selection or gaps see [Review evidence selection](#review-evidence-selection).

Use `--full --json --summary` in scripts. Reuse strict status only for the same scope and unchanged state in this activation. Preserve exit status, `valid`, `setup`, `status.execution`, `execution_gate`, `status.recorded_blockers`, `state_drift_warnings`, failed checks and `evidence.input_mismatches`. On success `stale_by_operation` counts project-wide stale findings separately from scoped `blocked_pending_action`. Omit `--summary` for passing rows, `stale_findings` or `--details`. Failures retain diagnostics. Stop on failure. Skipped checks are unevaluated. Read text through the final status line.

Use `evidence.review_coverage[mode]` for job paths and ordered input matches. A missing mode or perspective leaves a gap. Even `jobs_complete: true` covers only the three jobs and fresh reader-state. Verify reports, dependencies and isolation at `collect`.

For the current scope, `Non-blocking evidence input mismatches` gives `count`, all affected `operations`, up to 12 `items` and `omitted_count` for explicit manuscript SHA-256 differences. Other scopes return `null`. Reassess each listed operation against required paths, versions, subchecks and dependencies before reuse. Check non-manuscript dependencies even at zero.

For indexed standard `prose`, `check --full` verifies source and unit subchecks, rejects duplicate path/audit pairs and checks each required pair against a full synthesis. For reuse or recovery run [Coverage index](operations.md#coverage-index) with `--inspect` to compare actual input and dependency versions. Select `--audit NAME` for each requested report audit. Only `prose` defaults to a set of audits. For other operations omitting `--audit` leaves `missing` empty even with no units. Compare each `usable` unit’s `paths` and `subchecks` with the request. Inspect `invalid` reasons and check `synthesis_report`, `synthesis_coverage` and `synthesis_errors` separately.

An absent brief, index or job selection gives `status: "not_applicable"` and `valid: true`. Invalid artifacts, broken links or no immutable evidence report for the scope fail. Check evidence currency, reuse, operation gates and current-draft revision convergence separately.

### Review evidence selection

`check --full` finds jobs under `.author-toolkit/reviews/` and the registered sessions path. Only a later job with the same scope, mode and perspective supersedes an earlier one. The check includes linked reports even from earlier rounds and reads fresh reader-state through the selected job's `reviewer_state_path` as JSON or a Markdown envelope.

### Preflight and diagnostics

Preflight checks the installed payload once, includes project entry files, and shares the validation and status implementation with the individual CLIs. Its default status selects the manifest's current scope ID when present; an explicit `--scope-id` takes precedence. It read-only checks `PROJECT_STATE.md` for the current generated-at, generation-validation, freshness, execution-evidence, and safely qualified next-action fields. It also compares `generated_at` with the valid manifest's `created_at` and `updated_at`, and compares the cached scope and pending-action fields with that manifest. A missing field, older cache, unreadable cache, unsafe recorded route, earlier generation time, or scope/pending mismatch makes the cache `stale`; failed project validation or a requested strict gate also makes it stale. The result withholds the cached next action without reproducing it or rewriting the file. These checks do not establish the freshness of tracker, session, report, or evidence pointers: a recognized cache remains a generation-time snapshot, not proof of complete freshness or an execution gate. Prefer the bounded text output for status gates; add `--json` for structured results and `--details` only when complete failed checks or individual unverified approvals are needed. The text output summarizes each stage and groups unverified approvals by operation. Three independent `Installation`, `Project state`, and `Strategy gate` lines and the JSON `setup` object separate installation from project validation and the requested execution gate. The five strategy entries are assumed to be installed; the CLI does not check their host visibility. A passing installation with a failed project or gate state is reported as an installed toolkit with the affected project-state or evidence-dependent operations blocked, not as an incomplete installation. It labels payload, entry-file, and project-validation errors as `Blocking error` and ordinary execution summaries as `Non-blocking unverified approvals`. JSON also uses grouped approval summaries and bounded failed-check diagnostics by default. `Payload failures` counts only installed-payload failures. `Entry files: pass` means both project entry files match the verified installed template; entry failures are listed separately. A project-entry mismatch does not stop project inspection, but exits 1 and prevents digest generation. An installed-payload or project-validation failure exits 1 and stops later stages; a digest generation error also exits 1. Use standalone `validate.mjs` to diagnose a validation failure rather than repeating it after a successful preflight. Setup captures `check.mjs --project-root <project-root> --diagnose` once through `setup-report.mjs` after initialization and entry-file repair as its final installation and project-state verification, without a following doctor or preflight call. The renderer then combines this result with the captured doctor, initialization-or-scaffold, and entry-file results instead of rerunning project inspection. For an existing project with a current scope, setup adds `--scope-id <current-scope-id> --require-execution` to this same final diagnostic call. Outside setup, when validation fails, rerun the same preflight once with `--diagnose` instead of repeating `read`, `validate`, and `status` or manually printing the manifest. This read-only mode adds the bounded projection marked `recorded_unverified`, pending-artifact counts, and at most 12 backup-index conflict records with exact field differences. Its text output also shows at most 12 scope paths with their recorded hashes and an omitted-file count; the JSON projection retains every scope file. The displayed hashes are recorded values. When the `scope` check passes, a separate `current_hashes` result confirms how many current files match those hashes; the `files` check alone does not establish this verification. The overall `valid` remains false and the exit status remains 1. An unreadable pending artifact index leaves its count null with a bounded error rather than being ignored. The diagnosis includes the backup index inspection needed for the reported conflicts; do not repeat `check-index` for the same result. `--diagnose` cannot be combined with `--digest`. `--digest` refreshes `PROJECT_STATE.md` only after the read-only checks pass; without it, preflight writes nothing. Add `--require-execution` with an explicit `--scope-id` for an execution gate; ordinary preflight leaves unverified approvals nonblocking and does not establish operation-specific evidence completeness. Argument errors exit 2.

For an unverified-approval or failed strict-execution diagnosis, run the same command with `--diagnose` even when project validation succeeds. Its read-only `execution_recovery` audit scans project-local JSON files, excluding `.git` and `node_modules`, and validates schema-conforming evidence for selected-scope unverified approvals by running reconciliation in preview mode. It reports total unverified, reconcilable, and unsupported counts plus bounded candidate paths and rejection reasons. Reconcilable means only that the current preserved evidence can create a valid missing receipt; the audit does not claim current-draft revision convergence. Zero reconcilable approvals is a terminal result for the current evidence set: the active strategy must ask the author to locate new evidence or end recovery without establishing current-draft revision convergence rather than repeating reconciliation or recommending a new revision pass as a repair. The audit never appends receipts, changes approvals, opens the backup gate, or writes files. If project validation fails because receipt or backup identities are malformed, recovery is `unavailable`; resolve those diagnostics first. Restore approvals have no edit-evidence reconciliation path and remain unsupported.

For every `read`, use the following command. With or without `--json`, read JSON from stdout on success (exit 0) or stderr on failure (exit 1 for validation, 2 for arguments).

```bash
node <setup-skill-root>/scripts/read.mjs --project-root <project-root>
```

The command validates the complete manifest and any pending artifact index before returning the bounded projection: registration, resolved paths, current scope and manuscript hashes, and pending action with a truncated reason, at most two artifact pointers, an accurate artifact count, and an optional index pointer. The validated projection and navigation cache use the last linked session for the pending operation and the last other path in the complete list, falling back to the first two paths without a matching session. Verify decisions in the notes. The projection excludes no current-scope hashes; scope file descriptions and displayed artifact paths are capped at 240 characters without changing authoritative on-disk values. Validation failure returns only failed checks, at most 12 errors per check, the omitted-error count, and unverified-approval counts with first and last IDs grouped by operation. Add `--details` for complete failed checks and every unverified approval. A failed check never returns a scope projection. Never dump the complete manifest, backup index, or `payload-manifest.json` for routine navigation.

`validate.mjs` defaults to text. Add `--json` for one stdout object with `valid`, `checks` and the number of `failures` (exit 0 for success, 1 for failed checks). Each check has `path`, `valid`, `errors` and applicable `warnings`, including drift on the manifest row. Baselines include a disposition `summary`. Passing review jobs include `progress` and `next`. Usage errors return `{valid: false, error}` on stderr (exit 2).

```bash
node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>
node <setup-skill-root>/scripts/validate.mjs --manifest <manifest-path>
node <setup-skill-root>/scripts/validate.mjs --draft-baseline <proposal-path>
node <setup-skill-root>/scripts/validate.mjs --review-job <job-path> --project-root <project-root>
```

For several reports, use `validate.mjs --project-root DIR --report FILE [--report FILE]... --json`. Each passing report check includes `report.sha256`, declared identity, coverage, IDs and input versions. `inputs_match` compares declared hashes with actual files. A null `matches` means unverifiable. Check the result independently of structural validation. Add `--details` for all inputs and IDs. Never reuse cached hashes for publication.

For review dispatch or collection, pass `--project-root` once and repeat `--review-job` as needed. The validator checks the confirmed scope, ordered paths and hashes (an ordered subset is allowed for request review), actual manuscript line counts and each fresh job's linked reader-state. It checks completed reports against assigned manuscript versions and direct child hashes. With `--json`, keep `job_sha256` and any next `review_unit` for the caller. For selected jobs matching the confirmed scope, `check --full` also verifies line counts. Older versions cannot establish current coverage. Without `--project-root`, job validation checks structure only. Follow the [Caller loop](../../author-review/references/chunked-review.md#caller-loop) for evidence and authorization checks.

For an intent or standards synthesis without current inputs from `review_job` or `advance --next-synthesis-input`, use one job with `--synthesis-input --child-sha256 'PATH=HASH' --json` per [Perspective isolation](../../author-review/references/chunked-review.md#perspective-isolation). Repeat the hash option for each direct child. Give the reviewer only the verified `synthesis_input` from the job check. Keep the digest and actual dispatch record with the caller.

Return the command, exit status and diagnostics to the caller. The bundled CLI requires Node.js 22 or newer and needs no repository checkout or project `npm install`. It checks registered paths and current manuscript hashes. Treat a `scope-currency` diagnostic as changed input: mark dependent evidence stale and reconcile the scope with the author before relying on it or writing; preserve the recorded scope rather than silently refreshing its hashes. The `#executions` check validates receipt structure and identity; a missing receipt alone is reported by `status`, not rejected as malformed state. Report validation failures, changed inputs, and missing registered paths without repairing them implicitly. Inspection operations leave project state unchanged. The `--draft-baseline` option validates required Observed subsections, final assertion-ID coverage, review rows, dispositions, and recorded destinations in a Markdown proposal, derived baseline, or legacy confirmed baseline (adding current-scope citation checks when paired with one `--project-root`); passing checks also print an indented deterministic disposition summary line (`summary: observed=..., review_rows=... (keep=..., revise=..., move_inferred=..., move_unknown=...)`). It does not establish atomic assertions, semantic support from free-form citations, successful publication, or operation completion.

For a reported backup-index or execution-receipt inconsistency, run read-only backup index inspection:

```bash
node <setup-skill-root>/scripts/writes.mjs check-index --manifest <project-root>/.author-toolkit/project.json --explain
```

The JSON result identifies affected records by zero-based collection index, backup and approval IDs, backup manifest path, recorded and approved operation and scope values, approval type, field differences, validation errors, and recovery boundaries. When a backup cites a plan or other non-write approval, its record adds a `non_write_approval` diagnosis directing the author to check for a missing edit approval for the actual operation, exact paths, actions, and input versions. It exits 1 for invalid state and 0 for a valid index. It does not take the write lock, modify state, infer which historical value is correct, or supply a migration. Preserve the records and reconcile their identity with the author before designing any separately approved migration. Missing execution receipts remain valid intermediate state and are not an index-inspection failure; `reconcile-executions` handles only receipts supported by preserved post-write evidence, not backup identity mismatches.

## Status

Run the installed status CLI:

```bash
node <setup-skill-root>/scripts/status.mjs --manifest <project-root>/.author-toolkit/project.json
```

When the manifest has a current scope ID, use it to scope execution evidence and a blocked pending action:

```bash
node <setup-skill-root>/scripts/status.mjs --manifest <project-root>/.author-toolkit/project.json --scope-id <current-scope-id>
```

The command returns current scope and pending action, recorded blockers, and approval execution evidence. Stale findings remain project-wide because tracker finding rows have no scope ID. The bounded text output lists at most eight operation groups and stale findings and truncates long reasons. Each unverified-approval group shows its count and first and last approval IDs in tracker order; the endpoints do not imply a contiguous ID range. For scripted status use `--json --summary` for `stale_by_operation` and up to 12 `unverified_by_operation` groups. Check `omitted_operation_count` for additional groups. Add `--json` alone for complete approval details and untruncated values.

The pending action holds at most eight inline artifacts when it uses `.author-toolkit/pending-artifacts.json`. The index records the complete unique artifact list for the current pending action and matches its operation, scope ID, and timestamp. Inline artifacts must be a prefix of the indexed list. Existing longer inline lists without an index remain valid historical state; do not migrate, truncate, or rewrite them during inspection.

Missing receipts appear as `unverified` and leave the ordinary command successful because they can be valid intermediate state. For a current-draft revision convergence or previous/base-scope execution gate, add `--require-execution`; an unverified approval in the selected scope then exits 1. This checks execution evidence only, not the other current-draft revision convergence conditions. Using the flag without `--scope-id` is an argument error and exits 2. Malformed receipts, duplicate approval receipts, unknown approvals or backups, and identity mismatches fail validation.

The active strategy requires this strict check whenever it determines or claims current-draft revision convergence, including at a final gate and when resuming work that depends on a previous or base scope having reached that state. A `current-scope-review` pending action is not itself a claim of that state and does not trigger strict status during routine setup or navigation. Treat a recorded statement of that state as historical until the strategy rederives every required condition. When strict status exits nonzero, record the affected operation as `blocked` with the selected scope, unverified approval count, and failed command; keep the approvals `approved` and `unverified`. Reconcile receipts from preserved post-write evidence before repeating the gate. Do not backfill an output hash from later manuscript text or waive the gate by creating a new baseline. The active strategy selects the recovery route; status does not rewrite pending action or approvals.

Status reads the manifest, tracker, and backup index without reading manuscript content or session notes. It does not compare historical output hashes with current manuscript. Its `evidence.operation_specific` value is `not_evaluated`: the active strategy evaluates operation-specific evidence, evidence reuse, and current-draft revision convergence. Status does not infer operation completion, select a strategy, or advance pending action.

### Digest

For `status --digest`, run:

```bash
node <setup-skill-root>/scripts/project-digest.mjs --project-root <project-root>
```

The CLI runs the same complete project validation as preflight before replacing the bounded navigation cache `<project-root>/PROJECT_STATE.md`, including current manuscript hashes, the tracker, and backup-index execution evidence. The cache records its UTC `Generated at` timestamp, `Validation at generation: passed`, and a generation-time snapshot warning that requires rerunning preflight before reuse. This is not an execution gate or a current-draft revision convergence claim; that gate still requires explicit strict preflight. The cache points to the current scope and hashes, pending action, finding counts, active plan, latest session and report, next action, and the authoritative manifest, tracker, validation, and status. It displays current-scope execution evidence and states when unverified approvals would fail strict execution. It also reads the recorded coverage index and points to its synthesis report for each operation, and shares full evidence inspection's latest review-job selection for the current scope. These are recorded pointers, not evidence validation, evidence-currency claims, or a replacement for `check --full`; unrelated historical scopes and older jobs within the same mode and perspective are omitted. The cache has a 50-line bound so these additional pointers remain readable. When the execution gate would fail, it withholds the recorded next action and shows `revise-draft` for reconciliation instead of recommending `revise-request`. Otherwise it preserves the recorded next action with a strategy-gates-not-evaluated label; zero unverified approvals alone does not establish current-draft revision convergence. Its Targeted follow-up after routine `check --digest` section keeps `read`, `status`, and `validate` available for targeted follow-up rather than additional routine startup checks. For that `read` follow-up, run the installed doctor first as [Read and validate](#read-and-validate) requires for every `read`, then `node <setup-skill-root>/scripts/read.mjs --project-root <project-root>`; it returns the bounded projection: an accurate pending-artifact count, at most two artifact pointers, and an optional index pointer, not the complete artifact list. The cache identifies unlinked registered reports and sessions as historical records for targeted reading, not obsolete artifacts; reports may remain reusable evidence. It excludes `review_brief.md` from latest-report selection and does not read full reports; it does read current manuscript files, the coverage index, selected review jobs, and the backup index without reproducing their contents. Latest-file selection prefers a UTC timestamp at the start of the filename and falls back to modification time for undated files. Any project-validation or generation failure preserves the existing cache; report the failure instead of hand-writing a substitute.

For routine navigation, use `PROJECT_STATE.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories. Cache generation may scan those directories internally without emitting the list.

The manifest, tracker, and current evidence remain authoritative; the cache grants no approval and does not replace evidence validation, manuscript reading, or an operation gate. A passed generation-time check says nothing about later state drift. Recheck legacy queues and next-operation waits against the author's actual limits and current evidence on resume. Refresh the cache once after each logical shared-state operation, after state writes. Session notes count as state writes; at a transition or at a stopping point, run `set-pending.mjs ... --session-note-stdin --digest` (or `--session-note-file <path> [--cleanup-inputs] --digest`) so the timestamped session note (`sessions/<UTC>_<operation>.md`), `pending_action`, and `PROJECT_STATE.md` update in one invocation (when recovering an already-written session note, pass it in `--artifact` with `--digest`). For new literal edits awaiting a choice, use `--session-note-json` in place of the Markdown input per [Set pending](operations.md#set-pending). `decide-batch` refreshes the cache itself. Use standalone `project-digest.mjs` (`status --digest`) after operations that leave the refresh to the caller. At routine strategy start or resume, use `check --digest` instead of a separate `status --digest` call. Do not regenerate between individual commit-journal transitions. A refresh failure does not roll back completed state or manuscript writes.

Write session notes with [the `author-project` skill's `assets/session-note-template.md`](../assets/session-note-template.md), which defines the registered-path UTC filename and fixed fields. The latest session supplies its `- Active plan` and `- Next action` fields to the cache. An existing session without these fields yields `none recorded`; a legacy tracker `Next action` remains a fallback.
