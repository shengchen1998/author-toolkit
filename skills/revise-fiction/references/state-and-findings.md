# Shared evidence, findings, approvals, and state

Use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared names, contract values, and their boundaries.

## Task-based reading

Read the applicable rows and linked sections. Use bounded reads for contiguous ranges; when those ranges are noncontiguous, read this reference once in full unless the active strategy supplies an explicit bounded multi-section route naming every required section. Follow additional operation and author-gate pointers as needed.

| Task | Required sections |
|---|---|
| Writing a report | [Report envelope](#report-envelope); [Finding identity across reruns](#finding-identity-across-reruns); [Scope and input currency](#scope-and-input-currency); add [Coverage units and synthesis](#coverage-units-and-synthesis) when creating or reusing coverage units or a synthesis |
| Changing finding status | [Review brief and decision reuse](#review-brief-and-decision-reuse); [Living tracker](#living-tracker); [Author decision loop](#author-decision-loop); [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation) |
| Changing approval status | [Author approvals](#author-approvals); [Author decision loop](#author-decision-loop); [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation) |
| Propagating stale evidence | [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation); [Evidence reuse across skills](#evidence-reuse-across-skills); [Coverage units and synthesis](#coverage-units-and-synthesis) |
| Starting, resuming or advancing | [Author decision loop](#author-decision-loop); [Pending actions and session writes](#pending-actions-and-session-writes) |
| Recording a stopping point | [Pending actions and session writes](#pending-actions-and-session-writes) |

## Report envelope

Use `<setup-skill-root>/assets/references/report-schema-v2.json` as the authoritative envelope contract and resolve its reference to `finding-schema-v2.json`. When using `scaffold-report.mjs --preset`, the CLI enforces the full report v2 and finding v2 JSON Schemas before publication, so read the full `report-schema-v2.json` / `finding-schema-v2.json` files only when omitting `--preset` or diagnosing a schema validation error. Do not infer v2 from the legacy `finding-schema.json`.

Write each report beneath the registered shared `reports/` path using an operation directory and a unique UTC-stamped filename. The scaffold accepts separate inputs and produces one immutable Markdown report:

- The body file supplies human-readable context and its `Language coverage` section without fenced code blocks.
- The envelope file supplies one JSON object and the executing `skill.name`. Without a preset, it supplies the other actual report v2 fields and findings. With `--preset`, it supplies `audit`, actual engine details and coverage notes, optional `report_id`, optional additional non-scope `inputs`, and optional `findings`; the CLI supplies `schema_version`, `stage`, manifest `language` by default (an `und` project accepts an explicit English or Chinese tag for `--preset prose`), recorded current-scope SHA-256 inputs, and `scope_id` in `engine.notes`. When `envelope.report_id` is omitted and a valid `stage` (or `--preset`) is provided, `scaffold-report.mjs` auto-generates `<STAGE_UPPER>-<YYYYMMDDTHHMMSSZ>` from UTC `created_at`, adding `-002`, `-003`, … for same-second collisions. For both forms, the CLI fills `skill.version` from the executing skill's installed `SKILL.md` declaration.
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

For single reports, add `--reuse-finding-id <ID>` to `scaffold-report --record-findings` for each reconciled repeat. Omit both `technique` and `issue` for each named ID. Supply the current location and all other required fields. Keep new wording, evidence and disagreements in the body by ID. On missing or conflicting history, reconcile before retrying.

An undecided finding absent from an equivalent complete rerun becomes `stale`, not `resolved`. Preserve its prior reason when marking it stale. Retain author decisions; `resolved` requires an accepted fix verified against the new text. New findings enter as `open`.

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

For each review, follow [Reports and findings](../../author-review/references/chunked-review.md#reports-and-findings). Keep the original reviewer envelope intact for `--review-draft`. In `--review-dispositions` account for every observation, including partial recurrences. Compare the actual remaining problem with the prior decision. A matching ID suffix or passage cannot justify exclusion. Retain a still-supported repeat with current evidence, or give a distinct remaining issue a new ID linked to the earlier decision. An exclusion reason records editorial judgment only.

Keep a `resolved` or `dismissed` status and its original reason on repeats. Preserve deferrals. Note reuse without asking again. Request reconsideration only for a material change that requires a creative choice; cite the prior decision and concrete change. A new report or paraphrase alone is insufficient. After ingestion, record an explicit reopening on that ID through `decide --status open` only if the author chose it.

## Living tracker

Reconcile identities and prior decisions first. Ingest every report, including clean ones, via `author-project record-findings` or `scaffold-report.mjs --record-findings` for single-report publication. The CLI atomically upserts findings and one Audit runs row per report path. New IDs enter as `open`; reused IDs retain status, reason and timestamp while location and current report may change. Refresh the review brief when applicable. Manual insertion of findings and manual table changes are recovery-only and require validation. For affected `stale` IDs after ingestion or on resume, apply [Revalidating stale findings](#revalidating-stale-findings) before dependent gates. Plan inclusion alone never triggers `decide`.

Use only these finding statuses:

| Status | Meaning |
|---|---|
| `open` | A current finding awaits an author decision or verified resolution |
| `resolved` | The author accepted a resolution and current evidence verifies it |
| `deferred` | The author chose to address it later; record the consequence |
| `dismissed` | The author judged it inapplicable or intentional; record the reason |
| `stale` | Its input or scope changed, or an equivalent rerun no longer observes it without verified resolution |

Use `author-project` with `decide` on one existing row for an explicit author decision, invalidation or verified restoration of an undecided finding:

```bash
node <setup-skill-root>/scripts/findings.mjs decide --manifest <project-root>/.author-toolkit/project.json --finding-id <ID> --status <status> --reason <decision-or-evidence-reason> [--report <project-relative-path-of-the-current-immutable-report>] [--updated-at <UTC-timestamp>]
```

Use the exact lowercase status and a reason that fits one tracker cell. The transaction updates only `Status`, `Updated`, `Decision or stale reason` and, with `--report`, `Current report`. Then run `node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>`, refresh `review-brief` and log evidence under `Work performed` or decisions under `Author decisions` in the session note. Keep historical report paths in Audit runs. Unknown future plot and unwritten endings belong in baseline open questions unless they cause a concrete issue in existing text.

## Revalidating stale findings

After ingestion or on resume, reconcile `stale` IDs against current evidence before planning, evidence or plan reuse, a no-edit skip, stability checks or current-draft revision convergence. Limit this check to findings relevant to the authorized work. Ingestion preserves status even when it updates `Current report`.

1. Verify that a current immutable report actually observes the same ID and issue. Check `stage`, finding `audit`, normalized technique and issue, location and context, target scope, paths, hashes, requested subchecks and dependencies. For reused local coverage verify the unit and source report against the target. An absent issue or outdated evidence cannot restore `open`.
2. Check prior tracker reasons, linked reports and session history. Preserve every author decision, including acceptance for later work and deferral. Reopening a decided finding requires an explicit author decision. If evidence or decision history conflicts or provenance is uncertain, reconcile first; block dependent work, skips, stability and current-draft revision convergence while unresolved.
3. Only for a verified recurrence on a previously undecided `stale` row, recheck that row and automatically run `findings.mjs decide --manifest <manifest> --finding-id <ID> --status open --report <current-report> --reason <evidence-reason>`. Cite the current scope, report and versions and the prior invalidation. Follow [Recording finding decisions](../../author-project/references/operations.md#recording-finding-decisions) for validation and brief refresh. Log this evidence update under `Work performed`, not `Author decisions`. Include the same ID in applicable planning; it remains undecided.

## Author decision loop

The agent owns analysis and derived artifacts; the author owns creative intent and changes to it.

**Author-facing replies:** Use natural language. Give only what the author needs to understand the result, decide or act. Surface material limits, risks and blockers. Keep full records of validation, scope, versions, approvals, backups, coverage, evidence and sessions; preserve machine output. Show technical details only on request or as needed to resolve an exception. Combine useful progress updates; skip routine or repeated ones. End with the result when no action is needed, otherwise with the current question or options. Append no queue or invocation summary.

On entry, resume, every transition and after each decision:

1. Recheck request, limits, scope, inputs, dependencies, evidence and approvals. Reconcile interruptions and legacy waits; preserve decisions and pauses. Resume the first unfinished authorized step without replaying prompts or republishing current work.
2. Automatically run, verify and rebuild authorized work from available inputs, including analysis, reports, coverage, synthesis and plan drafts. Pass each evidence gate, [save progress](#pending-actions-and-session-writes) and advance in the same turn. Respect narrower requests and pauses. End analysis-only work with results and gaps. Never start another user entry.
3. Ask only for a creative choice, concrete manuscript candidate review, scope confirmation or change, or another explicit authorization (including `writing-plan`, staging, Story Bible changes, writes, creation acceptance and restores). Keep nonblocking unknowns labeled as unknown. Choose by dependency and impact; ask one question with relevant evidence and tradeoffs. A coherent scope or single-item proposal is one decision.
4. Record each explicit decision and scope; discussion alone does not advance the queue or approve work. Return to step 1. The author may switch items or explicitly request batch handling. For batches, mention once before the options that the author can reply by ID with several decisions.

### Findings and planning

Before planning, reuse or skips, match tracker IDs to current reports or reusable coverage. For affected `stale` IDs apply [Revalidating stale findings](#revalidating-stale-findings). In every revision strategy, automatically include all relevant current in-scope `open` findings (including `structure`, `diagnostics` and `characters`), accepted work and confirmed requests in `revision-plan`. Any such open finding, missing required evidence or outstanding edit precludes a no-edit skip.

For new or resumed `revision-plan` work, apply [Revision plan transition](#revision-plan-transition) before adoption, reuse or sending a plan for intent and consistency review. Automatically adopt the verified revision plan, including batch order and file selection within the confirmed scope and authorized work. Record it under `Work performed` without requesting plan or file approval or creating a `plan` approval row. Adoption neither accepts findings nor authorizes edits. Planning leaves `open` findings unchanged without `decide`.

Apply the table only to explicit author decisions; an accepted fix stays `open` until applied and verified. Open findings block current-draft revision convergence.

| Author decision on a finding | `findings.mjs decide --status` |
|---|---|
| Accept for later `revision-plan` | `open` |
| Defer | `deferred` |
| Reject / intentional / inapplicable | `dismissed` |
| Fix applied and verified by current evidence | `resolved` |

### Concrete edit proposals

For manuscript revision, apply `<setup-skill-root>/assets/references/context-fit.md` and the [Revision write gate](#revision-write-gate) before presenting even one edit or resuming a selection. Default to one active item; draft other candidates only as needed. Record the active item and queue internally in `pending_action.reason` and the session note.

For a single candidate and each item in an author-requested batch, including on resume and after feedback, present in order:

1. **Short title:** Locate the change; include candidate, finding or batch IDs when helpful.
2. **Issue first:** Read each linked finding's `issue` by ID from the tracker's `Current report` after verifying it is current evidence. Explain the specific problem and its effect in the author's language; preserve cause and effect even when paraphrasing. An ID, edit action or benefit cannot replace this. Omit a separate recommendation when the fix is obvious; retain `recommendation` in the report.
3. **Compare** the verbatim original text and exact candidate. Give a concrete result of reading it in context (repetition, continuity or flow into the next paragraph), then the tradeoff: what improves and what might be lost.
4. **End with three choices:** Accept C1 — write this exact change directly if the combined checks pass / Revise with feedback / Reject or defer. Use the actual candidate and author's language. This accept option is the conditional write notice before the decision.

After feedback repeat the context-fit check and re-present. Rejecting wording alone leaves the finding open. Record explicit finding rejection or deferral as `dismissed` or `deferred` through `author-project` with `decide`; split off edit-only deferrals. Support partial acceptance and batch splitting. Combine only the accepted edits. Surface dependency conflicts. If none are accepted, record the outcome without approval or write.

## Revision plan transition

- Use the [plan template](../assets/revision-plan-template.md). Check which baselines the strategy and evidence require, including the Story Bible for `revise-fiction` and `draft-baseline.md` for `revise-draft`. An empty Story Bible template supplies no intent. Verify baseline currency, other dependencies, finding mappings, split boundaries and whether each intended change still describes the actual target. Match decisions to session items and approvals.
- For row changes use `node <setup-skill-root>/scripts/revision-plan.mjs patch --project-root <project-root> --plan <relative-path> --plan-id <new-id> --revised-at <UTC> --section 'Finding actions' --id STRUCT-001 --set 'Author decision=…'`. Use exact headings, IDs and columns. Record only actual decisions and write IDs. Save stdout as a new `<new-id>.md`. After input changes, recheck affected evidence and batches before entering new versions. `patch` preserves input versions.
- Before adoption, reuse or handoff for intent and consistency review, require `valid: true` from `node <setup-skill-root>/scripts/revision-plan.mjs verify --project-root <project-root> --plan <relative-path>` on the final file. Reconcile errors against current inputs, tracker, backups and execution receipts and recheck. For historical or custom formats, preserve the original. Only the [Revision write gate](#revision-write-gate) governs manuscript writes.
- For older template tables, `verify --historical` checks records for the stated scope only. `records_valid` cannot establish current identity or inputs. For reuse, rebuild from verified evidence in a new template file and pass default `verify`.
- On resume, treat a legacy `revision-plan` wait for plan, batch or file approval as history. Honor explicit limits, pauses and decisions. Recheck scope, input versions, dependencies and finding mappings; reuse a current plan or rebuild affected batches automatically. Resume at the first unfinished authorized item. Preserve historical approvals.
- For plan-only work, deliver the plan and end. For revision, link the plan with `set-pending --operation chapter-revision --status in_progress --session-note-stdin --digest` and present the first ready [concrete edit proposal](#concrete-edit-proposals) in the same turn. Ask about a creative conflict or scope change only when it blocks the next item. Keep independent items moving.

## Revision write gate

Only for `chapter-revision`, `prose` and `ai-cleanup` in `revise-fiction`, `revise-draft`, `revise-increment` and `revise-request`, including direct entries and narrowed requested passes:

- **Label each new proposal.** Check the latest session and approvals for the book's highest assigned `C` number. If missing, recover it from prior sessions and decisions. Use the next number for each new item, including author insertions, rewrites and merged alternatives. Link replaced items and preserve their decisions. Never reuse rejected, deferred or superseded numbers. Carry the highest number forward in `Work performed` on every later session note. Combining unchanged accepted items for publication preserves each label.
- **Identify each version.** Before asking, save the verbatim original and proposed text per labeled item with the binding below in a create-only session note. Use the returned `session_note.path` plus `#C<number>` for that item, e.g. `sessions/2026-01-18T090000Z-002_prose.md#C5`. Cite it in `Author decisions` when answered. Carry outstanding proposal and decision note paths via `--artifact` until resolved.
- **Literal manuscript `modify` items.** Under the single `Work performed` field, indent each `- Candidate C5 {"scope_id":"…","files":[…]}` line with exactly two spaces outside code fences. Use `node <setup-skill-root>/scripts/prepare-edit-batch.mjs --help`. Before presentation run `--preview [--context N]` for that reference alone. Read the exact replacement in the scene and check dependencies even when the excerpt looks sufficient. Read beyond any truncation.
- **On resume**, read those notes and approval history. Reuse a reference only for the unchanged item and input version. Reconcile legacy labels by exact text, scope, versions and decision evidence. If a reused label remains ambiguous, present the affected change under a fresh label for explicit acceptance before writing.

1. **Before the decision**, follow [Concrete edit proposals](#concrete-edit-proposals). Make each exact change and its scope recognizable by passage, chapter or file. Identify affected paths and actions when needed to distinguish targets or explain risk. Put conditional write authorization in the accept option itself (e.g. “接受 C1，检查通过后直接写入 / 按反馈修改 / 拒绝或推迟”), without a separate preamble. Adapt it for a requested final check or pause: writing must wait. Internally bind each candidate to its operation, confirmed scope, exact paths, actions and input versions before asking. Save the binding, notice, candidate ID, exact version shown, limits, pauses and requested checks in the session note; link each explicit decision to that record. Keep the exact candidate or a durable, versioned reference while pending.
2. **Before approval**, assemble only explicitly accepted edits against the same inputs. For literal edits run `prepare-edit-batch.mjs --output` with the operation and accepted `candidates` references. For legacy text only, reconcile each item first, then supply `files` grouped by path with each accepted `input_sha256` and compare the generated `content` against the accepted text. Reuse its returned `path` as `--batch` for backup and publication only after approval. Perform the combined context-fit replacement read even for a single item or split sub-batch. Require an exact match to the accepted changes, current versions and dependencies, no conflict or unresolved intent, no expansion of the authorized scope, work set or review boundary, and no outstanding pause or requested final check. Never add bridging text silently.
3. **On exceptions**, stop the affected write. Honor a pause; show the exact combined result for a requested final check and obtain explicit approval. Resolve ambiguity, overlap, dependency conflicts, new intent or changed boundaries with the author. On input drift, block and reconcile first. Recheck and re-present any new wording or changed candidate, paths, actions or versions for explicit acceptance; repeat the combined check. A finding decision, plan, `continue`, silence or legacy selection without write authorization is insufficient. On resume, require evidence of the exact informed decisions or obtain fresh explicit approval. For an interrupted write, inspect approvals, backups, evidence, receipts and scope first; follow [Execution recovery and reconciliation](../../author-project/references/operations.md#execution-recovery-and-reconciliation) before any new approval or publication. Reuse an existing matching approval and backup; never duplicate them or republish completed work.
4. **On success**, derive one exact `edit` approval from the author's explicit decisions without a second prompt. Apply [Author approvals](#author-approvals). Use `author-project` in order: `record-approval` citing the decisions in `Reason` by session path and item for all and only the accepted items in this batch, `record-backup` for every affected file, then `complete-write` for that exact batch. Stop on any failure. Follow [Revision scope after edits](../../author-project/references/operations.md#revision-scope-after-edits) before dependent work. Recheck affected evidence and remaining candidates before advancing.

## Author approvals

Use the shared `## Approvals` table for edit, restore, plan, story-bible, scope, prose-override, and prose-risk decisions. Automatic `draft-baseline` updates create no approval rows. Preserve historical baseline decisions, edit approvals and receipts; unverified approvals retain their recovery and execution gates. Record `Approval ID`, `Type`, `Operation`, `Scope ID`, `Paths`, `Status`, `Reason`, and `Updated`. Approval IDs use an uppercase prefix and at least three digits. Status is `approved`, `deferred`, `cancelled`, or `superseded`. Only `edit` and `restore` approvals authorize writes and receive execution evidence. Plan, baseline, story-bible, scope, and override approvals record decisions; they do not authorize a write or supply a write backup identity.

For revision, use explicit author confirmation and `record-scope` for initial and changed scopes. Only a verified version-only refresh of the same confirmed scope may carry confirmation forward via [Revision scope after edits](../../author-project/references/operations.md#revision-scope-after-edits). Neither case adds `scope` rows to `## Approvals`. For `write-fiction`, use `plan` for `writing-plan` staging decisions; creation acceptance requires manuscript `edit` and separate publication `scope` approvals. Story Bible changes require author confirmation and separate exact `story-bible` edit approval. Restores require separate explicit approval and a safety backup. Standalone skills retain their own rules.

Bind each `edit` approval to the applicable scope and the write's actual operation, exact paths, actions, and input versions. For manuscript revision, apply the [Revision write gate](#revision-write-gate) and bind the `edit` approval only to the accepted sub-batch; keep rejected or deferred items separate. Automatic plan adoption never authorizes edits. Link every write backup record to its `edit` approval ID. A structural or input change supersedes an affected override; record the supersession rather than deleting history. Legacy v2 overrides remain `deferred` until the author confirms them on resume.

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
| Revision plan action or priority change | Affected unexecuted batches and downstream results, plus reviews that used the plan |

Record the changed path and decision, edit batch or derived evidence version. For affected undecided findings use `decide --status stale` with that evidence reason; this records invalidation, not an author decision. Preserve prior decisions and reasons when evidence goes stale. Recheck affected findings against new evidence before planning or reuse. Old evidence keeps its original scope.

## Evidence reuse across skills

`write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and `revise-request` share this evidence at stable operation gates. Switching requires the author's exact command, does not reset state or resume pending writes, and does not waive the selected entry's scope or current-draft revision convergence gate. Reuse evidence by operation, scope, input versions, subchecks, and dependency state rather than by report title. Creation evidence does not satisfy `chapter-revision`, and creation operations remain outside report v2 `stage`.

- Story Bible can supply facts to draft-baseline and creation planning, but the current manuscript still needs its requested coverage. Draft-baseline with unknown foundation fields cannot satisfy Story Bible.
- Full-book structure can supply local leads, but does not replace scene-level diagnostics. Local diagnostics cannot satisfy full-book landmark coverage.
- Character reports reuse only the subchecks actually covered. Continuity with the same scope and inputs can transfer directly; current-arc-only evidence is partial for a full-arc gate.
- Revision plans, chapter revisions, prose, and AI cleanup transfer when their operations, scopes, inputs, approvals, and coverage match. Creation batches and milestone evidence retain their own operation identity.
- Final review can satisfy current-scope review when it covers the same scope and checks. Current-scope review and milestone review never satisfy final review.

## Coverage units and synthesis

Store reusable coverage units and the living coverage index beneath the registered `paths.reports` directory, using the installed artifact contracts. A coverage unit records its source report, operation, original scope, exact paths and hashes, subchecks, dependencies, and actual coverage. Reuse only a full local coverage unit whose source-report identity, operation, paths and hashes, requested subchecks, and dependencies all match. Its original scope remains unchanged for provenance; a composed coverage index and new synthesis use the target scope. Partial, skipped, or stale coverage units and synthesis units are not reusable.

For `prose` use [Shared audit continuation](../../prose-mechanics/SKILL.md#shared-audit-continuation) for report identity, recovery and synthesis selection. A changed input invalidates only affected local units and their dependents; unrelated unchanged units can remain current. Reevaluate every applicable volume, phase, current-scope, or whole-book synthesis whenever its text, membership, reading order, dependencies, or child coverage changes. Record a new synthesis report for the current inputs. Never extend an old whole-book synthesis to a new scope because its local units still match.

Chunk reports and their syntheses retain report v2 and finding v2. Creation operations remain outside report v2 `stage`; their batches, commit journals, story state, review jobs, and reader state use their own artifact contracts rather than masquerading as revision evidence. Review jobs and fresh-reader continuity also require their own same-scope evidence. Composed local units from another scope never replace actual reading of the target scope or an unbroken fresh reviewer chain.

## Current-draft revision convergence

For affected `stale` IDs, apply [Revalidating stale findings](#revalidating-stale-findings) first. A confirmed target scope has reached current-draft revision convergence only when all of these conditions hold after the latest manuscript change:

- Intake and draft-baseline identify the target scope's current ordered paths, hashes, exclusions, and labeled facts and unknowns.
- Diagnostics, characters, prose, and AI cleanup have current full local coverage units for every target-scope path and each subcheck applicable to its language and the requested pass, with a composed coverage index and new full-target synthesis for every affected operation. Unchanged local units may come from a previous scope only under the reuse rules above.
- Revision-plan and chapter-revision cover every accepted finding through an executed approved batch, an explicit deferral, or the recorded no-edit skip for the requested pass.
- Every current finding has an author decision. Deferred and dismissed findings remain visible; no open finding, stale required evidence, missing synthesis, or approved but unexecuted edit remains.
- The full-target current-scope review completes intent, standards, and fresh-reader coverage over the same target scope after the latest edits, including every required unit and applicable synthesis. Its findings have entered the same decision and, when accepted, revision loop.

Partial, skipped, or degraded requested applicable coverage prevents current-draft revision convergence. For an explicitly narrowed requested pass, report its results and gaps without claiming unrestricted current-draft revision convergence. Inapplicable whole-book or language-specific checks may remain explicitly `skipped` with their reasons; a skipped coverage unit cannot be reused as a full local coverage unit. A completed creation batch, chapter review, or diagnostic pass alone does not establish current-draft revision convergence. Recompute this state from current evidence at each resume rather than storing a standalone flag for this state.

Use `author-project status` with the target scope ID and `--require-execution` for the mechanical execution check every time the strategy determines or claims this state, including at a final gate and on resume. Run it with the previous scope ID before entering `revise-increment` and with the base scope ID before entering `write-fiction`, `revise-fiction`, or `revise-request`. Every approved edit or restore approval in that scope must have execution evidence; any `unverified` result prevents current-draft revision convergence, while an unrelated historical scope does not. A legacy approval without a reconciled receipt remains unverified rather than being inferred as executed from its backup.

On a nonzero strict result, do not claim the state, enter a strategy that requires it, or rely on a recorded statement of current-draft revision convergence. Record the affected operation as `blocked` with the selected scope, unverified approval count, and failed command, and report the strict execution failure separately from other evidence conditions. Preserve each approval as `approved` and `unverified`; neither an ordinary status success nor a `current-scope-review` operation establishes current-draft revision convergence. Run `preflight.mjs --project-root <project-root> --scope-id <scope-id> --diagnose --json` once to audit recovery without writing. Its `execution_recovery` result discovers project-local JSON evidence, previews reconciliation through the same validation as `reconcile-executions`, and separates reconcilable approvals from unsupported unverified approvals. Reconcile a legacy receipt only from preserved post-write evidence that establishes the exact completed batch and output hashes; keep unsupported approvals unverified. The audit establishes neither execution completion nor the other conditions of that state.

If `reconcilable_count` is positive, preview and apply those named evidence files through `reconcile-executions`, then repeat strict status and the remaining conditions of that state. If it is zero and unverified approvals remain, stop repeating reconciliation. Present one author decision: locate additional preserved post-write evidence and rerun the audit, or end recovery for that scope with current-draft revision convergence explicitly not established. Record the decision and audit counts in the pending action and session, retaining `blocked` while no author decision is active and `awaiting_author` while the decision is open. A new scope, baseline, revision pass, request, or narrowed pass does not remove or waive this historical execution blocker; preserve every approval and the project-wide backup gate. An active creation batch's, full-book revision's, increment's, or request's own approved changes may stale its verified previous or base scope without rerunning that historical entry gate, but every new target-scope check for that state still requires strict status.

## Pending actions and session writes

In bounded projects, retain the latest validated summary per operation and all pending, interrupted, recovery-linked and approval-cited sessions. Never infer this cleanup from manuscript approval.

At each transition or stop, update each tracker table for which the operation supplies an applicable record, then run `author-project` `set-pending --session-note-stdin --digest` with [`author-project`'s `assets/session-note-template.md`](../../author-project/assets/session-note-template.md) or `set-pending --session-note-file <file> [--cleanup-inputs] --digest` to create the timestamped session note (`sessions/<UTC>_<operation>.md`), register it in `pending_action` and refresh `PROJECT_STATE.md` together. A proposed scope or pending author decision alone does not create a tracker row; leave the tracker unchanged when the operation supplies no other applicable record.

For successive `set-pending` notes and `scaffold-report --output-dir` reports, omit explicit timestamps and report IDs. Use the returned paths and IDs immediately. Automatic same-second names add `-002`, `-003`, … after `Z` without sleeps.

Supply scope ID when applicable, reason and persistent artifacts. Match `Operation` to `--operation`; put results under `Work performed`. On recovery, reuse an existing note for that transition via `--artifact` with `--digest`.

- `in_progress`: name the next authorized operation and first unfinished step, including after decisions. Continue immediately after successful persistence.
- `awaiting_author`: name the operation needing an actual decision and the exact choice. At the end of authorized work or an explicit pause, v3.1 also uses this status on the current operation; record the end or limit in `reason` and `Next action` without inventing a question or task.
- `blocked`: identify the actual validation, dependency or execution failure and recovery step. If persistence fails, report the failure and reconcile before advancing.

The manifest stores the current scope and pending action, and the session note records the stopping point or transition. Recheck on resume; neither grants write permission. Preserve unrelated pending decisions during read-only work.

## Standalone work

Standalone use of underlying skills has no effect on shared project state. Incorporate a standalone artifact only after the author explicitly requests it. Preserve the original output, create a new immutable v2 report when needed, continue finding IDs where identity matches, and record the decision in the shared tracker and session note.
