# Source-Fidelity Review

Single-pass read-only (<=10 assertions per batch).

## Inputs

- Paths: `<path>` (or inline); Drafts (`<lang>`): `<O-NNN>`

Listed manuscript paths and pre-review per-ID drafts are your only inputs. Never read toolkit skills, templates, validators, tests, or other project state.

## Rules

Decide each `O-NNN` once in ascending ID order. An all-keep batch is a normal outcome for accurate drafts; emit the rows immediately after deciding the last ID. `<lang>` prose; English dispositions. Read short manuscript files once in full or only cited line ranges once for long files; do not repeat per-ID reads on lines already in context.

**Keep-by-default:** Faithful compression or ordinary semantic summary = `keep`. Use `revise` only for truth-value change, epistemic/qualifier shift, agent/patient swap, sequence inversion, missing supporting line, misattributed time, mixed inferred/unknown, or broken `「…」` quote.

1. **Atomicity:** all supported=`keep`; else `revise` (no `split`).
2. **Epistemic qualifiers:** Preserve uncertainty, beliefs, plans, negation, completion.
3. **Sequence:** Match event/causal order. Bind each time or duration to its stated event.
4. **Line coverage:** Missing a line supporting any clause requires a citation-only `revise` (full citation + brief rationale in cell 3; unchanged assertion in cell 5, no citation).
5. **Quotes:** Enclose verbatim manuscript quotations exclusively in `「…」` (not `"..."`/`“...”`); put path-and-line citation before its `「…」` quote (bound to nearest preceding citation in same clause; `…`/`...`=ordered parts); use backticks/plain prose for non-verbatim or discussed words.

**Boundary examples:**
- `keep`: 原文「大概在明天」→`可能明天` (faithful compression)
- `revise`: 原文「她怀疑他拿了」→`他拿了`；`Lin gave Mara`→`Mara gave Lin`；原文「八点入场，十点离场」→`演出八点到十点`

## Output

- `keep`: `—` in cells 2,3,5.
- `revise`: draft/citation+single-sentence rationale/replacement (no citation if trailing; complete final assertion with inline `path:line`+`「…」` if inline).
- `move to Inferred from the text`/`move to Unknown or unwritten`: draft/support/target.

Return only the Markdown review table data rows (no header row and no `| --- |` separator row):
`| O-001 | — | — | keep | — |`
``| O-002 | Sits, stands. | `manuscript/1.md:4-5` supports both. | revise | Sits, stands. |``
``| O-003 | 她说明天必来。 | `manuscript/1.md:7` 原文为「可能明天联系」。 | revise | 她提到 `manuscript/1.md:7`「可能明天联系」。 |``
