import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { compareReports } from "./artifact-time.mjs";
import { findingIdentity, sameFindingIdentity, validateFindingIdentity } from "./finding-identity.mjs";
import {
  languageCoverageFromEngineNotes,
  reportEvidenceValue,
  validateEvidenceReport,
} from "./markdown.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { splitTrackerRow, trackerAuditRunReports, trackerFindingRows, trackerReportPath } from "./tracker.mjs";
import { codeSpan, syncTrackerFindingHistory, trackerFindingHistory, validateTrackerFindingHistory } from "./tracker-history.mjs";

export const EVIDENCE_REPORT_STAGES = new Set(["draft-baseline", "diagnostics", "current-scope-review", "final-review"]);

function historyErrors(result) {
  if (EVIDENCE_REPORT_STAGES.has(result.envelope?.stage)) return result.errors;
  return result.errors.filter((error) => error.keyword !== "evidence");
}

export async function readReportFindings(file, projectRoot, { includeMarkdown = false, historical = false } = {}) {
  const relative = path.relative(projectRoot, path.resolve(file)).replaceAll(path.sep, "/");
  if (!validateRelativePath(relative).valid) {
    throw new Error(`report must be inside the project root: ${file}`);
  }
  const markdown = await readFile(file, "utf8");
  const result = validateEvidenceReport(markdown);
  const errors = historical ? historyErrors(result) : result.errors;
  if (errors.length) {
    throw new Error(`${relative}: ${errors.map((error) => error.message).join("; ")}`);
  }
  return { path: relative, envelope: result.envelope, ...(includeMarkdown && { markdown }) };
}

async function markdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return markdownFiles(target);
    return entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name) ? [target] : [];
  }));
  return files.flat();
}

export async function reportFindingIdentities(projectRoot, reportsPath, reuseFindingIds = [], inspectReport) {
  const reports = [];
  let files;
  try {
    files = await markdownFiles(path.resolve(projectRoot, reportsPath));
  } catch (error) {
    if (error.code === "ENOENT") return reports;
    throw error;
  }
  for (const file of files) {
    const markdown = await readFile(file, "utf8");
    const result = validateEvidenceReport(markdown);
    if (!result.valid && reuseFindingIds.length && Array.isArray(result.envelope?.findings) &&
        result.envelope.findings.some((finding) => reuseFindingIds.includes(finding?.id))) {
      const errors = historyErrors(result);
      if (errors.length) throw new Error(`invalid finding history in ${file}: ${errors.map((error) => error.message).join("; ")}`);
    }
    if (!result.envelope) continue;
    const report = { path: path.relative(projectRoot, file).replaceAll(path.sep, "/"), envelope: result.envelope };
    if (result.valid) inspectReport?.(report, markdown);
    reports.push(report);
  }
  return reports;
}

export function validateFindingBatch(reports, trackerMarkdown, history = [], { bounded = false, requireHistory = false } = {}) {
  const errors = [];
  const rows = trackerFindingRows(trackerMarkdown);
  if (bounded || requireHistory) {
    const identities = bounded ? new Map(trackerFindingHistory(trackerMarkdown).map((entry) => [entry.id, entry])) : null;
    const registered = requireHistory && !bounded ? trackerAuditRunReports(trackerMarkdown).reports : null;
    for (const report of reports) {
      for (const finding of report.envelope.findings ?? []) {
        const old = requireHistory && rows.find((row) => row.id === finding.id);
        let entry = identities?.get(finding.id);
        if (old && !bounded) {
          const current = findingReportForRow(old, history, registered);
          const previous = current?.envelope.findings?.find((item) => item.id === finding.id);
          if (previous) entry = findingIdentity(current.envelope, previous);
        }
        if ((old && !entry) || (entry && !sameFindingIdentity(findingIdentity(report.envelope, finding), entry))) {
          errors.push({ report: report.path, instancePath: "", keyword: "finding-identity", message: `conflicting finding identity: ${finding.id}`, params: {} });
        }
      }
    }
  }
  for (const report of reports) {
    const related = [
      ...reports.filter((candidate) => candidate.path !== report.path),
      ...history.filter((candidate) => candidate.path !== report.path),
    ];
    const result = validateFindingIdentity(
      report.envelope,
      related.map((candidate) => candidate.envelope),
      rows,
    );
    errors.push(...result.errors.map((error) => ({ ...error, report: report.path })));
  }
  return { valid: errors.length === 0, errors };
}

// A decision can cite the clean report that verified a fix. Its absence of
// observations must never turn a different issue at that location into a match.
export function findingReportForRow(row, history, registeredPaths) {
  const path = trackerReportPath(row.report);
  const current = history.find((report) => report.path === path);
  if (!current || current.envelope.findings?.some((finding) => finding.id === row.id)) return current;
  if (!["resolved", "dismissed"].includes(row.status)) return undefined;
  return history.filter((report) => registeredPaths.has(report.path) && report.envelope.stage === row.stage &&
    report.envelope.findings?.some((finding) => finding.id === row.id && finding.audit === row.audit))
    .sort(compareReports).at(-1);
}

export function reuseFindingIdentities(envelope, ids, tracker, history, { bounded }) {
  const rows = trackerFindingRows(tracker);
  const registered = trackerAuditRunReports(tracker).reports;
  if (bounded) {
    if ((tracker.match(/^ {0,3}##[ \t]+Finding history[ \t]*$/gm) ?? []).length !== 1) {
      throw new Error("expected exactly one ## Finding history section for bounded reuse");
    }
    const validation = validateTrackerFindingHistory(tracker);
    if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));
  }
  const entries = bounded ? trackerFindingHistory(tracker) : [];
  if (!Array.isArray(envelope.findings)) throw new Error("--reuse-finding-id requires envelope.findings");
  const findings = [...envelope.findings];
  for (const id of ids) {
    const index = findings.findIndex((finding) => finding?.id === id);
    if (index === -1) throw new Error(`--reuse-finding-id is missing from envelope.findings: ${id}`);
    const finding = findings[index];
    if ("technique" in finding || "issue" in finding) {
      throw new Error(`omit both technique and issue for --reuse-finding-id ${id}`);
    }
    const row = rows.find((candidate) => candidate.id === id);
    const entry = entries.find((candidate) => candidate.id === id);
    const current = row ? findingReportForRow(row, history, registered)
      : history.find((report) => report.path === entry?.report);
    const source = !row && !current && entry?.retention === "retired"
      ? entry
      : current?.envelope.findings?.find((candidate) => candidate.id === id);
    if (!source || !source.technique.trim() || !source.issue.trim() || (bounded && !entry)) {
      throw new Error(`missing finding history for ${id}`);
    }
    const { technique, issue } = source;
    findings[index] = { ...finding, technique, issue };
  }
  const resolved = { ...envelope, findings };
  const validation = validateFindingBatch([{ path: null, envelope: resolved }], tracker, history, { bounded, requireHistory: true });
  if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));
  return resolved;
}

function cell(value, code = false) {
  const text = String(value).replace(/\r?\n/g, " ").trim();
  return code || /[|`]/.test(text) ? codeSpan(text) : text;
}

function location(finding) {
  const place = finding.location;
  const scope = place.scope === "chapter"
    ? `chapter ${place.chapter}`
    : place.scope === "line"
      ? `line ${place.line}`
      : place.scope;
  const quote = place.quote ? ` ${place.quote}` : "";
  return `${cell(place.file, true)}, ${cell(`${scope}${quote}`)}`;
}

function trackerTable(lines, heading, firstHeader) {
  const headingPattern = new RegExp(`^ {0,3}##[ \\t]+${heading}[ \\t]*$`);
  const start = lines.findIndex((line) => headingPattern.test(line));
  if (start === -1) throw new Error(`tracker requires exactly one ## ${heading} heading`);
  const end = lines.findIndex((line, index) => index > start && /^ {0,3}##[ \t]+/.test(line));
  const stop = end === -1 ? lines.length : end;
  for (let index = start + 1; index < stop - 1; index += 1) {
    const header = splitTrackerRow(lines[index]);
    if (!header || header[0].toLowerCase() !== firstHeader.toLowerCase()) continue;
    const rows = [];
    for (let rowIndex = index + 2; rowIndex < stop; rowIndex += 1) {
      if (!lines[rowIndex].trim()) continue;
      const row = splitTrackerRow(lines[rowIndex]);
      if (!row) break;
      rows.push({ index: rowIndex, cells: row });
    }
    return { rows, end: rows.at(-1)?.index ?? index + 1 };
  }
  throw new Error(`tracker ${heading} table requires a ${firstHeader} header`);
}

export function upsertTrackerFindings(markdown, reports, history = [], { bounded = false } = {}) {
  const validation = validateFindingBatch(reports, markdown, history, { bounded, requireHistory: true });
  if (!validation.valid) {
    throw new Error(validation.errors.map((error) => `${error.report}: ${error.message}`).join("; "));
  }
  const newline = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const table = trackerTable(lines, "Findings", "Finding ID");
  const existing = trackerFindingRows(markdown);
  const rowIndexes = new Map(table.rows.map((row, index) => [existing[index]?.id, row]));
  const inserted = [];
  const updated = [];
  const rows = [];
  const insertedRows = new Map();
  for (const report of reports) {
    for (const finding of report.envelope.findings) {
      const old = existing.find((candidate) => candidate.id === finding.id);
      if (old) {
        const target = rowIndexes.get(finding.id);
        if (!target) throw new Error(`cannot locate tracker row for ${finding.id}`);
        target.cells[3] = location(finding);
        target.cells[5] = cell(report.path, true);
        lines[target.index] = `| ${target.cells.map((value) => value.trim()).join(" | ")} |`;
        if (!updated.includes(finding.id)) updated.push(finding.id);
      } else {
        const insertedRow = insertedRows.get(finding.id);
        if (insertedRow) {
          insertedRow.cells[3] = location(finding);
          insertedRow.cells[5] = cell(report.path, true);
          rows[insertedRow.index] = `| ${insertedRow.cells.join(" | ")} |`;
        } else {
          const cells = [
            finding.id,
            report.envelope.stage,
            finding.audit,
            location(finding),
            "open",
            cell(report.path, true),
            report.envelope.created_at,
            "No author decision recorded.",
          ];
          insertedRows.set(finding.id, { index: rows.length, cells });
          rows.push(`| ${cells.join(" | ")} |`);
          inserted.push(finding.id);
        }
      }
    }
  }
  lines.splice(table.end + 1, 0, ...rows);
  const updatedMarkdown = lines.join(newline);
  return {
    markdown: bounded ? syncTrackerFindingHistory(updatedMarkdown, reports) : updatedMarkdown,
    inserted,
    updated,
  };
}

function auditRunCells(report) {
  const { envelope } = report;
  const notes = envelope.engine.notes;
  const scopeId = reportEvidenceValue(notes, "scope_id");
  const operationCoverage = reportEvidenceValue(notes, "operation_coverage");
  const languageCoverage = languageCoverageFromEngineNotes(notes);
  if (!scopeId || !["full", "partial", "skipped"].includes(operationCoverage) || !languageCoverage) {
    throw new Error(`report lacks valid audit run metadata: ${report.path}`);
  }
  return [
    cell(envelope.stage),
    cell(scopeId),
    cell(report.path, true),
    `${cell(envelope.engine.name, true)}, version ${cell(envelope.engine.version, true)}, degraded: ${envelope.engine.degraded}`,
    cell(languageCoverage),
    cell(envelope.created_at),
    cell(`operation_coverage=${operationCoverage}; findings=${envelope.findings.length}`),
  ];
}

export function upsertTrackerAuditRuns(markdown, reports) {
  const newline = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const table = trackerTable(lines, "Audit runs", "Stage");
  const rowIndexes = new Map(
    table.rows.map((row) => [trackerReportPath(row.cells[2]), row]),
  );
  const inserted = [];
  const updated = [];
  const rows = [];
  for (const report of reports) {
    const values = auditRunCells(report);
    const target = rowIndexes.get(report.path);
    if (target) {
      lines[target.index] = `| ${values.join(" | ")} |`;
      updated.push(report.path);
    } else {
      rows.push(`| ${values.join(" | ")} |`);
      inserted.push(report.path);
    }
  }
  lines.splice(table.end + 1, 0, ...rows);
  return { markdown: lines.join(newline), inserted, updated };
}
