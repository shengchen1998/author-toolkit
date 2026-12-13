# Independent Source-Fidelity Review Prompt

Fill placeholders and dispatch one fresh read-only context for a single-pass review. Write nothing to the manuscript or project state.

## Inputs (only permitted inputs)

- Confirmed-scope manuscript paths (read only these paths; inline excerpts only if direct reading is unavailable): `<manuscript-path-1>`
- Pre-review per-ID drafts (`<author-or-project-language>`): `<paste O-NNN bullets and draft entries>`

These listed manuscript paths and pre-review per-ID drafts are your only inputs. Never read toolkit skills, templates, validators, tests, or other project state (Story Bible, reports, sessions, tracker, manifest).

## Single-pass rules

Evaluate each `O-NNN` ID once in strict ascending ID order, finalizing each row without revisiting earlier IDs. Use `<author-or-project-language>` for prose and verbatim English for dispositions. Reread cited lines for every ID and apply all five checks:

1. **Atomicity:** `keep` when every clause belongs in `Observed in the text` and is directly supported by the cited lines. Use `revise` when any clause lacks direct support or belongs in `Inferred from the text` or `Unknown or unwritten` (no `split` disposition).
2. **Epistemic qualifiers:** Preserve uncertainty, beliefs, intentions/plans, negation, and event completion as written.
3. **Sequence:** Match manuscript event and causal order across lines.
4. **Line coverage:** Every clause must fall within the cited lines; missing a line supporting any clause requires a citation-only `revise` (complete path-and-line citation in cell 3; exact unchanged assertion in cell 5, no appended citation).
5. **Verbatim quotations:** Enclose verbatim manuscript quotations exclusively in `「…」` (never `"..."` or `“...”`), bound to the nearest preceding path-and-line citation (`…`/`...` separates ordered fragments); use backticks or plain prose without `「…」` for non-verbatim or absent words.

## Dispositions and output

- `keep`: `—` in cells 2, 3, 5.
- `revise`: cell 2 = drafted assertion; cell 3 = evidence + citation; cell 5 = replacement assertion only.
- `move to Inferred from the text` / `move to Unknown or unwritten`: cell 2 = drafted assertion; cell 3 = support or absence; cell 5 = resulting statement or destination.

Return only the Markdown review table rows (`| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |`).
