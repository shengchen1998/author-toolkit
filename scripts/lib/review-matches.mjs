import { readFile } from "node:fs/promises";

import { compareReports } from "./artifact-time.mjs";
import { findingIdentity } from "./finding-identity.mjs";
import { findingObservations, observedIssues, readHistory } from "./finding-inspection.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { assertRegularFile, quotationMatches } from "./report-inputs.mjs";
import { checkDraftScope, verifyReviewDraft } from "./review-draft.mjs";
import { checkReviewLocations } from "./review-locations.mjs";
import { inspectReviewDraft } from "./review-reconciliation.mjs";
import { resolveProjectInput } from "./state-files.mjs";
import { trackerAuditRunReports, trackerFindingRows } from "./tracker.mjs";

const candidateLimit = 12;
const decided = new Set(["resolved", "dismissed", "deferred"]);

// A lead can require an explanation without establishing identity. Use the
// original observation so a caller's relocation or merge cannot hide a match.
function compareIfNew(source, issue, prior) {
  const current = source.location;
  const old = prior.location;
  if (!decided.has(prior.status) || prior.audit !== source.audit || old.file !== current.file) return false;
  if (issue === prior.issue) return true;
  if (current.quote && current.quote.replaceAll("\r\n", "\n") === old.quote?.replaceAll("\r\n", "\n")) return true;
  return current.line !== undefined && current.line === old.line &&
    (current.end_line ?? current.line) === current.line && (old.end_line ?? old.line) === old.line;
}

export function checkReviewDecisions(stage, sources, dispositions, tracker, reports) {
  const rows = trackerFindingRows(tracker);
  const known = new Set(rows.map(({ id }) => id));
  const targets = new Map(dispositions.map((row) => [row.source_id, row]));
  for (const { source_id, comparisons } of dispositions) {
    for (const id of Object.keys(comparisons ?? {})) {
      if (!known.has(id)) throw new Error(`${source_id}: unknown comparison finding ID: ${id}`);
    }
  }
  const fresh = sources.filter(({ id }) => {
    const { finding_id } = targets.get(id);
    return finding_id && !known.has(finding_id);
  });
  if (!fresh.length) return;
  const audits = new Set(fresh.map(({ audit }) => audit));
  const decisions = rows.filter((row) => row.stage === stage && audits.has(row.audit) && decided.has(row.status));
  const { history } = findingObservations(decisions, reports, trackerAuditRunReports(tracker).reports);
  const missing = [];
  for (const source of fresh) {
    const { issue } = findingIdentity({ stage }, source);
    const { comparisons = {} } = targets.get(source.id);
    const ids = history.filter((prior) => compareIfNew(source, issue, prior) && !Object.hasOwn(comparisons, prior.id));
    if (ids.length) missing.push(`${source.id}: ${ids.map(({ id }) => id).join(", ")}`);
  }
  if (missing.length) throw new Error(`missing review disposition comparisons for new IDs (${missing.join("; ")})`);
}

function candidatesFor(source, stage, excerpt, history, reports, { summary, detail }) {
  const identity = findingIdentity({ stage }, source);
  const current = source.location;
  const candidates = [];
  for (const prior of history) {
    const old = prior.location;
    if (prior.audit !== source.audit || old.file !== current.file) continue;
    const signals = [];
    if (identity.issue === prior.issue) signals.push("issue");
    if (identity.technique === prior.technique) signals.push("technique");
    if (excerpt && old.quote && quotationMatches(excerpt, old.quote.replaceAll("\r\n", "\n"))) signals.push("quote");
    if (current.line && old.line && current.line <= (old.end_line ?? old.line) &&
        old.line <= (current.end_line ?? current.line)) signals.push("lines");
    if (current.chapter && current.chapter === old.chapter) signals.push("chapter");
    if (signals.length) candidates.push({ ...prior, signals, ...(compareIfNew(source, identity.issue, prior) && { compare_if_new: true }) });
  }
  // Preserve exact issue and quotation leads even on a crowded line.
  candidates.sort((a, b) =>
    Number(b.signals.includes("issue")) - Number(a.signals.includes("issue")) ||
    Number(b.signals.includes("quote")) - Number(a.signals.includes("quote")) ||
    Number(b.signals.includes("lines")) - Number(a.signals.includes("lines")) ||
    b.signals.length - a.signals.length ||
    compareReports(reports.get(b.report), reports.get(a.report)));
  const visible = detail ? candidates : candidates.slice(0, summary ? 3 : candidateLimit);
  if (summary || detail) {
    for (const item of visible) {
      const issues = observedIssues(reports.get(item.report), item.id);
      if (issues?.length !== 1 || issues[0] !== item.issue) item.observed_issues = issues;
      if (summary) {
        delete item.audit;
        delete item.technique;
        if (["open", "stale"].includes(item.status)) delete item.reason;
      }
    }
  }
  const text = excerpt && [...excerpt];
  const { id, audit, issue, location } = source;
  return {
    source: summary ? { id, audit, issue, location } : source,
    excerpt: text?.length > 240 ? `${text.slice(0, 240).join("")}…` : excerpt,
    candidates: visible,
    omitted_count: candidates.length - visible.length,
  };
}

export async function reviewMatches(selection, manifest) {
  const root = projectRootFromManifest(selection.manifest);
  const file = resolveProjectInput(root, selection.reviewDraftFile);
  await assertRegularFile(root, file);
  const { draft, evidence } = verifyReviewDraft(await readFile(file), selection.reviewDraftSha256, selection.reviewDraftCount);
  const { scope_id, review_mode } = inspectReviewDraft(draft);
  const scope = manifest.current_scope;
  checkDraftScope(scope, scope_id, draft.inputs);
  const stage = review_mode === "final" ? "final-review" : "current-scope-review";
  if (draft.stage !== undefined && draft.stage !== stage) throw new Error("review draft stage conflicts with review_mode");
  const audits = new Set(draft.findings.map((item) => item.audit));
  const { sourceId, summary, sourceIds = sourceId ? [sourceId] : [] } = selection;
  const selected = new Set(sourceIds);
  const detail = selected.size > 0;
  if (summary && detail) throw new Error("choose --summary or --source-id ID");
  const draftIds = new Set(draft.findings.map(({ id }) => id));
  for (const id of selected) {
    if (!draftIds.has(id)) throw new Error(`unknown review draft source ID: ${id}`);
  }
  const sources = await checkReviewLocations(root, draft.findings, scope.files);
  const { history, unavailable, reports } = await readHistory(root, manifest, stage, audits, summary || detail);
  const observations = [];
  for (const source of draft.findings) {
    const { file, line, end_line = line, quote } = source.location;
    const { lines } = sources.get(file);
    const passage = line ? lines.slice(line - 1, end_line).join("\n") : quote?.replaceAll("\r\n", "\n") ?? null;
    if (!detail || selected.has(source.id)) {
      observations.push(candidatesFor(source, stage, passage, history, reports, { summary, detail }));
    }
  }
  return {
    stage, scope_id, review_draft: evidence, observations,
    unavailable: unavailable.slice(0, candidateLimit), omitted_unavailable_count: Math.max(0, unavailable.length - candidateLimit),
  };
}
