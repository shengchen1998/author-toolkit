import { readFile } from "node:fs/promises";
import path from "node:path";

import { compareReports } from "./artifact-time.mjs";
import { findingIdentity } from "./finding-identity.mjs";
import { findingReportForRow, readReportFindings } from "./findings.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { assertRegularFile, quotationMatches, readReviewSource } from "./report-inputs.mjs";
import { verifyReviewDraft } from "./review-draft.mjs";
import { inspectReviewDraft, readReviewMappings } from "./review-reconciliation.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { resolveProjectInput } from "./state-files.mjs";
import { trackerAuditRunRows } from "./state-drift.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";
import { trackerFindingRows, trackerReportPath, validateTrackerMarkdown } from "./tracker.mjs";

const candidateLimit = 12;

async function readHistory(root, paths, stage, audits, includeMarkdown) {
  const trackerPath = path.resolve(root, paths.audit_tracker);
  await assertRegularFile(root, trackerPath);
  const tracker = await readFile(trackerPath, "utf8");
  const validation = await validateTrackerMarkdown(tracker, root);
  if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));

  const reportsRoot = path.resolve(root, paths.reports);
  const reports = new Map();
  async function load(report) {
    if (!reports.has(report)) {
      const file = path.resolve(root, report);
      if (!validateRelativePath(report).valid || !isInsideRoot(reportsRoot, file)) {
        throw new Error(`report outside registered reports path: ${report}`);
      }
      await assertRegularFile(root, file);
      await assertRegularFile(reportsRoot, file);
      reports.set(report, await readReportFindings(file, root, { includeMarkdown }));
    }
    return reports.get(report);
  }

  const rows = trackerFindingRows(tracker).filter((row) => row.stage === stage && audits.has(row.audit));
  // A later decision may cite a clean verification report instead of the observation.
  let needHistory = false;
  for (const row of rows) {
    const current = await load(trackerReportPath(row.report));
    needHistory ||= ["resolved", "dismissed"].includes(row.status) && !current.envelope.findings.some((item) => item.id === row.id);
  }
  const registered = new Set();
  if (needHistory) {
    for (const run of trackerAuditRunRows(tracker)) {
      if (run.stage !== stage || run.report === "none") continue;
      await load(run.report);
      registered.add(run.report);
    }
  }
  const history = [];
  const unavailable = [];
  const retained = [...reports.values()];
  for (const row of rows) {
    const current_report = trackerReportPath(row.report);
    const origin = findingReportForRow(row, retained, registered);
    if (!origin) {
      unavailable.push({ id: row.id, status: row.status, current_report });
      continue;
    }
    const finding = origin.envelope.findings.find((item) => item.id === row.id);
    if (origin.envelope.stage !== stage || finding?.audit !== row.audit) {
      throw new Error(`${row.id}: Current report must contain the same finding ID, stage and audit`);
    }
    const { technique, issue } = findingIdentity(origin.envelope, finding);
    history.push({
      id: row.id, audit: row.audit, technique, issue, location: finding.location, status: row.status,
      reason: row.reason, report: origin.path, ...(origin.path !== current_report && { current_report }),
    });
  }
  return { history, unavailable, reports };
}

// Reuse fixes the published issue. Only the verified mapping gives us the
// wording a reviewer actually used for that ID, including merged sources.
function observedIssues(report, id) {
  if (report.mappings === undefined) {
    try {
      report.mappings = readReviewMappings(report.markdown, report.envelope);
    } catch {
      // A legacy or incomplete trace cannot establish the original wording.
      report.mappings = null;
    }
  }
  return report.mappings?.filter((row) => row.finding_id === id).map(({ finding }) => finding.issue) ?? null;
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
    if (signals.length) candidates.push({ ...prior, signals });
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
  if (scope?.status !== "confirmed" || scope.scope_id !== scope_id) {
    throw new Error("review draft must match the confirmed current scope");
  }
  const stage = review_mode === "final" ? "final-review" : "current-scope-review";
  if (draft.stage !== undefined && draft.stage !== stage) throw new Error("review draft stage conflicts with review_mode");
  const versions = new Map(scope.files.map((item) => [item.path, item.sha256]));
  for (const input of draft.inputs ?? []) {
    if (versions.has(input.path) && (input.version_type !== "sha256" || input.version !== versions.get(input.path))) {
      throw new Error(`review draft input conflicts with current scope: ${input.path}`);
    }
  }
  const audits = new Set(draft.findings.map((item) => item.audit));
  const { sourceId, summary, sourceIds = sourceId ? [sourceId] : [] } = selection;
  const selected = new Set(sourceIds);
  const detail = selected.size > 0;
  if (summary && detail) throw new Error("choose --summary or --source-id ID");
  const draftIds = new Set(draft.findings.map(({ id }) => id));
  for (const id of selected) {
    if (!draftIds.has(id)) throw new Error(`unknown review draft source ID: ${id}`);
  }
  const { history, unavailable, reports } = await readHistory(root, manifest.paths, stage, audits, summary || detail);
  const sources = new Map();
  const observations = [];
  for (const source of draft.findings) {
    const { file, line, end_line = line, quote } = source.location;
    if (!versions.has(file) || !validateRelativePath(file).valid) throw new Error(`finding outside current scope: ${file}`);
    if (!sources.has(file)) sources.set(file, await readReviewSource(root, file, versions.get(file)));
    const { lines, text } = sources.get(file);
    if (line && (end_line < line || end_line > lines.length)) throw new Error(`invalid location for ${source.id}`);
    const passage = line ? lines.slice(line - 1, end_line).join("\n") : text;
    const normalizedQuote = quote?.replaceAll("\r\n", "\n");
    if (quote && !quotationMatches(passage, normalizedQuote)) {
      throw new Error(`quotation does not match current text for ${source.id}`);
    }
    if (!detail || selected.has(source.id)) {
      observations.push(candidatesFor(source, stage, line ? passage : normalizedQuote ?? null, history, reports, { summary, detail }));
    }
  }
  return {
    stage, scope_id, review_draft: evidence, observations,
    unavailable: unavailable.slice(0, candidateLimit), omitted_unavailable_count: Math.max(0, unavailable.length - candidateLimit),
  };
}
