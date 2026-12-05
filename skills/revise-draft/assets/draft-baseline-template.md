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

File counts, scope membership, and hashes are intake metadata, not facts directly established by the manuscript; keep them out of `Observed in the text`. For example, revise `manuscript/1.md is the only manuscript file and has no chapter headings` to `manuscript/1.md has no chapter headings`.

Directly established events and changes in a character's stated feelings, choices, or behavior remain under `Observed in the text`. Narrative-function judgments, including identifying a `first turning point`, `climax`, or character-arc trajectory, belong in `Inferred from the text` even when the underlying event is directly supported. For example, `She decides to try on the garment` can remain observed with a supporting citation; labeling that decision the `first turning point` or `climax` is an interpretation and requires an alternative or uncertainty.

Run the installed draft-baseline validator after applying the review and before presentation. It checks the required `Observed in the text` subsections, final ID coverage, review rows, revision and move details, dispositions, and recorded locations; it does not establish that assertions are atomic or that citations support them. Those remain semantic review requirements.

| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |
|---|---|---|---|---|

## Open questions and scope notes

## Author confirmation and revision history

Record only completed author confirmations and revisions here, including the approval ID and affected differences. Keep the awaited scope or baseline decision in `pending_action.reason`, and use the session note for the stopping point under its existing contract.
