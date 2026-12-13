import { readFile } from "node:fs/promises";
import path from "node:path";

import { isUninitializedProjectTemplate, projectRootFromManifest } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { cleanTrackerCell, splitTrackerRow, trackerReportPath } from "./tracker.mjs";

const AUDIT_RUN_COLUMNS = [
  ["stage", "stage"],
  ["scope", "scope"],
  ["report", "report"],
  ["engine", "engine and fallback"],
  ["languageCoverage", "language coverage"],
  ["runAt", "run at"],
  ["result", "result"],
];

const COVERAGE_TRACKED_OPERATIONS = new Set([
  "diagnostics",
  "characters",
  "prose",
  "ai-cleanup",
]);

const FULL_OPERATION_COVERAGE_PATTERN = /(?:^|[\s;])operation_coverage=full(?=$|[\s;,])/;

function normalizeHeader(value) {
  return cleanTrackerCell(value).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function isSeparator(row) {
  return row?.length > 0 && row.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function auditRunsSection(markdown) {
  const lines = markdown.split(/\r?\n/);
  const headings = lines.flatMap((line, index) =>
    /^ {0,3}##[ \t]+Audit runs[ \t]*$/.test(line) ? [index] : [],
  );
  if (headings.length !== 1) return null;

  const start = headings[0] + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (/^ {0,3}##[ \t]+/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end);
}

export function trackerAuditRunRows(markdown) {
  const sectionLines = auditRunsSection(markdown);
  if (!sectionLines) return [];

  const tables = [];
  for (let index = 0; index < sectionLines.length - 1; index += 1) {
    const header = splitTrackerRow(sectionLines[index]);
    const separator = splitTrackerRow(sectionLines[index + 1]);
    if (header && isSeparator(separator)) tables.push({ header, index });
  }
  if (tables.length !== 1) return [];

  const [{ header, index: headerIndex }] = tables;
  const normalized = header.map(normalizeHeader);
  const columns = Object.fromEntries(
    AUDIT_RUN_COLUMNS.map(([name, label]) => [name, normalized.indexOf(label)]),
  );
  if (header.length !== AUDIT_RUN_COLUMNS.length || Object.values(columns).some((index) => index < 0)) {
    return [];
  }

  const rows = [];
  for (const line of sectionLines.slice(headerIndex + 2)) {
    if (!line.trim()) continue;
    const row = splitTrackerRow(line);
    if (!row) break;
    if (row.length !== AUDIT_RUN_COLUMNS.length) continue;
    rows.push({
      stage: cleanTrackerCell(row[columns.stage]),
      scope: cleanTrackerCell(row[columns.scope]),
      report: trackerReportPath(row[columns.report]),
      engine: cleanTrackerCell(row[columns.engine]),
      languageCoverage: cleanTrackerCell(row[columns.languageCoverage]),
      runAt: cleanTrackerCell(row[columns.runAt]),
      result: cleanTrackerCell(row[columns.result]),
    });
  }
  return rows;
}

function resolveProjectPath(projectRoot, relativePath) {
  if (typeof relativePath !== "string" || !validateRelativePath(relativePath).valid) return null;
  const absolute = path.resolve(projectRoot, relativePath);
  const relative = path.relative(projectRoot, absolute);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  return absolute;
}

async function readCoverageIndex(projectRoot, reportsPath) {
  if (typeof reportsPath !== "string" || !validateRelativePath(reportsPath).valid) {
    return { status: "skip", indexPath: null, index: null };
  }
  const indexPath = path.posix.join(reportsPath, "coverage-index.json");
  const absolute = resolveProjectPath(projectRoot, indexPath);
  if (!absolute) {
    return { status: "skip", indexPath, index: null };
  }
  try {
    const parsed = JSON.parse(await readFile(absolute, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: "invalid", indexPath, index: null };
    }
    return { status: "ok", indexPath, index: parsed };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { status: "missing", indexPath, index: null };
    }
    return { status: "invalid", indexPath, index: null };
  }
}

export async function inspectProjectStateDrift(manifest, manifestPath) {
  const warnings = [];
  if (!manifest || typeof manifest !== "object" || isUninitializedProjectTemplate(manifest)) {
    return { warnings };
  }

  const activeScopeId = manifest.current_scope?.scope_id;
  if (!activeScopeId) return { warnings };

  const projectRoot = projectRootFromManifest(manifestPath);
  const trackerPath = resolveProjectPath(projectRoot, manifest.paths?.audit_tracker);
  if (!trackerPath) return { warnings };

  let trackerMarkdown;
  try {
    trackerMarkdown = await readFile(trackerPath, "utf8");
  } catch {
    return { warnings };
  }

  const activeRuns = trackerAuditRunRows(trackerMarkdown).filter((row) => row.scope === activeScopeId);
  if (activeRuns.length === 0) return { warnings };

  let latestActiveRun = null;
  for (const row of activeRuns) {
    const runTime = Date.parse(row.runAt);
    if (!Number.isFinite(runTime)) continue;
    if (!latestActiveRun || runTime >= latestActiveRun.runTime) {
      latestActiveRun = { ...row, runTime };
    }
  }

  const pending = manifest.pending_action;
  const pendingTime = pending ? Date.parse(pending.updated_at) : Number.NaN;
  if (
    latestActiveRun &&
    pending &&
    Number.isFinite(pendingTime) &&
    latestActiveRun.runTime > pendingTime &&
    latestActiveRun.stage !== pending.operation
  ) {
    warnings.push({
      code: "pending_action_drift",
      instancePath: "/pending_action",
      message: `latest active-scope audit run for "${latestActiveRun.stage}" (${latestActiveRun.runAt}) is newer than pending_action "${pending.operation}" (${pending.updated_at})`,
    });
  }

  const fullCoverageOperations = [];
  const seenOperations = new Set();
  for (const row of activeRuns) {
    if (!COVERAGE_TRACKED_OPERATIONS.has(row.stage)) continue;
    if (!FULL_OPERATION_COVERAGE_PATTERN.test(row.result)) continue;
    if (!seenOperations.has(row.stage)) {
      seenOperations.add(row.stage);
      fullCoverageOperations.push(row.stage);
    }
  }

  if (fullCoverageOperations.length > 0) {
    const coverage = await readCoverageIndex(projectRoot, manifest.paths?.reports);
    if (coverage.status !== "skip") {
      const instancePath = `/${coverage.indexPath}`;
      for (const operation of fullCoverageOperations) {
        if (coverage.status === "missing") {
          warnings.push({
            code: "coverage_index_drift",
            instancePath,
            message: `active-scope audit run for "${operation}" has operation_coverage=full, but ${coverage.indexPath} is missing`,
          });
        } else if (coverage.status === "invalid") {
          warnings.push({
            code: "coverage_index_drift",
            instancePath,
            message: `active-scope audit run for "${operation}" has operation_coverage=full, but ${coverage.indexPath} is unreadable or invalid`,
          });
        } else if (coverage.index.scope_id !== activeScopeId) {
          warnings.push({
            code: "coverage_index_drift",
            instancePath,
            message: `active-scope audit run for "${operation}" has operation_coverage=full, but ${coverage.indexPath} records scope_id "${coverage.index.scope_id ?? "none"}" instead of "${activeScopeId}"`,
          });
        } else {
          const hasEntry = Array.isArray(coverage.index.entries) &&
            coverage.index.entries.some((entry) => entry && typeof entry === "object" && entry.operation === operation);
          if (!hasEntry) {
            warnings.push({
              code: "coverage_index_drift",
              instancePath,
              message: `active-scope audit run for "${operation}" has operation_coverage=full, but ${coverage.indexPath} lacks an entry for "${operation}"`,
            });
          }
        }
      }
    }
  }

  return { warnings };
}
