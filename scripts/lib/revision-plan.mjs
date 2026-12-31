import { lstat, mkdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";

import { parseApprovalPaths } from "./approval-paths.mjs";
import { inspectManifestValue } from "./project-inspection.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { createFileAtomic, readJson, sha256 } from "./state-files.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";
import { TRACKER_STATUSES, cleanTrackerCell, parseApprovalsMarkdown, splitTrackerRow, trackerFindingsTable } from "./tracker.mjs";
import { withVerifiedProjectWriteLock } from "./write-lock.mjs";

const batchColumns = ["Batch", "Operation", "Files", "Intended changes", "Edit approval ID", "Backup ID", "Revision status", "Result or follow-up"];
const tables = new Map([
  ["Finding actions", ["Finding ID", "Severity", "Planned action", "Affected files", "Baseline impact", "Batch", "Author decision"]],
  ["Chapter batches", batchColumns],
  ["Story Bible batches", batchColumns],
]);

function missing(value) {
  return !value || value === "—" || value === "-";
}

function parsePlan(markdown, locateChanges = false, includeReports = false) {
  const lines = markdown.split(/(?<=\n)/);
  const sections = new Map();
  let history;
  let section;
  let fence;
  let comment = false;
  const fields = new Map();
  let preamble = true;
  for (const [index, line] of lines.entries()) {
    const raw = (index === 0 ? line.replace(/^\uFEFF/, "") : line).replace(/\r?\n$/, "");
    if (fence) {
      if (fence.test(raw)) fence = null;
      continue;
    }
    if (comment || /^ {0,3}<!--/.test(raw)) {
      comment = !raw.includes("-->", raw.lastIndexOf("<!--"));
      continue;
    }
    const marker = raw.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker) {
      fence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}[ \\t]*$`);
      continue;
    }
    if (history && history.end === undefined && raw.lastIndexOf("<!--") > raw.lastIndexOf("-->")) {
      throw new Error(`line ${index + 1}: ambiguous inline comment in ## Plan changes`);
    }
    const text = raw.trim();
    const field = preamble && (text.match(/^- (Plan ID|Created or revised at|Scope ID and input versions|Story Bible version|Draft baseline version|Relevant Story Bible or draft-baseline versions):(.*)$/) ||
      (includeReports && text.match(/^- (Source structure, diagnostics and character reports|Other evidence and confirmed requests):(.*)$/)));
    if (field) {
      const [, name, value] = field;
      if (fields.has(name)) throw new Error(`line ${index + 1}: duplicate ${name}`);
      fields.set(name, { index, value: value.trim() });
    }
    const heading = raw.match(/^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/);
    if (heading) {
      const level = heading[1].length;
      if (level === 2) preamble = false;
      const name = level === 2 ? heading[2]?.replace(/[ \t]+#+[ \t]*$/, "").trim() : undefined;
      section = undefined;
      if (locateChanges && level <= 2) {
        if (history) history.end ??= index;
        if (name === "Plan changes") {
          if (history) throw new Error("duplicate section: Plan changes");
          history = { start: index };
        }
      }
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
  if (locateChanges && !history) throw new Error("missing ## Plan changes");
  if (history && history.end === undefined && (fence || comment)) {
    throw new Error(`unclosed ${fence ? "fence" : "comment"} in ## Plan changes`);
  }
  return { lines, sections, fields, history };
}

function appendHistory(lines, { start, end = lines.length }, text) {
  if (!text.trim() || /[\r\n]/.test(text)) throw new Error("--append-change requires one nonempty line");
  while (end > start + 1 && !lines[end - 1].trim()) end -= 1;
  const previous = lines[end - 1];
  const ending = previous.match(/\r?\n$/)?.[0];
  const newline = ending ?? lines[end - 2]?.match(/\r?\n$/)?.[0] ?? "\n";
  const separator = /^-\s/.test(previous) ? "" : newline;
  lines.splice(end, 0, `${ending ? "" : newline}${separator}- ${text.trim()}${ending ?? ""}`);
}

function singleRow(section, id, assignments) {
  const set = Object.create(null);
  for (const assignment of assignments) {
    const separator = assignment.indexOf("=");
    const field = assignment.slice(0, separator);
    if (separator < 1 || Object.hasOwn(set, field)) throw new Error(`expected a unique non-ID column: ${field}`);
    set[field] = assignment.slice(separator + 1);
  }
  return { section, id, set };
}

function objectEntries(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) {
    const hint = label === "--refresh" ? ' (for row edits on unchanged versions use {"inputs":"unchanged"})' : "";
    throw new Error(`${label} requires a nonempty object${hint}`);
  }
  return Object.entries(value);
}

function refreshPreamble(refresh, fields) {
  const changes = [];
  for (const [key, value] of objectEntries(refresh, "--refresh")) {
    if (key === "replace_pending") continue;
    if (key === "inputs") {
      if (value === "unchanged") continue;
      const label = "Scope ID and input versions";
      const original = fields.get(label)?.value ?? "";
      const separator = original.indexOf(";");
      const previous = versions(original.slice(separator + 1), label);
      if (separator < 1 || !Array.isArray(value) || value.length !== previous.length ||
          previous.some((pair, i) => !Array.isArray(pair) || pair.length !== 2 || !Array.isArray(value[i]) || pair[0] !== value[i][0])) {
        throw new Error("--refresh inputs must preserve the original ordered manuscript paths");
      }
      changes.push([label, `${original.slice(0, separator)}; ${JSON.stringify(value)}`]);
    } else if (key === "story_bible" || key === "draft_baseline") {
      if (value !== "unused" && !Array.isArray(value)) throw new Error(`${key} requires [path,sha256] or unused`);
      changes.push([key === "story_bible" ? "Story Bible version" : "Draft baseline version",
        value === "unused" ? value : JSON.stringify(value)]);
    } else if (key === "source_reports" || key === "other_evidence") {
      if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value)) throw new Error(`${key} requires one nonempty line`);
      changes.push([key === "source_reports" ? "Source structure, diagnostics and character reports" : "Other evidence and confirmed requests", value.trim()]);
    } else throw new Error(`unknown --refresh field: ${key}`);
  }
  return changes;
}

function pendingRow(name, cells) {
  if (name === "Finding actions") return missing(cleanTrackerCell(cells[6]));
  return ["proposed", "in_progress"].includes(cleanTrackerCell(cells[6])) &&
    missing(cleanTrackerCell(cells[4])) && missing(cleanTrackerCell(cells[5]));
}

function completesApprovedBatch(name, cells, edits) {
  // verifyBatch checks the receipt and exact backup IDs before the CLI prints a draft.
  return name !== "Finding actions" && cleanTrackerCell(cells[6]) === "approved" &&
    cleanTrackerCell(edits.get(6)) === "done" &&
    [...edits].every(([column, value]) => value === cells[column] || column === 6 || column === 7 ||
      (column === 5 && missing(cleanTrackerCell(cells[5]))));
}

function replacePending(replacements, sections, lines, targets) {
  for (const [name, rows] of objectEntries(replacements, "replace_pending")) {
    const table = sections.get(name);
    if (!table || !Array.isArray(rows)) throw new Error(`replace_pending requires a template table and row array: ${name}`);
    const added = rows.map((row, i) => {
      const label = `${name} replacement ${i + 1}`;
      if (!Array.isArray(row) || row.length !== table.columns.length ||
          row.some((cell) => typeof cell !== "string" || /[\r\n]/.test(cell))) {
        throw new Error(`${label}: expected ${table.columns.length} single-line string cells`);
      }
      const cells = row.map((value) => value.trim());
      const line = `| ${cells.join(" | ")} |`;
      const parsed = splitTrackerRow(line);
      if (parsed.length !== cells.length || cells.some((cell, index) => cell !== parsed[index])) {
        throw new Error(`${label}: each value must fit a single Markdown cell`);
      }
      if (!pendingRow(name, cells)) throw new Error(`${label}: only pending rows can be added`);
      return line;
    });
    // Keep line indexes stable for the other tables and the history insertion.
    let last = table.separator;
    for (const row of table.rows.values()) {
      if (pendingRow(name, splitTrackerRow(lines[row.index]))) {
        if (targets.has(row)) throw new Error(`${row.label}: replace_pending would discard a row edit`);
        lines[row.index] = "";
      } else last = row.index;
    }
    if (added.length) {
      const ending = lines[last].match(/\r?\n$/)?.[0];
      const newline = ending ?? lines[table.separator - 1].match(/\r?\n$/)?.[0] ?? "\n";
      lines[last] += `${ending ? "" : newline}${added.join(newline)}${ending ?? ""}`;
    }
  }
}

export function patchRevisionPlan(markdown, { section, id, set, rows, planId, revisedAt, appendChange, refresh, plan }) {
  const { lines, sections, fields, history } = parsePlan(markdown, appendChange !== undefined, refresh !== undefined);
  if (planId !== undefined) checkPlanId(planId);
  if (revisedAt !== undefined) {
    const date = new Date(revisedAt);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(revisedAt) ||
        !Number.isFinite(date.getTime()) || !date.toISOString().startsWith(revisedAt.slice(0, 19))) {
      throw new Error("--revised-at requires a UTC timestamp ending in Z");
    }
  }
  const changes = [["Plan ID", planId], ["Created or revised at", revisedAt]];
  if (refresh !== undefined) {
    const previous = fields.get("Plan ID")?.value;
    checkPlanId(previous);
    if (plan && path.basename(plan) !== `${previous}.md`) throw new Error("Plan ID must match --plan filename");
    if (!planId || previous === planId || !revisedAt || !appendChange) {
      throw new Error("--refresh requires a new --plan-id, --revised-at and --append-change");
    }
    changes.push(...refreshPreamble(refresh, fields));
  }
  for (const [name, value] of changes) {
    if (value === undefined) continue;
    const field = fields.get(name);
    if (!field) throw new Error(`missing ${name} in plan preamble`);
    const line = lines[field.index];
    const start = line.indexOf(":") + 1;
    const end = line.trimEnd().length;
    lines[field.index] = `${line.slice(0, start)} ${value}${line.slice(end)}`;
  }
  if (section !== undefined || id !== undefined || set !== undefined) {
    if (rows || !section || !id || !set) throw new Error("use --section, --id and --set together or supply --row");
    rows = [singleRow(section, id, set)];
  }
  if (!rows?.length && !planId && !revisedAt && !history) throw new Error("expected at least one change");
  const targets = new Set();
  for (const change of rows ?? []) {
    if (typeof change?.section !== "string" || typeof change.id !== "string" ||
        Object.keys(change).some((key) => !["section", "id", "set", "expect"].includes(key))) {
      throw new Error("--row requires section, id, set and optional expect");
    }
    const table = sections.get(change.section);
    const row = table?.rows.get(change.id);
    if (!row) throw new Error(`no row ${change.id} in ${change.section}`);
    const edits = patchCells(change.set, "set", table, row);
    if (refresh !== undefined && !pendingRow(table.name, row.cells) && !completesApprovedBatch(table.name, row.cells, edits)) {
      throw new Error(`${row.label}: protected row`);
    }
    if (targets.has(row)) throw new Error(`${row.label}: duplicate target`);
    targets.add(row);
    if (change.expect !== undefined) {
      for (const [column, value] of patchCells(change.expect, "expect", table, row)) {
        if (row.cells[column] !== value) throw new Error(`${row.label}: expected value mismatch for ${table.columns[column]}`);
      }
    }
    lines[row.index] = replaceCells(lines[row.index], row, edits);
  }
  if (refresh?.replace_pending !== undefined) replacePending(refresh.replace_pending, sections, lines, targets);
  if (history) appendHistory(lines, history, appendChange);
  return lines.join("");
}

function patchCells(cells, key, table, row) {
  const changes = new Map();
  for (const [field, raw] of objectEntries(cells, `${row.label}: ${key}`)) {
    const column = table.columns.indexOf(field);
    if (column < 1) throw new Error(`${row.label}: expected a non-ID column: ${field}`);
    if (typeof raw !== "string" || /[\r\n]/.test(raw)) throw new Error(`${row.label}: ${field} must be a string on one line`);
    const value = raw.trim();
    if (key === "set") {
      const probe = splitTrackerRow(`|${value}|end|`);
      if (probe.length !== 2 || probe[0] !== value) throw new Error(`${row.label}: ${field} must fit a single Markdown cell`);
    }
    changes.set(column, value);
  }
  return changes;
}

function replaceCells(line, row, changes) {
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
  return result;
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

function checkPlanId(id) {
  if (missing(id) || id !== id.trim() || id.includes("/") || !validateRelativePath(id).valid) {
    throw new Error("Plan ID must be a single portable filename stem");
  }
}

function versions(value, label) {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Legacy prose cannot establish current input versions.
  }
  throw new Error(`${label}: expected a single-line JSON array, rebuild from the current template or use --historical for records only`);
}

async function planInputs(root, plan, fields, scope, storyBible, hasStoryBatches, { requireMatch }) {
  const id = fields.get("Plan ID")?.value;
  checkPlanId(id);
  if (!validateRelativePath(plan).valid || path.basename(plan) !== `${id}.md`) {
    throw new Error(`Plan ID must match --plan filename: expected ${id}.md`);
  }
  const inputs = fields.get("Scope ID and input versions")?.value;
  if (scope?.status !== "confirmed" || !inputs?.startsWith(`${scope.scope_id};`)) {
    throw new Error("Scope ID and input versions must start with the confirmed current scope ID and ';'");
  }
  const files = versions(inputs.slice(scope.scope_id.length + 1), "Scope ID and input versions");
  if (files.length !== scope.files.length) throw new Error("expected every current manuscript input version in reading order");
  function matches(pair, file, hash) {
    return Array.isArray(pair) && pair.length === 2 && pair[0] === file &&
      typeof pair[1] === "string" && /^[0-9a-f]{64}$/.test(pair[1]) && (!requireMatch || pair[1] === hash);
  }
  for (const [i, file] of scope.files.entries()) {
    const pair = files[i];
    if (!matches(pair, file.path, file.sha256)) {
      throw new Error(`manuscript input version ${i + 1} must match the current path and SHA-256 in reading order: ${file.path}`);
    }
  }

  if (fields.has("Relevant Story Bible or draft-baseline versions")) {
    throw new Error("rebuild legacy baseline versions using the current template or use --historical for records only");
  }
  const story = fields.get("Story Bible version")?.value;
  const draft = fields.get("Draft baseline version")?.value;
  if (story === "unused" && (hasStoryBatches || draft === "unused")) {
    throw new Error("Story Bible version required for Story Bible batches or when no draft baseline is used");
  }
  const result = { inputs: scope.files.map(({ path, sha256 }) => [path, sha256]) };
  for (const [key, name, value, file] of [
    ["story_bible", "Story Bible", story, storyBible],
    ["draft_baseline", "Draft baseline", draft, "draft-baseline.md"],
  ]) {
    if (value === "unused") continue;
    const pair = versions(value, `${name} version`);
    const hash = sha256(await readRegularFile(root, file, name));
    if (!matches(pair, file, hash)) {
      throw new Error(`${name} version must match the current path and SHA-256: ${file}`);
    }
    result[key] = [file, hash];
  }
  return result;
}

function summarizePlan(sections, trackerMarkdown) {
  const { error, rows, columns } = trackerFindingsTable(trackerMarkdown);
  if (error) throw new Error(error);
  const statuses = new Map(rows.map(({ cells }) =>
    [cleanTrackerCell(cells[columns.id]), cleanTrackerCell(cells[columns.status]).toLowerCase()]));
  const groups = Object.fromEntries([...TRACKER_STATUSES, "unmatched"].map((status) => [status, { count: 0, ids: [] }]));
  let undecided = 0;
  for (const [id, row] of sections.get("Finding actions").rows) {
    const group = groups[statuses.get(id) ?? "unmatched"];
    group.ids.push(id);
    group.count += 1;
    if (pendingRow("Finding actions", row.cells)) undecided += 1;
  }
  const batches = { proposed: 0, in_progress: 0, approved: 0, done: 0, deferred: 0 };
  for (const name of ["Chapter batches", "Story Bible batches"]) {
    for (const row of sections.get(name).rows.values()) batches[cleanTrackerCell(row.cells[6])] += 1;
  }
  return { findings_by_status: groups, undecided_rows: undecided, batches_by_status: batches };
}

async function checkedProject(root, exactInventory) {
  const manifestPath = path.join(root, ".author-toolkit/project.json");
  const inspection = await inspectManifestValue(await readJson(manifestPath), manifestPath, { exactInventory });
  if (!inspection.valid) {
    const check = inspection.checks.find((item) => !item.valid);
    throw new Error(`invalid project ${check.path}: ${check.errors[0].message}`);
  }
  return inspection.manifest;
}

// Return explicit versions for inspection. A subsequent patch must still verify
// those same versions and reconcile batch records, including interrupted writes.
export async function revisionPlanRefreshInputs(root, markdown, plan) {
  const { fields, sections } = parsePlan(markdown);
  const { paths, current_scope: scope } = await checkedProject(root, true);
  return planInputs(root, plan, fields, scope, paths.story_bible, sections.get("Story Bible batches").rows.size > 0,
    { requireMatch: false });
}

function selectBatch(sections, id) {
  const record = (table, row) => Object.fromEntries(table.columns.map((name, i) => [name, row.cells[i]]));
  const batches = [];
  for (const name of ["Chapter batches", "Story Bible batches"]) {
    const table = sections.get(name);
    const row = table.rows.get(id);
    if (row) batches.push({ section: name, row: record(table, row) });
  }
  if (!batches.length) throw new Error(`unknown batch: ${id}`);
  const actions = sections.get("Finding actions");
  const findings = [...actions.rows.values()].filter(({ cells }) => cleanTrackerCell(cells[5]) === id);
  return { batches, finding_actions: findings.map((row) => record(actions, row)) };
}

export async function verifyRevisionPlan(root, markdown, { plan, historical = false, summary = false, batch } = {}) {
  if (historical && (summary || batch !== undefined)) throw new Error("--summary and --batch require a current plan");
  const { sections, fields } = parsePlan(markdown);
  const { paths, current_scope: scope } = await checkedProject(root, !historical);
  let scopeId;
  if (historical) {
    scopeId = cleanTrackerCell(fields.get("Scope ID and input versions")?.value.split(/[\s;；,，]/)[0]);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(scopeId)) throw new Error("expected historical scope ID");
  } else {
    await planInputs(root, plan, fields, scope, paths.story_bible, sections.get("Story Bible batches").rows.size > 0,
      { requireMatch: true });
    scopeId = scope.scope_id;
  }
  const trackerMarkdown = await readFile(path.join(root, paths.audit_tracker), "utf8");
  const tracker = parseApprovalsMarkdown(trackerMarkdown);
  const index = await readJson(path.join(root, paths.backups, "index.json"));
  const used = new Set();
  let batches = 0;
  for (const [name, table] of sections) {
    if (name === "Finding actions") continue;
    for (const row of table.rows.values()) {
      verifyBatch(row, name, scopeId, tracker.approvals, index, used);
      batches += 1;
    }
  }
  if (!batches) throw new Error("expected at least one revision batch");
  const findings = sections.get("Finding actions").rows.size;
  if (historical) return { historical: true, records_valid: true, scope_id: scopeId, batches, findings };
  return {
    valid: true, batches, findings,
    ...(summary && { summary: summarizePlan(sections, trackerMarkdown) }),
    ...(batch !== undefined && { selection: selectBatch(sections, batch) }),
  };
}

async function readRegularFile(projectRoot, relative, label) {
  const root = await realpath(projectRoot);
  const file = path.join(root, relative);
  if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error(`expected a regular ${label} without symlinks`);
  return readFile(file);
}

export async function readRevisionPlan(projectRoot, plan) {
  if (!validateRelativePath(plan).valid) throw new Error("--plan requires a portable project-relative path");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readRegularFile(projectRoot, plan, "plan"));
}

export async function saveRevisionPlan(projectRoot, changes) {
  if (changes.refresh === undefined) throw new Error("--save requires --refresh");
  return withVerifiedProjectWriteLock(projectRoot, async (root, manifest) => {
    const source = await readRevisionPlan(root, changes.plan);
    const draft = patchRevisionPlan(source, changes);
    const relative = `.author-toolkit/revision-plan/${changes.planId}.md`;
    await verifyRevisionPlan(root, draft, { plan: relative });

    const target = path.join(root, relative);
    const directory = path.dirname(target);
    for (const [key, value] of Object.entries(manifest.paths)) {
      const registered = await realpath(path.resolve(root, value));
      if (registered === directory || isInsideRoot(registered, directory) || isInsideRoot(directory, registered)) {
        throw new Error(`revision-plan directory conflicts with ${key}: ${value}`);
      }
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if (await realpath(directory) !== directory) throw new Error("revision-plan path must not traverse symlinks");
    if ((await lstat(path.join(root, changes.plan))).nlink !== 1 || await readRevisionPlan(root, changes.plan) !== source) {
      throw new Error("source plan changed or has multiple links");
    }
    await createFileAtomic(target, draft);
    return { path: relative, sha256: sha256(draft) };
  });
}
