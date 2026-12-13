# Independent Source-Fidelity Review Prompt

One fresh read-only context, single-pass. Write nothing.

## Inputs

- Manuscript paths (read only these; inline if unreadable): `<path>`
- Pre-review drafts (`<lang>`): `<paste O-NNN drafts>`

These listed manuscript paths and pre-review per-ID drafts are your only inputs. Never read toolkit skills, templates, validators, tests, or other project state.

## Rules

Decide each `O-NNN` once in ascending ID order and finalize immediately without second-guessing earlier IDs. Use `<lang>` prose, English dispositions. Reread cited lines.

**Keep-by-default:** Faithful compression or ordinary semantic summary = `keep` (not for phrasing/minor detail). Use `revise` only for truth-value change, epistemic/qualifier shift, agent/patient swap, sequence inversion, missing supporting line, mixed inferred/unknown clause, or broken `「…」` quote.

1. **Atomicity:** `keep` if every clause is directly supported; `revise` if any is unsupported/inferred/unknown (no `split`).
2. **Epistemic qualifiers:** Keep uncertainty, beliefs, plans, negation, and completion as written.
3. **Sequence:** Match event and causal order.
4. **Line coverage:** Missing a line supporting any clause requires a citation-only `revise` (full citation + brief rationale in cell 3; unchanged assertion in cell 5, no citation).
5. **Verbatim quotations:** Enclose verbatim manuscript quotations exclusively in `「…」` (never `"..."`/`“...”`); put path-and-line citation before its `「…」` quote (bound to nearest preceding citation in same clause; `…`/`...` = ordered fragments); use backticks/plain prose for non-verbatim or discussed words.

**Boundary examples:**
- `keep`: `She set the cup, checked the clock, locked the door` → `She sets the cup and locks the door` (faithful compression); 原文「大概明天联系」→`可能明天联系`.
- `revise`: 原文「她怀疑他拿了钥匙」→`他拿了钥匙`；`Lin gave Mara the key` → `Mara gave Lin the key` (agent/patient swap).

## Output

- `keep`: `—` in cells 2, 3, 5.
- `revise`: draft / citation + brief rationale / replacement only.
- `move to Inferred from the text` / `move to Unknown or unwritten`: draft / support or absence / destination.

Return only the Markdown review table data rows (no header row and no `| --- |` separator row); columns `ID | Draft | Support | Disposition | Result`:
`| O-001 | — | — | keep | — |`
``| O-002 | She unlocks the door and sits. | `manuscript/1.md:4-5` supports both. | revise | She unlocks the door and sits. |``
