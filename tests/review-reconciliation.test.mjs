import assert from "node:assert/strict";
import test from "node:test";

import { extractReportEnvelope, validateEvidenceReport } from "../scripts/lib/index.mjs";
import { scaffoldReport } from "../scripts/lib/report-scaffold.mjs";
import { readReviewObservations } from "../scripts/lib/review-reconciliation.mjs";
import { readReport } from "./helpers.mjs";

const body = "# Review\n\n## Language coverage\n\nfull\n\n## Review coverage\n\nfull";
const original = extractReportEnvelope(await readReport());
const finding = { ...original.findings[0], id: "READER-007", audit: "author-review-fresh-reader" };
const envelope = {
  ...original, stage: "final-review", audit: finding.audit, findings: [finding],
  engine: { ...original.engine, notes: "scope_id=book; review_mode=final; operation_coverage=full; subchecks=fresh; coverage=full; unit=book; reviewer=job-1; context_source=reader-state" },
};
const draft = { ...envelope, findings: [{ ...finding, id: "READER-031" }] };
const mapping = { source_id: "READER-031", finding_id: "READER-007" };
const exclusion = { source_id: "READER-031", exclude_reason: "Outside request review." };

function prepare(reviewDraft, reviewDispositions, overrides = {}) {
  return scaffoldReport({ body, envelope, reviewDraft, reviewDispositions, ...overrides });
}

test("review reconciliation rejects invalid source, disposition and target sets", () => {
  for (const [input, rows, message] of [
    [undefined, [], /--review-draft/],
    [{}, [], /explicit findings/],
    [draft, undefined, /--review-dispositions/],
    [draft, {}, /array/],
    [{ findings: [null] }, [], /invalid review draft/],
    [{ findings: [{ ...finding, issue: "  " }] }, [], /blank issue/],
    [{ findings: [finding, finding] }, [], /duplicate review draft ID/],
    [draft, [null], /source_id/],
    [draft, [{ source_id: "READER-042", finding_id: finding.id }], /unknown or missing source_id/],
    [draft, [mapping, exclusion], /duplicate review disposition/],
    [draft, [{ ...mapping, ...exclusion }], /either finding_id or exclude_reason/],
    [draft, [{ ...mapping, ignored: 1 }], /requires only/],
    [draft, [{ ...exclusion, exclude_reason: " \n\t " }], /nonblank/],
    [draft, [{ ...exclusion, exclude_reason: true }], /nonblank/],
    [draft, [{ ...mapping, finding_id: "READER-999" }], /unknown final finding/],
    [draft, [exclusion], /no review source/],
    [{ findings: [] }, [], /no review source/],
    [{ ...draft, stage: "current-scope-review" }, [mapping], /stage conflicts/],
    [{ ...draft, engine: { notes: "unit=first" } }, [mapping], /unit conflicts/],
    [{ ...draft, engine: { notes: "reviewer=other" } }, [mapping], /reviewer conflicts/],
    [{ ...draft, engine: { notes: "context_source=isolated" } }, [mapping], /context_source conflicts/],
    [{ findings: [{ ...draft.findings[0], audit: "other" }] }, [mapping], /audit mismatch/],
  ]) assert.throws(() => prepare(input, rows), message);
  assert.throws(() => prepare(draft, [mapping], { envelope: { ...envelope, findings: [finding, finding] } }), /duplicate finding ID/);
  assert.throws(() => prepare(draft, [mapping], { body: `${body}\n## Review reconciliation` }), /CLI supplies/);
  assert.throws(() => prepare(draft, [mapping], { envelope: original }), /only to current-scope-review/);
});

test("excluded observations remain readable without injecting headings, fences or HTML", () => {
  const unsafe = "原问题 | `ID`\n## Language coverage\r\n```json\n{}\n```\u2028<img src='x'>";
  const result = prepare({ findings: [{ ...draft.findings[0], issue: unsafe }] },
    [{ ...exclusion, exclude_reason: `已核实 ${unsafe}` }], { envelope: { ...envelope, findings: [] } });
  assert.equal(validateEvidenceReport(result.markdown).valid, true);
  assert.equal(result.markdown.match(/```json/g).length, 1);
  assert.doesNotMatch(result.markdown, /<img/);
  assert.match(result.markdown, /READER-031` excluded .*已核实 原问题.* — `\{.*"issue":"原问题/);
  assert.deepEqual(result.envelope.findings, []);
  const historical = result.markdown.replace(/## Review reconciliation[\s\S]*?```json/, "```json");
  assert.deepEqual(validateEvidenceReport(historical).envelope, result.envelope);
  assert.equal(validateEvidenceReport(historical).valid, true);
});

test("review draft inputs must have unique matches in explicit final envelopes", () => {
  const [input] = envelope.inputs;
  assert.throws(() => prepare(draft, [mapping], { envelope: { ...envelope, inputs: [input, input] } }), /duplicate review report input/);
  for (const inputs of [null, {}, [null], [{ path: input.path }]]) {
    assert.throws(() => prepare({ ...draft, inputs }, [mapping]), /review draft input/);
  }
});

test("decision comparisons stay in the trace and out of the next reviewer's observations", () => {
  const comparisons = { "READER-003": "Preserve the earlier `choice`.\n## Heading\n<unsafe>" };
  const options = { draftEvidence: { sha256: "a".repeat(64), finding_count: 1 } };
  const { markdown } = prepare(draft, [{ ...mapping, comparisons, adjustment_reason: "Current impact." }], options);
  assert.match(markdown, /adjusted .*compared .*READER-003/);
  assert.doesNotMatch(markdown, /<unsafe>|\n## Heading/);
  assert.deepEqual(readReviewObservations(markdown, envelope), draft.findings);
  for (const invalid of [null, [], {}, { wrong: "reason" }, { "READER-003": " " }, { "READER-003": 1 }]) {
    assert.throws(() => prepare(draft, [{ ...mapping, comparisons: invalid }]), /comparisons/);
  }
  assert.throws(() => prepare(draft, [{ ...exclusion, comparisons }]), /requires only/);
  assert.throws(() => readReviewObservations(markdown.replace("READER-003", "bad"), envelope), /comparisons/);
});

test("review notes reject conflicting declarations in draft or final evidence", () => {
  for (const key of ["scope_id", "review_mode", "unit", "reviewer", "context_source", "subchecks", "operation_coverage"]) {
    for (const separator of [";", "; ", "\n", " "]) {
      const engine = { ...draft.engine, notes: `${draft.engine.notes}${separator}${key}=other` };
      assert.throws(() => prepare({ ...draft, engine }, [mapping]), new RegExp(key));
      assert.throws(() => prepare(draft, [mapping], { envelope: { ...envelope, engine } }), new RegExp(key));
    }
  }
  for (const notes of ["coverage=skipped", "partial language coverage", "Language coverage: full; coverage=partial"]) {
    assert.throws(() => prepare({ ...draft, engine: { notes } }, [mapping]), /language coverage/);
  }
  const downgraded = { ...envelope, engine: { ...envelope.engine, notes: envelope.engine.notes.replace("; coverage=full", "; Language coverage: partial") } };
  assert.doesNotThrow(() => prepare(draft, [mapping], { envelope: downgraded }));
  const notes = "scope_id=book;subchecks=fresh\nreviewer=job-1 context_source=reader-state; operation_coverage=full; coverage=full";
  assert.doesNotThrow(() => prepare({ ...draft, engine: { notes } }, [mapping]));
});

test("judgment changes need a reason per affected observation, including merged sources", () => {
  const source = draft.findings[0];
  const second = { ...source, id: "READER-032", severity: "warning", confidence: "deterministic" };
  const combined = { ...draft, findings: [source, second] };
  const extra = { ...mapping, source_id: second.id };
  const explicit = { ...envelope, findings: [{ ...finding, severity: "suggestion", confidence: "judgment" }] };
  const first = { ...mapping, adjustment_reason: "The preceding line narrows the effect." };
  assert.throws(() => prepare(combined, [first, extra], { envelope: explicit }), /READER-032 requires adjustment_reason/);
  assert.throws(() => prepare(combined, [mapping, extra], { envelope: { ...envelope, findings: undefined } }), /must be an array/);
  const { findings, ...omitted } = envelope;
  assert.throws(() => prepare(combined, [mapping, extra], { envelope: omitted }), /explicit envelope.findings.*merged/);
  for (const adjustment_reason of ["", "  ", null, 5]) {
    assert.throws(() => prepare(combined, [first, { ...extra, adjustment_reason }], { envelope: explicit }), /nonblank adjustment_reason/);
  }
  assert.throws(() => prepare(draft, [{ ...exclusion, adjustment_reason: "Unrelated" }]), /requires only/);
  const reason = "Reviewer's `quote`\n## Heading\n```\n<unsafe> needs context.";
  const result = prepare(combined, [first, { ...extra, adjustment_reason: reason }], { envelope: explicit,
    draftEvidence: { sha256: "a".repeat(64), finding_count: 2 } });
  assert.match(result.markdown, /READER-032` → `READER-007` adjusted — .*needs context/);
  assert.doesNotMatch(result.markdown, /<unsafe>|\n## Heading/);
  assert.deepEqual(readReviewObservations(result.markdown, result.envelope), [source, second]);
});

test("review trace returns only retained original observations and rejects incomplete or ambiguous traces", () => {
  const source = { ...draft.findings[0], issue: "Original \n `note` — <context>" };
  const hidden = { ...source, id: "READER-057", issue: "Excluded note" };
  const rows = [mapping, { ...exclusion, source_id: hidden.id }];
  const result = prepare({ ...draft, findings: [source, hidden] }, rows, {
    draftEvidence: { sha256: "a".repeat(64), finding_count: 2 },
  });
  const read = (text) => readReviewObservations(text, result.envelope);
  assert.deepEqual(read(result.markdown.replaceAll("\n", "\r\n")), [source]);
  for (const text of [
    result.markdown.replace("Review reconciliation", "Other"),
    result.markdown + "\n## Review reconciliation\n",
    result.markdown.replace('"finding_count":2', '"finding_count":1'),
    result.markdown.replace("`READER-057` excluded", "`READER-031` excluded"),
    result.markdown.replace("→ `READER-007`", "→ `READER-008`"),
    result.markdown.replace("- `READER-031`", "bad row"),
    result.markdown.replace("Original draft", "Missing evidence"),
  ]) assert.throws(() => read(text));
  const clean = prepare({ findings: [] }, [], { envelope: { ...envelope, findings: [] },
    draftEvidence: { sha256: "b".repeat(64), finding_count: 0 } });
  assert.deepEqual(readReviewObservations(clean.markdown, clean.envelope), []);
});
