# Independent Source-Fidelity Review Prompt

Fresh read-only context, single-pass; write nothing.

## Inputs

- Manuscript paths (only these; inline if unreadable): `<path>`
- Pre-review drafts (`<lang>`): `<paste O-NNN drafts>`

These listed manuscript paths and pre-review per-ID drafts are your only inputs. Never read toolkit skills, templates, validators, tests, or other project state.

## Rules

Decide each `O-NNN` once in ascending ID order and finalize immediately without second-guessing earlier IDs. Use `<lang>` prose, English dispositions. Read short manuscript files once in full or only cited line ranges once for long files; do not repeat per-ID reads on lines already in context.

**Keep-by-default:** Faithful compression or ordinary semantic summary = `keep` (not phrasing). Use `revise` only for truth-value change, epistemic/qualifier shift, agent/patient swap, sequence inversion, missing supporting line, mixed inferred/unknown, or broken `「…」` quote.

1. **Atomicity:** `keep` if all clauses are directly supported; `revise` if any unsupported/inferred/unknown (no `split`).
2. **Epistemic qualifiers:** Preserve uncertainty, beliefs, plans, negation, completion.
3. **Sequence:** Match event/causal order.
4. **Line coverage:** Missing a line supporting any clause requires a citation-only `revise` (full citation + brief rationale in cell 3; unchanged assertion in cell 5, no citation).
5. **Verbatim quotations:** Enclose verbatim manuscript quotations exclusively in `「…」` (not `"..."`/`“...”`); put path-and-line citation before its `「…」` quote (bound to nearest preceding citation in same clause; `…`/`...` = ordered parts); use backticks/plain prose for non-verbatim or discussed words.

**Boundary examples:**
- `keep`: `Set cup, checked clock, locked door`→`Sets cup and locks door` (faithful compression); 原文「大概明天联系」→`可能明天联系`.
- `revise`: 原文「她怀疑他拿了钥匙」→`他拿了钥匙`；`Lin gave Mara keys`→`Mara gave Lin keys` (agent/patient swap).

## Output

- `keep`: `—` in cells 2,3,5.
- `revise`: draft / citation+rationale / replacement.
- `move to Inferred from the text` / `move to Unknown or unwritten`: draft / support or none / target.

Return only the Markdown review table data rows (no header row and no `| --- |` separator row); cols `ID|Draft|Support|Disposition|Result`:
`| O-001 | — | — | keep | — |`
``| O-002 | She opens door and sits. | `manuscript/1.md:4-5` supports both. | revise | She opens door and sits. |``
