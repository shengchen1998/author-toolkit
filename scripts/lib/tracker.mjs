import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { parseApprovalPaths } from "./approval-paths.mjs";
import { isUninitializedProjectTemplate, projectRootFromManifest } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";

export const TRACKER_STATUSES = Object.freeze([
  "open",
  "resolved",
  "deferred",
  "dismissed",
  "stale",
]);

const COLUMN_ALIASES = {
  id: ["finding id", "id"],
  stage: ["stage"],
  audit: ["audit"],
  location: ["location"],
  status: ["status"],
  report: ["current report"],
  updated: ["updated"],
  reason: ["decision or stale reason", "decision reason"],
};

const AUDIT_RUN_COLUMNS = [
  ["stage", "stage"],
  ["scope", "scope"],
  ["report", "report"],
  ["engine", "engine and fallback"],
  ["languageCoverage", "language coverage"],
  ["runAt", "run at"],
  ["result", "result"],
];

function trackerError(instancePath, message) {
  return { instancePath, keyword: "tracker", message, params: {} };
}

export function cleanTrackerCell(value = "") {
  return cleanCell(value);
}

function cleanCell(value = "") {
  const trimmed = value.trim();
  const delimiter = trimmed.match(/^`+/)?.[0];
  if (delimiter && trimmed.endsWith(delimiter) && trimmed.length >= delimiter.length * 2) {
    let text = trimmed.slice(delimiter.length, -delimiter.length);
    if (delimiter.length > 1 && text.startsWith(" ") && text.endsWith(" ")) text = text.slice(1, -1);
    return text.trim();
  }
  return trimmed;
}

export function splitTrackerRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;

  const cells = [];
  let value = "";
  let escaped = false;
  let codeDelimiter = null;
  for (let index = 1; index < trimmed.length - 1; index += 1) {
    const character = trimmed[index];
    if (escaped) {
      value += character;
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
      value += character;
    } else if (character === "`") {
      let end = index + 1;
      while (trimmed[end] === "`") end += 1;
      const delimiter = trimmed.slice(index, end);
      if (codeDelimiter === null) codeDelimiter = delimiter;
      else if (codeDelimiter === delimiter) codeDelimiter = null;
      value += delimiter;
      index = end - 1;
    } else if (character === "|" && codeDelimiter === null) {
      cells.push(value.trim());
      value = "";
    } else {
      value += character;
    }
  }
  cells.push(value.trim());
  return cells;
}

function normalizeHeader(value) {
  return cleanCell(value).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function isSeparator(row) {
  return row?.length > 0 && row.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function findingsSection(markdown) {
  const lines = markdown.split(/\r?\n/);
  const headings = lines.flatMap((line, index) =>
    /^ {0,3}##[ \t]+Findings[ \t]*$/.test(line) ? [index] : [],
  );
  if (headings.length !== 1) return { lines, error: headings.length };

  const start = headings[0] + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (/^ {0,3}##[ \t]+/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return { lines: lines.slice(start, end), start };
}

function auditRunsSection(markdown) {
  const lines = markdown.split(/\r?\n/);
  const headings = lines.flatMap((line, index) =>
    /^ {0,3}##[ \t]+Audit runs[ \t]*$/.test(line) ? [index] : [],
  );
  if (headings.length !== 1) return { lines, error: headings.length };

  const start = headings[0] + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (/^ {0,3}##[ \t]+/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return { lines: lines.slice(start, end) };
}

export function trackerDecisions(markdown) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^ {0,3}##[ \t]+Findings[ \t]*$/.test(line));
  if (start === -1) return [];
  const decisions = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {0,3}##[ \t]+/.test(line)) break;
    const row = splitTrackerRow(line);
    if (!row || !/^[A-Z][A-Z0-9]*-[0-9]{3,}$/.test(cleanCell(row[0]))) continue;
    if (["finding id", "id"].includes(normalizeHeader(row[0]))) continue;
    if (row.length !== Object.keys(COLUMN_ALIASES).length) continue;
    const status = cleanCell(row[4]).toLowerCase();
    if (!["resolved", "dismissed"].includes(status)) continue;
    decisions.push({
      id: cleanCell(row[0]),
      location: cleanCell(row[3]),
      status,
      report: trackerReportPath(row[5]),
      reason: cleanCell(row[7]),
    });
  }
  return decisions;
}

export function trackerReportPath(value) {
  const link = value.match(/\[[^\]]+\]\(([^)]+)\)/);
  return cleanCell(link?.[1] ?? value);
}

export function trackerFindingRows(markdown) {
  const section = findingsSection(markdown);
  if (section.error !== undefined) return [];
  const rows = [];
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (!header || !isSeparator(separator)) continue;
    const columns = Object.fromEntries(
      Object.entries(COLUMN_ALIASES).map(([name, aliases]) => [
        name,
        header.map(normalizeHeader).findIndex((column) => aliases.includes(column)),
      ]),
    );
    if (Object.values(columns).some((column) => column < 0)) continue;
    for (const line of section.lines.slice(index + 2)) {
      const row = splitTrackerRow(line);
      if (!row) break;
      if (row.length !== Object.keys(columns).length) continue;
      rows.push(Object.fromEntries(
        Object.entries(columns).map(([name, column]) => [name, cleanCell(row[column])]),
      ));
    }
    break;
  }
  return rows;
}

export function trackerFindingsTable(markdown) {
  const section = findingsSection(markdown);
  if (section.error !== undefined) {
    return {
      error: `expected exactly one ## Findings heading; found ${section.error}`,
      columns: null,
      rows: [],
    };
  }

  let headerIndex = -1;
  let columns = null;
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (!header || !isSeparator(separator)) continue;

    const normalized = header.map(normalizeHeader);
    const resolved = {};
    for (const [name, aliases] of Object.entries(COLUMN_ALIASES)) {
      resolved[name] = normalized.findIndex((column) => aliases.includes(column));
    }
    if (Object.values(resolved).every((column) => column >= 0)) {
      headerIndex = index;
      columns = resolved;
      break;
    }
  }

  if (!columns) {
    return {
      error: "Findings table requires Finding ID, Stage, Audit, Location, Status, Current report, Updated, and Decision or stale reason columns",
      columns: null,
      rows: [],
    };
  }

  const rows = [];
  for (let index = headerIndex + 2; index < section.lines.length; index += 1) {
    if (!section.lines[index].trim()) continue;
    const row = splitTrackerRow(section.lines[index]);
    if (!row) break;
    rows.push({ lineIndex: section.start + index, cells: row });
  }
  return { error: null, columns, rows };
}

export function validateTrackerFindingIds(markdown) {
  const errors = [];
  const section = findingsSection(markdown);
  if (section.error !== undefined) {
    return { valid: false, errors: [trackerError("/Findings", "expected exactly one ## Findings heading")] };
  }
  const ids = new Set();
  for (const [rowIndex, line] of section.lines.entries()) {
    const row = splitTrackerRow(line);
    if (!row || row.length === 0) continue;
    const id = cleanCell(row[0]);
    if (normalizeHeader(row[0]) === "finding id" || isSeparator(row)) continue;
    if (row.length !== 8 || !/^[A-Z][A-Z0-9]*-[0-9]{3,}$/.test(id)) {
      errors.push(trackerError(`/Findings/${rowIndex}/id`, "invalid finding row or ID"));
    } else if (ids.has(id)) {
      errors.push(trackerError(`/Findings/${rowIndex}/id`, `duplicate finding ID: ${id}`));
    }
    ids.add(id);
  }
  return { valid: errors.length === 0, errors };
}

export async function validateTrackerMarkdown(markdown, projectRoot) {
  const errors = [];
  const section = findingsSection(markdown);
  if (section.error !== undefined) {
    return {
      valid: false,
      errors: [
        trackerError(
          "/Findings",
          `expected exactly one ## Findings heading; found ${section.error}`,
        ),
      ],
    };
  }

  let headerIndex = -1;
  let columns = null;
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (!header || !isSeparator(separator)) continue;

    const normalized = header.map(normalizeHeader);
    const resolved = {};
    for (const [name, aliases] of Object.entries(COLUMN_ALIASES)) {
      resolved[name] = normalized.findIndex((column) => aliases.includes(column));
    }
    if (Object.values(resolved).every((index) => index >= 0)) {
      headerIndex = index;
      columns = resolved;
      break;
    }
  }

  if (!columns) {
    return {
      valid: false,
      errors: [
        trackerError(
          "/Findings",
          "Findings table requires Finding ID, Stage, Audit, Location, Status, Current report, Updated, and Decision or stale reason columns",
        ),
      ],
    };
  }

  const ids = new Set();
  const dataLines = section.lines.slice(headerIndex + 2);
  for (const [rowIndex, line] of dataLines.entries()) {
    if (!line.trim()) continue;
    const row = splitTrackerRow(line);
    if (!row) break;
    const rowPath = `/Findings/${rowIndex}`;
    const get = (name) => cleanCell(row[columns[name]]);
    const id = get("id");
    const status = get("status").toLowerCase();
    const report = trackerReportPath(row[columns.report]);
    const reason = get("reason");

    if (row.length !== Object.keys(columns).length) {
      errors.push(trackerError(rowPath, "finding row has the wrong number of columns"));
      continue;
    }

    for (const field of ["stage", "audit", "location", "updated", "reason"]) {
      if (!get(field)) errors.push(trackerError(`${rowPath}/${field}`, `${field} is required`));
    }
    if (!/^[A-Z][A-Z0-9]*-[0-9]{3,}$/.test(id)) {
      errors.push(trackerError(`${rowPath}/id`, "finding ID must have an uppercase prefix and at least three digits"));
    } else if (ids.has(id)) {
      errors.push(trackerError(`${rowPath}/id`, `duplicate finding ID: ${id}`));
    }
    ids.add(id);

    if (!TRACKER_STATUSES.includes(status)) {
      errors.push(
        trackerError(
          `${rowPath}/status`,
          `status must be one of ${TRACKER_STATUSES.join(", ")}; received ${status || "empty"}`,
        ),
      );
    }
    if (/pending|待决定/i.test(reason)) {
      errors.push(trackerError(`${rowPath}/reason`, "record an actual decision or stale reason, not a pending placeholder"));
    }
    if (!report) {
      errors.push(trackerError(`${rowPath}/report`, "current report is required"));
      continue;
    }
    if (!validateRelativePath(report).valid) {
      errors.push(trackerError(`${rowPath}/report`, "current report must be a portable project-relative path"));
      continue;
    }

    try {
      const reportStat = await stat(path.resolve(projectRoot, report));
      if (!reportStat.isFile()) {
        errors.push(trackerError(`${rowPath}/report`, `current report is not a file: ${report}`));
      }
    } catch (error) {
      errors.push(trackerError(`${rowPath}/report`, `current report does not exist: ${report}`));
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateAuditRunsMarkdown(markdown) {
  const errors = [];
  const section = auditRunsSection(markdown);
  if (section.error === 0) return { valid: true, errors };
  if (section.error !== undefined) {
    return {
      valid: false,
      errors: [trackerError("/Audit runs", `expected exactly one ## Audit runs heading; found ${section.error}`)],
    };
  }

  const tables = [];
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (header && isSeparator(separator)) tables.push({ header, index });
  }
  if (tables.length !== 1) {
    return {
      valid: false,
      errors: [trackerError("/Audit runs", `expected exactly one Audit runs table; found ${tables.length}`)],
    };
  }

  const [{ header, index: headerIndex }] = tables;
  const normalized = header.map(normalizeHeader);
  const columns = Object.fromEntries(
    AUDIT_RUN_COLUMNS.map(([name, label]) => [name, normalized.indexOf(label)]),
  );
  if (header.length !== AUDIT_RUN_COLUMNS.length || Object.values(columns).some((index) => index < 0)) {
    return {
      valid: false,
      errors: [trackerError(
        "/Audit runs",
        "Audit runs table requires Stage, Scope, Report, Engine and fallback, Language coverage, Run at, and Result columns",
      )],
    };
  }

  const reports = new Set();
  const dataLines = section.lines.slice(headerIndex + 2);
  for (const [rowIndex, line] of dataLines.entries()) {
    if (!line.trim()) continue;
    const row = splitTrackerRow(line);
    if (!row) break;
    const rowPath = `/Audit runs/${rowIndex}`;
    if (row.length !== AUDIT_RUN_COLUMNS.length) {
      errors.push(trackerError(rowPath, "audit run row has the wrong number of columns"));
      continue;
    }
    const get = (name) => cleanCell(row[columns[name]]);
    for (const [name] of AUDIT_RUN_COLUMNS) {
      if (!get(name)) errors.push(trackerError(`${rowPath}/${name}`, `${name} is required`));
    }

    const report = trackerReportPath(row[columns.report]);
    if (report !== "none") {
      if (!validateRelativePath(report).valid) {
        errors.push(trackerError(`${rowPath}/report`, "audit run report must be a portable project-relative path or none"));
      }
      if (reports.has(report)) {
        errors.push(trackerError(`${rowPath}/report`, `duplicate audit run report: ${report}`));
      }
      reports.add(report);
    }
    if (!["full", "partial", "skipped"].includes(get("languageCoverage").toLowerCase())) {
      errors.push(trackerError(`${rowPath}/languageCoverage`, "language coverage must be full, partial, or skipped"));
    }
    if (!Number.isFinite(Date.parse(get("runAt")))) {
      errors.push(trackerError(`${rowPath}/runAt`, "run at must be a valid timestamp"));
    }
  }
  return { valid: errors.length === 0, errors };
}

export function trackerAuditRunReports(markdown) {
  const section = auditRunsSection(markdown);
  if (section.error !== undefined) {
    return { present: false, reports: new Set() };
  }

  const tables = [];
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (header && isSeparator(separator)) tables.push({ header, index });
  }
  if (tables.length !== 1) {
    return { present: false, reports: new Set() };
  }

  const [{ header, index: headerIndex }] = tables;
  const normalized = header.map(normalizeHeader);
  const columns = Object.fromEntries(
    AUDIT_RUN_COLUMNS.map(([name, label]) => [name, normalized.indexOf(label)]),
  );
  if (header.length !== AUDIT_RUN_COLUMNS.length || Object.values(columns).some((index) => index < 0)) {
    return { present: false, reports: new Set() };
  }

  const reports = new Set();
  for (const line of section.lines.slice(headerIndex + 2)) {
    if (!line.trim()) continue;
    const row = splitTrackerRow(line);
    if (!row) break;
    if (row.length !== AUDIT_RUN_COLUMNS.length) continue;
    const report = trackerReportPath(row[columns.report]);
    if (report && report !== "none" && validateRelativePath(report).valid) {
      reports.add(report);
    }
  }
  return { present: true, reports };
}

export const APPROVAL_STATUSES = Object.freeze([
  "approved",
  "deferred",
  "cancelled",
  "superseded",
]);

const APPROVAL_COLUMNS = [
  ["id", "approval id"],
  ["type", "type"],
  ["operation", "operation"],
  ["scopeId", "scope id"],
  ["paths", "paths"],
  ["status", "status"],
  ["reason", "reason"],
  ["updated", "updated"],
];

function approvalsSection(markdown) {
  const lines = markdown.split(/\r?\n/);
  const headings = lines.flatMap((line, index) =>
    /^ {0,3}##[ \t]+Approvals[ \t]*$/.test(line) ? [index] : [],
  );
  if (headings.length !== 1) return { lines, error: headings.length };

  const start = headings[0] + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (/^ {0,3}##[ \t]+/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return { lines: lines.slice(start, end), start };
}

export function trackerApprovalsTable(markdown) {
  const section = approvalsSection(markdown);
  if (section.error !== undefined) {
    return {
      error: `expected exactly one ## Approvals heading; found ${section.error}`,
      columns: null,
      rows: [],
      headerLineIndex: -1,
      separatorLineIndex: -1,
      insertAfterLineIndex: -1,
    };
  }

  const tables = [];
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (header && isSeparator(separator)) tables.push({ header, index });
  }
  if (tables.length !== 1) {
    return {
      error: `expected exactly one Approvals table; found ${tables.length}`,
      columns: null,
      rows: [],
      headerLineIndex: -1,
      separatorLineIndex: -1,
      insertAfterLineIndex: -1,
    };
  }

  const [{ header, index: headerIndex }] = tables;
  const normalized = header.map(normalizeHeader);
  const columns = Object.fromEntries(
    APPROVAL_COLUMNS.map(([name, label]) => [name, normalized.indexOf(label)]),
  );
  if (
    header.length !== APPROVAL_COLUMNS.length ||
    Object.values(columns).some((index) => index < 0)
  ) {
    return {
      error: "Approvals table requires Approval ID, Type, Operation, Scope ID, Paths, Status, Reason, and Updated columns",
      columns: null,
      rows: [],
      headerLineIndex: -1,
      separatorLineIndex: -1,
      insertAfterLineIndex: -1,
    };
  }

  const rows = [];
  for (let index = headerIndex + 2; index < section.lines.length; index += 1) {
    if (!section.lines[index].trim()) continue;
    const row = splitTrackerRow(section.lines[index]);
    if (!row) break;
    rows.push({ lineIndex: section.start + index, cells: row });
  }
  const headerLineIndex = section.start + headerIndex;
  const separatorLineIndex = section.start + headerIndex + 1;
  return {
    error: null,
    columns,
    rows,
    headerLineIndex,
    separatorLineIndex,
    insertAfterLineIndex: rows.at(-1)?.lineIndex ?? separatorLineIndex,
  };
}

export function parseApprovalsMarkdown(markdown) {
  const errors = [];
  const approvals = [];
  const section = approvalsSection(markdown);
  if (section.error !== undefined) {
    return {
      valid: false,
      errors: [
        trackerError(
          "/Approvals",
          `expected exactly one ## Approvals heading; found ${section.error}`,
        ),
      ],
      approvals,
    };
  }

  const tables = [];
  for (let index = 0; index < section.lines.length - 1; index += 1) {
    const header = splitTrackerRow(section.lines[index]);
    const separator = splitTrackerRow(section.lines[index + 1]);
    if (header && isSeparator(separator)) tables.push({ header, index });
  }
  if (tables.length !== 1) {
    return {
      valid: false,
      errors: [
        trackerError(
          "/Approvals",
          `expected exactly one Approvals table; found ${tables.length}`,
        ),
      ],
      approvals,
    };
  }

  const [{ header, index: headerIndex }] = tables;
  const normalized = header.map(normalizeHeader);
  const columns = Object.fromEntries(
    APPROVAL_COLUMNS.map(([name, label]) => [name, normalized.indexOf(label)]),
  );
  if (
    header.length !== APPROVAL_COLUMNS.length ||
    Object.values(columns).some((index) => index < 0)
  ) {
    return {
      valid: false,
      errors: [
        trackerError(
          "/Approvals",
          "Approvals table requires Approval ID, Type, Operation, Scope ID, Paths, Status, Reason, and Updated columns",
        ),
      ],
      approvals,
    };
  }

  const ids = new Set();
  const dataLines = section.lines.slice(headerIndex + 2);
  for (const [rowIndex, line] of dataLines.entries()) {
    if (!line.trim()) continue;
    const row = splitTrackerRow(line);
    if (!row) break;
    const rowPath = `/Approvals/${rowIndex}`;
    const get = (name) => cleanCell(row[columns[name]]);

    if (row.length !== APPROVAL_COLUMNS.length) {
      errors.push(trackerError(rowPath, "approval row has the wrong number of columns"));
      continue;
    }

    const id = get("id");
    if (!/^[A-Z][A-Z0-9]*-[0-9]{3,}$/.test(id)) {
      errors.push(
        trackerError(
          `${rowPath}/id`,
          "approval ID must have an uppercase prefix and at least three digits",
        ),
      );
    } else if (ids.has(id)) {
      errors.push(trackerError(`${rowPath}/id`, `duplicate approval ID: ${id}`));
    }
    ids.add(id);

    for (const field of ["type", "operation", "scopeId", "paths", "reason", "updated"]) {
      if (!get(field)) errors.push(trackerError(`${rowPath}/${field}`, `${field} is required`));
    }

    const status = get("status");
    if (!APPROVAL_STATUSES.includes(status)) {
      errors.push(
        trackerError(
          `${rowPath}/status`,
          `status must be one of ${APPROVAL_STATUSES.join(", ")}; received ${status || "empty"}`,
        ),
      );
    }

    const parsedPaths = parseApprovalPaths(row[columns.paths] ?? "");
    if (
      !parsedPaths.valid ||
      parsedPaths.paths.some((value) => !value || !validateRelativePath(value).valid)
    ) {
      errors.push(
        trackerError(
          `${rowPath}/paths`,
          "paths must be comma-separated portable project-relative paths",
        ),
      );
    }
    approvals.push({
      id,
      type: get("type"),
      operation: get("operation"),
      scopeId: get("scopeId"),
      paths: parsedPaths.paths,
      status,
      reason: get("reason"),
      updated: get("updated"),
    });
  }

  return { valid: errors.length === 0, errors, approvals };
}

export function validateApprovalsMarkdown(markdown) {
  const { valid, errors } = parseApprovalsMarkdown(markdown);
  return { valid, errors };
}

export async function validateTrackerV3Markdown(markdown, projectRoot) {
  const findings = await validateTrackerMarkdown(markdown, projectRoot);
  const auditRuns = validateAuditRunsMarkdown(markdown);
  const approvals = validateApprovalsMarkdown(markdown);
  const errors = [...findings.errors, ...auditRuns.errors, ...approvals.errors];
  return { valid: errors.length === 0, errors };
}

export async function validateTracker(manifest, manifestPath) {
  if (isUninitializedProjectTemplate(manifest)) {
    return { valid: true, errors: [] };
  }

  const projectRoot = projectRootFromManifest(manifestPath);
  const trackerPath = path.resolve(projectRoot, manifest.paths.audit_tracker);
  try {
    const markdown = await readFile(trackerPath, "utf8");
    return await validateTrackerV3Markdown(markdown, projectRoot);
  } catch (error) {
    return {
      valid: false,
      errors: [trackerError("/paths/audit_tracker", `cannot read audit tracker: ${error.message}`)],
    };
  }
}
