# Shared evidence, findings, approvals, and state

Use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared names, contract values, and their boundaries.

## Task-based reading

Read the rows needed for the current task and their linked sections. Use bounded section reads when the required content is contiguous; when those ranges are noncontiguous, read this reference once in full unless the active strategy supplies an explicit bounded multi-section route naming every required section. Follow that strategy route for its branch. Direct operation and author-gate pointers may require additional sections.

| Task | Required sections |
|---|---|
| Writing a report | [Report envelope](#report-envelope); [Finding identity across reruns](#finding-identity-across-reruns); [Scope and input currency](#scope-and-input-currency); add [Coverage units and synthesis](#coverage-units-and-synthesis) when creating or reusing coverage units or a synthesis |
| Changing finding status | [Review brief and decision reuse](#review-brief-and-decision-reuse); [Living tracker](#living-tracker); [Author decision loop](#author-decision-loop); [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation) |
| Changing approval status | [Author approvals](#author-approvals); [Author decision loop](#author-decision-loop); [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation) |
| Propagating stale evidence | [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation); [Evidence reuse across skills](#evidence-reuse-across-skills); [Coverage units and synthesis](#coverage-units-and-synthesis) |
| Recording a stopping point | [Pending actions and session writes](#pending-actions-and-session-writes) |

## Report envelope

Use `<setup-skill-root>/assets/references/report-schema-v2.json` as the authoritative envelope contract and resolve its reference to `finding-schema-v2.json`. When using `scaffold-report.mjs --preset`, the CLI enforces the full report v2 and finding v2 JSON Schemas before publication, so read the full `report-schema-v2.json` / `finding-schema-v2.json` files only when omitting `--preset` or diagnosing a schema validation error. Do not infer v2 from the legacy `finding-schema.json`.

Write each report beneath the registered shared `reports/` path using an operation directory and a unique UTC-stamped filename. The scaffold accepts separate inputs and produces one immutable Markdown report:

- The body file supplies human-readable context and its `Language coverage` section without fenced code blocks.
- The envelope file supplies one JSON object and the executing `skill.name`. Without a preset, it supplies the other actual report v2 fields and findings. With `--preset`, it supplies `audit`, actual engine details and coverage notes, optional `report_id`, optional additional non-scope `inputs`, and optional `findings`; the CLI supplies `schema_version`, `stage`, manifest `language`, recorded current-scope SHA-256 inputs, and `scope_id` in `engine.notes`. When `envelope.report_id` is omitted and a valid `stage` (or `--preset`) is provided, `scaffold-report.mjs` auto-generates `<STAGE_UPPER>-<YYYYMMDDTHHMMSSZ>` from UTC `created_at`, adding `-002`, `-003`, … for same-second collisions. For both forms, the CLI fills `skill.version` from the executing skill's installed `SKILL.md` declaration.
- The CLI appends exactly one fenced `json` block containing the resolved report v2 object. The published report consists of the human-readable body followed by that block.

For example, a clean current-scope `intake` report with full English coverage can use these inputs:

Body:

  ```md
  # Intake

  ## Language coverage

  full (en)
  ```

Envelope:

```json
{
  "audit": "intake",
  "skill": { "name": "revise-fiction" },
  "engine": {
    "name": "conversational",
    "version": "unknown",
    "degraded": false,
    "notes": "execution=interactive; fallback=none; context=current-scope; mode=shared; operation_coverage=full; coverage=full (en)"
  }
}
```

When supplying findings in `envelope.findings`, each entry follows finding v2 (`severity`: `note`, `suggestion`, or `warning`; `confidence`: `deterministic` or `judgment`; optional `exemplar`):

```json
{
  "id": "DIAG-001",
  "audit": "diagnostics",
  "technique": "scene-causality",
  "severity": "suggestion",
  "location": {
    "file": "manuscript/1.md",
    "scope": "passage",
    "line": 12,
    "end_line": 15,
    "quote": "Exact verbatim manuscript excerpt"
  },
  "issue": "Concise explanation of the textual issue.",
  "recommendation": "Actionable editorial recommendation.",
  "confidence": "judgment"
}
```

`location.scope` constraints: `file` forbids `chapter`/`line`/`end_line`/`quote`; `chapter` requires `chapter` and forbids `line`/`end_line`; `line` requires `line` and forbids `end_line`; `passage` requires `quote` (with optional `line` and `end_line`, where `end_line` requires `line`).

Use `author-project scaffold-report` to assemble and validate the complete report before its create-only publication (pass `--record-findings` to publish and ingest a single report under one write lock). For a report over current-scope manuscript, supply `--preset <stage>` and `--scope-id <id>`; repeat `--input <path>` to select scope files or omit it to select all. The CLI supplies `findings: []` when that field is omitted for a clean report and resolves the declared skill version for every report. Adjust the example's identifiers, execution details, and coverage to the actual run. Do not hand-assemble the final envelope or manually append findings to the immutable result. The scaffold does not establish actual coverage, input currency, or synthesis dependencies.

Populate the actual v2 fields not supplied by the selected preset:

- `skill.name` identifies the executing skill. The CLI copies its declared version from the installed `SKILL.md` into `skill.version` and rejects a conflicting supplied version. Historical reports may retain `unversioned`; new scaffolded reports use the installed declaration.
- `stage` identifies the operation, not the orchestration skill that invoked it. Valid project operations are `intake`, `story-bible`, `draft-baseline`, `structure`, `characters`, `diagnostics`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, `current-scope-review`, and `final-review`.
- `language` is the BCP 47 tag of the evaluated text. Split reports when one tag cannot describe mixed coverage truthfully.
- `inputs` lists every manuscript, baseline, plan, or prior-report input with its available content hash or other truthful version. Current v3 manuscript scopes require SHA-256 hashes.
- `engine.name` is exactly `conversational` or `scriptorium`. Record the actual version or `unknown`, a truthful `degraded` boolean, and detailed notes containing the execution path, fallback, context profile, mode, and degradation.
- `engine.notes` also contains `scope_id=<id>` and `operation_coverage=full|partial|skipped`. For `characters`, `diagnostics`, and `current-scope-review`, add `subchecks=` followed by the actual checks covered. For new `current-scope-review` reports, add `review_mode=current-scope|request`; historical reports without that field retain current-scope semantics. Operation coverage is distinct from language coverage.
- Under `Language coverage`, mark each requested rule or category `full`, `partial`, or `skipped` with a reason. Repeat the concise language summary in `engine.notes` with the actual status, for example `Language coverage: full (zh-CN)` or `coverage=full`.
- Every finding has an uppercase audit-specific ID prefix and at least three digits, a nonempty `recommendation`, and the narrowest truthful `location.scope`. Do not invent a line or quotation for a broad issue.

Use `confidence: "judgment"` for editorial interpretation and `deterministic` only for direct code-detected evidence. Finding status is tracker state and is not a finding v2 property.

The scaffold runs the applicable report and evidence-semantic validation before writing and fails without a destination file. Run `node <setup-skill-root>/scripts/validate.mjs --report <report-path>` when an independent or historical report check is needed and retain the result in the session note. If the payload does not conform, record the operation as `blocked`; never emit a legacy payload as a substitute.

Reports are immutable while retained. Author decisions, stale marks, later locations, and rerun results go into the living tracker and new reports. Projects without bounded evidence retention preserve historical reports; bounded projects retire only unreferenced superseded reports after migrating finding identities into the tracker.

## Finding identity across reruns

Before dispatch, allocate the complete planned batch per prefix via `author-project next-finding-id`. Supply disjoint provisional ranges; never restart numbering or use fixed blocks. Recheck unused IDs before publication.

Within the same `stage` and finding `audit`, check tracker and prior reports by stable ID, then technique, file, quotation or overlapping passage and issue. Reuse the same issue's ID and original `technique` and `issue` (whitespace-normalized). If `stage` or finding `audit` differs, use a new ID and link the prior ID and decision in the report body. Give distinct issues new IDs even at the same location. For reviews apply [Review brief and decision reuse](#review-brief-and-decision-reuse).

A finding absent from an equivalent complete rerun becomes `stale`, not `resolved`, unless the author confirmed and the new text verifies the fix; record that status through `author-project` with `decide`. New findings enter as `open`.

## Review brief and decision reuse

After independent review observations return, the caller uses `author-project review-brief` to refresh the disposable `<paths.reports>/review_brief.md` from the tracker before matching findings:

  ```md
  # Review Brief

  - Updated: <UTC timestamp>
  - Tracker: <project-relative tracker path>

  ## Resolved decisions

  | Finding ID | Location | Decision reason | Current report |
  |---|---|---|---|

  ## Dismissed decisions

  | Finding ID | Location | Decision reason | Current report |
  |---|---|---|---|
  ```

The CLI includes every tracker row whose status is `resolved` or `dismissed`, preserving its actual location, decision reason, and report path without expanding it into a full finding or manuscript excerpt. If neither status has any rows, it states `No resolved or dismissed findings.` beneath both headings. Refresh the brief through the same CLI after relevant tracker changes, including after each finding decision recorded through `author-project` with `decide`. It validates the complete result before atomically replacing the brief; `node <setup-skill-root>/scripts/validate.mjs --review-brief <path> --tracker <tracker-path>` remains the independent check. The tracker remains authoritative; regenerate a missing or inconsistent brief rather than treating its contents as approval.

Reviewers, including the fresh reader, do not receive this brief. After independent observations return, before `scaffold-report` or ingestion, the caller checks each candidate against the tracker and linked reports: compare file, overlapping location or quotation (allow line shifts), underlying issue and prior decision reason. Location alone never establishes identity. Apply the identity rules above; retain new wording and evidence in the body.

Keep a `resolved` or `dismissed` status and its original reason on repeats; note reuse in the session without asking again. Request reconsideration only for a material change to the relevant passage, fact, dependency or issue; cite the prior decision and concrete change. A new report or paraphrase alone is insufficient. After ingestion, record an explicit reopening on that ID through `decide --status open`.

## Living tracker

After reconciling new observations with prior findings and decisions, run `author-project` with `record-findings` and the complete report set, including clean reports (or pass `--record-findings` to `scaffold-report.mjs` when publishing and ingesting a single new report under one write lock, rolling back the created report if ingestion fails). Under the shared write lock, the installed CLI atomically upserts finding rows and one Audit runs row per report. New IDs enter as `open`; a reused ID retains its status, author reason, and updated timestamp while its location and current report pointer change. Reimporting a report updates its existing audit run by report path instead of appending a duplicate. Preserve historical reports in the default mode and refresh the review brief when applicable. The CLI rejects duplicate report IDs, conflicting identities, and invalid Audit runs rows but does not replace semantic identity reconciliation. Manual insertion of finding rows and manual changes to the Findings or Audit runs table structure are recovery-only and require subsequent validation; normal report ingestion uses this finding batch upsert. An author decision on an existing finding row is not report ingestion; record it through `author-project` with `decide` as described below.

Use only these finding statuses:

| Status | Meaning |
|---|---|
| `open` | A current finding awaits an author decision or verified resolution |
| `resolved` | The author accepted a resolution and current evidence verifies it |
| `deferred` | The author chose to address it later; record the consequence |
| `dismissed` | The author judged it inapplicable or intentional; record the reason |
| `stale` | Its input or scope changed, or an equivalent rerun no longer observes it without verified resolution |

For each status change, record it on that one existing finding row through `author-project` with `decide`, supplying the exact lowercase status from the table above and the author's explicit decision or the stale reason:

```bash
node <setup-skill-root>/scripts/findings.mjs decide --manifest <project-root>/.author-toolkit/project.json --finding-id <ID> --status <status> --reason <decision-or-stale-reason> [--report <project-relative-path-of-the-current-immutable-report>] [--updated-at <UTC-timestamp>]
```

The transaction changes only that row's `Status`, `Updated` (current UTC time unless `--updated-at` supplies one), `Decision or stale reason` (the actual decision or stale reason), and, only when `--report` is given, `Current report` (project-relative path of the current immutable report); it never creates a row. A reason containing a pipe or backtick is stored in a code span; a reason that cannot round-trip through one tracker cell, such as a line break or a backslash immediately before its closing code-span delimiter, is an argument error (exit 2). Then run `node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>`, whose project validation includes the tracker check, refresh the review brief through `author-project` with `review-brief`, and record the decision in the session note. Keep historical report paths in the Audit runs table. Unknown future plot, an unwritten ending, and other open creative choices belong in baseline open questions; they become findings only when they cause a concrete problem in existing text.

## Author decision loop

Use this loop at every author gate. In `revise-draft` alone, local `diagnostics` findings are planning context by default: the active decision is the next operation. Carrying `open` findings into `revision-plan` implies no author decision; reserve per-item choices for concrete edit proposals.

1. Present the inventory or report. Choose one active decision by dependency and impact. A coherent scope or single-item proposal is one decision. A findings table or planned edit queue supplies context while only the selected item is active. When deciding multiple findings, mention once that the author can reply by ID with several decisions.
2. Show the active item's evidence, recommendation, and main tradeoff. End with one question.
3. Refine the proposal until the author explicitly decides; discussion alone does not advance the queue or approve work.
4. Record the decision and recheck dependencies. Keep unresolved findings `open`. While required decisions remain, present the next item, keep the operation `awaiting_author` and save the active item and remaining queue in `pending_action.reason` and the session note.
5. Finish required decisions and name the next operation. At a stable operation gate, mention a pause, `author-handoff` or an explicitly narrowed requested pass with named gaps when useful. Keep the same gates and report current-draft revision convergence only when verified.

Ask only for choices needed now. Keep nonblocking unknowns labeled as unknown instead of turning them into decision requests.

The author may select a different active item, explicitly request batch handling, or supply several decisions at once. Record each exact decision and its scope. Otherwise, each assistant turn has one active decision. Accepting a finding does not authorize a manuscript edit.

| Author decision on a finding | `findings.mjs decide --status` |
|---|---|
| Accept for later `revision-plan` | `open` |
| Defer | `deferred` |
| Reject / intentional / inapplicable | `dismissed` |
| Fix applied and verified by current evidence | `resolved` |

### Concrete edit proposals

When a planned batch, prose audit, AI-cleanup run, or revision request covers multiple concrete edit items, do not dump every rewrite at once or frame approval as a binary all-or-nothing choice:

- **One active edit item by default:** List the remaining planned or queued items briefly as context without drafting all rewrites up front, and present only the active edit item's concrete candidate, local context, and tradeoff. Put the active edit item and remaining queue in `pending_action.reason` and the session note.
- **Explicit three-way choices:** For the active edit item (and for each numbered item when the author explicitly requests batch handling), present three explicit choices rather than a binary approve/reject prompt: **accept** this candidate, **revise / rewrite with feedback** (stay on the active item, rewrite from the author's direction, repeat the context-fit check, and re-present before advancing), or **reject / defer** (exclude this item without blocking other items, recording the finding disposition as `dismissed` or `deferred` through `author-project` with `decide` or splitting it into a deferred sub-batch).
- **Partial acceptance, rejection, and batch splitting:** Allow the author to accept some items, request rewrites for others, and reject or defer the rest across turns or in one reply. Update the candidate content to include only accepted items, record rejected or deferred finding decisions or split sub-batches, and surface any cross-item dependency conflict before requesting final write approval.
- **Separate content selection from final exact edit approval:** Accepting an individual edit item selects its candidate wording; it does not authorize a manuscript write while other items remain undecided or uncombined. After item selection finishes for a write batch, combine only the accepted edits into the exact file candidate, complete the combined context-fit replacement read, and then request one explicit `edit` approval for the exact resulting operation, scope, paths, actions, and input versions (or record a deferred / no-edit outcome when every item is rejected or deferred).

## Author approvals

Use the shared `## Approvals` table for edit, restore, plan, story-bible, scope, prose-override, and prose-risk decisions. Automatic `draft-baseline` updates create no approval rows. Preserve historical baseline decisions, edit approvals and receipts; unverified approvals retain their recovery and execution gates. Record `Approval ID`, `Type`, `Operation`, `Scope ID`, `Paths`, `Status`, `Reason`, and `Updated`. Approval IDs use an uppercase prefix and at least three digits. Status is `approved`, `deferred`, `cancelled`, or `superseded`. Only `edit` and `restore` approvals authorize writes and receive execution evidence. Plan, baseline, story-bible, scope, and override approvals record decisions; they do not authorize a write or supply a write backup identity.

For revision strategies, initial and later target-scope confirmations use only `record-scope` with `status: confirmed`; do not add `scope` rows to `## Approvals` for them. Creation acceptance instead requires a manuscript `edit` approval and a separate `scope` approval for the publication scope under `write-fiction`. In both cases, `record-scope` changes only the manifest and never adds an approval row.

Plan approval selects intended work, and per-item content selection chooses accepted candidates within a batch; neither authorizes a write. Before each write, combine only the accepted edits, complete the combined context-fit replacement read, and obtain a separate `edit` approval for its actual operation, exact paths, actions, and input versions. When partial acceptance, rejection, or batch splitting reduces or divides a planned batch, bind the `edit` approval only to the accepted sub-batch and record rejected or deferred items separately rather than forcing approval of the original whole batch. Use the operation that owns the write, such as `chapter-revision` or `story-bible`, rather than `revision-plan`; one plan does not combine later writes under its approval ID. Keep a plan's approved file scope and its exact write batches distinct. Link every write backup record to its `edit` approval ID. A structural or input change supersedes an affected override; record the supersession rather than deleting history. Legacy v2 overrides remain `deferred` until the author confirms them on resume.

After approval and backup, run `author-project` with `complete-write` to publish exact approved content and generate its evidence-linked execution receipt in one invocation. Keep the approval status `approved`; the execution receipt proves completion. A completed restoration record supplies the corresponding evidence for a restore approval. A backup or safety backup alone proves only pre-write preservation.

## Scope and input currency

A scope records its ID, description, `proposed` or `confirmed` status, ordered file paths and SHA-256 hashes, exclusions, and creation time. Reports, findings, plan batches, approvals, and reviews reference the applicable `scope_id`.

Only the author can confirm a new scope or expand an existing one. New chapters do not silently extend old reports. Reuse unchanged evidence by its actual operation and input versions, and create new coverage for added or affected text. Before every manuscript write, recompute the hashes; if they differ, stop and reconcile the scope and stale evidence instead of overwriting newer work.

## Stale propagation

Apply stale state to the smallest affected dependency set. Keep old reports readable as historical evidence in the default preserved mode. Bounded mode retires only unreferenced stale evidence through the retention transaction.

| Change | Evidence to mark stale |
|---|---|
| Sentence wording, punctuation, or formatting with no fact or structural change | Prose and AI-cleanup results for the affected text, plus reviews covering that text |
| `draft-baseline.md` path or hash changes, even with no meaning change | Every report, coverage unit, synthesis, plan and review depending on the previous version; recheck findings and downstream dependencies |
| Copy edits to a Story Bible or plan with no meaning change | Reviews that used the edited artifact; reuse other audits only with matching inputs and dependencies |
| Plot event, beat order, chapter order, ending, POV strategy, or other structural fact | Structure and diagnostics, revision plan, affected chapter revision and downstream prose/AI results, reviews, and affected character evidence |
| Character want, need, wound, lie, arc, relationship, voice rule, knowledge state, timeline fact, or world rule | Characters, revision plan, affected chapter revision and downstream prose/AI results, reviews, and structural evidence when a beat changes |
| Manuscript files added, removed, replaced, or reordered | Intake and every audit whose scope or reading order changed, plus affected reviews |
| Approved plan action or priority change | Affected unexecuted batches and downstream results, plus reviews that used the plan |

Record each stale reason with the changed path and decision, edit batch or derived evidence version; mark an affected tracker finding `stale` through `author-project` with `decide`. Old evidence keeps its original scope; it never expands silently.

## Evidence reuse across skills

`write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and `revise-request` share this evidence at stable operation gates. Switching requires the author's exact command, does not reset state or resume pending writes, and does not waive the selected entry's scope or current-draft revision convergence gate. Reuse evidence by operation, scope, input versions, subchecks, and dependency state rather than by report title. Creation evidence does not satisfy `chapter-revision`, and creation operations remain outside report v2 `stage`.

- Story Bible can supply facts to draft-baseline and creation planning, but the current manuscript still needs its requested coverage. Draft-baseline with unknown foundation fields cannot satisfy Story Bible.
- Full-book structure can supply local leads, but does not replace scene-level diagnostics. Local diagnostics cannot satisfy full-book landmark coverage.
- Character reports reuse only the subchecks actually covered. Continuity with the same scope and inputs can transfer directly; current-arc-only evidence is partial for a full-arc gate.
- Revision plans, chapter revisions, prose, and AI cleanup transfer when their operations, scopes, inputs, approvals, and coverage match. Creation batches and milestone evidence retain their own operation identity.
- Final review can satisfy current-scope review when it covers the same scope and checks. Current-scope review and milestone review never satisfy final review.

## Coverage units and synthesis

Store reusable coverage units and the living coverage index beneath the registered `paths.reports` directory, using the installed artifact contracts. A coverage unit records its source report, operation, original scope, exact paths and hashes, subchecks, dependencies, and actual coverage. Reuse only a full local coverage unit whose source-report identity, operation, paths and hashes, requested subchecks, and dependencies all match. Its original scope remains unchanged for provenance; a composed coverage index and new synthesis use the target scope. Partial, skipped, or stale coverage units and synthesis units are not reusable.

A changed input invalidates only affected local units and their dependents; unrelated unchanged units can remain current. Reevaluate every applicable volume, phase, current-scope, or whole-book synthesis whenever its text, membership, reading order, dependencies, or child coverage changes. Record a new synthesis report for the current inputs. Never extend an old whole-book synthesis to a new scope because its local units still match.

Chunk reports and their syntheses retain report v2 and finding v2. Creation operations remain outside report v2 `stage`; their batches, commit journals, story state, review jobs, and reader state use their own artifact contracts rather than masquerading as revision evidence. Review jobs and fresh-reader continuity also require their own same-scope evidence. Composed local units from another scope never replace actual reading of the target scope or an unbroken fresh reviewer chain.

## Current-draft revision convergence

For a confirmed target scope, the target scope has reached current-draft revision convergence only when all of these conditions hold after the latest manuscript change:

- Intake and draft-baseline identify the target scope's current ordered paths, hashes, exclusions, and labeled facts and unknowns.
- Diagnostics, characters, prose, and AI cleanup have current full local coverage units for every target-scope path and each subcheck applicable to its language and the requested pass, with a composed coverage index and new full-target synthesis for every affected operation. Unchanged local units may come from a previous scope only under the reuse rules above.
- Revision-plan and chapter-revision cover every accepted finding through an executed approved batch, an explicit deferral, or the recorded no-edit skip for the requested pass.
- Every current finding has an author decision. Deferred and dismissed findings remain visible; no open finding, stale required evidence, missing synthesis, or approved but unexecuted edit remains.
- The full-target current-scope review completes intent, standards, and fresh-reader coverage over the same target scope after the latest edits, including every required unit and applicable synthesis. Its findings have entered the same decision and, when accepted, revision loop.

Partial, skipped, or degraded requested applicable coverage prevents current-draft revision convergence unless the author explicitly narrows the requested pass; identify that narrowed requested pass and its gaps instead. Inapplicable whole-book or language-specific checks may remain explicitly `skipped` with their reasons; a skipped coverage unit cannot be reused as a full local coverage unit. A completed creation batch, chapter review, or diagnostic pass alone does not establish current-draft revision convergence. Recompute this state from current evidence at each resume rather than storing a standalone flag for this state.

Use `author-project status` with the target scope ID and `--require-execution` for the mechanical execution check every time the strategy determines or claims this state, including at a final gate and on resume. Run it with the previous scope ID before entering `revise-increment` and with the base scope ID before entering `write-fiction`, `revise-fiction`, or `revise-request`. Every approved edit or restore approval in that scope must have execution evidence; any `unverified` result prevents current-draft revision convergence, while an unrelated historical scope does not. A legacy approval without a reconciled receipt remains unverified rather than being inferred as executed from its backup.

On a nonzero strict result, do not claim the state, enter a strategy that requires it, or rely on a recorded statement of current-draft revision convergence. Record the affected operation as `blocked` with the selected scope, unverified approval count, and failed command, and report the strict execution failure separately from other evidence conditions. Preserve each approval as `approved` and `unverified`; neither an ordinary status success nor a `current-scope-review` operation establishes current-draft revision convergence. Run `preflight.mjs --project-root <project-root> --scope-id <scope-id> --diagnose --json` once to audit recovery without writing. Its `execution_recovery` result discovers project-local JSON evidence, previews reconciliation through the same validation as `reconcile-executions`, and separates reconcilable approvals from unsupported unverified approvals. Reconcile a legacy receipt only from preserved post-write evidence that establishes the exact completed batch and output hashes; keep unsupported approvals unverified. The audit establishes neither execution completion nor the other conditions of that state.

If `reconcilable_count` is positive, preview and apply those named evidence files through `reconcile-executions`, then repeat strict status and the remaining conditions of that state. If it is zero and unverified approvals remain, stop repeating reconciliation. Present one author decision: locate additional preserved post-write evidence and rerun the audit, or end recovery for that scope with current-draft revision convergence explicitly not established. Record the decision and audit counts in the pending action and session, retaining `blocked` while no author decision is active and `awaiting_author` while the decision is open. A new scope, baseline, revision pass, request, or narrowed pass does not remove or waive this historical execution blocker; preserve every approval and the project-wide backup gate. An active creation batch's, full-book revision's, increment's, or request's own approved changes may stale its verified previous or base scope without rerunning that historical entry gate, but every new target-scope check for that state still requires strict status.

## Pending actions and session writes

In bounded projects, retain only the latest completed summary per operation after its replacement validates; keep unresolved, interrupted, and recovery-linked sessions. Never infer this cleanup from manuscript approval.

The neutral manifest stores only the current scope and an optional shared pending action. A pending action records `operation`, `status`, `scope_id`, `reason`, `artifacts`, optional `artifact_index`, and `updated_at`; status is `in_progress`, `awaiting_author`, or `blocked`. It does not record which orchestration skill created it. Use `author-project set-pending` to retain at most eight inline artifacts and put longer complete lists in the linked pending artifact index. Legacy longer inline lists without an index remain valid.

At each stop, update each tracker table for which the operation supplies an applicable record (a finding decision through `author-project` with `decide`), then run `author-project` `set-pending --session-note-stdin --digest` (piping strict non-empty UTF-8 content shaped from [`author-project`'s `assets/session-note-template.md`](../../author-project/assets/session-note-template.md)) or `set-pending --session-note-file <file> [--cleanup-inputs] --digest` to create the timestamped session note (`sessions/<UTC>_<operation>.md`), register it in `artifacts`, update `pending_action`, and refresh `PROJECT_STATE.md` in one invocation (when recovering an already-written session note, pass it in `--artifact` with `--digest`). A proposed scope or pending author decision alone does not create a tracker row; leave the tracker unchanged when the operation supplies no other applicable record. The manifest stores the current scope and pending action, and the session note records the stopping point. Follow `author-project`'s navigation-cache contract for standalone cache refreshes when `set-pending` is not run. On resume, rederive gates from current evidence rather than treating a pending action as permission to write. Read-only work may continue with an unrelated pending decision; reconcile conflicting writes first.

Do not duplicate the manifest's current scope or pending action in the tracker or session note; follow `author-project`'s state and preservation contract for these fields.

## Standalone work

Standalone use of underlying skills has no effect on shared project state. Incorporate a standalone artifact only after the author explicitly requests it. Preserve the original output, create a new immutable v2 report when needed, continue finding IDs where identity matches, and record the decision in the shared tracker and session note.
