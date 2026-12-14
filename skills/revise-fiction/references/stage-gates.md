# Full-book operation gates

Load the section for the current operation. A gate describes the evidence needed to finish that operation for the active scope. Finish with `awaiting_author`; the author starts the next operation explicitly. At every author gate, also follow the [Author decision loop](state-and-findings.md#author-decision-loop).

For every report, follow `state-and-findings.md` and the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md`. A clean report contains zero findings and still records engine, `scope_id`, input versions, operation coverage, subchecks when applicable, and language coverage.

At a stable operation gate, the author may switch to `write-fiction`, `revise-draft`, `revise-increment`, or `revise-request` through its exact command; no entry starts automatically. Reuse a local coverage unit only when every path, hash, subcheck, and dependency matches. Reevaluate every applicable whole-book synthesis after relevant changes instead of carrying it forward with unchanged local units. Creation evidence does not satisfy `chapter-revision`.

## 1. Intake

**Inputs:** A v3 project root, accessible manuscript text, and the new revision's verified full-manuscript base scope or the active revision's historical base scope.

**Work:** Run `author-project` with `intake-inventory` to inventory every registered manuscript path, Unicode code-point count, SHA-256 version, and non-manuscript exclusion. Establish reading order through the author-confirmed current scope; inventory output order is not an author decision. Record missing or duplicate chapter identifiers, language, and excluded non-manuscript files. Record a new `scope_id` through `author-project`; scope changes require author confirmation. Record the verified base scope ID, target reader, book metadata, current author goal, and requested entry operation when known. Use the author decision loop only for missing choices required by the current gate; keep optional unknowns open without requesting a batch of metadata.

**Gate:** The manifest passes validation, the inventory accounts for every in-scope file, paths are readable, exclusions are named, the tracker exists, and the author confirms the scope. A new revision has satisfied the full-manuscript base-scope entry gate; an active revision retains its verified base scope as historical evidence. Save the inventory in `reports/intake/` as report v2. Record open metadata questions without inventing answers.

## 2. Story Bible

**Inputs:** Intake inventory, manuscript, and any existing Story Bible or current-draft baseline.

**Work:** Run `fiction-workshop` in Story Bible Building mode. Establish or correct the full-book baseline against the actual manuscript and the author's decisions. Preserve approved content and surface contradictions as questions. Obtain author confirmation before writing changed creative content.

**Gate:** The baseline identifies premise, target reader, major plot turns and ending, principal characters and arcs, world rules, timeline constraints, and open questions. The author confirms the baseline. An undecided foundation field keeps dependent full-book operations from starting until it is resolved. A draft-baseline with unknown foundation fields does not satisfy this gate.

## 3. Structure

**Inputs:** Current manuscript, confirmed Story Bible baseline, and intake scope.

**Work:** Run `story-structure` in Audit mode over the full selected manuscript scope. Keep its landmark and signpost rules upstream. For an incomplete manuscript, follow its requirement to ask whether to audit what exists with rougher percentages or wait; never treat the current last chapter as the book ending by default. Convert flagged beats to finding v2. Do not rewrite beats or chapters here.

**Gate:** Every in-scope structural section has full-book landmark coverage, all findings have tracker decisions, and the author has identified which accepted findings require revision. Structural stability means no `open` findings and no deferred or dismissed item still implies a planned major cut, reorder, or arc change. Local `diagnostics` evidence alone does not satisfy this gate.

## 4. Characters

**Inputs:** Current manuscript, Story Bible, structure findings, and any saved archetype profiles.

**Work:** Use `character-archetypes` Conformance for established profiles and Ensemble when the main cast is ready. Use Analyzer only for a character who lacks a profile and needs one. Separately run `fiction-workshop` as Character Consultant for motivation, voice, and arc consistency, then as Continuity Tracker for timeline, relationships, knowledge states, and world facts. Record the actual subchecks and coverage in every report.

**Gate:** The main cast and requested supporting cast have continuity coverage across the selected manuscript, required profile and full-arc checks are covered, no finding remains `open`, approved Story Bible changes are written, and unresolved character-fact instability is explicit for later gates. Current-arc-only evidence remains partial for this gate.

## 5. Revision plan

**Inputs:** Current baselines, structure and character reports, tracker, and manuscript inventory.

**Work:** Copy `assets/revision-plan-template.md` to `.author-toolkit/revision-plan/<plan-id>.md`. Link every accepted finding ID to a concrete action, file, order, `scope_id`, and baseline impact. Group edits into reviewable chapter batches for sequencing and dependency tracking without bundling them into a single binary edit approval, noting cross-item dependencies so `chapter-revision` can review concrete rewrites one item at a time and split or partially accept a batch cleanly. Keep deferred and dismissed decisions visible with their reasons.

**Gate:** Every accepted structure and character finding is mapped to a batch or an explicit deferral, conflicting actions are resolved with the author, and the author approves the plan and intended file scope. The approved plan is the baseline for chapter revision. Plan approval does not supply the separate `edit` approval required for a manuscript, baseline, or Story Bible write, and leaves individual concrete rewrites open to per-item acceptance, rewrite with feedback, rejection, deferral, or batch splitting during `chapter-revision`.

## 6. Chapter revision

**Inputs:** Approved revision plan, relevant baselines, manuscript, and tracker.

**Work:** For one approved batch at a time, run `fiction-workshop` first for diagnosis without writing. Read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. When a batch contains multiple edit items, follow the [Author decision loop](state-and-findings.md#author-decision-loop) default: list remaining items as a queue for context without dumping all rewrites at once, review one active edit item at a time, and present explicit three-way choices (accept, revise/rewrite with feedback, or reject/defer) rather than a binary all-or-nothing prompt unless the author explicitly requests batch handling. Support partial acceptance, partial rejection, and batch splitting—recording rejected or deferred finding decisions or split sub-batches, surfacing dependency conflicts, and rewriting feedback items with a repeated context-fit check. Separate per-item content selection from the final write gate: combine only the accepted edits into the exact file candidate, run the combined context-fit replacement read, show the exact files and accepted changes, obtain and record one explicit `edit` approval only for those accepted edits (or record a deferred / no-edit batch if none are accepted), back up every file through `author-project`, and then run `complete-write` to publish that exact content, preserve evidence, and record its execution receipt. Recheck affected continuity and update current-scope file hashes after the writes. Update plan batch status and finding decisions.

**Gate:** Every planned batch (or split sub-batch) is completed for its accepted edits, split with rejected or deferred items explicitly recorded, or explicitly deferred with its downstream effect recorded. Each modified file has a successful backup record linked to its approval and a completed execution receipt. No accepted write batch remains unapproved, unverified, or partially edited. Approved structural or character-fact changes trigger stale propagation.

## 7. Prose

**Inputs:** Structurally stable chapter revisions, current Story Bible, tracker, and an audit scope.

**Work:** Before starting, verify the structure gate and character-fact stability for this exact scope. If unstable, stop and display the required earlier operation. Before presenting an edit proposal for concrete fixes, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check. The author may instead approve a `prose-override` in the shared tracker; bind it to the current scope and structural evidence. Run `prose-mechanics` for author-selected audits among audits 1-18, one at a time and in upstream order, following its shared clean-audit continuation rule. Produce report v2 and stop for findings and other author decisions; when an audit produces multiple concrete fixes, review one active edit item at a time by default (queuing remaining items as context) with explicit three-way choices (accept, revise/rewrite with feedback, or reject/defer) and partial acceptance or batch splitting, then combine only the accepted fixes for a combined context-fit replacement read before requesting exact `edit` approval, backup, and `complete-write`. A completed clean audit advances within this operation without another confirmation and never starts `ai-cleanup` automatically.

**Gate:** Every selected audit has a current report for every in-scope file, all findings have tracker decisions, and accepted fixes have exact `edit` approvals, backups, and execution receipts. The structure remains stable or a current override covers the exact scope. When the author selects only some audits, name the uncovered audits and record limited operation coverage.

## 8. AI cleanup

**Inputs:** Current manuscript scope, tracker, language metadata, and any prose reports.

**Work:** Read `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` and follow it exactly. For concrete rewrites, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Run English spans through the upstream `avoid-ai-writing` skill and Chinese spans through the adapter's local Chinese catalog. When multiple concrete rewrites are proposed, review one active edit item at a time by default (queuing remaining items as context) with explicit three-way choices (accept, revise/rewrite with feedback, or reject/defer) and partial acceptance or batch splitting, then combine only the accepted rewrites for a combined context-fit replacement read before requesting exact `edit` approval, backup, `complete-write`, and a second detection pass.

**Gate:** Each in-scope file has a full result for its requested language procedure or an explicit `skipped` or `partial` language result. Reports contain severity mappings, engine and fallback details, coverage, and degradation. Every accepted rewrite has exact `edit` approval, a backup ID, an execution receipt, and second-pass detection. Every finding has a tracker decision. A failure in a required upstream or local execution path leaves the affected coverage blocked rather than producing a clean result.

## 9. Final review

**Inputs:** Current manuscript, Story Bible, approved revision plan, target reader, and review checklists.

**Work:** Run `author-review` with `review_mode=final`. Keep intent and consistency, writing standards, and fresh reader independent through its chunk -> volume/phase -> book protocol. Intent and standards chunks may run in parallel; fresh remains sequential with one logical reviewer and only its own reader-state. Without subagents, use resumable separate-session handoffs. This operation produces findings only.

**Gate:** For each perspective, every required chunk report and applicable synthesis report validates for the same current `scope_id`, all required final-review checks are covered, and findings are linked in the tracker. Any missing unit or synthesis leaves coverage partial or skipped. Record dissent without merging it away. Later manuscript or baseline changes make the affected final review stale. Return findings for author decisions; do not edit the manuscript. A `current-scope-review` cannot satisfy this gate.
