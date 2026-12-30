import { isDeepStrictEqual } from "node:util";

import { languageCoverageFromEngineNotes } from "./markdown.mjs";
import { validateFindingV2 } from "./schemas.mjs";
import { parseJson } from "./state-files.mjs";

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

export function reviewNotes(notes = "", source) {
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
    review_mode: fields.get("review_mode"),
    subchecks: perspective, finding_count: originalFindings(draft).size,
  };
}

function dispositionRows(sources, dispositions) {
  const rows = new Map();
  for (const [index, row] of dispositions.entries()) {
    const id = row?.source_id;
    if (!sources.has(id)) throw new Error(`unknown or missing source_id in review disposition ${index}: ${id}`);
    if (rows.has(id)) throw new Error(`duplicate review disposition: ${id}`);
    const retained = Object.hasOwn(row, "finding_id");
    const allowed = retained ? ["source_id", "finding_id", "adjustment_reason", "comparisons"] : ["source_id", "exclude_reason"];
    if (!Object.hasOwn(row, allowed[1]) || Object.keys(row).some((key) => !allowed.includes(key))) {
      throw new Error(`review disposition ${id} requires only source_id and either finding_id or exclude_reason (adjustment_reason and comparisons allowed with finding_id)`);
    }
    if ("comparisons" in row) {
      const values = row.comparisons;
      if (!values || typeof values !== "object" || Array.isArray(values) || !Object.keys(values).length ||
          Object.entries(values).some(([key, reason]) => !/^[A-Z][A-Z0-9]*-[0-9]{3,}$/.test(key) ||
            typeof reason !== "string" || !reason.trim())) {
        throw new Error(`review disposition ${id} comparisons must map prior finding IDs to nonblank reasons`);
      }
    }
    for (const field of ["exclude_reason", "adjustment_reason"]) {
      if (field in row && (typeof row[field] !== "string" || !row[field].trim())) {
        throw new Error(`review disposition ${id} requires a nonblank ${field}`);
      }
    }
    rows.set(id, row);
  }
  for (const id of sources.keys()) {
    if (!rows.has(id)) throw new Error(`missing review disposition: ${id}`);
  }
  return rows;
}

export function deriveReviewFindings(draft, dispositions, reuseFindingIds) {
  const sources = originalFindings(draft);
  const rows = dispositionRows(sources, dispositions);
  const findings = new Map();
  for (const [sourceId, source] of sources) {
    const row = rows.get(sourceId);
    if ("exclude_reason" in row) continue;
    const id = row.finding_id;
    if (findings.has(id)) throw new Error(`supply explicit envelope.findings for merged review finding ${id}`);
    const finding = { ...source, id };
    if (reuseFindingIds.includes(id)) {
      delete finding.issue;
      delete finding.technique;
    }
    findings.set(id, finding);
  }
  return [...findings.values()];
}

export function reviewChanges(draft, dispositions, findings, reuseFindingIds = []) {
  const sources = new Map(draft.findings.map((finding) => [finding.id, finding]));
  const finals = new Map(findings.map((finding) => [finding.id, finding]));
  const counts = new Map();
  for (const { finding_id } of dispositions) {
    if (finding_id) counts.set(finding_id, (counts.get(finding_id) ?? 0) + 1);
  }
  return dispositions.map((row) => {
    if ("exclude_reason" in row) return row;
    const source = sources.get(row.source_id);
    const target = finals.get(row.finding_id);
    const fields = new Set([...Object.keys(source), ...Object.keys(target)]);
    const changed = [...fields].filter((key) => key !== "id" && !isDeepStrictEqual(source[key], target[key]));
    return {
      ...row, changed_fields: changed,
      ...(reuseFindingIds.includes(row.finding_id) ? { reused: true } : {}),
      ...(counts.get(row.finding_id) > 1 ? { merged: true } : {}),
    };
  });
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
  const rows = dispositionRows(sources, dispositions);
  const lines = [];
  for (const [id, finding] of sources) {
    const row = rows.get(id);
    let outcome;
    if ("finding_id" in row) {
      const target = finals.get(row.finding_id);
      if (!target) throw new Error(`unknown final finding for ${id}: ${row.finding_id}`);
      if (target.audit !== finding.audit) throw new Error(`review finding audit mismatch: ${id}`);
      if (target.severity && target.confidence &&
          (target.severity !== finding.severity || target.confidence !== finding.confidence) && !row.adjustment_reason) {
        throw new Error(`review disposition ${id} requires adjustment_reason for changed severity or confidence`);
      }
      mapped.add(target.id);
      outcome = `→ \`${target.id}\`` + (row.adjustment_reason ? ` adjusted — ${inline(row.adjustment_reason)}` : "");
      if (row.comparisons) outcome += ` compared — ${inline(row.comparisons)}`;
    } else {
      outcome = `excluded — ${inline(row.exclude_reason)}`;
    }
    lines.push(`- \`${id}\` ${outcome} — ${inline(finding)}`);
  }
  for (const id of finals.keys()) {
    if (!mapped.has(id)) throw new Error(`final finding has no review source: ${id}`);
  }
  const evidence = draftEvidence ? `\n\nOriginal draft ${inline(draftEvidence)}` : "";
  return `${body.trimEnd()}\n\n## Review reconciliation\n\n${lines.join("\n") || "No reviewer observations."}${evidence}`;
}

// Only the generated trace preserves the reviewer's wording across ID reuse.
// Read the original findings, never the caller's prose or historical issue text.
export function readReviewMappings(markdown, envelope) {
  const sections = markdown.replaceAll("\r\n", "\n").split(/^ {0,3}##[ \t]+Review reconciliation(?:[ \t]+#+)?[ \t]*$/m);
  if (sections.length !== 2) throw new Error("expected one Review reconciliation section");
  const trace = sections[1].split("\n```json\n")[0].trim();
  const match = trace.match(/^([\s\S]+)\n\nOriginal draft `([^`]+)`$/);
  if (!match) throw new Error("missing Review reconciliation draft evidence");
  const evidence = parseJson(match[2], "original draft evidence");
  const lines = match[1] === "No reviewer observations." ? [] : match[1].split("\n");
  if (!/^[a-f0-9]{64}$/.test(evidence?.sha256) || evidence?.finding_count !== lines.length) {
    throw new Error("invalid Review reconciliation draft hash or count");
  }
  const draft = { findings: [] };
  const dispositions = [];
  const observations = [];
  for (const line of lines) {
    const row = line.match(/^- `([^`]+)` (?:→ `([^`]+)`(?: adjusted — `([^`]+)`)?(?: compared — `([^`]+)`)?|excluded — `([^`]+)`) — `([^`]+)`$/);
    if (!row) throw new Error("invalid Review reconciliation row");
    const [, source_id, finding_id, adjustment, comparisons, exclusion, original] = row;
    const finding = parseJson(original, "original review observation");
    if (finding?.id !== source_id) throw new Error("Review reconciliation source ID mismatch");
    draft.findings.push(finding);
    if (finding_id) {
      const disposition = { source_id, finding_id };
      if (adjustment) disposition.adjustment_reason = parseJson(adjustment, "review adjustment");
      if (comparisons) disposition.comparisons = parseJson(comparisons, "review comparisons");
      dispositions.push(disposition);
      observations.push({ finding_id, finding });
    } else {
      dispositions.push({ source_id, exclude_reason: parseJson(exclusion, "review exclusion") });
    }
  }
  // Use the publication checks for completeness, audit, judgments and ID mapping.
  reconcileReview("", envelope, draft, dispositions, evidence);
  return observations;
}

export function readReviewObservations(markdown, envelope) {
  return readReviewMappings(markdown, envelope).map(({ finding }) => finding);
}
