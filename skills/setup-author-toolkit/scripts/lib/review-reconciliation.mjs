import { languageCoverageFromEngineNotes } from "./markdown.mjs";
import { validateFindingV2 } from "./schemas.mjs";

function inputsByPath(inputs, source) {
  if (!Array.isArray(inputs)) throw new Error(`review ${source} inputs must be an array`);
  const byPath = new Map();
  for (const input of inputs) {
    if (typeof input?.path !== "string") throw new Error(`review ${source} input requires a path`);
    if (byPath.has(input.path)) throw new Error(`duplicate review ${source} input: ${input.path}`);
    byPath.set(input.path, input);
  }
  return byPath;
}

function reviewNotes(notes = "", source) {
  if (typeof notes !== "string") throw new Error(`review ${source} engine.notes must be a string`);
  const fields = new Map();
  function record(key, value) {
    if (!value || (fields.has(key) && fields.get(key) !== value)) {
      throw new Error(`missing or conflicting review ${source} ${key}`);
    }
    fields.set(key, value);
  }
  const assignment = /(?:^|[;\s])(scope_id|review_mode|subchecks|unit|reviewer|context_source|operation_coverage)=([^;\s]*)/g;
  for (const [, key, value] of notes.matchAll(assignment)) record(key, value);
  const coverage = /\bcoverage\s*(?:[:=]|is)\s*(full|partial|skipped)\b|(?:^|[;\s])(full|partial|skipped)\s+(?:language\s+)?coverage\b/gi;
  for (const [, after, before] of notes.matchAll(coverage)) record("language coverage", (after ?? before).toLowerCase());
  const summary = languageCoverageFromEngineNotes(notes);
  if (source === "report" && fields.has("language coverage") && fields.get("language coverage") !== summary) {
    throw new Error("ambiguous review report language coverage for tracker; use explicit coverage=full, partial or skipped");
  }
  if (summary && !fields.has("language coverage")) record("language coverage", summary);
  return fields;
}

export function applyReviewDraftIdentity(envelope, draft) {
  const original = reviewNotes(draft.engine?.notes, "draft");
  const final = reviewNotes(envelope.engine?.notes, "report");
  const modes = envelope.stage === "final-review" ? ["final"] : ["current-scope", "request"];
  if (original.has("review_mode") && !modes.includes(original.get("review_mode"))) {
    throw new Error(`review draft review_mode conflicts with ${envelope.stage}`);
  }
  const additions = [];
  for (const key of ["review_mode", "subchecks", "unit", "reviewer", "context_source"]) {
    if (original.has(key) && !final.has(key)) additions.push(`${key}=${original.get(key)}`);
  }
  if (!additions.length || typeof envelope.engine?.notes !== "string") return envelope;
  const notes = [...additions, envelope.engine.notes].join("; ");
  return { ...envelope, engine: { ...envelope.engine, notes } };
}

function verifyDraftEvidence(draft, envelope) {
  const inputs = inputsByPath(envelope.inputs ?? [], "report");
  if ("inputs" in draft) {
    for (const [path, input] of inputsByPath(draft.inputs, "draft")) {
      const target = inputs.get(path);
      if (!target || target.version_type !== input.version_type || target.version !== input.version) {
        throw new Error(`review draft input conflicts with report: ${path}`);
      }
    }
  }
  const originals = reviewNotes(draft.engine?.notes, "draft");
  const finals = reviewNotes(envelope.engine?.notes, "report");
  const levels = ["skipped", "partial", "full"];
  for (const [key, value] of originals) {
    const final = finals.get(key);
    if (key === "operation_coverage" || key === "language coverage") {
      if (levels.includes(final) && levels.indexOf(final) <= levels.indexOf(value)) continue;
    } else if (final === value) continue;
    throw new Error(`review draft ${key} conflicts with report`);
  }
}

function inline(value) {
  const text = JSON.stringify(value).replace(/[`<>\u0085\u2028\u2029]/gu, (character) =>
    `\\u${character.codePointAt(0).toString(16).padStart(4, "0")}`);
  return `\`${text}\``;
}

function originalFindings(draft) {
  if (!Array.isArray(draft?.findings)) throw new Error("review draft requires explicit findings");
  const sources = new Map();
  for (const [index, finding] of draft.findings.entries()) {
    const result = validateFindingV2(finding);
    if (!result.valid || !finding.issue.trim()) {
      throw new Error(`invalid review draft /findings/${index}: ${result.errors[0]?.message ?? "blank issue"}`);
    }
    if (sources.has(finding.id)) throw new Error(`duplicate review draft ID: ${finding.id}`);
    sources.set(finding.id, finding);
  }
  return sources;
}

function rejectReconciliationHeading(body) {
  if (/^ {0,3}##[ \t]+Review reconciliation(?:[ \t]+#+)?[ \t]*$/m.test(body)) {
    throw new Error("the CLI supplies the Review reconciliation heading");
  }
}

export function inspectReviewDraft(draft) {
  if (typeof draft?.body !== "string" || !draft.body.trim()) throw new Error("review draft requires a body");
  rejectReconciliationHeading(draft.body);
  const fields = reviewNotes(draft.engine?.notes, "draft");
  const perspective = fields.get("subchecks");
  const combined = perspective === "intent,standards,fresh";
  for (const key of ["scope_id", "unit", "review_mode", "subchecks", "operation_coverage", "language coverage",
    ...(combined ? [] : ["reviewer", "context_source"])]) {
    if (!fields.has(key)) throw new Error(`review draft requires ${key} in engine.notes`);
  }
  if (!combined && !["intent", "standards", "fresh"].includes(perspective)) {
    throw new Error("invalid review draft subchecks");
  }
  if (!["current-scope", "request", "final"].includes(fields.get("review_mode")) ||
      !["full", "partial", "skipped"].includes(fields.get("operation_coverage"))) {
    throw new Error("invalid review draft review_mode or operation_coverage");
  }
  if ("inputs" in draft) inputsByPath(draft.inputs, "draft");
  return {
    reviewer: fields.get("reviewer"), unit: fields.get("unit"), scope_id: fields.get("scope_id"),
    subchecks: perspective, finding_count: originalFindings(draft).size,
  };
}

export function reconcileReview(body, envelope, draft, dispositions, draftEvidence) {
  if (!["current-scope-review", "final-review"].includes(envelope.stage)) {
    if (draft !== undefined || dispositions !== undefined) {
      throw new Error("--review-draft and --review-dispositions apply only to current-scope-review and final-review");
    }
    return body;
  }
  if (!Array.isArray(draft?.findings) || !Array.isArray(dispositions)) {
    throw new Error(`${envelope.stage} requires --review-draft with explicit findings and a --review-dispositions array`);
  }
  rejectReconciliationHeading(body);
  for (const field of ["stage", "audit"]) {
    if (field in draft && draft[field] !== envelope[field]) throw new Error(`review draft ${field} conflicts with report`);
  }
  verifyDraftEvidence(draft, envelope);

  const sources = originalFindings(draft);
  const finals = new Map(envelope.findings.map((finding) => [finding?.id, finding]));
  const mapped = new Set();
  const outcomes = new Map();
  for (const [index, row] of dispositions.entries()) {
    const id = row?.source_id;
    if (!sources.has(id)) throw new Error(`unknown or missing source_id in review disposition ${index}: ${id}`);
    if (outcomes.has(id)) throw new Error(`duplicate review disposition: ${id}`);
    if (Object.keys(row).length !== 2 || !("finding_id" in row || "exclude_reason" in row)) {
      throw new Error(`review disposition ${id} requires only source_id and either finding_id or exclude_reason`);
    }
    if ("finding_id" in row) {
      const target = finals.get(row.finding_id);
      if (!target) throw new Error(`unknown final finding for ${id}: ${row.finding_id}`);
      if (target.audit !== sources.get(id).audit) throw new Error(`review finding audit mismatch: ${id}`);
      mapped.add(target.id);
      outcomes.set(id, `→ \`${target.id}\``);
    } else {
      if (typeof row.exclude_reason !== "string" || !row.exclude_reason.trim()) {
        throw new Error(`review disposition ${id} requires a nonblank exclude_reason`);
      }
      outcomes.set(id, `excluded — ${inline(row.exclude_reason)}`);
    }
  }
  const lines = [];
  for (const [id, finding] of sources) {
    if (!outcomes.has(id)) throw new Error(`missing review disposition: ${id}`);
    lines.push(`- \`${id}\` ${outcomes.get(id)} — ${inline(finding)}`);
  }
  for (const id of finals.keys()) {
    if (!mapped.has(id)) throw new Error(`final finding has no review source: ${id}`);
  }
  const evidence = draftEvidence ? `\n\nOriginal draft ${inline(draftEvidence)}` : "";
  return `${body.trimEnd()}\n\n## Review reconciliation\n\n${lines.join("\n") || "No reviewer observations."}${evidence}`;
}
