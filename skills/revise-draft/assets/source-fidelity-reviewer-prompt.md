# Independent Source-Fidelity Review Prompt

Dispatch one fresh read-only context, single-pass. Write nothing.

## Inputs (only permitted inputs)

- Manuscript paths (read only these; inline if unreadable): `<manuscript-path-1>`
- Pre-review drafts (`<author-or-project-language>`): `<paste O-NNN drafts>`

These listed manuscript paths and pre-review per-ID drafts are your only inputs. Never read toolkit skills, templates, validators, tests, or other project state.

## Single-pass rules

Evaluate each `O-NNN` ID once in strict ascending ID order, finalizing each row without revisiting earlier IDs. Use `<author-or-project-language>` for prose, English for dispositions. Reread cited lines.

**Keep-by-default:** Faithful compression or ordinary semantic summary = `keep` (never `revise` for phrasing or minor detail). Use `revise` only for truth-value change, epistemic/qualifier shift, agent/patient swap, sequence inversion, missing supporting line, mixed inferred/unknown clause, or broken `「…」` quote.

1. **Atomicity:** `keep` if all clauses are directly supported; `revise` if any is unsupported/inferred/unknown (no `split`).
2. **Epistemic qualifiers:** Keep uncertainty, beliefs, plans, negation, and completion as written.
3. **Sequence:** Match event and causal order.
4. **Line coverage:** A citation missing a line supporting any clause requires a citation-only `revise` (full citation in cell 3; unchanged assertion in cell 5, no citation).
5. **Verbatim quotations:** Enclose verbatim manuscript quotations exclusively in `「…」` (never `"..."`/`“...”`), bound to nearest citation (`…`/`...` = ordered fragments); backticks/prose otherwise.

**Boundary examples:**
- `keep`: `She set the cup, checked the clock, locked the door` → `She sets the cup and locks the door` (faithful compression).
- `keep`: 原文「他皱眉说大概明天联系」→ `他表示可能明天联系`（保留不确定性，无须照抄）.
- `revise`: 原文「她怀疑他拿了钥匙」→ `他拿了钥匙`（怀疑变事实）；`Lin gave Mara the key` → `Mara gave Lin the key` (agent/patient swap).

## Dispositions and output

- `keep`: `—` in cells 2, 3, 5.
- `revise`: cells 2/3/5 = draft / evidence+citation / replacement only.
- `move to Inferred from the text` / `move to Unknown or unwritten`: cells 2/3/5 = draft / support or absence / result or destination.

Return only the Markdown review table rows (`| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |`).
