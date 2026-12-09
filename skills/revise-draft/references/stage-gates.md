# Current-draft operation gates

Load only the current operation. Evidence comes from the shared project and is judged by operation, scope, input versions, subchecks, and dependencies. Finish each operation with `awaiting_author`; the author starts the next one explicitly. At every author gate, also follow the [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop) and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md`.

At a stable operation gate, the author may switch to `write-fiction`, `revise-fiction`, `revise-increment`, or `revise-request` through its exact command; no entry starts automatically. Reuse a local coverage unit only when every path, hash, subcheck, and dependency matches. Reevaluate every applicable whole-book synthesis after relevant changes instead of carrying it forward with unchanged local units. Creation evidence does not satisfy `chapter-revision`. Before claiming current-draft revision convergence for a requested pass, apply the shared [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence) definition.

## Operation routing

For each diagnostic callee, supply the operation identifier, destination report path, named inputs and versions, `scope_id`, BCP 47 language, tracker path, and resolved `<setup-skill-root>`. Require `<setup-skill-root>/assets/references/workflow-reporting.md` and finding v2, and supply `../revise-fiction/references/state-and-findings.md` resolved from the callee's installed skill directory as the shared state reference. Record actual operation coverage and subchecks; unknown future story is not a finding by itself.

| Operation | Delegation |
|---|---|
| `intake` | `author-project` with `intake-inventory`, current scope, and semantic intake fields |
| `draft-baseline` | Execute the local [Draft baseline](#2-draft-baseline) procedure with `assets/draft-baseline-template.md`; optional editorial reference: [developmental editing](../../fiction-workshop/references/developmental-editing.md) |
| `diagnostics` | `fiction-workshop` Developmental Editor, scene and chapter scope only |
| `characters` | Character Consultant and Continuity Tracker; `character-archetypes` when requested or when profiles already exist |
| `revision-plan` | Consolidate accepted findings using the shared plan template |
| `chapter-revision` | `fiction-workshop`, scoped to the approved plan |
| `prose` | `prose-mechanics`, audits 1-18 in upstream order |
| `ai-cleanup` | Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md` |
| `current-scope-review` | `author-review` with `review_mode=current-scope` |

`diagnostics` excludes full-book act-level landmark placement, percentage timing, ending completeness, and missing future beats. It may diagnose observable scene causality, chapter function, information release, local pacing, chapter transitions, and current climactic turns. Local split, merge, reorder, cut, or scene rewrite proposals are allowed after approval; describe their local purpose and uncertainty rather than claiming an optimal whole-book structure.

`characters` uses the same character and continuity capabilities as `revise-fiction`, evaluated against current text. Motivation, voice, choices, current arc trends, timeline, relationships, knowledge states, and world facts are in scope. Future arc resolution and full-cast readiness are not prerequisites. Reports list actual subchecks so their evidence is not mistaken for full-book character coverage.

## 1. Intake

**Inputs:** A v3 project root and at least one readable manuscript file.

**Work:** Run `author-project` with `intake-inventory` to inventory every manuscript path, Unicode code-point count, SHA-256 version, and non-manuscript exclusion. Use current-scope order for reading order; inventory output order is not an author decision. Confirm the current `scope_id` with the author before completing semantic intake. For a first scope, pre-confirmation work is limited to the mechanical inventory and scope proposal using inventory results, existing manifest language, and author-supplied scope choices. After scope confirmation, read the confirmed-scope manuscript as needed to record missing or duplicate chapter identifiers, language coverage, exclusions, and the current author goal when known; total length, outline, ending, and requested outcome may remain open. Use a filled copy of `assets/intake-report-template.md` as the `--body` input and publish through `author-project` with `scaffold-report` and `--preset intake`; the template does not replace the report v2 envelope or validation. For this executing skill and preset, the scaffold requires every template bullet label and level-two heading in any order, a current complete scope, and one accurate table row per scope file in reading order. Omit `--input` so every scope file is selected; additional non-scope inputs remain available. Chapter identifiers, language coverage, author goals, and other semantic fields remain the strategy's responsibility.

Count Unicode code points in each decoded file, including whitespace and Markdown markup. Use `intake-inventory` values and current-scope reading order. Escape a literal `|` in a path as `\|`; code spans may enclose paths containing backticks.

Record `full`, `partial`, or `skipped`, the BCP 47 language, actual inventory and readability coverage, and reasons for any gaps.

**Gate:** Manifest and tracker validate, every file is accounted for, paths are readable, exclusions are named, and the author confirms the scope. Write an intake report in `reports/intake/`. Missing metadata does not block current-text work.

## First scope before confirmation

Before scope confirmation, use this bounded first-scope reading route instead of the general whole-reference rule for noncontiguous ranges. Resolve every relative reference and template path below from the installed `revise-draft/references` directory containing this `stage-gates.md`. Run `node <setup-skill-root>/scripts/markdown-sections.mjs --file <resolved-path> [--preamble] [--section <exact-heading>]...` once per reference below instead of heading searches and line-range calculations. Pass each named section's exact target heading text as a `--section` value; the CLI returns selected sections in document order through the next heading of the same or a higher level. Include `--preamble` for `stage-gates.md`, `operations.md`, and `state-and-findings.md` to read from the first line through the content before the first level-two heading; omit it for `read-operations.md`. The `operations.md` preamble supplies the opening project-operation rules.

Within one invocation, a preamble or named section already read completely and known to be unchanged satisfies the same selection in either first-scope route. This reuse does not cross invocations and does not replace the startup `check`, current project-state inspection, input-hash or scope verification, or runtime CLI validation.

Run these four commands in parallel; their returns complete this route without `--help`, directory listing, or heading searches:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-draft/references/stage-gates.md --preamble --section "1. Intake"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/operations.md --preamble --section "Paths and manifest identity" --section "Shared scope and evidence" --section "Intake inventory" --section "Record scope" --section "Set pending"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/read-operations.md --section "Digest"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-fiction/references/state-and-findings.md --preamble --section "Task-based reading" --section "Author decision loop" --section "Author approvals" --section "Scope and input currency" --section "Pending actions and session writes"`

Keep every extraction from these four references within the selected preambles and sections; defer Draft baseline, Diagnostics and unrelated operation sections to their own branches. This route is the complete pre-confirmation reading procedure. On this branch, `author-project` and `revise-fiction` supply only the shared reference sections selected here; their entry `SKILL.md` files and other strategies are outside this procedure.

## First scope after confirmation

After explicit scope confirmation, use this bounded first-scope reading route instead of the general whole-reference rule for noncontiguous ranges. Resolve every relative reference and template path below from the installed `revise-draft/references` directory containing this `stage-gates.md`. Run `node <setup-skill-root>/scripts/markdown-sections.mjs --file <resolved-path> [--preamble] [--section <exact-heading>]...` once per reference below instead of heading searches and line-range calculations. Pass each named section's exact target heading text as a `--section` value; the CLI returns selected sections in document order through the next heading of the same or a higher level. Include `--preamble` for `stage-gates.md`, `operations.md`, and `state-and-findings.md` to read from the first line through the content before the first level-two heading; omit it for `read-operations.md`. The opening project-operation rules link identifies the `operations.md` preamble rather than another section argument.

Within one invocation, a preamble or named section already read completely and known to be unchanged satisfies the same selection in either first-scope route. A later author-confirmation turn in the same `/revise-draft` activation is a same-invocation continuation only when that activation completed the before-confirmation route; restarting `/revise-draft` or resuming in a new session is a new invocation. Without that complete before-confirmation route in the current activation, follow [New invocation](#new-invocation) rather than incremental reuse. This reuse does not cross invocations and does not replace the startup `check`, current project-state inspection, input-hash or scope verification, or runtime CLI validation.

### Same-invocation continuation

For a same-invocation continuation from the before-confirmation route, run only these three incremental extraction commands in parallel; reuse the earlier complete, unchanged preambles and sections, including `Digest`, without another extraction call:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-draft/references/stage-gates.md --section "Operation routing" --section "2. Draft baseline"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/operations.md --section "Finding records and audit runs" --section "Scaffold report"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-fiction/references/state-and-findings.md --section "Report envelope" --section "Finding identity across reruns"`

After these extractions, follow [Both routes](#both-routes): read the complete intake report and draft baseline templates, then complete the shared confirmation, reporting, validation, and stopping steps.

### New invocation

Read exactly these selections for a new invocation, using parallel calls for the four files:

- `stage-gates.md` for operation delegation, semantic intake, and the proposed baseline: [Operation routing](stage-gates.md#operation-routing), [1. Intake](stage-gates.md#1-intake), and [2. Draft baseline](stage-gates.md#2-draft-baseline).
- `../../author-project/references/operations.md` for `intake-inventory`, `record-scope`, `scaffold-report`, `next-finding-id`, `record-findings`, and `set-pending`: [opening project-operation rules](../../author-project/references/operations.md#project-operations), [Paths and manifest identity](../../author-project/references/operations.md#paths-and-manifest-identity), [Shared scope and evidence](../../author-project/references/operations.md#shared-scope-and-evidence), [Finding records and audit runs](../../author-project/references/operations.md#finding-records-and-audit-runs), [Intake inventory](../../author-project/references/operations.md#intake-inventory), [Record scope](../../author-project/references/operations.md#record-scope), [Scaffold report](../../author-project/references/operations.md#scaffold-report), and [Set pending](../../author-project/references/operations.md#set-pending).
- `../../author-project/references/read-operations.md` for writing the session note before the final cache refresh: [Digest](../../author-project/references/read-operations.md#digest) only, following its linked session-note template.
- `../../revise-fiction/references/state-and-findings.md` for the author gates, scope record, report, and stopping point: [Task-based reading](../../revise-fiction/references/state-and-findings.md#task-based-reading), [Report envelope](../../revise-fiction/references/state-and-findings.md#report-envelope), [Finding identity across reruns](../../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns), [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop), [Author approvals](../../revise-fiction/references/state-and-findings.md#author-approvals), [Scope and input currency](../../revise-fiction/references/state-and-findings.md#scope-and-input-currency), and [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes).

### Both routes

Read the complete [intake report template](../assets/intake-report-template.md) and [draft baseline template](../assets/draft-baseline-template.md), including every template section; the bounded reference selections do not truncate either template.

Keep every extraction from these four references within the selected preambles and sections; defer Diagnostics and unrelated operation sections to their own branches. This route covers confirmation, intake reporting, the proposed Draft baseline, and its stopping point; later baseline publication and manuscript writes use their own approval and backup routes.

Confirm that exact unchanged record through `record-scope`; read the confirmed-scope manuscript as needed to complete chapter identifiers, language coverage, and other semantic intake fields. Follow the Writing a report route and Intake procedure with the complete intake report template, and publish the intake report through `scaffold-report`. Next apply the Draft baseline procedure and complete draft baseline template to persist the proposed `draft-baseline` artifact, and pass its installed `--draft-baseline` validation. Show the proposed baseline as context. Record the baseline gate as `awaiting_author` through `set-pending` with `--operation draft-baseline`, including the baseline path in `pending_action.artifacts` and the baseline decision in `pending_action.reason`; write the session note with `Operation: draft-baseline` and refresh the navigation cache once. Then stop for baseline corrections and confirmation.

## 2. Draft baseline

**Inputs:** The confirmed current scope, manuscript, and any existing Story Bible or earlier baseline.

**Work:** Copy `assets/draft-baseline-template.md` to `.author-toolkit/proposals/<scope-id>-draft-baseline.md`. Keep `Status: proposed` and record the active scope ID and current input versions. Summarize only the current manuscript under `observed`, `inferred`, and `unknown`. Complete the `Source-fidelity review` contract below, including its fresh-context pass after drafting and before presentation, and apply every correction and move in the main drafting flow. This section and the structural template are the complete authoring contract. Then run `node <setup-skill-root>/scripts/validate.mjs --project-root <project-root> --draft-baseline .author-toolkit/proposals/<scope-id>-draft-baseline.md`; on failure, use its diagnostics to correct the proposal and rerun it until it passes before showing the proposal. Read CLI internals only when diagnosing a validator defect. The validator checks structure, the explicit citation forms in this authoring contract, and `revise` result consistency only where a parsed path-and-line citation identifies the assertion boundary; it does not check atomicity, semantic manuscript support, or result consistency for free-form citations. When a Story Bible is registered, read it through `paths.story_bible`: fill `PROJECT_TITLE` from its `- Title:` field, using the plain `# Draft Baseline` heading when the field is empty, and use its facts as labeled inputs rather than silently treating them as written events. The manifest records no project title. Show the proposed baseline as context, and add its path to `pending_action.artifacts` and the session note. This non-authoritative working artifact is not an approved baseline or evidence for downstream operations; creating or refreshing it requires no `edit` approval and leaves any published baseline unchanged. On resume, reload the proposal from the pending artifacts or session note; reuse it only when its scope and input versions still match, and otherwise update it for the current scope and inputs before continuing. Review corrections and baseline confirmation through the author decision loop. Follow [Baseline publication after confirmation](#baseline-publication-after-confirmation) to publish the confirmed baseline to `draft-baseline.md`, or to another project path already registered in the session, through its separate `edit` approval and backup route.

### Authoring contract

Record only facts directly established by the current manuscript. Assign one stable `O-NNN` ID to each atomic factual or temporal assertion, using one single-line bullet in the form `- [O-001] assertion`. Within each `###` subsection, every nonempty line must be one of these single-line assertion bullets. Reuse that ID in the source-fidelity review and any destination after reclassification. Cite the supporting manuscript path and line or short passage for every assertion.

Use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`; use `—` for an interpretation drafted directly in this table rather than moved from `Observed in the text`. For example, `O-003` identifies a moved assertion; `—` identifies a direct interpretation even when it cites the same manuscript passage as an observed assertion. Interpretations are working assumptions until the author explicitly turns them into creative decisions.

Use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`; use `—` for an unknown drafted directly in this table rather than moved from `Observed in the text`. For example, `O-003` identifies a moved assertion; `—` identifies a newly drafted unknown. Valid entries include future turns, total length, character outcomes, and ending. No entry requires immediate resolution by default.

File counts, scope membership, and hashes are intake metadata, not facts directly established by the manuscript; keep them out of `Observed in the text`. For example, revise `manuscript/1.md is the only manuscript file and has no chapter headings` to `manuscript/1.md has no chapter headings`.

Directly established events and changes in a character's stated feelings, choices, or behavior remain under `Observed in the text`. Narrative-function judgments, including identifying a `first turning point`, `climax`, or character-arc trajectory, belong in `Inferred from the text` even when the underlying event is directly supported. For example, `She decides to try on the garment` can remain observed with a supporting citation; labeling that decision the `first turning point` or `climax` is an interpretation and requires an alternative or uncertainty.

### Source-fidelity review

Before showing the proposal, use one review row per ID drafted under `Observed in the text` and one disposition: `keep`, `revise`, `move to Inferred from the text`, or `move to Unknown or unwritten`. For `keep`, use `—` for both the drafted assertion and manuscript support cells and for the result; the ID references the retained assertion and citation under `Observed in the text`. For `revise` and moves, record the original assertion and direct manuscript support or its absence. For `revise`, retain the ID in `Observed in the text` and record the complete resulting statement; deleting an unsupported clause from a retained assertion is a revision, not a move. For a move, remove the ID from `Observed in the text`, place the same ID and resulting entry in the named destination table, and record the resulting statement or destination. Reconcile assertions about the same character, object, event, or timeline across all three sections, and apply every correction and move before presentation. A summary claim does not replace the review rows.

For each ID, reread the cited manuscript passage and verify both that the assertion is atomic and that the citation directly supports every clause. Use `keep` only when both checks pass; otherwise revise the assertion or move it to the applicable destination. A completed row without these semantic checks does not satisfy the review.

After drafting the complete proposal and before showing it, run a fresh-context Source-fidelity pass. Its only inputs are the confirmed-scope manuscript, the pre-review per-ID assertion, citation, and classification drafts, and this review standard. When read-only subagent capability is available and authorized, use one new, non-resume read-only subagent as the independent reviewer rather than same-context review. If that route is unavailable or fails, use another genuinely fresh context when one can be obtained. Perform the same pass in the current context only when no fresh context can be obtained, and disclose the concrete reason no fresh context could be obtained in the invocation summary. The independent reviewer returns only the existing per-ID review rows: one complete row for every ID, each with an independently chosen `keep`, `revise`, or applicable move disposition and every required cell completed. The reviewer writes to neither the manuscript nor project state. The main drafting flow transfers those independent rows into the existing per-ID table, applies every correction and move, then reruns the installed validator so the proposal retains the complete auditable review. This local pass is part of `draft-baseline`, not an `author-review` operation or a separate evidence artifact.

Across every ID, preserve epistemic uncertainty, beliefs, intentions or plans, negation, and event completion exactly as written. Do not turn `probably` or `seems` into certainty, a belief into an established fact, an intention into a completed action, or a lack of interest or refusal into an event that already happened. Apply the same semantic checks to equivalents in the manuscript's language.

Run the installed draft-baseline validator with `--project-root` after applying the review and before presentation. It checks the required `Observed in the text` subsections, final ID coverage, review rows, revision and move details, dispositions, and recorded locations. For an explicit machine-checked citation, use a portable manuscript path with 1-based lines, comma-separated lines, or an inclusive range, such as `manuscript/1.md:3`, `manuscript/1.md:3,5`, or `manuscript/1.md:23-31`; backticks around the path and lines are optional. Any `「…」` direct quotations later on the same baseline line apply to the nearest preceding path-and-line citation. Without an ellipsis, each quotation must be verbatim within the union of the cited lines; `…` or `...` separates nonempty fragments that must match in order. No other whitespace, punctuation, or missing-character normalization occurs. A path and lines without a quotation remain valid. For a `revise` row, the validator makes this comparison only when a parsed citation and all following citation-support syntax identify the assertion boundary, applying the same cell cleanup to both sides. A free-form citation, text after a parsed citation, or another uncertain boundary skips the comparison and remains subject to semantic review. The validator does not establish assertion atomicity, support from free-form citations or paraphrases, or the semantic categories above; those remain semantic review requirements.

### Author confirmation and revision history

Record only completed author confirmations and revisions here, including the approval ID and affected differences. Keep the awaited scope or baseline decision in `pending_action.reason`, and use the session note for the stopping point under its existing contract.

**Gate:** The baseline covers current premise and conflict as written, principal characters and current arc trends, established world facts, timeline constraints, and open questions. It identifies the active `scope_id` and input versions. The source-fidelity review, including its required fresh-context pass or, only when no fresh context can be obtained, its same-context fallback with the concrete reason disclosed in the invocation summary, and installed draft-baseline validator pass before the proposal is shown; the review evaluates the baseline against the manuscript, rather than the manuscript against the baseline. Every final assertion ID has exactly one review row, every `keep` or `revise` ID remains under `Observed in the text`, and every move ID occurs in its named destination. For each `revise` row with that machine-readable boundary, the resulting statement matches the final Observed assertion; free-form result consistency remains part of semantic review. Every retained factual and temporal assertion has a cited manuscript path and line or short passage that directly supports it. Relative-time and event-order expressions in the manuscript's language, including `yesterday`, `today`, `arrival`, `check-in`, and their equivalents, are reconciled with the scene chronology across sections. Premise, timeline, and other observed statements do not contradict one another; unsupported or conflicting assertions are corrected or moved to `Inferred from the text` or `Unknown or unwritten` before presentation. Unknown future turns and ending are valid entries and do not block diagnostics.

## Baseline publication after confirmation

After the author explicitly confirms baseline content under [Author confirmation and revision history](#author-confirmation-and-revision-history), use this bounded publication route instead of the general whole-reference rule for noncontiguous ranges. [Operation routing](#operation-routing) keeps the write under `draft-baseline`. Resolve every relative reference below from the installed `revise-draft/references` directory containing this `stage-gates.md`. Run `node <setup-skill-root>/scripts/markdown-sections.mjs --file <resolved-path> [--preamble] [--section <exact-heading>]...` with the exact selections below instead of heading searches and line-range calculations. Pass each named section's exact target heading text as a `--section` value; the CLI returns selected sections in document order through the next heading of the same or a higher level. Include `--preamble` for `stage-gates.md`, `operations.md`, and `state-and-findings.md` to read from the first line through the content before the first level-two heading; omit it for `read-operations.md`. The `operations.md` preamble supplies the opening project-operation rules.

Within one invocation, a preamble or named section already read completely and known to be unchanged satisfies the same selection in this publication route. A later baseline-confirmation turn in the same `/revise-draft` activation is a same-invocation continuation only when that activation completed the preceding draft-baseline reading routes and those complete preambles and sections remain unchanged. Restarting `/revise-draft` or resuming in a new session is a new invocation. Without those complete earlier reads in the current activation, follow **New invocation** rather than incremental reuse. This reuse does not cross invocations and does not replace the startup `check`, current project-state inspection, proposal, scope, or input verification, or runtime CLI validation.

### Same-invocation continuation

For a same-invocation continuation, run only these three incremental extraction commands in parallel for approval recording, backup and write verification, and dependent-evidence updates; reuse every earlier complete, unchanged preamble and section without another extraction call:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/operations.md --section "Tracker and approvals"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/operations.md --section "Backup and creation commit" --section "Complete write"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-fiction/references/state-and-findings.md --section "Stale propagation" --section "Evidence reuse across skills" --section "Coverage units and synthesis"`

### New invocation

Run these four commands in parallel; their returns complete this reading route without `--help`, directory listing, or heading searches:

- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-draft/references/stage-gates.md --preamble --section "Operation routing" --section "Author confirmation and revision history"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/operations.md --preamble --section "Paths and manifest identity" --section "Shared scope and evidence" --section "Tracker and approvals" --section "Set pending" --section "Backup and creation commit" --section "Complete write"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../author-project/references/read-operations.md --section "Digest"`
- `node <setup-skill-root>/scripts/markdown-sections.mjs --file <setup-skill-root>/../revise-fiction/references/state-and-findings.md --preamble --section "Task-based reading" --section "Author decision loop" --section "Author approvals" --section "Scope and input currency" --section "Stale propagation" --section "Evidence reuse across skills" --section "Coverage units and synthesis" --section "Pending actions and session writes"`

### Both publication routes

Keep every extraction from these four references within the selected preambles and sections. This route is the complete baseline-publication callee contract and excludes the `author-project` and `revise-fiction` entry `SKILL.md` files; their selected shared reference sections are the only callee contracts for this branch. Defer unrelated operation sections to their own branches.

Follow [Task-based reading](../../revise-fiction/references/state-and-findings.md#task-based-reading) and the [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop). Verify that the confirmed proposal is the exact content to publish and that its `scope_id` and recorded manuscript input versions still match the confirmed current scope and current manuscript. Resolve `draft-baseline.md` or another baseline destination already registered in the session through [Paths and manifest identity](../../author-project/references/operations.md#paths-and-manifest-identity), and use [Shared scope and evidence](../../author-project/references/operations.md#shared-scope-and-evidence) with [Scope and input currency](../../revise-fiction/references/state-and-findings.md#scope-and-input-currency) to verify the destination action and current input version. If the proposal, scope, destination, or any input changed, return to [2. Draft baseline](#2-draft-baseline) to refresh and reconfirm the content before seeking write approval.

Stop first at the write-approval gate: baseline content confirmation alone does not authorize `record-backup` or `complete-write`. Obtain a separate explicit `edit` approval through [Author approvals](../../revise-fiction/references/state-and-findings.md#author-approvals) and [Tracker and approvals](../../author-project/references/operations.md#tracker-and-approvals) for operation `draft-baseline`, the exact destination path, action, and current input version. Only after that approval, follow [Backup and creation commit](../../author-project/references/operations.md#backup-and-creation-commit) for `record-backup`, then [Complete write](../../author-project/references/operations.md#complete-write) to run `complete-write` with the exact approved content and preserve its execution evidence and linked receipt. Keep the approval `approved`; the receipt proves execution.

Apply [Stale propagation](../../revise-fiction/references/state-and-findings.md#stale-propagation) to the affected evidence, using [Evidence reuse across skills](../../revise-fiction/references/state-and-findings.md#evidence-reuse-across-skills) and [Coverage units and synthesis](../../revise-fiction/references/state-and-findings.md#coverage-units-and-synthesis) for dependent evidence and syntheses. Record the resulting `awaiting_author` gate through [Set pending](../../author-project/references/operations.md#set-pending) with `--operation draft-baseline`, write the session note under [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes) with `Operation: draft-baseline`, refresh the navigation cache once through [Digest](../../author-project/references/read-operations.md#digest), and then stop for the author's explicit next operation.

## 3. Diagnostics

**Inputs:** Current manuscript, draft-baseline, and scope.

**Work:** Run `fiction-workshop` Developmental Editor for scene-level and local chapter diagnosis. Examine scene goal/conflict/outcome, causality, chapter function, information release, local pacing, transitions, and current climactic turns. Exclude act-level landmark placement, percentage timing, full-book ending completeness, and missing future beats. Never force the current last chapter into a climax or resolution role. Persist full local coverage units for independently covered chapters and record their dependencies for later incremental reuse.

**Gate:** Every selected chapter has local narrative coverage, findings reference existing text, assumptions and local structural risks are disclosed, and all findings have tracker decisions. A requested pass intended to establish current-draft revision convergence has full local coverage units for every target-scope chapter and a full-target synthesis. Unwritten future material remains an open question rather than a defect.

## 4. Characters

**Inputs:** Current manuscript, draft-baseline, local findings, and any existing archetype profiles.

**Work:** Use Character Consultant for current motivation, voice, choices, and arc trends, then Continuity Tracker for timeline, relationships, knowledge states, and world facts. Use archetype Conformance for existing profiles or another archetype mode when the author requests it. Do not require full-cast readiness or final arc resolution. Record full local coverage units for independently covered paths and the baseline or other dependencies that constrain each check.

**Gate:** Requested characters have current-text and continuity coverage, every finding has a tracker decision, approved baseline corrections are written, and unresolved facts are explicit. Reports list actual subchecks, including any omitted full-arc or ensemble checks, so later full-book gates can treat the coverage truthfully. A requested pass intended to establish current-draft revision convergence composes current local coverage and a full-target synthesis for every requested path and subcheck.

## 5. Revision plan

**Inputs:** Current baselines, diagnostics and character reports, tracker, and scope.

**Work:** Copy `../../revise-fiction/assets/revision-plan-template.md` to `.author-toolkit/revision-plan/<plan-id>.md`. Link every accepted finding to a concrete local action, file, order, scope, baseline impact, and batch. Keep deferred and dismissed decisions visible.

**Gate:** Accepted findings map to batches or explicit deferrals, conflicts are resolved with the author, and the author approves the plan and file scope. Plan approval does not supply the separate `edit` approval required for a manuscript, baseline, or Story Bible write. With no accepted edits, record this operation and chapter revision as skipped for the requested pass.

## 6. Chapter revision

**Inputs:** Approved plan, draft-baseline, manuscript, and tracker.

**Work:** Diagnose one batch. Read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Show the exact changes and checked local context before writing. Local chapter splits, merges, reordering, cuts, and scene rewrites require the same explicit approval and backups as other edits. Run `author-project` with `complete-write` to publish the exact approved content, preserve evidence, and record its execution receipt; update current-scope hashes and recheck affected continuity and baseline differences.

**Gate:** Every planned batch is accepted or explicitly deferred, each modified file has a backup linked to its approval and a completed execution receipt, no requested batch is unverified or partially edited, and affected evidence is marked stale by dependency.

## 7. Prose

**Inputs:** Intake, confirmed scope, language metadata, current manuscript, and tracker.

**Work:** The author may enter directly without diagnostics or a full-book baseline. For concrete fixes, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Check for approved but unexecuted edits to the selected text; explain rework risk and record a `prose-risk` approval if the author proceeds. Run `prose-mechanics` audits 1-18 one at a time in upstream order, following its shared clean-audit continuation rule. Stop for findings and other author decisions, and back up approved fixes. Persist and accumulate full local coverage units for each fully covered path and requested audit; create the complete full-target synthesis only after the selected queue finishes. Issues outside the scope and unknown future structure do not block this operation.

**Gate:** Each selected audit has a current report for the scope, findings have tracker decisions, and fixes have approvals, backups, and execution receipts. Name unselected audits and record limited operation coverage. A requested pass intended to establish current-draft revision convergence covers audits 1-18 with current local coverage and a full-target synthesis rather than carrying an unselected-audit gap into that claim.

## 8. AI cleanup

**Inputs:** Confirmed scope, language metadata, current manuscript, and tracker.

**Work:** Follow `<setup-skill-root>/assets/references/avoid-ai-writing-adapter.md`. For concrete rewrites, read `<setup-skill-root>/assets/references/context-fit.md` and complete its check before presenting an edit proposal. Use the upstream skill for English spans and the local Chinese catalog for Chinese spans. Detection and approved rewrites use the shared approval, backup, and execution receipt records. A second detection follows every rewrite. Persist full local coverage units for every fully covered path and requested check, including engine and dependency identity.

**Gate:** Every in-scope file has full, partial, or skipped language coverage with engine and degradation details. Every finding has a tracker decision. An upstream failure blocks the operation rather than producing a clean result. Partial or skipped requested applicable coverage prevents current-draft revision convergence; a narrowed requested pass names its actual limits. Documented inapplicable language checks remain explicitly `skipped` with their reasons.

## 9. Current-scope review

**Inputs:** Confirmed scope, current manuscript, relevant baselines, approved plan when used, target reader when known, and review checklists.

**Work:** Run `author-review` with `review_mode=current-scope`. Run independent intent and consistency, writing standards, and fresh-reader perspectives over the same `scope_id` using chunk -> volume/phase -> book coverage. Intent and standards chunks may run in parallel; fresh remains sequential with one logical reviewer and only its own reader-state. Without subagents, use resumable separate-session handoffs. Produce findings only. `revise-request` may instead supply its author-confirmed `review_mode=request` and declared request-review units; that mode does not satisfy the full-target current-scope review requirement for current-draft revision convergence.

**Gate:** For each perspective, every required chunk report and applicable synthesis report validates for the same scope and lists actual subchecks. Any missing unit or synthesis leaves coverage partial or skipped. Full-book ending, complete landmark coverage, and other inapplicable checks are explicitly `skipped`. The reports and session state describe only the target scope, never a completed book or final review. Later changes stale the affected review evidence. Review findings enter the author decision loop; accepted edits return to the affected operations and require new downstream coverage and review before current-draft revision convergence can be claimed.

## Direct entry and skips

The author may request diagnosis-only work, direct `prose` or `ai-cleanup`, or a limited review. These entries require current intake evidence, a confirmed scope, and language metadata; chapter revision still requires an approved plan and batch. Record skipped operations in the session and tracker rather than manufacturing evidence. When no accepted finding requires edits, `revision-plan` and `chapter-revision` may be skipped for the current scope. A direct entry or narrowed requested pass does not by itself establish current-draft revision convergence.

Before prose over text with approved but unexecuted changes, explain the rework risk. If the author continues, record a `prose-risk` approval for that exact scope. Unknown future structure and issues outside the target scope do not block prose.

## Strategy switching and evidence reuse

`write-fiction`, `revise-fiction`, `revise-increment`, and `revise-request` use this same manifest and state. At any stable operation gate, show the exact command for the author's selected strategy and wait; do not switch automatically or require the other strategy's sequence to finish. Preserve scope, evidence, approvals, staged drafts, and backups. Reconcile an interrupted write or commit before dependent work. After shared creation adds or affects chapters, offer `revise-increment` when the author wants to preserve reusable unchanged-chapter evidence and bring the expanded target scope to current-draft revision convergence. When the current scope is a full-manuscript scope that has reached current-draft revision convergence, offer `write-fiction` for a new creation batch, `revise-fiction` for a new full-book revision, or `revise-request` for another revision of existing content; each entry still performs its own verification.

Reuse full local coverage units only when source-report identity, operation, paths and hashes, subchecks, and dependencies match. Keep the unit's original scope for provenance and use the target scope for the composed index and synthesis. Reevaluate every applicable whole-book synthesis after changed text, membership, reading order, or dependencies, even when some local units remain reusable. Creation evidence does not satisfy `chapter-revision`. Review jobs and fresh-reader continuity retain their same-scope and actual-reading requirements.

## Unrecoverable execution evidence

When the strict execution gate fails, follow the shared recovery decision in [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence). Reconcile only evidence candidates accepted by the read-only recovery audit, then repeat the strict gate and the remaining strategy conditions. If the audit reports zero reconcilable approvals, do not repeat reconciliation or present another revision pass as a repair. Present one author decision: locate additional preserved post-write evidence for another audit, or end recovery with current-draft revision convergence explicitly not established for the selected scope. Record that decision, the audit counts, the continuing unverified approvals, and the resulting `awaiting_author` or `blocked` pending action. Preserve the approvals and write gate unchanged. A new scope, baseline, request, or narrowed pass cannot close this historical execution blocker.

## Current-draft revision convergence and reports

Use the shared [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence) definition before claiming that state for a requested pass. Persist full local coverage units for independently covered paths so later dependent strategies can reuse them under their own entry and evidence gates. After current-scope review, process every finding; accepted edits return to the affected planning and revision operations and require new downstream coverage and review. A completed current-scope review with open findings does not establish current-draft revision convergence.

Do not repeatedly recommend outlining, choosing an ending, or switching to `revise-fiction`. Mention that path only when the author asks for full-book structure or final review. Do not auto-write future scenes or run `story-structure` Map as a substitute for current-draft revision.
