# Current-draft operation gates

Load each operation as reached. Apply the [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop) throughout the authorized requested pass. Use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md`.

After each verified operation or explicit decision, run the next authorized work in the same turn. Follow [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes): record the next operation `in_progress` with scope, reason, persistent artifacts and `--session-note-stdin --digest`. Match `Operation` to `--operation`; put completed work in `Work performed`. Reuse a matching note on recovery. Use `blocked` for concrete blockers and `awaiting_author` for required decisions or, at a pause or end, the current operation with the limit or outcome and no question.

Bounded multi-section reading routes in this file replace the general whole-reference rule for noncontiguous ranges. `markdown-sections.mjs --route` resolves source headers and relative cross-file Markdown links to installed paths; resolve any unlinked relative path from its block's `<!-- source: ... -->` directory. Run `node <setup-skill-root>/scripts/markdown-sections.mjs --route <route-name>` once per branch to load every required preamble and section across the shared references in one call without `--help`, directory listing, separate per-file extractions, heading searches, or line-range calculations. For ad-hoc single-file section reads outside the named routes, use `node <setup-skill-root>/scripts/markdown-sections.mjs --file <resolved-path> [--preamble] [--section <exact-heading>]...`. Named routes omit `read-operations.md#Digest` because stopping points create the session note, update `pending_action`, and refresh `PROJECT_STATE.md` in one invocation via `set-pending.mjs --session-note-stdin --digest` (or `--session-note-file <path> [--cleanup-inputs] --digest`).

Within one `/revise-draft` activation (including same-chat author replies to `awaiting_author` gates), a preamble or named section already read completely and still unchanged in context satisfies the same selection in a later bounded reading route when that route's continuation prerequisites are met, and an already-loaded branch route stays reusable across an in-branch approval reply without rerunning it. Restarting `/revise-draft`, resuming in a new session, or lacking those complete earlier reads in context is a new invocation and uses the branch's `-new` route. This reuse does not cross invocations and does not replace the startup `check`, current project-state inspection or `PROJECT_STATE.md` navigation, proposal, scope, or input-hash verification, or runtime CLI validation.

## Operation routing

For each diagnostic callee, supply the operation identifier, destination report path, named inputs and versions, `scope_id`, BCP 47 language, tracker path, and resolved `<setup-skill-root>`. Require `<setup-skill-root>/assets/references/workflow-reporting.md` and finding v2, and supply `../revise-fiction/references/state-and-findings.md` resolved from the callee's installed skill directory as the shared state reference. Record actual operation coverage and subchecks; unknown future story is not a finding by itself. Write author-readable persisted artifact prose (including draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields) in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers.

| Operation | Delegation |
|---|---|
| `intake` | `author-project` with `intake-inventory`, current scope, and semantic intake fields |
| `draft-baseline` | Execute the local [Draft baseline](#2-draft-baseline) procedure with `assets/draft-baseline-template.md`; optional editorial reference: [developmental editing](../../fiction-workshop/references/developmental-editing.md) |
| `diagnostics` | `fiction-workshop` Developmental Editor, scene and chapter scope only |
| `characters` | [4. Characters](#4-characters) for current arc trends and continuity, plus `character-archetypes` on request or for existing profiles |
| `revision-plan` | Draft batches for confirmed requests and all relevant current `open` findings using the shared plan template |
| `chapter-revision` | `fiction-workshop`, scoped to the current revision plan |
| `prose` | `prose-mechanics`, audits 1-18 in upstream order |
| `ai-cleanup` | Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` |
| `current-scope-review` | `author-review` with `review_mode=current-scope` |

During `diagnostics` apply [3. Diagnostics](#3-diagnostics) for local limits. Describe the purpose and uncertainty of splits, merges, reordering, cuts and scene rewrites. Reserve concrete candidates for authorized work.

## 1. Intake

**Inputs:** A v3 project root and at least one readable manuscript file.

**Work:** Use `author-project` `intake-inventory` for every manuscript path, character count, SHA-256 and non-manuscript exclusion. For a first scope, pre-confirmation work is limited to the mechanical inventory and scope proposal based on inventory, manifest language and author choices. For initial scopes or changed membership, order or exclusions, use `record-scope` with explicit author confirmation. For text edits, reuse a current confirmed scope after verified version-only updates. Revision strategies do not add `scope` rows to `## Approvals`. After scope confirmation, read the confirmed-scope manuscript as needed for missing or duplicate chapter identifiers and language coverage. Record these, exclusions and any known author goal. Total length, outline, ending and requested outcome may remain open.

Use a filled copy of `assets/intake-report-template.md` as the `--body` input to `author-project` `scaffold-report` and `--preset intake`. Supply semantic fields yourself. The CLI validates report v2, every template bullet label and level-two heading in any order, a current complete scope and one accurate row per file in confirmed reading order. Omit `--input` to select every scope file. Additional non-scope inputs remain available.

Count Unicode code points in each decoded file, including whitespace and Markdown markup. Use `intake-inventory` values and current-scope reading order. Escape a literal `|` in a path as `\|`; code spans may enclose paths containing backticks.

Record `full`, `partial`, or `skipped`, the BCP 47 language, actual inventory and readability coverage, and reasons for any gaps.

**Gate:** Manifest and tracker validate, every file is accounted for, paths are readable, exclusions are named, and the scope is confirmed. Write an intake report in `reports/intake/`. Missing metadata does not block current-text work.

## First scope before confirmation

Apply the preamble's bounded reading route rules and run this single route command:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:first-scope-before`

Keep reads within the preambles and sections returned by this route; defer Draft baseline, Diagnostics, and unrelated operation sections to their own branches. This route is the complete pre-confirmation reading procedure. On this branch, `author-project` and `revise-fiction` supply only the shared reference sections returned by this route; their entry `SKILL.md` files and other strategies are outside this procedure.

## First scope after confirmation

Apply the preamble's bounded reading route and same-invocation reuse rules. Same-invocation continuation requires that this `/revise-draft` activation completed the before-confirmation route; otherwise follow [First scope new invocation](#first-scope-new-invocation).

### First scope same-invocation continuation

Run only this single incremental route command and reuse earlier complete, unchanged preambles and sections:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:first-scope-after-cont`

After this extraction, follow [Both routes](#both-routes).

### First scope new invocation

Run this single route command:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:first-scope-after-new`

After this extraction, follow [Both routes](#both-routes).

### Both routes

Read the complete [intake report template](../assets/intake-report-template.md) and [draft baseline template](../assets/draft-baseline-template.md), including every template section; the bounded reference selections do not truncate either template. Read `paths.story_bible` (when registered and present) in the same first parallel read batch alongside the two templates. Use [source-fidelity reviewer prompt](../assets/source-fidelity-reviewer-prompt.md) as the dispatch prompt template for the independent Source-fidelity pass.

Keep reads within the preambles and sections returned by the selected route; defer Diagnostics and unrelated operation sections to their own branches. `<setup-skill-root>/assets/references/workflow-reporting.md` is reserved for diagnostic callees (`diagnostics`, `characters`, `prose`, etc.) and is not read separately during `intake` or `draft-baseline`. For explicit intake-only work, omit baseline preparation and stop after intake reporting. For other limited requests, respect [Direct entry and skips](#direct-entry-and-skips).

Confirm that exact unchanged record through `record-scope`; read the confirmed-scope manuscript as needed to complete chapter identifiers, language coverage, and other semantic intake fields. Follow the Writing a report route and Intake procedure with the complete intake report template, and publish and ingest the intake report (including clean reports) in one locked invocation through `scaffold-report --record-findings` so its Audit runs row is registered in the tracker (use `findings.mjs record-findings` for multi-report batches or standalone ingestion). At an explicit stop, record the actual stopping point via `set-pending --session-note-stdin --digest` and return the result per [Reports and stopping points](../SKILL.md#reports-and-stopping-points).

On the default path, use `set-pending --operation draft-baseline --status in_progress --session-note-stdin --digest` with the intake report path and intended next action. Apply [2. Draft baseline](#2-draft-baseline) to persist the proposed `draft-baseline` artifact, and pass its installed `--draft-baseline` validation. Then load `revise-draft:baseline-pub-cont` for automatic publication and continuation into `diagnostics` in the same turn. For an explicit baseline-only request, use the same publication route and stop after saving.

## 2. Draft baseline

**Inputs:** The confirmed current scope, manuscript, and any existing Story Bible or earlier baseline.

**Work:** Read the confirmed-scope manuscript and the complete [draft baseline template](../assets/draft-baseline-template.md). Use `.author-toolkit/proposals/<scope-id>-draft-baseline.md` as internal working input only. Record `Status: proposed`, the active `Scope ID`, and every current manuscript path and SHA-256 in reading order under `Input versions` (`path sha256:<hash>; ...` with real values). Leave `- Updated at:` empty or reuse a UTC timestamp already returned by a CLI in the same turn; `publish-baseline` supplies the final UTC timestamp. Omit confirmation history and use `—` for absent author decisions. When a Story Bible is registered, read it through `paths.story_bible`: fill `PROJECT_TITLE` from its `- Title:` field, using the plain `# Draft Baseline` heading when the field is empty, and keep intent distinct from written events. The manifest records no project title.

Complete the `Source-fidelity review` contract below, including its fresh-context pass after drafting and before publication, and apply every correction and move in the main drafting flow. This section and the structural template are the complete authoring contract. Run the installed validation below; on failure, use its diagnostics to correct the proposal and rerun it until it passes before publication. Read CLI internals only when diagnosing a validator defect. The validator checks structure, the explicit citation forms in this authoring contract, and `revise` result consistency only where a parsed path-and-line citation identifies the assertion boundary; it does not check atomicity, semantic manuscript support, or result consistency for free-form citations.

### Authoring contract

Record only facts directly established by the current manuscript. Assign one stable `O-NNN` ID to each atomic factual or temporal assertion, using one single-line bullet in the form `- [O-001] assertion`. Within each `###` subsection, every nonempty line must be one of these single-line assertion bullets. Reuse that ID in the source-fidelity review and any destination after reclassification. Cite the supporting manuscript path and line for every assertion. Focus assertions on key premise, conflict, character choices, stated feelings and observed shifts, world facts, timeline constraints, and chapter events rather than line-by-line paraphrasing of descriptive detail. Summarize at scene or event-beat granularity (typically ~8–18 key assertions for a single short chapter rather than paragraph-by-paragraph restatement). Keep each `O-NNN` bullet concise—preferring 1–2 clauses on one cohesive beat so verification stays bounded, while consecutive directly supported actions on one cohesive beat remain atomic. Follow the [Operation routing](#operation-routing) language rule for all baseline prose and review explanations rather than translating the manuscript into another language (keeping English contract headings, table headers, and dispositions).

In both `Inferred from the text` and `Unknown or unwritten`, use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`, and use `—` for an entry drafted directly in that table rather than moved from `Observed in the text` (for example, `O-003` identifies a moved assertion; `—` identifies a direct interpretation—even when it cites the same manuscript passage as an observed assertion—or a newly drafted unknown). Interpretations are working assumptions until the author explicitly turns them into creative decisions. Valid `Unknown or unwritten` entries include future turns, total length, character outcomes, and ending; no entry requires immediate resolution by default.

File counts, scope membership, and hashes are intake metadata, not facts directly established by the manuscript; keep them out of `Observed in the text`. For example, revise `manuscript/1.md is the only manuscript file and has no chapter headings` to `manuscript/1.md has no chapter headings`.

Directly established events and changes in a character's stated feelings, choices, or behavior remain under `Observed in the text`. Narrative-function judgments, including identifying a `first turning point`, `climax`, or character-arc trajectory, belong in `Inferred from the text` even when the underlying event is directly supported. For example, `She decides to try on the garment` can remain observed with a supporting citation; labeling that decision the `first turning point` or `climax` is an interpretation and requires an alternative or uncertainty.

### Source-fidelity review

After drafting the complete proposal and before publication, run a fresh-context Source-fidelity pass. Its only inputs are the confirmed-scope manuscript, the pre-review per-ID assertion, citation, and classification drafts, and [source-fidelity reviewer prompt](../assets/source-fidelity-reviewer-prompt.md) (the single authoritative per-ID review standard). The reviewer dispatch prompt must state that those named inputs are the reviewer's only inputs, and that toolkit skills, templates, validators, tests, and other project state (Story Bible, reports, sessions, manifest) are not inputs. Whenever the read-only subagent can read files directly, pass the confirmed-scope manuscript file paths rather than inlining full manuscript text and restrict it to reading only those listed manuscript paths; inline manuscript excerpts only when direct file reading is unavailable. When a scope exceeds ~8–10 assertions, split the independent Source-fidelity pass into ascending ID batches of ~8–10 assertions rather than a single oversized pass. When read-only subagent capability is available and authorized, use one new, non-resume read-only subagent per batch (in parallel when supported, or sequentially otherwise) as the independent reviewer rather than same-context review. If that route is unavailable or fails, use another genuinely fresh context when one can be obtained. Perform the same pass in the current context only when no fresh context can be obtained—applying [source-fidelity reviewer prompt](../assets/source-fidelity-reviewer-prompt.md) directly—and tell the author why a fresh context was unavailable. Record that limitation in the session note. The independent reviewer returns only the per-ID review table data rows (no Markdown header row and no `| --- |` separator row), one complete row per ID with an independently chosen `keep`, `revise`, or applicable move disposition and every required cell completed, and writes to neither the manuscript nor project state.

In the main drafting flow, transfer those independent rows into the per-ID table so every ID drafted under `Observed in the text` has one review row and one disposition: `keep`, `revise`, `move to Inferred from the text`, or `move to Unknown or unwritten` (a summary claim does not replace the review rows):
- `keep`: use `—` in cells 2, 3, and 5 (drafted assertion, manuscript support, and result); the ID references the retained assertion and citation under `Observed in the text`.
- `revise`: retain the ID in `Observed in the text` and preserve the reviewer's cell 3 rationale (never strip it down to a bare path-and-line citation); deleting an unsupported clause from a retained assertion is a `revise` (no `split`). For trailing-citation or citation-only revisions, cell 5 holds the complete replacement assertion text without citations (unchanged text for a citation-only revision) and the main drafting flow appends/updates the cell 3 citation on the final Observed bullet (e.g., ``| O-002 | She returned at 17:00. | `manuscript/1.md:5` records 18:00. | revise | She returned at 18:00. |`` -> ``- [O-002] She returned at 18:00. (`manuscript/1.md:5`)``; citation-only: ``| O-004 | She unlocks the door and sets her bag on the table. | `manuscript/1.md:4-5` supports both actions. | revise | She unlocks the door and sets her bag on the table. |`` -> ``- [O-004] She unlocks the door and sets her bag on the table. (`manuscript/1.md:4-5`)``). For revisions with inline `path:line` + `「…」` verbatim quotation(s), cell 5 holds the complete final assertion including its inline citations and the main drafting flow uses cell 5 verbatim as the final Observed bullet without appending an extra trailing citation (e.g., ``| O-005 | 她说明天一定联系。 | `manuscript/1.md:7` 原文为「可能明天联系」。 | revise | 她提到 `manuscript/1.md:7`「可能明天联系」。 |`` -> ``- [O-005] 她提到 `manuscript/1.md:7`「可能明天联系」。``).
- `move to Inferred from the text` / `move to Unknown or unwritten`: remove the ID from `Observed in the text`, place the same ID and resulting entry in the named destination table, and record the resulting statement or destination.

The caller must apply every correction and move before publication. Reconcile the same character, object, event, or timeline across all three sections. Cross-check each event's timing across `Premise and current conflict`, `World facts and timeline constraints` and `Chapter order and manuscript events` against cited manuscript lines, even across batches. For demonstrably unsupported or conflicting observations, including `keep`, rebuild and repeat source review only for affected IDs. Correct `Inferred from the text` and `Unknown or unwritten` in place without new review rows. Freeze other `keep` items after one pass and record residual doubts under `Open questions and scope notes`. This is part of `draft-baseline`, not an `author-review` operation or a separate evidence artifact.

Run `node <setup-skill-root>/scripts/validate.mjs --project-root <project-root> --draft-baseline .author-toolkit/proposals/<scope-id>-draft-baseline.md` after applying the review and before publication. Use portable path-and-line citations (such as `manuscript/1.md:3`) and enclose verbatim manuscript quotations exclusively in `「…」` (not `"..."` or `“...”`). Read [Draft-baseline validation reference](draft-baseline-validation.md) on demand for validator diagnostics or citation, quotation, clause-boundary, and `revise` cell-5 comparison rules.

**Gate:** Cover premise and conflict as written, principal characters, stated feelings and observed shifts, world facts, timeline constraints and open questions. Identify `scope_id` and input versions. The source-fidelity review, including its required fresh-context pass or, only when no fresh context can be obtained, its same-context fallback with the concrete reason disclosed to the author and recorded in the session note, and installed draft-baseline validator pass before publication; the review evaluates the baseline against the manuscript, rather than the manuscript against the baseline. Every final assertion ID has exactly one review row, every `keep` or `revise` ID remains under `Observed in the text`, and every move ID occurs in its named destination. For each `revise` row with that machine-readable boundary, the resulting statement matches the final Observed assertion; free-form result consistency remains part of semantic review. Every retained factual and temporal assertion has a cited manuscript path and line that directly supports it. Require at least one review row and an explicit `path:line` citation on every final Observed assertion. Relative-time and event-order expressions in the manuscript's language, including `yesterday`, `today`, `arrival`, `check-in`, and their equivalents, are reconciled with the scene chronology across sections. Premise, timeline, and other observed statements do not contradict one another; unsupported or conflicting assertions are corrected or moved to `Inferred from the text` or `Unknown or unwritten` before publication. Unknown future turns and ending are valid entries and do not block diagnostics.

## Automatic baseline publication

For `draft-baseline`, apply the preamble's bounded reading route and same-invocation reuse rules. Same-invocation continuation requires that this `/revise-draft` activation completed the preceding draft-baseline reading routes with those preambles and sections unchanged; otherwise follow [Baseline publication new invocation](#baseline-publication-new-invocation).

### Baseline publication same-invocation continuation

Run only this single incremental route command and reuse earlier complete, unchanged preambles and sections:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:baseline-pub-cont`

After this extraction, follow [Both publication routes](#both-publication-routes).

### Baseline publication new invocation

Run this single route command:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:baseline-pub-new`

After this extraction, follow [Both publication routes](#both-publication-routes).

### Both publication routes

Keep reads within the preambles and sections returned by the selected route. This route is the complete baseline-publication callee contract and excludes the `author-project` and `revise-fiction` entry `SKILL.md` files; their selected shared reference sections are the only callee contracts for this branch. Defer unrelated operation sections to their own branches.

Follow [Task-based reading](../../revise-fiction/references/state-and-findings.md#task-based-reading) and [Scope and input currency](../../revise-fiction/references/state-and-findings.md#scope-and-input-currency). Require a confirmed current scope. Preserve historical approvals, backups and receipts. For an interrupted approved legacy write, follow [Execution recovery and reconciliation](../../author-project/references/operations.md#execution-recovery-and-reconciliation) before updating its target. Automatic publication cannot reconcile or clear unverified approvals.

1. **Resume or refresh.** Treat legacy `draft-baseline` confirmation and publication prompts as interrupted work. Inspect the canonical file and `pending_action.artifacts` (including the index or session note). On resume, reuse a project-validated `derived` or legacy `confirmed` root baseline only if it covers the intended work, confirmed scope, exact ordered paths, hashes and dependencies; skip step 2 and finish missing downstream steps without republishing. Preserve custom-path files as history and rebuild at the canonical path. Reuse a reviewed `proposed` input only when its review and versions still match; revalidate its actual path. Otherwise follow [2. Draft baseline](#2-draft-baseline). After edits and a verified confirmed scope, refresh affected observations, citations, inferences and unknowns across the target scope; repeat source review for changed or unsupported assertions. Incorporate author corrections by checking the manuscript; keep creative intent separate.
2. **Save.** After the review and validation pass, run `writes.mjs publish-baseline` per [Publish baseline](../../author-project/references/operations.md#publish-baseline) with the reviewed proposal. It rechecks scope currency and exact input versions; do not run a redundant `intake-inventory.mjs` or separate hash check beforehand. Require success and use the returned `output_sha256` of `draft-baseline.md` (`Status: derived`). No author confirmation or publication approval is required. If inputs changed, reconcile scope and refresh; if blocked, record `blocked` with the reason and persistent paths when possible, and stop before diagnostics.
3. **Check dependencies.** Apply [Stale propagation](../../revise-fiction/references/state-and-findings.md#stale-propagation) to every affected dependency. For existing dependent evidence load [Evidence reuse across skills](../../revise-fiction/references/state-and-findings.md#evidence-reuse-across-skills) and [Coverage units and synthesis](../../revise-fiction/references/state-and-findings.md#coverage-units-and-synthesis) on demand. Follow the changing-finding-status route when recording stale findings.
4. **Continue.** Use [Set pending](../../author-project/references/operations.md#set-pending) per [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes) with the saved path, version, reason and session note. For initial default `revise-draft` publication, record `--operation diagnostics --status in_progress --artifact draft-baseline.md --digest` with `--session-note-stdin` (`Operation: diagnostics`), then run `revise-draft:diagnostics-cont` if all preceding routes remain in context, otherwise `revise-draft:diagnostics-new`, in the same turn. Resume any current diagnostics at the first unfinished step. After a refresh in default revision, including on resume, return to [Revision loop](#revision-loop) with the new dependencies. For another strategy or a limited request, resume only the caller's authorized work. Respect explicit limits and pauses: for a baseline-only stop record `--operation draft-baseline --status awaiting_author` with that reason and `--session-note-stdin --digest`, then return the result per [Reports and stopping points](../SKILL.md#reports-and-stopping-points).

## 3. Diagnostics

**Inputs:** Current manuscript, draft-baseline, and scope.

**Work:** Run `fiction-workshop` Developmental Editor for scene-level and local chapter diagnosis. Examine scene goal/conflict/outcome, causality, chapter function, information release, local pacing, transitions, and current climactic turns. Prioritize high-leverage scene and chapter structural, causal, information-release, and pacing issues rather than enumerating paragraph-by-paragraph non-defect detail. Exclude act-level landmark placement, percentage timing, full-book ending completeness, and missing future beats. Never force the current last chapter into a climax or resolution role.

**Gate:** Cover every selected chapter, disclose assumptions and local structural risks, and register findings against existing text in the tracker. Register coverage after ingestion and refresh the review brief after decisions. Unwritten material remains an open question. Current-draft revision convergence requires full local coverage units for every target-scope chapter, a full-target synthesis and no `open` findings.

Across `revise-draft`, `revise-increment` and `revise-request`, preserve prior decisions and carry current in-scope `open` findings into `revision-plan` automatically. Finish `diagnostics` on evidence, without per-finding decisions.

## Diagnostics reading route

For `diagnostics`, apply the preamble's bounded reading route and same-invocation reuse rules. Same-invocation continuation requires that this `/revise-draft` activation completed the before-confirmation, after-confirmation, and baseline-publication reading routes with every reused preamble and section unchanged; otherwise follow [Diagnostics new invocation](#diagnostics-new-invocation).

### Diagnostics same-invocation continuation

Run only this single incremental route command (including the bounded `fiction-workshop/SKILL.md` extraction) and reuse earlier complete, unchanged preambles and sections:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:diagnostics-cont`

After this extraction, follow [Both diagnostics routes](#both-diagnostics-routes).

### Diagnostics new invocation

Run this single route command (including the bounded `fiction-workshop/SKILL.md` extraction):

- `node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:diagnostics-new`

After this extraction, follow [Both diagnostics routes](#both-diagnostics-routes).

### Both diagnostics routes

Keep reads within the preambles and sections returned by the selected route; defer unrelated operation sections to their own branches. This route is the complete Diagnostics shared-state callee contract and excludes the `author-project` and `revise-fiction` entry `SKILL.md` files. Both `revise-draft:diagnostics-cont` and `revise-draft:diagnostics-new` already bundle the Diagnostics editorial entry-file exception (only the preamble and two named sections `Editorial Personas` and `Finding Format` of [fiction-workshop `SKILL.md`](../../fiction-workshop/SKILL.md), not the complete entry file) and `<setup-skill-root>/assets/references/workflow-reporting.md`, so neither a separate `fiction-workshop/SKILL.md` extraction call nor a separate `workflow-reporting.md` read is needed. The conditional sections (`Strategy switching and evidence reuse`, `Current-draft revision convergence and reports`, `Current-draft revision convergence`, `Revalidating stale findings`, and `Recording finding decisions`) are omitted from default `revise-draft:diagnostics-cont` / `revise-draft:diagnostics-new`; load them on demand via `markdown-sections.mjs --file ... --section ...` for strategy switch or local-unit reuse, claiming current-draft revision convergence or hitting strict execution failure, or the finding checks in step 3. For diagnosis, reuse the exact preset per `workflow-reporting.md` when eligible. Load the complete [developmental editing reference](../../fiction-workshop/references/developmental-editing.md) and `node <setup-skill-root>/scripts/terminology.mjs --preset report-findings` in parallel when both are needed. Then apply the current-draft scene and chapter limits above instead of its act-level, percentage-timing, or completed-ending checks.

Follow [Task-based reading](../../revise-fiction/references/state-and-findings.md#task-based-reading), [Shared scope and evidence](../../author-project/references/operations.md#shared-scope-and-evidence), and [Scope and input currency](../../revise-fiction/references/state-and-findings.md#scope-and-input-currency) to verify the confirmed current scope, current manuscript and baseline input hashes, and dependency state before diagnosis or evidence reuse. If any input or dependency changed, apply [Stale propagation](../../revise-fiction/references/state-and-findings.md#stale-propagation) and restore the affected evidence to current before continuing. Reuse full local coverage units only through [Strategy switching and evidence reuse](#strategy-switching-and-evidence-reuse), [Evidence reuse across skills](../../revise-fiction/references/state-and-findings.md#evidence-reuse-across-skills), and [Coverage units and synthesis](../../revise-fiction/references/state-and-findings.md#coverage-units-and-synthesis); reevaluate every applicable full-target synthesis after relevant changes.

**Resume:** Recheck the report, tracker, coverage, validation and session against this gate and the author's limits. Resume incomplete work at the first missing step. With current, complete evidence, advance past legacy `diagnostics` / `awaiting_author` finding queues or next-operation waits without replaying prompts or republishing. Apply the [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop) to explicit decisions, limits and pauses.

**Completion checklist (run in order):**

1. **Publish and ingest report (`scaffold-report --record-findings`):** Follow the Writing a report route with [Report envelope](../../revise-fiction/references/state-and-findings.md#report-envelope) and [Finding identity across reruns](../../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns); allocate the complete finding-ID block through [Finding allocation and ingestion](../../author-project/references/operations.md#finding-allocation-and-ingestion), publish and ingest a single report (including clean reports) in one locked invocation through [Scaffold report](../../author-project/references/operations.md#scaffold-report) with `--record-findings`—passing `--dependency draft-baseline.md` when a published baseline exists so report inputs match downstream coverage-unit dependencies, or `--no-baseline-dependency` when intentionally omitting it—or publish each report and record a multi-report batch together through `findings.mjs record-findings`.
2. **Register coverage (`coverage-index`):** Persist full local coverage units with dependencies for independently covered chapters and any full-target synthesis. Register them through [Coverage index](../../author-project/references/operations.md#coverage-index) without waiting for author finding decisions.
3. **Verify:** Reconcile existing decisions through [Review brief and decision reuse](../../revise-fiction/references/state-and-findings.md#review-brief-and-decision-reuse) and [Living tracker](../../revise-fiction/references/state-and-findings.md#living-tracker). Follow [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop). After ingestion or on resume, if a `stale` ID recurs or its history is unclear, load [Revalidating stale findings](../../revise-fiction/references/state-and-findings.md#revalidating-stale-findings) and [Recording finding decisions](../../author-project/references/operations.md#recording-finding-decisions) on demand. Also load the latter for explicit author decisions or stale reasons. Record each explicit choice without prompting for remaining IDs. Automatic inclusion is neither acceptance nor deferral: never call `decide` for it or for `continue`. Refresh the [Review brief](../../author-project/references/operations.md#review-brief) after tracker changes. Run `review-brief.mjs` serially before `check.mjs --full` (never in parallel, to avoid `not_applicable`); `check --full` is read-only and incompatible with `--digest` (use `set-pending --digest` at the transition). In scripts use `check.mjs --full --json`. Keep exit status, `valid`, `execution_gate`, `status.recorded_blockers` and `evidence.input_mismatches` including `count` and `operations`. Reassess flagged evidence before reuse even on success. Require success before step 4. Load and apply [Current-draft revision convergence and reports](#current-draft-revision-convergence-and-reports) and [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence) on demand only when claiming current-draft revision convergence (not for ordinary operation reports).
4. **Advance:** Summarize current `open` findings in the session note. Follow [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes) and [Set pending](../../author-project/references/operations.md#set-pending) with scope, reason and persistent evidence. When authorized, run `set-pending --operation characters --status in_progress --session-note-stdin --digest` (`Operation: characters`, diagnostics results in `Work performed`), then load and execute [4. Characters](#4-characters) in the same turn without a next-operation question. In the [Revision loop](#revision-loop), verify the `characters` gate even on reuse. Otherwise, if already covered or outside the request, advance to the first unfinished authorized operation, if any. Reuse a matching existing note via `--artifact` on recovery.

## 4. Characters

**Inputs:** Current manuscript, draft-baseline, local findings, and any existing archetype profiles.

**Work:** Apply [Character Consultant](../../fiction-workshop/references/character-work.md) for current motivation, voice, choices and arc trends, then [Continuity Tracker](../../fiction-workshop/references/continuity-tracking.md) for timeline, relationships, knowledge states and world facts. Use archetype Conformance for existing profiles or another mode on request. Require neither full-cast readiness nor final arc resolution. For reports with a published baseline, pass `--dependency draft-baseline.md` or `--no-baseline-dependency` if intentionally omitted. Match report dependencies in full local coverage units for independently covered paths.

**Gate:** Cover requested characters and continuity. Verify baseline discrepancies against the manuscript, refresh affected baseline evidence automatically, recheck dependencies and label unresolved facts. Reports list actual subchecks and omitted full-arc or ensemble checks. Publish and ingest reports, register coverage, refresh the review brief and verify with `check.mjs --full` in order. In scripts use `--full --json` per [Revision evidence](../../author-project/references/read-operations.md#revision-evidence). For current-draft revision convergence compose current local coverage and a full-target synthesis for every requested path and subcheck. Keep new findings `open`. On recheck in default `revise-draft`, use [Revision loop](#revision-loop) to choose the next operation. Otherwise continue to [5. Revision plan](#5-revision-plan) with `--operation revision-plan --status in_progress --session-note-stdin --digest` when planning is in scope.

## 5. Revision plan

**Inputs:** Current baselines, request, reports, tracker and confirmed scope.

**Work:** Automatically draft the plan from confirmed requests, accepted findings and every relevant current in-scope `open` finding, including `structure`, `diagnostics` and `characters` wherever applicable. Match tracker IDs to current reports and reusable coverage for the target scope, checking inputs, subchecks and dependencies. Before filtering IDs, apply [Revalidating stale findings](../../revise-fiction/references/state-and-findings.md#revalidating-stale-findings) to recurring `stale` IDs and unclear histories. Deduplicate by ID, preserve explicit decisions and exclude `deferred`, `dismissed`, `resolved` and `stale` findings from proposed edits. Recheck this set before reusing a plan or a no-edit skip.

**No-edit skip:** Record `revision-plan` and `chapter-revision` as skipped only if required evidence is current, no accepted finding or confirmed request requires an edit and no relevant current `open` finding remains. Continue to the next authorized operation.

Otherwise, use `../../revise-fiction/assets/revision-plan-template.md` at `.author-toolkit/revision-plan/<plan-id>.md`. Link each included ID to a proposed action, path, input version, order, scope, baseline impact and batch, noting cross-item dependencies so `chapter-revision` can review concrete rewrites one item at a time and split or partially accept a batch cleanly. Keep deferred and dismissed decisions visible.

**Gate:** Map every included ID to a batch or an explicit author deferral. For plan-only work deliver the draft with alternatives and end. For revision, automatically adopt the verified plan and in-scope files per [Findings and planning](../../revise-fiction/references/state-and-findings.md#findings-and-planning), including on resume. Record `--operation chapter-revision --status in_progress` and proceed directly to the first ready candidate in the same turn.

## 6. Chapter revision

**Inputs:** Current revision plan, draft-baseline, manuscript, and tracker.

Bring each planned `open` finding to the author with its concrete manuscript candidate, including single-item batches. Rejecting wording alone leaves the finding undecided. Keep the finding `open` after candidate acceptance until the accepted fix is applied and verified by current evidence.

**Work:** Diagnose one batch without writing. Apply `<setup-skill-root>/assets/references/context-fit.md` before presenting an edit proposal. Follow the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) from first candidate through scope refresh. Use the conditional accept option for each candidate per [Concrete edit proposals](../../revise-fiction/references/state-and-findings.md#concrete-edit-proposals). Support partial acceptance and batch splitting. Record exact `edit` approval only for accepted edits after a clean combined context-fit check.

For authorized writes, including splits, merges, reordering, cuts and scene rewrites, follow [Tracker and approvals](../../author-project/references/operations.md#tracker-and-approvals), [Backup and creation commit](../../author-project/references/operations.md#backup-and-creation-commit), [Complete write](../../author-project/references/operations.md#complete-write) and [Revision scope after edits](../../author-project/references/operations.md#revision-scope-after-edits). Membership, reading order or exclusion changes require a new author-confirmed scope. After verified publication and scope confirmation, refresh affected baseline evidence and recheck continuity. In default `revise-draft`, follow [Revision loop](#revision-loop) before dependent batches or `prose`.

**Gate:** Every planned batch (or split sub-batch) is completed for its accepted edits, split with rejected or deferred items explicitly recorded, or explicitly deferred; each modified file has a backup linked to its approval and a completed execution receipt, no accepted write batch is unverified or partially edited, and affected evidence is marked stale by dependency.

## 7. Prose

**Inputs:** Intake, confirmed scope, language metadata, current manuscript, and tracker.

**Work:** In default `revise-draft`, verify stability per [Revision loop](#revision-loop) before starting or resuming after edits. The author may enter directly without diagnostics or a full-book baseline. For concrete fixes, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Check for approved but unexecuted edits to the selected text; explain rework risk and record a `prose-risk` approval for that exact scope if the author proceeds. Run selected `prose-mechanics` audits 1-18 one at a time in upstream order, following its shared audit continuation rule. Register findings and continue on verified evidence. For any in-scope fix, apply the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) from first proposal through scope refresh. Use the conditional accept option for each candidate; record exact `edit` approval from explicit decisions only after the combined context-fit check passes. Persist and accumulate full local coverage units for each fully covered path and requested audit; create the complete full-target synthesis only after the selected queue finishes. Issues outside the scope and unknown future structure do not block this operation.

**Gate:** Each selected audit has a current report for the scope, new findings remain `open` pending explicit decisions or verified resolution, and accepted fixes have exact `edit` approvals, backups, and execution receipts. Record unselected audits and limited operation coverage in the report. A requested pass intended to establish current-draft revision convergence covers audits 1-18 with current local coverage and a full-target synthesis rather than carrying an unselected-audit gap into that claim.

## 8. AI cleanup

**Inputs:** Confirmed scope, language metadata, current manuscript, and tracker.

**Work:** Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md`. For concrete rewrites, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Use the upstream skill for English spans and the local Chinese catalog for Chinese spans. Apply the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) from first proposal through scope refresh. Use the conditional accept option for each candidate; record exact `edit` approval from explicit decisions only after the combined context-fit check passes. A second detection follows every accepted rewrite. Recheck dependencies via [Revision loop](#revision-loop) in default `revise-draft`. Persist full local coverage units for every fully covered path and requested check, including engine and dependency identity.

**Gate:** Every in-scope file has full, partial, or skipped language coverage with engine and degradation details. Register findings without requiring a decision queue. For detection-only work, deliver the results. Verify that accepted rewrites have exact `edit` approvals, backups, execution receipts, and second detection. An upstream failure blocks the operation rather than producing a clean result. Partial or skipped requested applicable coverage prevents current-draft revision convergence; a narrowed requested pass names its actual limits. Documented inapplicable language checks remain explicitly `skipped` with their reasons.

## 9. Current-scope review

**Inputs:** Confirmed scope, current manuscript, relevant baselines, current revision plan when used, target reader when known, and review checklists.

**Work:** Run `author-review` with `review_mode=current-scope`: independent intent, standards and sequential fresh-reader perspectives on one `scope_id`. Use resumable separate-session handoffs without subagents. For each chunk and synthesis, apply [Review brief and decision reuse](../../revise-fiction/references/state-and-findings.md#review-brief-and-decision-reuse) to independent drafts before publishing and ingesting findings. `revise-request` may instead supply its author-confirmed `review_mode=request` and declared request-review units; that mode does not satisfy the full-target current-scope review requirement for current-draft revision convergence.

**Gate:** For each perspective, every required chunk report and applicable synthesis report validates for the same scope and lists actual subchecks. Any missing unit or synthesis leaves coverage partial or skipped. Full-book ending, complete landmark coverage, and other inapplicable checks are explicitly `skipped`. The reports and session state describe only the target scope, never a completed book or final review. Later changes stale the affected review evidence. Deliver review-only results without a decision queue. For default `revise-draft`, follow [Revision loop](#revision-loop) after ingestion or on resume. Other strategies retain their own review transitions.

## Revision loop

Only for default authorized `revise-draft` revision. Respect [Direct entry and skips](#direct-entry-and-skips), narrowed requested passes, analysis-only and review-only limits, and pauses. Carry the trigger and remaining work in the session note. On resume reconstruct progress from the session, evidence, decisions and execution receipts before following `pending_action`.

- After `current-scope-review`, re-enter at step 1 if revision remains (including relevant current `open` findings) or required upstream coverage is missing or stale. Otherwise go to step 4.
- After structural `chapter-revision` edits, re-enter at step 1 before dependent batches or `prose`. Apply [Stale propagation](../../revise-fiction/references/state-and-findings.md#stale-propagation) to every change, including continuity, baseline, `prose` and `ai-cleanup` edits; re-enter when they invalidate upstream evidence.

1. Recheck the confirmed scope, ordered paths, hashes, exclusions and dependencies. Bring [1. Intake](#1-intake) current with `intake-inventory` and `scaffold-report` as needed. Use [Automatic baseline publication](#automatic-baseline-publication) for a missing or affected `draft-baseline`. A changed baseline hash invalidates all dependents, even for unchanged chapters.
2. Visit `diagnostics` → `characters` even if both pass by reuse. Apply [Strategy switching and evidence reuse](#strategy-switching-and-evidence-reuse) and [Coverage units and synthesis](../../revise-fiction/references/state-and-findings.md#coverage-units-and-synthesis). For existing units use `coverage-index.mjs --manifest FILE --inspect OPERATION --audit NAME --json` per [Revision evidence](../../author-project/references/read-operations.md#revision-evidence). Run only missing or invalidated checks. Combine matching full local coverage units with new ones, publish each affected full-target synthesis and update the coverage index without republishing current evidence.
3. Reconcile IDs and author decisions per [Finding identity across reruns](../../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns) and [Revalidating stale findings](../../revise-fiction/references/state-and-findings.md#revalidating-stale-findings). Match written batches to approvals, backups and execution receipts. Check accepted fixes against current text and evidence; use `decide --status resolved` only for verified fixes. Absence on rerun alone is insufficient.

   Even after the final batch, refresh stale plan dependencies (scope, input versions, baseline and reports), finding links and batch results in a new plan revision. Preserve original batch versions and never replay executed batches. Choose by remaining work:
   - Return to `revision-plan` → `chapter-revision` with every relevant current in-scope `open` finding from review and audits plus outstanding accepted or requested edits. Rebuild only affected unfinished work. Apply the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) to every edit.
   - With no such work, both gates passed and batches accounted for, supply the current plan for review (no-edit skip only for unedited work per [5. Revision plan](#5-revision-plan)). Continue to `prose` → `ai-cleanup` → `current-scope-review`.
4. Require current coverage and full-target current-scope review after the latest edit. If review is incomplete, finish it and recheck the triggers above. With no trigger, apply [Current-draft revision convergence and reports](#current-draft-revision-convergence-and-reports).

If inputs, evidence gaps, remaining work and decisions are unchanged, resume the first unfinished step instead of cycling. At a genuine author gate ask only for the needed decision; if progress is impossible, record the concrete blocker as `blocked`.

## Direct entry and skips

The author may request direct `prose` or `ai-cleanup`, or a limited review. These entries require current intake evidence, a confirmed scope, and language metadata. Chapter revision also needs a current revision plan. Apply the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) to every authorized manuscript edit, including direct fixes and rewrites. Record skipped operations and gaps in the session and applicable tracker records. At the analysis-only boundary deliver the results and end without proposing edits, adding operations or asking what to run next. For a no-edit skip of `revision-plan` and `chapter-revision`, apply [5. Revision plan](#5-revision-plan). A direct entry or narrowed requested pass does not by itself establish current-draft revision convergence.

For rework risk and `prose-risk` approval, apply [7. Prose](#7-prose).

## Strategy switching and evidence reuse

End completed work with the result. Route only when the author explicitly selects a next goal or requests a switch. Preserve shared project state; reconcile interrupted writes or commits first. At a stable operation gate, show only the matching strategy's exact command and await explicit invocation. Match expansion after creation to `revise-increment`. For a full-manuscript scope that has reached current-draft revision convergence, match creation to `write-fiction`, full-book revision to `revise-fiction` and requested edits to `revise-request`. Each strategy verifies its own entry conditions.

Reuse full local coverage units only when source-report identity, operation, paths and hashes, subchecks, and dependencies match. Keep the unit's original scope for provenance and use the target scope for the composed index and synthesis. Reevaluate every applicable whole-book synthesis after changed text, membership, reading order, or dependencies, even when some local units remain reusable. Creation evidence does not satisfy `chapter-revision`. Review jobs and fresh-reader continuity retain their same-scope and actual-reading requirements.

## Unrecoverable execution evidence

When the strict execution gate fails, follow the shared recovery decision in [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence). Reconcile only evidence candidates accepted by the read-only recovery audit, then repeat the strict gate and the remaining strategy conditions. If the audit reports zero reconcilable approvals, do not repeat reconciliation or present another revision pass as a repair. Present one author decision: locate additional preserved post-write evidence for another audit, or end recovery with current-draft revision convergence explicitly not established for the selected scope. Record that decision, the audit counts, the continuing unverified approvals, and the resulting `awaiting_author` or `blocked` pending action. Preserve the approvals and write gate unchanged. A new scope, baseline, request, or narrowed pass cannot close this historical execution blocker.

## Current-draft revision convergence and reports

Use the shared [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence) definition before claiming that state for a requested pass. Validate the canonical `draft-baseline.md` against the project and verify its scope and ordered manuscript versions before relying on it. Persist full local coverage units for independently covered paths so later dependent strategies can reuse them under their own entry and evidence gates. Use `author-project status` with `--scope-id <target-scope-id> --require-execution`, including on resume. Open findings prevent current-draft revision convergence.

Do not repeatedly recommend outlining, choosing an ending, or switching to `revise-fiction`. Mention that path only when the author asks for full-book structure or final review. Do not auto-write future scenes or run `story-structure` Map as a substitute for current-draft revision.
