# Layered manuscript review

Use this protocol for every review that needs chunking and for every `collect`. The hierarchy is chunk -> volume/phase -> book. Read actual manuscript text at every leaf; preserve report v2 and finding v2.

## Review job and units

Create or resume one review job per perspective before dispatch. Store it under `.author-toolkit/reviews/` or registered `paths.sessions`. Record its confirmed `scope_id`, review mode, perspective and checklist, ordered manuscript paths and SHA-256 hashes, target reader when applicable, context budget, unit and synthesis status, report paths, and reviewer identity. Use the installed `<setup-skill-root>/assets/references/review-job-schema.json` and `<setup-skill-root>/assets/references/reader-state-schema.json` contracts; this document does not define another JSON schema. Resolve reports and the living coverage index through registered `paths.reports`, and handoffs through `paths.handoffs`.

On resume, apply the validation checks in [Collect and finish](#collect-and-finish) to the current inputs and dependencies. For authorized review work resume the first unfinished unit, reusing only matching coverage. Preserve history; rebuild affected units and syntheses. Restart fresh reading from the first broken link with verified prior state or from the beginning if continuity cannot be established. Keep the authorized scope and perspectives fixed.

Measure the available context budget after reserving space for instructions, permitted references, output, and fresh reader-state. Use chapter or scene boundaries rather than arbitrary token cuts: split at chapter boundaries first, then scene boundaries when a chapter does not fit. Split an oversized scene only into contiguous passages with verifiable locations. For `final` and `current-scope`, cover every in-scope source path exactly once in reading order for each perspective. For `request`, cover every declared changed and dependency-affected passage exactly once in reading order; its `files` may retain target-scope paths as context while `chunks[].sources` select only the approved line ranges and necessary local reading context. Record each unit's path, hash, and actual boundaries. Do not infer missing chapters, silently expand request units into complete files, or silently drop text that exceeds the budget.

Group adjacent units by existing volumes or author-selected story phases. Every volume or phase synthesis names its child unit reports and hashes. The book synthesis names every applicable volume/phase synthesis; a one-volume book still has an explicit book synthesis.

## Caller loop

For each requested perspective, run `node <setup-skill-root>/scripts/validate.mjs --review-job <job-path>` on entry, resume and after each saved unit. `next` describes the job structure only. Recheck authorization and evidence before acting. Honor limits and pauses. For `collect` alone [evaluate existing evidence and return gaps](#collect-and-finish) without dispatching or filling missing units.

- For `chunk`, `volume` or `book`, run the indicated authorized work with verified child inputs. Follow [Reports and findings](#reports-and-findings), save the job and repeat in the same turn, including for a single chunk or volume.
- For `check`, reconcile the named ranges or links within scope and rebuild affected coverage. For `check:status+coverage`, verify the [completion conditions](#collect-and-finish) before recording `complete` and `full`. Revalidate after changes. If validation fails or progress is blocked, record the cause and stop dependent work.
- At `collect`, [verify and collect](#collect-and-finish) the requested perspectives together when ready. A passing job alone establishes neither verified evidence nor collection.

## Perspective isolation

The three perspectives remain isolated. Give each reviewer only the inputs permitted in `SKILL.md`; no chunk report, synthesis, reader-state, finding, or author explanation crosses perspectives.

- `intent` and `standards` chunk work may run in parallel in separate contexts. Within each perspective, wait for every required child unit before its volume/phase synthesis and every applicable child synthesis before the book synthesis.
- `fresh` reading is strictly sequential in manuscript order. Use the same logical reviewer for all chunks, volume/phase syntheses, and the book synthesis. After the first unit, that reviewer receives only its own reader-state in addition to the next actual text unit, target reader, and fresh checklist. It receives no other perspective's state, fresh summaries from another reviewer, baselines, plans, or prior reports.

After each fresh unit, the reader supplies its own reader-state: current position, source versions, expectations, questions, and observed responses required to resume. The caller links the published report path and persists the state at the recorded path without adding decision history. Validate the state and source hash before the next unit. A new session can continue the same logical reviewer only by restoring this state with no earlier review context.

For final fresh book synthesis, the same reviewer must have read all actual manuscript text in the current scope sequentially. In request mode, the top-level synthesis covers only the declared request-review units; the existing `book` field is the schema's top-level container, not evidence of whole-book reading. The same reviewer instead reads every declared request-review unit sequentially; never claim an unbroken full-scope reader chain. Reopen original passages for synthesis evidence as needed; the protocol never substitutes summaries for the original manuscript. Missing original reading leaves fresh coverage `partial` or `skipped`, even when chapter or volume summaries are available.

## Reports and findings

For each chunk and each applicable volume/phase or book synthesis, in order:

1. The isolated reviewer returns draft body and envelope inputs, including actual coverage and provisional findings. For separate sessions, stage these inputs at distinct caller-supplied paths under `.author-toolkit/.tmp/` and return only their paths, coverage and count. Keep the unit unfinished.
2. The caller applies [Review brief and decision reuse](../../revise-fiction/references/state-and-findings.md#review-brief-and-decision-reuse) before publication, including matches within this round and against child reports. Replace provisional IDs throughout the body, links and envelope. For repeats use [Finding identity across reruns](../../revise-fiction/references/state-and-findings.md#finding-identity-across-reruns) with `--reuse-finding-id` and retain new evidence by ID in the body. Recheck that IDs for genuinely new issues are unused; allocation does not reserve them. Include each final ID once per report; preserve observations and disagreements. Keep reconciliation out of reviewer inputs and reader-state.
3. The caller publishes immutable chunk reports and each synthesis report through `author-project scaffold-report --record-findings`, including clean reports. Use the selected `stage`, actual source versions, one perspective in `subchecks`, and human-readable `Language coverage` and `Review coverage`. Record unit identity, child report paths, execution path and degradation in `engine.notes`. Only after success, use the returned report path in the job, reader-state and coverage; hash published children for parent inputs. On failure leave the unit incomplete and reconcile before retrying.

After each verified unit the caller records progress under [Pending actions and session writes](../../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes). Keep unfinished work resumable; a missing independent context is a blocker, never a reason to combine perspectives.

A unit can have full coverage while its report remains partial for the requested whole operation. A synthesis is full only when all its required children and applicable checklist coverage are complete. Otherwise mark it `partial` or `skipped`, identify every missing unit or check, and leave the corresponding review job incomplete. In request mode, `full` means only that every declared request-review unit and applicable synthesis is complete; it does not mean every target-scope path was read.

Report concrete observations at real locations. In human-readable synthesis and tracker notes, cross-file findings cite every real contributing location. Since finding v2 stores one location per finding, use linked findings for additional verified locations and retain the narrowest truthful location in each. Never invent a single file, chapter, line, or quotation to contain a cross-file issue.

## Collect and finish

For authorized review work beyond `collect` alone, when the project has `evidence_retention.mode: "bounded"`, run `author-project` `evidence-retention --apply` only after the selected review chain and its references validate. Retain every source report reused by the current coverage index and every incomplete or recovery-linked chain. Never delete batches, backups, execution evidence, or manuscript through this cleanup.

`collect` validates each existing review job with `validate.mjs --review-job` and checks coverage before consolidating. For `collect` alone, evaluate existing results and report gaps without dispatch, publication or job updates. Check the review ID, mode, scope, perspective, ordered source paths and hashes, every required unit, parent-child links, applicable syntheses, report envelopes, and finding IDs. For fresh, also verify one logical reviewer, strict unit order, and an unbroken chain of its own reader-state. Reject reports from another scope, perspective, source version, or reviewer chain as evidence for the missing coverage.

Return a gap list and `partial` or `skipped` coverage when anything is missing. A perspective is complete only when every required unit and every applicable synthesis for that perspective is complete. `all` is complete only when this holds for intent, standards, and fresh under the same current scope and review mode. Apply the same reconciliation and publication order to any consolidated report. Preserve all final IDs, perspectives, and disagreements without duplicating IDs. Consolidation does not repair missing coverage or authorize edits.
