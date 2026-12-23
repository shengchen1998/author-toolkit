# Full-book operation gates

Load the current operation's section. Apply the [Author decision loop](state-and-findings.md#author-decision-loop) throughout: verify each gate and proceed directly to the next authorized work, including after an author decision. Honor explicit limits. For analysis-only work, return the requested evidence and gaps with undecided findings `open`.

For every report, follow `state-and-findings.md` and the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md`. A clean report contains zero findings and still records engine, `scope_id`, input versions, operation coverage, subchecks when applicable, and language coverage.

At a stable operation gate, the author may switch to `write-fiction`, `revise-draft`, `revise-increment`, or `revise-request` through its exact command; no entry starts automatically. Reuse a local coverage unit only when every path, hash, subcheck, and dependency matches. Reevaluate every applicable whole-book synthesis after relevant changes instead of carrying it forward with unchanged local units. Creation evidence does not satisfy `chapter-revision`.

## 1. Intake

**Inputs:** A v3 project root, accessible manuscript text, and the new revision's verified full-manuscript base scope or the active revision's historical base scope.

**Work:** Run `author-project` with `intake-inventory` to inventory every registered manuscript path, Unicode code-point count, SHA-256 version, and non-manuscript exclusion. Establish reading order through the author-confirmed current scope; inventory output order is not an author decision. Record missing or duplicate chapter identifiers, language, and excluded non-manuscript files. Reuse the exact confirmed scope when current. For any new or changed scope, use `author-project record-scope` to propose it and obtain explicit author confirmation before `--confirm`. Record the verified base scope ID, target reader, book metadata, current author goal, and requested entry operation when known. Keep optional unknowns open.

**Gate:** The manifest passes validation, the inventory accounts for every in-scope file, paths are readable, exclusions are named, the tracker exists, and the exact scope is author-confirmed. A new revision has satisfied the full-manuscript base-scope entry gate; an active revision retains its verified base scope as historical evidence. Save the inventory in `reports/intake/` as report v2. Record open metadata questions without inventing answers.

## 2. Story Bible

**Inputs:** Intake inventory, manuscript, and any existing Story Bible or current-draft baseline.

**Work:** Run `fiction-workshop` in Story Bible Building mode. Compare manuscript facts with confirmed intent. Reuse current approved content; draft missing evidence and proposals automatically. Ask only about required creative choices or conflicting intent. Changes require author confirmation and separate exact `edit` approval for `story-bible`; use the [approval and backup gate](../SKILL.md#approval-and-backup-gate).

**Gate:** The author-confirmed baseline identifies premise, target reader, major plot turns and ending, principal characters and arcs, world rules, timeline constraints, and open questions. An undecided foundation field blocks dependent full-book work. A draft-baseline with unknown foundation fields does not satisfy this gate.

## 3. Structure

**Inputs:** Current manuscript, confirmed Story Bible baseline, and intake scope.

**Work:** Run `story-structure` in Audit mode over the selected manuscript. Locate landmarks and signposts in the text. For incomplete work, honor any authorized audit of existing text, label rough percentages and gaps, and ask only if the scope needs changing. Never infer an ending from the last available chapter. Convert flagged beats to finding v2 without rewriting them.

**Gate:** Verify full-book landmark coverage of every in-scope structural section and record the report and findings in the tracker. Local `diagnostics` alone cannot satisfy this gate. Carry current `open` findings directly into `characters` and planning; structural stability is a separate prerequisite for `prose`.

## 4. Characters

**Inputs:** Current manuscript, Story Bible, structure findings, and any saved archetype profiles.

**Work:** Use `character-archetypes` Conformance for established profiles and Ensemble when the main cast is ready. Use Analyzer only for a character who lacks a profile and needs one. Separately run `fiction-workshop` as Character Consultant for motivation, voice, and arc consistency, then as Continuity Tracker for timeline, relationships, knowledge states, and world facts. Record the actual subchecks and coverage in every report.

**Gate:** Verify continuity coverage across the manuscript for the main cast and requested supporting cast, required profiles and full arcs. Current-arc-only evidence remains partial. Register reports and coverage, flag unstable character facts, and carry `open` findings into planning. Treat inferred profiles as proposals. Route any Story Bible changes through its confirmation and write gates.

## 5. Revision plan

**Inputs:** Current baselines, reports and reusable coverage, tracker and manuscript inventory.

**Work:** Apply [Revalidating stale findings](state-and-findings.md#revalidating-stale-findings) and [Findings and planning](state-and-findings.md#findings-and-planning) before drafting, reusing a plan or recording a no-edit skip. Automatically include accepted work, confirmed requests and all relevant current in-scope `open` findings, including `structure`, `characters` and any applicable `diagnostics`. Preserve IDs and prior decisions. Exclude `deferred`, `dismissed`, `resolved` and `stale` findings from proposed edits; retain their reasons. Only with complete required evidence and no eligible open finding or outstanding edit may `revision-plan` and `chapter-revision` take a recorded no-edit skip.

Draft `.author-toolkit/revision-plan/<plan-id>.md` from `assets/revision-plan-template.md`. Map each included ID to a proposed action, files, input versions, order, `scope_id`, baseline impact and batch. Note cross-item dependencies so `chapter-revision` can review concrete rewrites one item at a time and split or partially accept a batch cleanly.

**Gate:** Verify all mappings automatically. Return a requested plan draft without an approval prompt. Resolve creative conflicts with the author when required. Before committing to `chapter-revision`, obtain explicit plan and file scope approval unless already current. Plan approval does not supply the separate `edit` approval required for a manuscript or Story Bible write, and leaves individual concrete rewrites open to per-item acceptance, rewrite with feedback, rejection, deferral, or batch splitting during `chapter-revision`.

## 6. Chapter revision

**Inputs:** Approved revision plan, relevant baselines, manuscript, and tracker.

**Work:** For one approved batch at a time, run `fiction-workshop` first for diagnosis without writing. Read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Present a concrete manuscript candidate for each planned edit, including a single `open` finding. Follow the [Author decision loop](state-and-findings.md#author-decision-loop) default: list remaining items as a queue for context without dumping all rewrites at once, review one active edit item at a time, and present explicit three-way choices (accept, revise/rewrite with feedback, or reject/defer) rather than a binary all-or-nothing prompt unless the author explicitly requests batch handling. Support partial acceptance, partial rejection, and batch splitting—recording rejected or deferred finding decisions or split sub-batches, surfacing dependency conflicts, and rewriting feedback items with a repeated context-fit check. Separate per-item content selection from the final write gate: combine only the accepted edits into the exact file candidate, run the combined context-fit replacement read, show the exact files and accepted changes, obtain and record one explicit `edit` approval only for those accepted edits (or record a deferred / no-edit batch if none are accepted), back up every file through `author-project`, and then run `complete-write` to publish that exact content, preserve evidence, and record its execution receipt.

**Gate:** Every planned batch (or split sub-batch) is completed for its accepted edits, split with rejected or deferred items explicitly recorded, or explicitly deferred with its downstream effect recorded. Each modified file has a successful backup record linked to its approval and a completed execution receipt. No accepted write batch remains unapproved, unverified, or partially edited.

After each manuscript write here or in `prose` or `ai-cleanup`, require explicit confirmation of the [updated scope](../../author-project/references/operations.md#revision-scope-after-edits). Recheck affected continuity, update batches, verify accepted fixes before recording `resolved`, propagate stale evidence and rerun affected authorized checks before dependent work.

## 7. Prose

**Inputs:** Current structure and character evidence, Story Bible, tracker and audit scope.

**Work:** Apply [Revalidating stale findings](state-and-findings.md#revalidating-stale-findings) before assessing this scope. Unreconciled evidence or decision history blocks a stability claim. Require current coverage, no open structural findings and no planned major cut, reorder, arc change or unstable character fact, even from deferred or dismissed items. Refresh missing evidence within scope and revalidate affected IDs. If still unstable, block `prose` unless the author explicitly approves a `prose-override` bound to this scope, versions and unresolved state. An override cannot resolve conflicting histories.

Run requested `prose-mechanics` audits 1–18 in order under [Shared audit continuation](../../prose-mechanics/SKILL.md#shared-audit-continuation). Register each report, audit run and accumulated coverage and save progress before advancing, with or without findings. For in-scope fixes, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal; when an audit produces multiple concrete fixes, review one active edit item at a time by default (queuing remaining items as context) with explicit three-way choices (accept, revise/rewrite with feedback, or reject/defer) and partial acceptance or batch splitting, then combine only the accepted fixes for a combined context-fit replacement read before requesting exact `edit` approval, backup, and `complete-write`.

**Gate:** Every selected audit has a current report for every in-scope file, and accepted fixes have exact `edit` approvals, backups, and execution receipts. Verify stability or a current override. Record actual coverage and gaps. Proceed directly to `ai-cleanup` when authorized.

## 8. AI cleanup

**Inputs:** Current manuscript scope, tracker, language metadata, and any prose reports.

**Work:** Read `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` and follow it exactly. For concrete rewrites, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Run English spans through the upstream `avoid-ai-writing` skill and Chinese spans through the adapter's local Chinese catalog. When multiple concrete rewrites are proposed, review one active edit item at a time by default (queuing remaining items as context) with explicit three-way choices (accept, revise/rewrite with feedback, or reject/defer) and partial acceptance or batch splitting, then combine only the accepted rewrites for a combined context-fit replacement read before requesting exact `edit` approval, backup, `complete-write`, and a second detection pass.

**Gate:** Each in-scope file has a full result for its requested language procedure or an explicit `skipped` or `partial` language result. Reports contain severity mappings, engine and fallback details, coverage, and degradation. Every accepted rewrite has exact `edit` approval, a backup ID, an execution receipt, and second-pass detection. A required execution failure blocks affected coverage. Register findings and coverage; end detection-only work with results or proceed directly to authorized `final-review`.

## 9. Final review

**Inputs:** Current manuscript, Story Bible, approved revision plan or documented no-edit skip, target reader, and review checklists.

**Work:** Run `author-review` with `review_mode=final`. Keep intent and consistency, writing standards, and fresh reader independent through its chunk -> volume/phase -> book protocol. Intent and standards chunks may run in parallel; fresh remains sequential with one logical reviewer and only its own reader-state. Without subagents, use resumable separate-session handoffs. This operation produces findings only.

**Gate:** For each perspective, every required chunk report and applicable synthesis report validates for the same current `scope_id`, all required final-review checks are covered, and findings are linked in the tracker. Any missing unit or synthesis leaves coverage partial or skipped. Record dissent without merging it away. Later manuscript or baseline changes make the affected final review stale. Return coverage, findings and gaps without a routine decision queue. For authorized follow-up, carry relevant current `open` findings into planning, apply the same creative and write gates and repeat affected review after changes. A `current-scope-review` cannot satisfy this gate.
