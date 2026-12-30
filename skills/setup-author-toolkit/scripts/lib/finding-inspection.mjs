import { readFile } from "node:fs/promises";
import path from "node:path";

import { findingIdentity } from "./finding-identity.mjs";
import { findingReportForRow, readReportFindings } from "./findings.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { assertRegularFile } from "./report-inputs.mjs";
import { readReviewMappings } from "./review-reconciliation.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { trackerAuditRunRows } from "./state-drift.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";
import { trackerFindingRows, trackerReportPath, validateTrackerMarkdown } from "./tracker.mjs";

const pageSize = 12;

async function readTracker(root, paths) {
  const trackerPath = path.resolve(root, paths.audit_tracker);
  await assertRegularFile(root, trackerPath);
  const tracker = await readFile(trackerPath, "utf8");
  const validation = await validateTrackerMarkdown(tracker, root);
  if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));
  return tracker;
}

async function loadHistory(root, manifest, tracker, rows, includeMarkdown) {
  const reportsRoot = path.resolve(root, manifest.paths.reports);
  const reports = new Map();
  async function load(report) {
    if (!reports.has(report)) {
      const file = path.resolve(root, report);
      if (!validateRelativePath(report).valid || !isInsideRoot(reportsRoot, file)) {
        throw new Error(`report outside registered reports path: ${report}`);
      }
      await assertRegularFile(root, file);
      await assertRegularFile(reportsRoot, file);
      reports.set(report, await readReportFindings(file, root, { includeMarkdown, historical: true }));
    }
    return reports.get(report);
  }

  // A later decision may cite a clean verification report instead of the observation.
  const missingStages = new Set();
  for (const row of rows) {
    const current = await load(trackerReportPath(row.report));
    if (["resolved", "dismissed"].includes(row.status) && !current.envelope.findings.some((item) => item.id === row.id)) {
      missingStages.add(row.stage);
    }
  }
  const registered = new Set();
  if (missingStages.size) {
    for (const run of trackerAuditRunRows(tracker)) {
      if (!missingStages.has(run.stage) || run.report === "none") continue;
      // Bounded retention can remove old audit files, never a Current report.
      try {
        await load(run.report);
      } catch (error) {
        if (error.code === "ENOENT" && manifest.evidence_retention?.mode === "bounded") continue;
        throw error;
      }
      registered.add(run.report);
    }
  }
  return { ...findingObservations(rows, [...reports.values()], registered), reports };
}

export function findingObservations(rows, retained, registered) {
  const history = [];
  const unavailable = [];
  for (const row of rows) {
    const current_report = trackerReportPath(row.report);
    const origin = findingReportForRow(row, retained, registered);
    if (!origin) {
      unavailable.push({ id: row.id, status: row.status, current_report });
      continue;
    }
    const finding = origin.envelope.findings.find((item) => item.id === row.id);
    if (origin.envelope.stage !== row.stage || finding?.audit !== row.audit) {
      throw new Error(`${row.id}: Current report must contain the same finding ID, stage and audit`);
    }
    const { technique, issue } = findingIdentity(origin.envelope, finding);
    history.push({
      id: row.id, audit: row.audit, technique, issue, location: finding.location, status: row.status,
      reason: row.reason, report: origin.path, ...(origin.path !== current_report && { current_report }),
    });
  }
  return { history, unavailable };
}

// Reuse fixes the published issue. Only the verified mapping gives us the
// wording a reviewer actually used for that ID, including merged sources.
export function observedIssues(report, id) {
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

export async function readHistory(root, manifest, stage, audits, includeMarkdown) {
  const tracker = await readTracker(root, manifest.paths);
  const rows = trackerFindingRows(tracker).filter((row) => row.stage === stage && audits.has(row.audit));
  return loadHistory(root, manifest, tracker, rows, includeMarkdown);
}

export async function inspectFindings(selection, manifest) {
  const root = projectRootFromManifest(selection.manifest);
  const tracker = await readTracker(root, manifest.paths);
  const { findingIds, statuses, stage, file, offset = 0 } = selection;
  const rows = trackerFindingRows(tracker);
  let selected;
  if (findingIds) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    selected = findingIds.map((id) => {
      if (!byId.has(id)) throw new Error(`unknown tracker finding ID: ${id}`);
      return byId.get(id);
    });
  } else {
    selected = rows.filter((row) => statuses.includes(row.status) && (!stage || row.stage === stage));
  }

  // Only a report's structured location can establish a path match. Tracker
  // location cells also contain free text, quotes and historical line numbers.
  const page = (items) => findingIds ? items : items.slice(offset, offset + pageSize);
  const { history, unavailable, reports } = await loadHistory(
    root, manifest, tracker, file ? selected : page(selected), true,
  );
  const observations = new Map(history.map((item) => [item.id, item]));
  if (file) selected = selected.filter((row) => observations.get(row.id)?.location.file === file);
  const findings = page(selected).map(({ id, stage, audit, status, updated, reason, report }) => {
    const item = observations.get(id);
    const origin = item && reports.get(item.report);
    const finding = origin?.envelope.findings.find((entry) => entry.id === id);
    return {
      id, stage, audit, status, updated, reason, current_report: trackerReportPath(report),
      report: origin?.path ?? null, location: finding?.location ?? null, severity: finding?.severity ?? null,
      technique: finding?.technique ?? null, issue: finding?.issue ?? null,
      observed_issues: origin ? observedIssues(origin, id) : null,
    };
  });
  const end = offset + findings.length;
  return {
    findings, omitted_count: Math.max(0, selected.length - end), next_offset: end < selected.length ? end : null,
    ...(file && { unlocated_count: unavailable.length }),
  };
}
