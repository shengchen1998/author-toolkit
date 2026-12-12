import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { formatApprovalPaths, parseApprovalPaths } from "./approval-paths.mjs";
import { validateManifest } from "./manifest.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import {
  APPROVAL_STATUSES,
  cleanTrackerCell,
  parseApprovalsMarkdown,
  splitTrackerRow,
  trackerApprovalsTable,
  validateTrackerV3Markdown,
} from "./tracker.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

const APPROVAL_PREFIX = /^[A-Z][A-Z0-9]*$/;
const APPROVAL_ID = /^[A-Z][A-Z0-9]*-[0-9]{3,}$/;

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function codeSpan(value) {
  const longestRun = Math.max(0, ...[...value.matchAll(/`+/g)].map((match) => match[0].length));
  const delimiter = "`".repeat(longestRun + 1);
  const padding = value.startsWith("`") || value.endsWith("`") ? " " : "";
  return `${delimiter}${padding}${value}${padding}${delimiter}`;
}

function trackerCell(value) {
  const text = String(value).trim();
  if (/[\r\n]/.test(text)) {
    throw argumentError(`a tracker cell must stay on one line: ${JSON.stringify(text)}`);
  }
  const encoded = /[|`]/.test(text) ? codeSpan(text) : text;
  const probe = splitTrackerRow(`| probe | ${encoded} | probe |`);
  if (!probe || probe.length !== 3 || cleanTrackerCell(probe[1]) !== text) {
    throw argumentError(`text cannot round-trip through a tracker cell: ${JSON.stringify(text)}`);
  }
  return encoded;
}

function formatPathsCell(paths) {
  const encoded = formatApprovalPaths(paths).replace(/\|/g, "\\|");
  const probe = splitTrackerRow(`| probe | ${encoded} | probe |`);
  const parsed = probe && probe.length === 3 ? parseApprovalPaths(probe[1]) : null;
  if (
    !parsed?.valid ||
    parsed.paths.length !== paths.length ||
    parsed.paths.some((value, index) => value !== paths[index])
  ) {
    throw argumentError(`paths cannot round-trip through a tracker cell: ${JSON.stringify(paths)}`);
  }
  return encoded;
}

function rowSpans(line) {
  const offset = line.length - line.trimStart().length;
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;

  const end = offset + trimmed.length - 1;
  const spans = [];
  let start = offset + 1;
  let escaped = false;
  let codeDelimiter = null;
  for (let index = offset + 1; index < end; index += 1) {
    const character = line[index];
    if (escaped) {
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (character === "`") {
      let next = index + 1;
      while (line[next] === "`") next += 1;
      const delimiter = line.slice(index, next);
      if (codeDelimiter === null) codeDelimiter = delimiter;
      else if (codeDelimiter === delimiter) codeDelimiter = null;
      index = next - 1;
    } else if (character === "|" && codeDelimiter === null) {
      spans.push([start, index]);
      start = index + 1;
    }
  }
  spans.push([start, end]);
  return spans;
}

function lineStarts(markdown) {
  const starts = [0];
  for (const match of markdown.matchAll(/\r?\n/g)) starts.push(match.index + match[0].length);
  return starts;
}

function requireCellField(value, flag) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw argumentError(`${flag} requires non-empty text`);
  trackerCell(trimmed);
  return trimmed;
}

export function allocateApprovalIds(trackerMarkdown, prefix, count = 1) {
  if (typeof prefix !== "string" || !APPROVAL_PREFIX.test(prefix)) {
    throw argumentError("prefix must start with an uppercase letter and contain only uppercase letters or digits");
  }
  if (!Number.isInteger(count) || count < 1 || !Number.isSafeInteger(count)) {
    throw argumentError("count must be a positive integer");
  }
  if (typeof trackerMarkdown !== "string") {
    throw new Error("tracker markdown must be a string");
  }
  const parsed = parseApprovalsMarkdown(trackerMarkdown);
  if (!parsed.valid) {
    throw new Error(parsed.errors.map((error) => error.message).join("; "));
  }
  const pattern = new RegExp(`^${prefix}-([0-9]+)$`);
  let maxNumber = 0;
  let width = 3;
  for (const approval of parsed.approvals) {
    const match = approval.id.match(pattern);
    if (!match) continue;
    const digits = match[1];
    const value = Number(digits);
    if (value > maxNumber) maxNumber = value;
    if (digits.length > width) width = digits.length;
  }
  const ids = [];
  for (let offset = 1; offset <= count; offset += 1) {
    ids.push(`${prefix}-${String(maxNumber + offset).padStart(width, "0")}`);
  }
  return {
    prefix,
    count,
    next_id: ids[0],
    ids,
  };
}

export function prepareApprovalRecord(selection) {
  const approvalId = selection.approvalId;
  if (typeof approvalId !== "string" || !APPROVAL_ID.test(approvalId)) {
    throw argumentError("--approval-id must be an uppercase prefix with at least three digits");
  }
  const status = selection.status === undefined ? "approved" : selection.status;
  if (!APPROVAL_STATUSES.includes(status)) {
    throw argumentError(`--status must be one of ${APPROVAL_STATUSES.join(", ")}`);
  }
  const type = requireCellField(selection.type, "--type");
  const operation = requireCellField(selection.operation, "--operation");
  const scopeId = requireCellField(selection.scopeId, "--scope-id");
  const reason = requireCellField(selection.reason, "--reason");

  if (!Array.isArray(selection.paths) || selection.paths.length === 0) {
    throw argumentError("at least one --path is required");
  }
  const paths = [];
  const seenPaths = new Set();
  for (const candidate of selection.paths) {
    if (typeof candidate !== "string" || !validateRelativePath(candidate).valid) {
      throw argumentError(`--path must be a portable project-relative path: ${JSON.stringify(candidate)}`);
    }
    if (seenPaths.has(candidate)) {
      throw argumentError(`duplicate --path: ${candidate}`);
    }
    seenPaths.add(candidate);
    paths.push(candidate);
  }
  formatPathsCell(paths);

  const rawSupersede = selection.supersede ?? [];
  if (!Array.isArray(rawSupersede)) {
    throw argumentError("--supersede must be a list of approval IDs");
  }
  const supersede = [];
  const seenSupersede = new Set();
  for (const id of rawSupersede) {
    if (typeof id !== "string" || !APPROVAL_ID.test(id)) {
      throw argumentError(`--supersede must be an uppercase prefix with at least three digits: ${JSON.stringify(id)}`);
    }
    if (id === approvalId) {
      throw argumentError(`--supersede cannot match --approval-id: ${id}`);
    }
    if (seenSupersede.has(id)) {
      throw argumentError(`duplicate --supersede approval ID: ${id}`);
    }
    seenSupersede.add(id);
    supersede.push(id);
  }

  const rawUpdated = selection.updatedAt !== undefined ? selection.updatedAt : selection.updated;
  const updated = rawUpdated === undefined
    ? new Date().toISOString()
    : String(rawUpdated).trim();
  if (!Number.isFinite(Date.parse(updated))) {
    throw argumentError("--updated-at must be a parseable timestamp");
  }
  trackerCell(status);
  trackerCell(updated);

  return {
    approvalId,
    type,
    operation,
    scopeId,
    paths,
    status,
    reason,
    updated,
    supersede,
  };
}

export function recordApprovalInMarkdown(markdown, record) {
  const prepared = prepareApprovalRecord(record);
  const table = trackerApprovalsTable(markdown);
  if (!table.columns) throw new Error(table.error);

  const { columns, rows, insertAfterLineIndex } = table;
  if (new Set(Object.values(columns)).size !== 8) {
    throw new Error("Approvals table resolves two columns to the same header cell");
  }

  const rowsById = new Map();
  for (const row of rows) {
    const id = cleanTrackerCell(row.cells[columns.id]);
    if (id === prepared.approvalId) {
      throw new Error(`approval ID already exists: ${prepared.approvalId}`);
    }
    if (rowsById.has(id)) {
      throw new Error(`duplicate approval ID: ${id}`);
    }
    rowsById.set(id, row);
  }

  const supersededRows = [];
  for (const id of prepared.supersede) {
    const targetRow = rowsById.get(id);
    if (!targetRow) {
      throw new Error(`approval ${id} to supersede is not in the Approvals table`);
    }
    supersededRows.push({ id, row: targetRow });
  }

  const lines = markdown.split(/\r?\n/);
  const starts = lineStarts(markdown);
  const rowUpdates = [];

  for (const { id, row } of supersededRows) {
    const line = lines[row.lineIndex];
    const spans = rowSpans(line);
    if (!spans || spans.length !== row.cells.length || row.cells.length !== 8) {
      throw new Error(`cannot rewrite the approval row for ${id} without changing other cells`);
    }

    const replacements = new Map([
      [columns.status, trackerCell("superseded")],
      [columns.updated, trackerCell(prepared.updated)],
    ]);

    let nextLine = line;
    for (const column of [...replacements.keys()].sort((left, right) => right - left)) {
      const [from, to] = spans[column];
      nextLine = `${nextLine.slice(0, from)} ${replacements.get(column)} ${nextLine.slice(to)}`;
    }

    const parsed = splitTrackerRow(nextLine);
    if (
      !parsed ||
      parsed.length !== row.cells.length ||
      cleanTrackerCell(parsed[columns.status]) !== "superseded" ||
      cleanTrackerCell(parsed[columns.updated]) !== prepared.updated ||
      parsed.some((cell, index) => index !== columns.status && index !== columns.updated && cell !== row.cells[index])
    ) {
      throw new Error(`cannot rewrite the approval row for ${id} without changing other cells`);
    }

    const start = starts[row.lineIndex];
    if (markdown.slice(start, start + line.length) !== line) {
      throw new Error(`cannot locate the approval row for ${id}`);
    }
    rowUpdates.push({ lineIndex: row.lineIndex, from: start, to: start + line.length, text: nextLine });
  }

  const encodedPaths = formatPathsCell(prepared.paths);
  const newCells = new Array(8);
  newCells[columns.id] = trackerCell(prepared.approvalId);
  newCells[columns.type] = trackerCell(prepared.type);
  newCells[columns.operation] = trackerCell(prepared.operation);
  newCells[columns.scopeId] = trackerCell(prepared.scopeId);
  newCells[columns.paths] = encodedPaths;
  newCells[columns.status] = trackerCell(prepared.status);
  newCells[columns.reason] = trackerCell(prepared.reason);
  newCells[columns.updated] = trackerCell(prepared.updated);
  const newRow = `| ${newCells.join(" | ")} |`;

  const parsedNew = splitTrackerRow(newRow);
  const parsedNewPaths = parsedNew && parsedNew.length === 8
    ? parseApprovalPaths(parsedNew[columns.paths])
    : null;
  if (
    !parsedNew ||
    parsedNew.length !== 8 ||
    cleanTrackerCell(parsedNew[columns.id]) !== prepared.approvalId ||
    cleanTrackerCell(parsedNew[columns.type]) !== prepared.type ||
    cleanTrackerCell(parsedNew[columns.operation]) !== prepared.operation ||
    cleanTrackerCell(parsedNew[columns.scopeId]) !== prepared.scopeId ||
    !parsedNewPaths?.valid ||
    parsedNewPaths.paths.length !== prepared.paths.length ||
    parsedNewPaths.paths.some((value, index) => value !== prepared.paths[index]) ||
    cleanTrackerCell(parsedNew[columns.status]) !== prepared.status ||
    cleanTrackerCell(parsedNew[columns.reason]) !== prepared.reason ||
    cleanTrackerCell(parsedNew[columns.updated]) !== prepared.updated
  ) {
    throw new Error(`cannot serialize approval row for ${prepared.approvalId}`);
  }

  const anchorLine = lines[insertAfterLineIndex];
  const anchorStart = starts[insertAfterLineIndex];
  if (markdown.slice(anchorStart, anchorStart + anchorLine.length) !== anchorLine) {
    throw new Error("cannot locate the Approvals table insertion boundary");
  }
  const insertOffset = anchorStart + anchorLine.length;
  const lineEnding = markdown.startsWith("\r\n", insertOffset)
    ? "\r\n"
    : markdown.startsWith("\n", insertOffset)
      ? "\n"
      : (markdown.includes("\r\n") ? "\r\n" : "\n");

  let nextMarkdown = `${markdown.slice(0, insertOffset)}${lineEnding}${newRow}${markdown.slice(insertOffset)}`;
  for (const update of rowUpdates.sort((left, right) => right.lineIndex - left.lineIndex)) {
    nextMarkdown = `${nextMarkdown.slice(0, update.from)}${update.text}${nextMarkdown.slice(update.to)}`;
  }

  return {
    markdown: nextMarkdown,
    superseded: [...prepared.supersede],
  };
}

export async function recordApproval(selection, manifest) {
  const prepared = prepareApprovalRecord(selection);
  if (typeof selection.manifest !== "string" || !selection.manifest) {
    throw argumentError("--manifest is required");
  }
  const manifestPath = path.resolve(selection.manifest);
  const projectRoot = projectRootFromManifest(manifestPath);
  const manifestText = await readFile(manifestPath, "utf8");
  const initialManifest = manifest ?? JSON.parse(manifestText);
  if (!validateManifest(initialManifest).valid) {
    throw new Error("record-approval requires a valid v3.1 project manifest");
  }
  return withProjectWriteLock(manifestPath, initialManifest, async () => {
    const recordedText = await readFile(manifestPath, "utf8");
    const recordedManifest = JSON.parse(recordedText);
    if (
      !validateManifest(recordedManifest).valid ||
      recordedText !== manifestText ||
      JSON.stringify(recordedManifest) !== JSON.stringify(initialManifest)
    ) {
      throw new Error("project manifest changed before approval recording; reread it before retrying");
    }
    const trackerPath = path.resolve(projectRoot, recordedManifest.paths.audit_tracker);
    const tracker = await readFile(trackerPath, "utf8");
    const existingValidation = await validateTrackerV3Markdown(tracker, projectRoot);
    if (!existingValidation.valid) {
      throw new Error(existingValidation.errors.map((error) => error.message).join("; "));
    }

    const recorded = recordApprovalInMarkdown(tracker, prepared);
    const nextValidation = await validateTrackerV3Markdown(recorded.markdown, projectRoot);
    if (!nextValidation.valid) {
      throw new Error(nextValidation.errors.map((error) => error.message).join("; "));
    }

    const temporary = `${trackerPath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, recorded.markdown, { encoding: "utf8", flag: "wx" });
      if (await readFile(temporary, "utf8") !== recorded.markdown) {
        throw new Error("temporary tracker verification failed");
      }
      await rename(temporary, trackerPath);
      if (await readFile(trackerPath, "utf8") !== recorded.markdown) {
        throw new Error("published tracker verification failed");
      }
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }

    return {
      approval_id: prepared.approvalId,
      type: prepared.type,
      operation: prepared.operation,
      scope_id: prepared.scopeId,
      paths: prepared.paths,
      status: prepared.status,
      reason: prepared.reason,
      updated: prepared.updated,
      superseded: recorded.superseded,
    };
  });
}
