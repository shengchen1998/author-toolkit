import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { resolveProjectInput } from "./state-files.mjs";
import { trackerFindingHistory } from "./tracker-history.mjs";
import {
  TRACKER_STATUSES,
  cleanTrackerCell,
  splitTrackerRow,
  trackerFindingsTable,
  trackerReportPath,
  validateTrackerFindingIds,
  validateTrackerV3Markdown,
} from "./tracker.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

const FINDING_ID = /^[A-Z][A-Z0-9]*-[0-9]{3,}$/;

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

function trackerCell(value, code = false) {
  const text = String(value).trim();
  if (/[\r\n]/.test(text)) {
    throw argumentError(`a tracker cell must stay on one line: ${JSON.stringify(text)}`);
  }
  const encoded = code || /[|`]/.test(text) ? codeSpan(text) : text;
  const probe = splitTrackerRow(`| probe | ${encoded} | probe |`);
  if (!probe || probe.length !== 3 || cleanTrackerCell(probe[1]) !== text) {
    throw argumentError(`text cannot round-trip through a tracker cell: ${JSON.stringify(text)}`);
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

export function prepareFindingDecision(selection) {
  const findingId = selection.findingId;
  if (typeof findingId !== "string" || !FINDING_ID.test(findingId)) {
    throw argumentError("--finding-id must be an uppercase prefix with at least three digits");
  }
  const status = selection.status;
  if (!TRACKER_STATUSES.includes(status)) {
    throw argumentError(`--status must be one of ${TRACKER_STATUSES.join(", ")}`);
  }
  const reason = typeof selection.reason === "string" ? selection.reason.trim() : "";
  if (!reason) throw argumentError("--reason requires non-empty text");
  const updated = selection.updatedAt === undefined
    ? new Date().toISOString()
    : String(selection.updatedAt).trim();
  if (!Number.isFinite(Date.parse(updated))) {
    throw argumentError("--updated-at must be a parseable timestamp");
  }
  trackerCell(status);
  trackerCell(updated);
  trackerCell(reason);
  return { findingId, status, reason, updated, report: selection.report };
}

export function recordFindingDecision(markdown, decision) {
  const { findingId, status, reason, updated, report, bounded = false } = decision;
  const table = trackerFindingsTable(markdown);
  if (!table.columns) throw new Error(table.error);

  const { columns } = table;
  const row = table.rows.find((candidate) => cleanTrackerCell(candidate.cells[columns.id]) === findingId);
  if (!row) {
    if (bounded && trackerFindingHistory(markdown).some((entry) => entry.id === findingId)) {
      throw new Error(
        `finding ${findingId} exists only in the bounded-retention finding history; decide records an author decision on an active Findings row`,
      );
    }
    throw new Error(`finding ${findingId} is not in the Findings table`);
  }

  const lines = markdown.split(/\r?\n/);
  const line = lines[row.lineIndex];
  const spans = rowSpans(line);
  if (!spans || spans.length !== row.cells.length) {
    throw new Error(`cannot rewrite the tracker row for ${findingId} without changing other cells`);
  }

  const targets = [
    columns.status,
    columns.updated,
    columns.reason,
    ...(report === undefined ? [] : [columns.report]),
  ];
  if (new Set(targets).size !== targets.length) {
    throw new Error("Findings table resolves two decision columns to the same header cell");
  }

  const replacements = new Map([
    [columns.status, trackerCell(status)],
    [columns.updated, trackerCell(updated)],
    [columns.reason, trackerCell(reason)],
  ]);
  if (report !== undefined) replacements.set(columns.report, trackerCell(report, true));

  const expected = row.cells.map((cell) => cleanTrackerCell(cell));
  for (const [column, value] of replacements) {
    expected[column] = column === columns.report ? report : cleanTrackerCell(value);
  }

  let nextLine = line;
  for (const column of [...replacements.keys()].sort((left, right) => right - left)) {
    const [from, to] = spans[column];
    nextLine = `${nextLine.slice(0, from)} ${replacements.get(column)} ${nextLine.slice(to)}`;
  }

  const parsed = splitTrackerRow(nextLine);
  if (
    !parsed ||
    parsed.length !== row.cells.length ||
    parsed.some((cell, index) => cleanTrackerCell(cell) !== expected[index])
  ) {
    throw new Error(`cannot rewrite the tracker row for ${findingId} without changing other cells`);
  }
  const resultingReport = trackerReportPath(parsed[columns.report]);
  if (report !== undefined && resultingReport !== report) {
    throw new Error(`report path cannot round-trip through a tracker cell: ${report}`);
  }

  const start = lineStarts(markdown)[row.lineIndex];
  if (markdown.slice(start, start + line.length) !== line) {
    throw new Error(`cannot locate the tracker row for ${findingId}`);
  }
  return {
    markdown: `${markdown.slice(0, start)}${nextLine}${markdown.slice(start + line.length)}`,
    previous_status: cleanTrackerCell(row.cells[columns.status]).toLowerCase(),
    report: resultingReport,
  };
}

export async function decideFinding(selection, manifest) {
  const projectRoot = projectRootFromManifest(selection.manifest);
  const manifestText = await readFile(selection.manifest, "utf8");
  return withProjectWriteLock(selection.manifest, manifest, async () => {
    const recordedText = await readFile(selection.manifest, "utf8");
    const recordedManifest = JSON.parse(recordedText);
    if (
      !validateManifest(recordedManifest).valid ||
      recordedText !== manifestText ||
      JSON.stringify(recordedManifest) !== JSON.stringify(manifest)
    ) {
      throw new Error("project manifest changed before the finding decision; reread it before retrying");
    }
    const trackerPath = path.resolve(projectRoot, recordedManifest.paths.audit_tracker);
    const tracker = await readFile(trackerPath, "utf8");
    const trackerValidation = validateTrackerFindingIds(tracker);
    if (!trackerValidation.valid) throw new Error(trackerValidation.errors.map((error) => error.message).join("; "));

    let report;
    if (selection.report !== undefined) {
      const resolved = resolveProjectInput(projectRoot, selection.report);
      const reportsRoot = path.resolve(projectRoot, recordedManifest.paths.reports);
      if (path.dirname(resolved) !== reportsRoot && !path.dirname(resolved).startsWith(`${reportsRoot}${path.sep}`)) {
        throw new Error(`report must be beneath registered reports path: ${selection.report}`);
      }
      report = path.relative(projectRoot, resolved).replaceAll(path.sep, "/");
      if (!validateRelativePath(report).valid) {
        throw new Error(`report must be a portable project-relative path: ${selection.report}`);
      }
      const reportStat = await stat(resolved).catch(() => null);
      if (!reportStat?.isFile()) throw new Error(`report does not exist or is not a file: ${report}`);
    }

    const decision = recordFindingDecision(tracker, {
      findingId: selection.findingId,
      status: selection.status,
      reason: selection.reason,
      updated: selection.updated,
      report,
      bounded: recordedManifest.evidence_retention?.mode === "bounded",
    });
    const validation = await validateTrackerV3Markdown(decision.markdown, projectRoot);
    if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));

    const temporary = `${trackerPath}.${process.pid}.tmp`;
    try {
      await writeFile(temporary, decision.markdown, "utf8");
      if (await readFile(temporary, "utf8") !== decision.markdown) {
        throw new Error("temporary tracker verification failed");
      }
      await rename(temporary, trackerPath);
      if (await readFile(trackerPath, "utf8") !== decision.markdown) {
        throw new Error("published tracker verification failed");
      }
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }

    return {
      finding_id: selection.findingId,
      previous_status: decision.previous_status,
      status: selection.status,
      updated: selection.updated,
      report: decision.report,
      reason: selection.reason,
    };
  });
}
