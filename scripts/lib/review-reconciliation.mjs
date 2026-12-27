import { reportEvidenceValue } from "./markdown.mjs";
import { validateFindingV2 } from "./schemas.mjs";

function inline(value) {
  const text = JSON.stringify(value).replace(/[`<>\u0085\u2028\u2029]/gu, (character) =>
    `\\u${character.codePointAt(0).toString(16).padStart(4, "0")}`);
  return `\`${text}\``;
}

export function reconcileReview(body, envelope, draft, dispositions) {
  if (!["current-scope-review", "final-review"].includes(envelope.stage)) {
    if (draft !== undefined || dispositions !== undefined) {
      throw new Error("--review-draft and --review-dispositions apply only to current-scope-review and final-review");
    }
    return body;
  }
  if (!Array.isArray(draft?.findings) || !Array.isArray(dispositions)) {
    throw new Error(`${envelope.stage} requires --review-draft with explicit findings and a --review-dispositions array`);
  }
  if (/^ {0,3}##[ \t]+Review reconciliation(?:[ \t]+#+)?[ \t]*$/m.test(body)) {
    throw new Error("the CLI supplies the Review reconciliation heading");
  }
  for (const field of ["stage", "audit"]) {
    if (field in draft && draft[field] !== envelope[field]) throw new Error(`review draft ${field} conflicts with report`);
  }
  for (const key of ["scope_id", "review_mode", "subchecks", "unit", "reviewer", "context_source"]) {
    const value = reportEvidenceValue(draft.engine?.notes, key);
    if (value !== undefined && value !== reportEvidenceValue(envelope.engine?.notes, key)) {
      throw new Error(`review draft ${key} conflicts with report`);
    }
  }

  const sources = new Map();
  for (const [index, finding] of draft.findings.entries()) {
    const result = validateFindingV2(finding);
    if (!result.valid || !finding.issue.trim()) {
      throw new Error(`invalid review draft /findings/${index}: ${result.errors[0]?.message ?? "blank issue"}`);
    }
    if (sources.has(finding.id)) throw new Error(`duplicate review draft ID: ${finding.id}`);
    sources.set(finding.id, finding);
  }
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
    lines.push(`- \`${id}\` ${outcomes.get(id)} — ${inline(finding.issue)} at ${inline(finding.location)}`);
  }
  for (const id of finals.keys()) {
    if (!mapped.has(id)) throw new Error(`final finding has no review source: ${id}`);
  }
  return `${body.trimEnd()}\n\n## Review reconciliation\n\n${lines.join("\n") || "No reviewer observations."}`;
}
