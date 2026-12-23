# Creation operation gates

Load the section for the current operation. Preserve the shared [Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop) at every gate and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md`. Creation reports describe actual coverage; accepted creative text is not a diagnostic finding.

## 1. Creation baseline

**Inputs:** A v3.1 project, the new batch's verified full-manuscript base scope or the active batch's historical base scope, any Story Bible or draft baseline, and accessible current text.

**Work:** Reuse confirmed target reader, premise, protagonist, central conflict and narrative constraints. Ask only for missing or changed intent needed now, including consequential conflicts with observed facts. Leave unspecified future turns, length, outcomes and ending unknown. Create missing `state/`, `batches/` and `staging/` skeletons beneath the registered creation root. Initialize missing `state/current.md` from `../assets/current-state-template.md` with the verified base scope ID and versioned sources. Automatically derive and validate chapter records and summaries from accepted text under [Restore and repair](creation-state.md#restore-and-repair).

**Gate:** The minimum creative foundation is author-confirmed and derived story state verifies. A new batch has satisfied the full-manuscript base-scope entry gate; an active batch retains its verified base scope as historical evidence. Story Bible updates require separate exact `edit` approval, backup and `complete-write` with its execution receipt. Advance to the requested `writing-plan` without asking the author to approve extraction.

## 2. Writing plan

**Inputs:** Current foundation, story state, tracker, active scope, and author goal.

**Work:** Automatically draft a plan for one chapter unless the author selects a scene or small chapter batch. Record purpose, POV, goal and conflict, entering and leaving character states, information release, setups and payoffs, continuity constraints, source mode, and exact target paths and actions. Preserve the existing layout. Distinguish proposals from confirmed intent.

Construct the context package from relevant Story Bible entries, chapter records, open threads, the preceding chapter ending, and searched older passages. Record every selected input and version. Carry related current `open` findings into the plan by ID, preserving prior decisions. Inclusion is neither acceptance nor a risk decision. Compute the dependency fingerprint as specified in `creation-state.md`.

**Gate:** For planning alone return the draft and unresolved choices. Before staging, resolve creative conflicts and obtain author approval of the plan and exact write batch. Show the creative commitments, files and actions, relevant source versions and each unresolved risk affecting the batch; require explicit acceptance of each such risk. Bind the decision to the exact paths, actions, input hashes and context versions in the records. Keep unrelated findings in the tracker. Record the `plan` approval and proceed to `chapter-creation`; it authorizes staging only.

## 3. Chapter creation

**Inputs:** Approved plan and context package, with an empty staging directory for a new batch. On resume verify staged outputs and dependencies first; preserve prior versions.

**Work:** Run `fiction-workshop` for AI or mixed drafting. Write new chapters and proposed continuity patches only beneath `staging/<batch-id>/`. For author-supplied text, stage the exact proposed version. Keep rejected and superseded drafts outside the manuscript inventory. Do not run full prose, AI cleanup, or whole-book diagnosis automatically.

**Gate:** Staged content, proposed story-state differences, and output hashes are complete. Every create target remains absent; every existing target retains its original input hash. Proceed directly to `chapter-review` within the authorized batch.

## 4. Chapter review

**Inputs:** Approved plan, staged content, current relevant story state, and proposed publication scope.

**Work:** Check plan execution, chapter transitions, character knowledge, timeline, world rules and unintended foundation changes. Apply `<setup-skill-root>/assets/references/context-fit.md` before presenting candidates. For individual edits use the presentation in [Concrete edit proposals](../../revise-fiction/references/state-and-findings.md#concrete-edit-proposals), including each batch item and resumed proposal. Adapt the acceptance option to selection for staging only; recheck feedback-driven rewrites and the combined selection. Rebuild affected hashes, state differences and scope, and recheck the dependency fingerprint. Return changed plan commitments to `writing-plan` for approval.

**Gate:** For review alone return results. For publication present the exact staged text, story-state differences and ordered publication scope together. Identify every file action, order change and exclusion, explain what acceptance publishes and resolve any version ambiguity. Keep exact hashes in the batch and scope records. Obtain explicit creation acceptance, including `edit` approval for `creation-commit` (scope, paths, actions, input versions and exact outputs) and `scope` approval (ID, ordered paths, hashes and exclusions). Record these separately even when granted together, then proceed to `creation-commit`. Candidate selection alone cannot authorize publication. Rejection leaves manuscript, current story state and scope unchanged and preserves the staging drafts.

## 5. Creation commit

**Inputs:** Accepted batch, approvals, staged files, and current project state.

**Work:** Follow the commit procedure in `creation-state.md`. Reread the manifest and scope, compare dependencies, verify old-file hashes and new-file absence, back up every existing target, and write a recovery journal before publication. Publish each file atomically, update story state, record the accepted scope, propagate evidence changes, and validate the result. There is no additional author gate.

**Gate:** Every file and state artifact verifies against its accepted output hash, the new scope is current, and the immutable batch and committed journal agree. An interruption records exact completed and pending actions and stops automatic publication. Report the publication result and its limits per [Operation routing](../SKILL.md#operation-routing). Another new creation batch must satisfy the full-manuscript base-scope entry gate again rather than inheriting eligibility from the committed batch.

A creation restore requires separate explicit approval naming the batch, commit, and files. Safety-back up current content, restore old text, move newly created files into the safety backup before removing them from the manuscript, and confirm the resulting scope.

## 6. Creation import

**Inputs:** Current manifest, recorded scope, actual manuscript inventory, and existing story state.

**Work:** Automatically inventory every added, modified, missing or reordered file. Derive proposed chapter-state differences, reading-order and evidence effects. Rebuild verifiable derived records from accepted sources. Block import if any required artifact remains missing or damaged.

**Gate:** Obtain explicit confirmation of the actual manuscript, state differences and exact resulting scope. Then record scope, synchronize story state, propagate evidence changes and validate. Never silently refresh hashes or treat extracted facts as approved creative decisions.

## 7. Milestone review

**Inputs:** Author-selected volume or story-phase boundary, chapter records, current text, and tracker.

**Work:** Build or refresh the corresponding volume summary from current chapter records. Run requested local causality, continuity, character-arc, timeline, thread, and pacing checks. Use the shared coverage-unit and chunked-review procedures when the selected text exceeds the available context.

**Gate:** Record the summary, actual coverage (`full`, `partial` or `skipped`) and reasons for gaps. Report new findings as `open`, preserving prior IDs and decisions on repeats. For review alone finish with results. When a dependent plan is authorized, carry related findings into it automatically and address risks before staging. Milestone evidence never supplies final review.
