# Shared evidence, findings, approvals, and state

Use `<setup-skill-root>/assets/references/terminology.md` for shared names and contract values.

## Task-based reading

Read all applicable rows and linked sections. Use `markdown-sections.mjs --file` with `--preamble` and repeated `--section` for all required sections, even when noncontiguous. Follow an active strategy's explicit bounded route when supplied. Add operation and author-gate sections as needed.

| Task | Required sections |
|---|---|
| Writing a report | [Report envelope](#report-envelope); [Finding identity across reruns](#finding-identity-across-reruns); [Scope and input currency](#scope-and-input-currency); add [Coverage units and synthesis](#coverage-units-and-synthesis) when creating or reusing coverage units or a synthesis |
| Changing finding status | [Review brief and decision reuse](#review-brief-and-decision-reuse), [Living tracker](#living-tracker), [Revalidating stale findings](#revalidating-stale-findings) for recurrences or uncertain history, [Author decision loop](#author-decision-loop); [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation) |
| Changing approval status | [Author approvals](#author-approvals); [Author decision loop](#author-decision-loop); [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation) |
| Propagating stale evidence | [Scope and input currency](#scope-and-input-currency); [Stale propagation](#stale-propagation); [Evidence reuse across skills](#evidence-reuse-across-skills); [Coverage units and synthesis](#coverage-units-and-synthesis) |
| Starting, resuming or advancing | [Author decision loop](#author-decision-loop); [Pending actions and session writes](#pending-actions-and-session-writes) |
| Recording a stopping point | [Pending actions and session writes](#pending-actions-and-session-writes) |

## Report envelope

Use `author-project scaffold-report` with a unique UTC filename under `<paths.reports>/<operation>/`. For one report use `--record-findings` with the [publication options](../../author-project/references/operations.md#scaffold-report). Read the full `report-schema-v2.json` / `finding-schema-v2.json` files only when omitting `--preset` or diagnosing a schema validation error. See [Report input examples](report-examples.md).

- The body file supplies human-readable context and its `Language coverage` section without fenced code blocks. Mark each requested rule or category `full`, `partial` or `skipped` with a reason.
- In the body and session note, claim a complete reread only after examining all current text in the stated range. File access, hashes and cached output alone do not count. For excerpts, record only the ranges examined. Read truncated passages and references in parts.
- For rechecks give changed and affected ranges, checks performed, reusable report or unit references and gaps. Check versions and dependencies. Earlier reports can guide reading but cannot supply missing coverage on changed inputs. Write a fresh body. For each affected question state what still holds, changed, was withdrawn or remains unchecked. Preserve tracker decisions.
- Supply one JSON object with `audit`, `skill.name`, `engine`, optional `report_id`, additional non-scope `inputs` and actual `findings`. The CLI supplies `findings: []` when that field is omitted outside reviews, enforces installed `skill.version` and auto-generates `<STAGE_UPPER>-<YYYYMMDDTHHMMSSZ>` from `stage` and UTC `created_at` for missing IDs (`-002`, … on collisions). The CLI appends exactly one fenced `json` block.
- `--preset <stage> --scope-id <id>` supplies `schema_version`, `stage`, manifest `language`, recorded scope SHA-256 `inputs` and `scope_id=<id>` in `engine.notes`. Repeat `--input <path>` for a subset or omit for all. Without a preset supply these fields yourself. Use the text's BCP 47 tag (`und` allows English or Chinese for `--preset prose`). Split reports by language as needed. Verify and version all manuscript, baseline, plan, report and synthesis dependencies.
- Give `engine.name` (`conversational` or `scriptorium`), `version` or `unknown`, boolean `degraded` and `notes` with execution path, fallback, context profile, mode, degradation, `operation_coverage=full|partial|skipped` and language coverage (e.g. `coverage=full (zh-CN)`). For `characters`, `diagnostics` and `current-scope-review` include actual `subchecks=`. New `current-scope-review` reports also require `review_mode=current-scope|request` (historical default `current-scope`).
- Each finding v2 needs `id` (uppercase audit prefix, hyphen and at least three digits), `audit`, `technique`, `severity` (`note`, `suggestion` or `warning`), `location`, `issue`, actionable `recommendation` and `confidence` (`judgment` for interpretation, `deterministic` only for direct code-detected evidence). `exemplar` is optional. Status belongs in the tracker.
- Give `location.file` and the narrowest truthful `location.scope`. For `file` omit all other location fields. For `chapter` require `chapter` and omit both line fields. For `line` require `line` and omit `end_line`. In reviews also require `quote`. For `passage` require a verbatim `quote` and include `line` if using `end_line`.

For an inferred motive or cause, cite the passage or explicit author decision in the body by finding ID. Preserve the source and uncertainty through synthesis, `issue` and `recommendation`. Separate observable effects from possible explanations. For reused IDs keep the original `issue` and put qualifications and corrections in the body by ID.

The CLI validates the report and applicable evidence before publication. On a nonconforming payload record `blocked` and never substitute a legacy report. For independent or historical checks run `validate.mjs --report <report-path>` and log the result.

Retained reports are immutable. Record decisions and stale marks in the tracker and reruns in new reports. Only bounded evidence retention can retire unreferenced superseded reports after finding history migration.

## Finding identity across reruns

Before dispatch, allocate the complete planned batch per prefix via `author-project next-finding-id`. Supply disjoint provisional ranges; never restart numbering or use fixed blocks. Recheck unused IDs before publication.

Within the same `stage` and finding `audit`, check tracker and prior reports by stable ID, then technique, file, quotation or overlapping passage and issue. Reuse the same issue's ID and original `technique` and `issue` (whitespace-normalized). If `stage` or finding `audit` differs, use a new ID and link the prior ID and decision in the report body. Give distinct issues new IDs even at the same location. For reviews apply [Review brief and decision reuse](#review-brief-and-decision-reuse).

For single reports, add `--reuse-finding-id <ID>` to `scaffold-report --record-findings` for each reconciled repeat. Omit `technique` and `issue` on repeats. Keep all other fields current. Keep new wording, evidence and disagreements in the body by ID. On missing or conflicting history, reconcile before retrying.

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

After relevant tracker changes, including each `decide`, refresh the brief from the authoritative tracker. Reuse a verified brief within this activation while the tracker and brief are unchanged, including the one returned by a successful `decide-batch`. It lists `resolved` and `dismissed` decisions and grants no approval. Regenerate an inconsistent brief. Check independently with `validate.mjs --review-brief <path> --tracker <tracker-path>`.

Reviewers, including the fresh reader, do not receive this brief. After independent observations return, before `scaffold-report` or ingestion, the caller checks each candidate against the tracker and linked reports. Compare file, overlapping location or quotation (allow line shifts), underlying issue and prior decision reason. Location alone never establishes identity. For competing IDs, a prior decision or a possible duplicate, name the relevant prior IDs in the report body and state which textual difference or shared reader effect justifies reuse or a new ID. Retain current wording and evidence.

For each review, follow [Reports and findings](../../author-review/references/chunked-review.md#reports-and-findings). Use the intact `--review-draft` and reviewer-returned digest and count. For repeat IDs read `Review reconciliation` for the current observation and `location`. The final `issue` preserves historical identity. In `--review-dispositions` account for every observation, including partial recurrences. Compare the actual remaining problem with the prior decision. A matching ID suffix or passage cannot justify exclusion. Retain a still-supported repeat with current evidence, or give a distinct remaining issue a new ID linked to the earlier decision. An exclusion reason records editorial judgment only.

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

For evidence changes use [`decide-batch`](../../author-project/references/operations.md#recording-finding-decisions), including for one revalidation. Use `decide` for a single explicit author decision or invalidation.

```bash
node <setup-skill-root>/scripts/findings.mjs decide --manifest <project-root>/.author-toolkit/project.json --finding-id <ID> --status <status> --reason <decision-or-evidence-reason> [--report <project-relative-path-of-the-current-immutable-report>] [--updated-at <UTC-timestamp>]
```

For `decide` use the exact lowercase status and a reason that fits one tracker cell. The transaction updates only `Status`, `Updated`, `Decision or stale reason` and, with `--report`, `Current report`. Then run `node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>`, refresh `review-brief` and log evidence under `Work performed` or decisions under `Author decisions` in the session note. Keep historical report paths in Audit runs. Unknown future plot and unwritten endings belong in baseline open questions unless they cause a concrete issue in existing text.

## Revalidating stale findings

After ingestion or on resume, reconcile `stale` IDs against current evidence before planning, evidence or plan reuse, a no-edit skip, stability checks or current-draft revision convergence. Limit this check to findings relevant to the authorized work. Ingestion preserves status even when it updates `Current report`.

1. Verify that a current immutable report actually observes the same ID and issue. Check `stage`, finding `audit`, normalized technique and issue, location and context, target scope, paths, hashes, requested subchecks and dependencies. For reused local coverage verify the unit and source report against the target. An absent issue or outdated evidence cannot restore `open`.
2. Check prior tracker reasons, linked reports and session history. Preserve every author decision, including acceptance for later work and deferral. Reopening a decided finding requires an explicit author decision. If evidence or decision history conflicts or provenance is uncertain, reconcile first; block dependent work, skips, stability and current-draft revision convergence while unresolved.
3. Only for a verified recurrence on a previously undecided `stale` row, include its ID and ingested report in `findings.mjs decide-batch` with `status: "open"`. Omit the reason. The CLI derives it from that row's invalidation and verified evidence. Follow [Recording finding decisions](../../author-project/references/operations.md#recording-finding-decisions) for batch checks and recovery. Log this evidence update under `Work performed`, not `Author decisions`. Include the same ID in applicable planning. It remains undecided.

## Author decision loop

The agent owns analysis and derived artifacts; the author owns creative intent and changes to it.

**Author-facing replies:** Use natural language. Check for stray words in another language. Keep quotes, names and identifiers. Give only what the author needs to understand the result, decide or act. Surface material limits, risks and blockers. Keep full records of validation, scope, versions, approvals, backups, coverage, evidence and sessions; preserve machine output. Show technical details only on request or as needed to resolve an exception. Combine useful progress updates; skip routine or repeated ones. End with the result when no action is needed, otherwise with the current question or options. Append no queue or invocation summary.

On entry, resume, every transition and after each decision:

1. Recheck request, limits, scope, inputs, dependencies, evidence and approvals. Reconcile interruptions and legacy waits. Honor decisions. Resume the first unfinished authorized step without repeating prompts or publication.
2. Automatically run, verify and rebuild authorized analysis, reports, coverage, synthesis and plans. Pass each evidence gate, [save progress](#pending-actions-and-session-writes) and advance in the same turn. Respect narrower requests and pauses. End analysis-only work with results and gaps. Never start another user entry.
3. Ask only for a creative choice, concrete manuscript candidate review, scope confirmation or change, or another explicit authorization (including `writing-plan`, staging, Story Bible changes, writes, creation acceptance and restores). Keep nonblocking unknowns labeled as unknown. Prioritize dependencies and impact. Then ask one question with relevant evidence and tradeoffs. A coherent scope or single-item proposal is one decision.
4. Record each explicit decision and scope; discussion alone does not advance the queue or approve work. Repeat from step 1. Authors may switch items or explicitly request batch handling. For batches, mention once before the options that the author can reply by ID with several decisions.

### Findings and planning

On resume or before reuse, match the latest explicit author corrections by finding ID and candidate (`session_note.path#C<number>`) across the active plan, session notes and conversation. Honor corrected intent. Check the report body and manuscript.

Record corrections under `Author decisions`. Update affected actions and batches with the correction and source in a new plan version. Preserve historical reports, IDs and decisions. Correcting an explanation alone leaves an `open` finding open and grants no write authorization.

Before planning, reuse or skips, match tracker IDs to current reports or reusable coverage. For affected `stale` IDs apply [Revalidating stale findings](#revalidating-stale-findings). In every revision strategy, automatically include all relevant current in-scope `open` findings (including `structure`, `diagnostics` and `characters`), accepted work and confirmed requests in `revision-plan`. Any such open finding, missing required evidence or outstanding edit precludes a no-edit skip.

For new or resumed `revision-plan` work, follow [Revision plan transition](#revision-plan-transition). Automatically adopt the verified revision plan, batch order and file selection within the confirmed scope and authorized work. Log under `Work performed` without requesting plan or file approval or creating a `plan` approval row. Adoption neither accepts findings nor authorizes edits. Leave `open` findings unchanged without `decide`.

Apply the table only to explicit author decisions. Accepted fixes stay `open` until applied and verified. Open findings block current-draft revision convergence.

| Author decision on a finding | `findings.mjs decide --status` |
|---|---|
| Accept for later `revision-plan` | `open` |
| Defer | `deferred` |
| Reject / intentional / inapplicable | `dismissed` |
| Fix applied and verified by current evidence | `resolved` |

### Concrete edit proposals

Apply `<setup-skill-root>/assets/references/context-fit.md` and [Revision write gate](#revision-write-gate) before presenting even one edit or resuming a selection. Default to one active item; draft other candidates only as needed. Record the active item and queue internally in `pending_action.reason` and the session note.

When revisiting a passage, check related findings, recent edits and author decisions together. Trace actions, positions and repeated wording through the proposed change. Keep unrelated edits separate.

For a single candidate or each item in an author-requested batch, including on resume and after feedback, present in order:

1. **Short title:** Locate the change; include candidate, finding or batch IDs when helpful.
2. **Issue first:** Read each linked finding's `issue` by ID once `Current report` passes as current evidence. Apply the body's qualifications and latest author corrections. Read `Review reconciliation` for repeats. Explain the specific problem and its effect in the author's language. Preserve supported cause and effect when paraphrasing and label uncertain interpretations. An ID, edit action or benefit cannot replace this. Omit a separate recommendation when the fix is obvious and retain `recommendation` in the report.
3. **Compare** the verbatim original text and exact candidate. Give a concrete result of reading it in context (repetition, continuity or flow into the next paragraph), then the tradeoff: what improves and what might be lost. On a recent edit, identify the new or remaining issue and any deliberate effect at risk.
4. **End with three choices:** Accept C1 — write this exact change directly if the combined checks pass / Revise with feedback / Reject or defer. Localize this conditional write notice before the decision and use the actual ID.

After feedback repeat the context-fit check and re-present. Rejecting wording alone leaves the finding open. Record explicit finding rejection or deferral as `dismissed` or `deferred` through `author-project` with `decide`; split off edit-only deferrals. Support partial acceptance and batch splitting. Combine only the accepted edits. Surface dependency conflicts. If none are accepted, record the outcome without approval or write.

## Revision plan transition

- Use the [plan template](../assets/revision-plan-template.md). Check baselines (Story Bible for `revise-fiction`, `draft-baseline.md` for `revise-draft`). Empty templates supply no intent. Verify scope, versions, dependencies, finding links, split boundaries and whether each intended change still describes the actual target. Match decisions to session items and approvals.
- Follow [Findings and planning](#findings-and-planning). Preserve the source and uncertainty of inferred motives and causes in `Planned action` and `Intended changes`. Look up related IDs together with `findings.mjs inspect --manifest FILE --finding-id ID` (repeat the flag) or filter by `--status`.
- When batches change, track unfinished work by finding ID or request. In `Plan changes` account for each prior item (remaining work, verified fix, decision or evidence gap) and distinguish recurrences from new findings by ID. Attribute an issue to an edit only if comparing versions shows causation. Keep ready items in order ahead of independent new suggestions unless author priorities, dependencies or material risks intervene. Ordering never defers a finding.
- Use `node <setup-skill-root>/scripts/revision-plan.mjs patch --project-root DIR --plan RELATIVE_PATH --plan-id NEW --revised-at UTC` with `--section 'Finding actions' --id STRUCT-001 --set 'Planned action=…'` or repeated `--row` JSON (optional `expect`) per affected row. Cite decisions with `--append-change`. Plain output is a draft. Within scope, reassess evidence and batches. Use `--refresh --save --append-change TEXT` with versions, reports and `replace_pending` rows on stdin per `patch --help`. Check returned `path` and `sha256`. For row edits only use `{"inputs":"unchanged"}`. For changed inputs use `revision-plan.mjs refresh-inputs --project-root DIR --plan PATH` to obtain versions. Check each against the evidence before submission.
- Before adoption, reuse or handoff for intent and consistency review, require `valid: true` from `node <setup-skill-root>/scripts/revision-plan.mjs verify --project-root DIR --plan PATH --summary` on the final file. For a known batch add `--batch ID` for exact rows and linked decisions. Check split or indirect links separately. Verify remaining work against tracker status and evidence. Undecided rows alone are insufficient. Check errors against inputs, approvals and receipts. Preserve originals in historical or custom formats. `verify --historical` checks only scoped records. Rebuild older plans from verified evidence and pass default `verify` before reuse.
- Treat a legacy `revision-plan` wait for plan, batch or file approval as history. Preserve approvals and honor explicit limits, pauses and decisions. On resume reuse a current plan or rebuild affected batches automatically. Resume at the first unfinished authorized item.
- End plan-only work with the plan. Otherwise link it with `set-pending --operation chapter-revision --status in_progress --session-note-stdin --digest` and present the first ready [concrete edit proposal](#concrete-edit-proposals) in the same turn. Ask about a creative conflict or scope change only when it blocks the next item.

## Revision write gate

Only for `chapter-revision`, `prose` and `ai-cleanup` in `revise-fiction`, `revise-draft`, `revise-increment` and `revise-request`, including direct entries and narrowed requested passes:

- **Before drafting or resuming**, apply [Findings and planning](#findings-and-planning) to author corrections and other items relying on the same explanation.
- **Labels.** Recover the highest `C` number from sessions and approvals. Use the next number for new items, including insertions, rewrites and merged alternatives. Never reuse rejected, deferred or superseded labels. Carry the highest number in `Work performed`. Link prior items and decisions. Keep labels when combining edits.
- **Versions.** Save verbatim original and proposed text in a create-only session note. Cite `session_note.path` plus `#C<number>` in `Author decisions`. Keep pending proposal and decision notes via `--artifact`.
- **Literal `modify` items.** Preview each item with `node <setup-skill-root>/scripts/prepare-edit-batch.mjs --preview --repetitions [--context N]`. Check echoes across the scene and dependencies. For new waits use `set-pending --status awaiting_author --scope-id ID --session-note-json --digest` with `work_performed` and `candidates` keyed by ID (C5 → exact preview input with `scope_id` and `files`). See `--help` for optional fields. Recover with `--awaiting-candidate session_note.path#C5`. Verify `awaiting_candidates`.
- **On resume**, check notes and approvals. Reuse references only for an unchanged item and input version. For a superseded item compare both versions even on identical inputs. Ask the author only about unresolved conflicts. Record explicit restoration with both references. Match legacy labels by exact text, scope, versions and decisions. If ambiguous, present a fresh label for explicit acceptance.

**Before presentation**, add a read-only check only when a candidate uses a new inferred motive, changes an action that drives the next event, or touches a motive or cause the author corrected. Include rewrites and resumed items. Routine wording changes need only the context-fit check.

- Use an independent reader in a fresh context when available. Supply only the original scene, relevant setup and consequences, exact candidate and applicable explicit author decisions. Withhold the drafting rationale, report diagnoses and plan recommendations.
- Without a fresh context, reconstruct the sequence from the original first, then compare the replacement before revisiting your rationale.
- In either case, identify the character's immediate goal from the original or explicit author decisions. Preserve ambiguity if unclear. Compare the trigger, what the character knows then and the next response in both versions. Would the action help achieve that goal from the character's perspective? If it works against the goal, what evidence explains the turn? Cite the strongest counterevidence, if any.
- Reader and editor distinguish supported, merely plausible and conflicting intentions, choices and causes. Resolve objections before presentation. For plausible but unsupported additions, cite an overlooked cue in the original or an author decision, or remove the inference. Ask only for essential creative choices.
- Revise or drop an unexplained reversal, unsupported causal link, invented motive or conflict with author intent. Repeat the check before showing a rewrite. This check grants no approval.

1. **Before the decision**, follow [Concrete edit proposals](#concrete-edit-proposals). Make each exact change and its scope recognizable by passage, chapter or file. Identify affected paths and actions when needed to distinguish targets or explain risk. Put conditional write authorization in the accept option itself (e.g. “接受 C1，检查通过后直接写入 / 按反馈修改 / 拒绝或推迟”), without a separate preamble. Adapt it for a requested final check or pause: writing must wait. Internally bind each candidate to its operation, confirmed scope, exact paths, actions and input versions before asking. Save the binding, notice, candidate ID, exact version shown, limits, pauses and requested checks in the session note; link each explicit decision to that record. Keep the exact candidate or a durable, versioned reference while pending.
2. **Before approval**, assemble only explicitly accepted edits against the same inputs. For literal edits run `prepare-edit-batch.mjs --output` with the operation and accepted `candidates` references. For legacy text reconcile each item, group `files` by path with accepted `input_sha256` and compare `content` to the accepted text. After approval use the returned `path` as `--batch` for backup and publication. Perform the combined context-fit replacement read even for a single item or split sub-batch. Require an exact match to the accepted changes, current versions and dependencies, no conflict or unresolved intent, no expansion of the authorized scope, work set or review boundary, and no outstanding pause or requested final check. Never add bridging text silently.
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

Record the changed path and decision, batch or evidence version. For affected undecided `open` findings, use `decide-batch --preview-stale` then submit `status: "stale"` with that reason before replacement reports. Preserve decisions, stale reasons and historical scopes. Recheck affected findings before planning or reuse.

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

For `set-pending` and `scaffold-report --output-dir`, use automatic timestamps and report IDs. Use returned paths and IDs immediately, including same-second suffixes (`-002`, `-003`, … after `Z`). Supply applicable scope ID, reason and persistent artifacts. If all prior paths still apply, add `--inherit-artifacts` and pass only additions. Otherwise replace the list with the paths still needed. Match `Operation` to `--operation` and log results under `Work performed`. Recover an existing transition note via `--artifact` with `--digest`.

For new literal choices use `--session-note-json` per [Revision write gate](#revision-write-gate). Supply applicable `active_plan` and `prior_edit` explicitly. Use `Author decisions` for new explicit choices only, otherwise `none`. Put receipts in `Work performed`. Verify pending items against their notes on resume.

- `in_progress` names the next authorized operation and first unfinished step. Never predict the next candidate number or carry forward a waiting message from a prior note. Continue immediately after saving.
- `awaiting_author` names the operation and exact choice, or the current operation at a pause or agreed end. Record that limit in `reason` and `Next action` without inventing a question.
- `blocked` identifies the validation, dependency or execution failure and recovery step. Report and reconcile failed saves before advancing.

The manifest stores the current scope and pending action, and the session note records the stopping point or transition. Recheck on resume; neither grants write permission. Preserve unrelated pending decisions during read-only work.

## Standalone work

Standalone use of underlying skills has no effect on shared project state. Incorporate a standalone artifact only after the author explicitly requests it. Preserve the original output, create a new immutable v2 report when needed, continue finding IDs where identity matches, and record the decision in the shared tracker and session note.
