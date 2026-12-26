import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";

import { parseApprovalPaths } from "./approval-paths.mjs";
import { inspectProjectManifest } from "./project-inspection.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { readJson } from "./state-files.mjs";
import { cleanTrackerCell, parseApprovalsMarkdown, splitTrackerRow } from "./tracker.mjs";

const batchColumns = ["Batch", "Operation", "Files", "Intended changes", "Edit approval ID", "Backup ID", "Revision status", "Result or follow-up"];
const tables = new Map([
  ["Finding actions", ["Finding ID", "Severity", "Planned action", "Affected files", "Baseline impact", "Batch", "Author decision"]],
  ["Chapter batches", batchColumns],
  ["Story Bible batches", batchColumns],
]);

function missing(value) {
  return !value || value === "—" || value === "-";
}

function parsePlan(markdown) {
  const lines = markdown.split(/(?<=\n)/);
  const sections = new Map();
  let section;
  let fence;
  let scopeId;
  let preamble = true;
  for (const [index, line] of lines.entries()) {
    const text = line.trim();
    if (fence) {
      if (fence.test(text)) fence = null;
      continue;
    }
    const marker = text.match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      fence = new RegExp(`^${marker[0]}{${marker.length},}$`);
      continue;
    }
    if (preamble && text.startsWith("- Scope ID and input versions:")) {
      if (scopeId !== undefined) throw new Error(`line ${index + 1}: duplicate Scope ID and input versions`);
      scopeId = cleanTrackerCell(text.slice(text.indexOf(":") + 1).trim().split(/[\s;；,，]/)[0]);
    }
    if (/^#{1,6}\s/.test(text)) {
      if (/^##\s/.test(text)) preamble = false;
      const name = text.match(/^##\s+(.+?)\s*(?:\s+#+)?$/)?.[1];
      section = undefined;
      if (tables.has(name)) {
        if (sections.has(name)) throw new Error(`duplicate section: ${name}`);
        section = { name, columns: tables.get(name), rows: new Map() };
        sections.set(name, section);
      }
      continue;
    }
    if (!section) continue;
    const { name, columns, rows } = section;
    const location = `${name} line ${index + 1}`;
    const cells = splitTrackerRow(line);
    if (!cells) {
      if (text.startsWith("|") || text.endsWith("|") || (section.next === index && text.includes("|"))) {
        throw new Error(`${location}: expected a pipe-delimited row`);
      }
      continue;
    }
    if (cells.length !== columns.length) throw new Error(`${location}: expected ${columns.length} columns`);
    if (section.next === undefined) {
      if (columns.some((column, i) => cells[i] !== column)) throw new Error(`${location}: expected template header`);
      section.separator = index + 1;
    } else if (section.next !== index) {
      throw new Error(`${location}: expected one contiguous table`);
    } else if (index === section.separator) {
      if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) throw new Error(`${location}: invalid separator`);
    } else {
      const id = cleanTrackerCell(cells[0]);
      if (missing(id) || id === columns[0] || /^:?-{3,}:?$/.test(id)) throw new Error(`${location}: expected a row ID`);
      if (rows.has(id)) throw new Error(`${location}: duplicate ID ${id}`);
      rows.set(id, { cells, index, label: `${location} (${id})` });
    }
    section.next = index + 1;
  }
  for (const name of tables.keys()) {
    const section = sections.get(name);
    if (!section || !(section.next > section.separator)) throw new Error(`expected template table in ## ${name}`);
  }
  return { lines, sections, scopeId };
}

export function patchRevisionPlan(markdown, { section, id, set }) {
  const { lines, sections } = parsePlan(markdown);
  const table = sections.get(section);
  const row = table?.rows.get(id);
  if (!row) throw new Error(`no row ${id} in ${section}`);
  const changes = new Map();
  for (const assignment of set) {
    const separator = assignment.indexOf("=");
    const field = assignment.slice(0, separator);
    const column = table.columns.indexOf(field);
    if (separator < 1 || column < 1 || changes.has(column)) throw new Error(`expected a unique non-ID column: ${field}`);
    const value = assignment.slice(separator + 1).trim();
    if (/[\r\n]/.test(assignment)) throw new Error(`${field} must stay on one line`);
    const probe = splitTrackerRow(`|${value}|end|`);
    if (probe.length !== 2 || probe[0] !== value) throw new Error(`${field} must fit a single Markdown cell`);
    changes.set(column, value);
  }
  const line = lines[row.index];
  let offset = line.indexOf("|") + 1;
  let result = line.slice(0, offset);
  const expected = row.cells.map((cell, column) => {
    const start = offset + line.slice(offset).search(/\S/);
    const end = start + cell.length;
    const pipe = line.indexOf("|", end);
    const value = changes.get(column) ?? cell;
    result += line.slice(offset, start) + value + line.slice(end, pipe + 1);
    offset = pipe + 1;
    return value;
  });
  result += line.slice(offset);
  const actual = splitTrackerRow(result);
  if (actual?.length !== expected.length || expected.some((cell, i) => cell !== actual[i])) {
    throw new Error(`${row.label}: replacement must fit a single Markdown cell`);
  }
  lines[row.index] = result;
  return lines.join("");
}

function sameIds(left, right) {
  const expected = new Set(right);
  return left.length === right.length && new Set(left).size === left.length && left.every((id) => expected.has(id));
}

function verifyBatch(row, section, scopeId, approvals, index, used) {
  const [, operation, files, change, approvalId, backup, status] = row.cells.map(cleanTrackerCell);
  const expected = section === "Chapter batches" ? "chapter-revision" : "story-bible";
  const fail = (message) => { throw new Error(`${row.label}: ${message}`); };
  if (operation !== expected) fail(`expected Operation ${expected}`);
  if (missing(change)) fail("Intended changes is required");
  const { valid, paths } = parseApprovalPaths(row.cells[2]);
  if (missing(files) || !valid || paths.some((file) => !validateRelativePath(file).valid)) fail("invalid Files");
  if (["proposed", "in_progress", "deferred"].includes(status)) {
    if (!missing(approvalId) || !missing(backup)) fail(`${status} requires empty Edit approval ID and Backup ID`);
    return;
  }
  if (!["approved", "done"].includes(status)) fail(`unknown Revision status ${status}`);
  const approval = approvals.find((item) => item.id === approvalId);
  if (approval?.type !== "edit" || approval.status !== "approved" || approval.operation !== operation ||
      approval.scopeId !== scopeId || !sameIds(paths, approval.paths)) {
    fail(`expected approved edit for this operation, scope and files: ${approvalId}`);
  }
  if (used.has(approvalId)) fail(`duplicate Edit approval ID ${approvalId}`);
  used.add(approvalId);
  const receipt = index.executions?.find((item) => item.approval_id === approvalId);
  if (status === "done" && !receipt) fail(`missing execution receipt for ${approvalId}`);
  if (status === "approved" && receipt) fail(`execution receipt exists for ${approvalId}, reconcile before marking done`);
  const backups = [...index.backups, ...(index.pending_backups ?? [])].filter((item) => item.approval_id === approvalId);
  if (backups.length || receipt?.files.some((file) => file.action !== "create")) {
    const sources = backups.flatMap((record) => (record.files ?? []).map((file) => file.source_path));
    if (!sameIds(paths, sources)) {
      const absent = paths.find((file) => !sources.includes(file));
      fail(`backup source paths must match Files for ${approvalId}${absent ? `, missing ${absent}` : ""}`);
    }
    const targets = new Map(receipt?.files.map((file) => [file.path, file]));
    for (const record of backups) {
      if (!record.manifest_path || (receipt && !receipt.backup_ids.includes(record.backup_id))) {
        fail(`unverified backup ${record.backup_id} for ${approvalId}`);
      }
      for (const file of record.files ?? []) {
        const source = file.source_path;
        const input = record.input_hashes?.[source];
        const target = targets.get(source);
        const created = target ? target.action === "create" : input === null;
        if (input === undefined || (receipt && target?.input_sha256 !== input) ||
            (created ? file.backup_path !== null : !validateRelativePath(file.backup_path).valid)) {
          fail(`invalid backup for ${source} in ${approvalId}`);
        }
      }
    }
  }
  const recorded = receipt?.backup_ids ?? backups.map((item) => item.backup_id);
  const cited = missing(backup) ? [] : row.cells[5].split(",").map(cleanTrackerCell);
  if (!sameIds(cited, recorded)) fail(`Backup ID must match records for ${approvalId}`);
}

export async function verifyRevisionPlan(root, markdown) {
  const { sections, scopeId } = parsePlan(markdown);
  const inspection = await inspectProjectManifest(path.join(root, ".author-toolkit/project.json"));
  if (!inspection.valid) {
    const check = inspection.checks.find((item) => !item.valid);
    throw new Error(`invalid project ${check.path}: ${check.errors[0].message}`);
  }
  const { paths, current_scope: scope } = inspection.manifest;
  if (scope?.status !== "confirmed" || scopeId !== scope.scope_id) {
    throw new Error("Scope ID and input versions must start with the confirmed current scope ID");
  }
  const tracker = parseApprovalsMarkdown(await readFile(path.join(root, paths.audit_tracker), "utf8"));
  const index = await readJson(path.join(root, paths.backups, "index.json"));
  const used = new Set();
  let batches = 0;
  for (const [name, table] of sections) {
    if (name === "Finding actions") continue;
    for (const row of table.rows.values()) {
      verifyBatch(row, name, scope.scope_id, tracker.approvals, index, used);
      batches += 1;
    }
  }
  if (!batches) throw new Error("expected at least one revision batch");
  return { valid: true, batches, findings: sections.get("Finding actions").rows.size };
}

export async function readRevisionPlan(projectRoot, plan) {
  const root = await realpath(projectRoot);
  if (!validateRelativePath(plan).valid) throw new Error("--plan requires a portable project-relative path");
  const file = path.join(root, plan);
  if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error("expected a regular plan without symlinks");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readFile(file));
}
