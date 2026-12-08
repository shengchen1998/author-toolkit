# Draft Baseline: PROJECT_TITLE

- Status: proposed
- Scope ID:
- Input versions:
- Updated at:

## Observed in the text

Record only facts directly established by the current manuscript. Assign one stable `O-NNN` ID to each atomic factual or temporal assertion, using one single-line bullet in the form `- [O-001] assertion`. Within each `###` subsection, every nonempty line must be one of these single-line assertion bullets. Reuse that ID in the source-fidelity review and any destination after reclassification. Cite the supporting manuscript path and line or short passage for every assertion.

### Premise and current conflict

### Principal characters and current choices

### Current arc trends

### World facts and timeline constraints

### Chapter order and manuscript events

## Inferred from the text

| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |
|---|---|---|---|---|

Use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`; use `—` for an interpretation drafted directly in this table rather than moved from `Observed in the text`. For example, `O-003` identifies a moved assertion; `—` identifies a direct interpretation even when it cites the same manuscript passage as an observed assertion. Interpretations are working assumptions until the author explicitly turns them into creative decisions.

## Unknown or unwritten

| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |
|---|---|---|---|

Use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`; use `—` for an unknown drafted directly in this table rather than moved from `Observed in the text`. For example, `O-003` identifies a moved assertion; `—` identifies a newly drafted unknown. Valid entries include future turns, total length, character outcomes, and ending. No entry requires immediate resolution by default.

## Source-fidelity review

Before showing the proposal, use one review row per ID drafted under `Observed in the text` and one disposition: `keep`, `revise`, `move to Inferred from the text`, or `move to Unknown or unwritten`. For `keep`, use `—` for both the drafted assertion and manuscript support cells and for the result; the ID references the retained assertion and citation under `Observed in the text`. For `revise` and moves, record the original assertion and direct manuscript support or its absence. For `revise`, retain the ID in `Observed in the text` and record the complete resulting statement; deleting an unsupported clause from a retained assertion is a revision, not a move. For a move, remove the ID from `Observed in the text`, place the same ID and resulting entry in the named destination table, and record the resulting statement or destination. Reconcile assertions about the same character, object, event, or timeline across all three sections, and apply every correction and move before presentation. A summary claim does not replace the review rows.

For each ID, reread the cited manuscript passage and verify both that the assertion is atomic and that the citation directly supports every clause. Use `keep` only when both checks pass; otherwise revise the assertion or move it to the applicable destination. A completed row without these semantic checks does not satisfy the review.

After drafting the complete proposal and before showing it, run a fresh-context Source-fidelity pass. Its only inputs are the confirmed-scope manuscript, the pre-review per-ID assertion, citation, and classification drafts, and this review standard. When read-only subagent capability is available and authorized, use one new, non-resume read-only subagent as the independent reviewer rather than same-context review. If that route is unavailable or fails, use another genuinely fresh context when one can be obtained. Perform the same pass in the current context only when no fresh context can be obtained, and disclose the concrete reason no fresh context could be obtained in the invocation summary. The independent reviewer returns only the existing per-ID review rows: one complete row for every ID, each with an independently chosen `keep`, `revise`, or applicable move disposition and every required cell completed. The reviewer writes to neither the manuscript nor project state. The main drafting flow transfers those independent rows into the existing per-ID table, applies every correction and move, then reruns the installed validator so the proposal retains the complete auditable review. This local pass is part of `draft-baseline`, not an `author-review` operation or a separate evidence artifact.

Across every ID, preserve epistemic uncertainty, beliefs, intentions or plans, negation, and event completion exactly as written. Do not turn `probably` or `seems` into certainty, a belief into an established fact, an intention into a completed action, or a lack of interest or refusal into an event that already happened. Apply the same semantic checks to equivalents in the manuscript's language.

File counts, scope membership, and hashes are intake metadata, not facts directly established by the manuscript; keep them out of `Observed in the text`. For example, revise `manuscript/1.md is the only manuscript file and has no chapter headings` to `manuscript/1.md has no chapter headings`.

Directly established events and changes in a character's stated feelings, choices, or behavior remain under `Observed in the text`. Narrative-function judgments, including identifying a `first turning point`, `climax`, or character-arc trajectory, belong in `Inferred from the text` even when the underlying event is directly supported. For example, `She decides to try on the garment` can remain observed with a supporting citation; labeling that decision the `first turning point` or `climax` is an interpretation and requires an alternative or uncertainty.

Run the installed draft-baseline validator with `--project-root` after applying the review and before presentation. It checks the required `Observed in the text` subsections, final ID coverage, review rows, revision and move details, dispositions, and recorded locations. For an explicit machine-checked citation, use a portable manuscript path with 1-based lines, comma-separated lines, or an inclusive range, such as `manuscript/1.md:3`, `manuscript/1.md:3,5`, or `manuscript/1.md:23-31`; backticks around the path and lines are optional. Any `「…」` direct quotations later on the same baseline line apply to the nearest preceding path-and-line citation. Without an ellipsis, each quotation must be verbatim within the union of the cited lines; `…` or `...` separates nonempty fragments that must match in order. No other whitespace, punctuation, or missing-character normalization occurs. A path and lines without a quotation remain valid. For a `revise` row, the validator makes this comparison only when a parsed citation and all following citation-support syntax identify the assertion boundary, applying the same cell cleanup to both sides. A free-form citation, text after a parsed citation, or another uncertain boundary skips the comparison and remains subject to semantic review. The validator does not establish assertion atomicity, support from free-form citations or paraphrases, or the semantic categories above; those remain semantic review requirements.

| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |
|---|---|---|---|---|

## Open questions and scope notes

## Author confirmation and revision history

Record only completed author confirmations and revisions here, including the approval ID and affected differences. Keep the awaited scope or baseline decision in `pending_action.reason`, and use the session note for the stopping point under its existing contract.
