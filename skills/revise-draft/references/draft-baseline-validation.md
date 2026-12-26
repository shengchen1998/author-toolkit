# Draft-baseline validation reference

Read this reference on demand when diagnosing `validate.mjs --draft-baseline` errors or checking citation, quotation, and `revise` comparison boundaries. For the core drafting and review procedure, see [2. Draft baseline](stage-gates.md#2-draft-baseline) and [source-fidelity reviewer prompt](../assets/source-fidelity-reviewer-prompt.md).

## Command and structural checks

Run the installed draft-baseline validator with `--project-root`:

```bash
node <setup-skill-root>/scripts/validate.mjs --project-root <project-root> --draft-baseline .author-toolkit/proposals/<scope-id>-draft-baseline.md
```

It checks the required `Observed in the text` subsections, final ID coverage, review rows, revision and move details, dispositions, and recorded locations. The broader validator also reads historical formats. For `publish-baseline`, supply `Status: proposed`, the exact confirmed `Scope ID`, and every current manuscript path paired with its SHA-256 in reading order (`- Input versions: manuscript/1.md sha256:<hash>; manuscript/2.md sha256:<hash>`). Use real paths and hashes. Include at least one source-fidelity review row and an explicit `path:line` citation for each final Observed assertion. Refresh incompatible legacy proposals against the manuscript, repeat source review for changed assertions and revalidate before publication.

If the validator reports `Source-fidelity review table interrupted`, remove the indicated blank lines so all review rows follow the separator in one continuous table. Revalidate before publication.

## Citations and verbatim quotations

For an explicit machine-checked citation, use a portable manuscript path with 1-based lines, comma-separated lines, or an inclusive range, such as `manuscript/1.md:3`, `manuscript/1.md:3,5`, or `manuscript/1.md:23-31`; backticks around the path and lines are optional. A path and lines without a quotation remain valid.

Enclose verbatim manuscript quotations in baseline assertions and review rows (including those returned by the independent reviewer) in `「…」` rather than ASCII `"..."` or typographic `“...”`, so the installed validator verifies them verbatim. When an Observed bullet uses ASCII `"..."` or typographic `“...”` around verbatim text from its cited lines, `validate.mjs` emits a non-blocking warning. Reserve `「…」` exclusively for verbatim manuscript quotations; when mentioning non-verbatim draft wording or words absent from the manuscript (for example, `未写` `` `自己` ``), use backticks or plain prose without `「…」`.

Place each path-and-line citation before its `「…」` quotation; within the same baseline bullet or table cell, any `「…」` direct quotations apply to the nearest preceding path-and-line citation in the same clause (a quotation separated from a preceding citation by a clause boundary `;`, `；`, or `。` when a following citation appears in that clause does not bind backward across the boundary or reverse-bind forward). Without an ellipsis, each quotation must be verbatim within the union of the cited lines; `…` or `...` separates nonempty fragments that must match in order. No other whitespace, punctuation, or missing-character normalization occurs.

## Revise cell-5 comparison boundaries

For a `revise` row, `validate.mjs` compares the complete normalized cell 5 against the final Observed bullet when the bullet has parsed citation(s) and cell 5 has inline `path:line` + `「…」` (or non-citation prose follows a parsed citation and cell 5 also has parsed citation(s)).

For trailing citation-only bullets (rejecting duplicated trailing citations without `「…」`), the validator makes this comparison only when a parsed citation and all following citation-support syntax identify the assertion boundary, applying the same cell cleanup to both sides.

A free-form citation, text after a parsed citation, or another uncertain boundary skips the comparison and remains subject to semantic review.

## What remains semantic review

The validator does not establish assertion atomicity, support from free-form citations or paraphrases, or the semantic categories in [source-fidelity reviewer prompt](../assets/source-fidelity-reviewer-prompt.md) (epistemic qualifiers, event/causal sequence, and complete line coverage); those remain semantic review requirements.
