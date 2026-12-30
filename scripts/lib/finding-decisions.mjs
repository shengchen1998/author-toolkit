import { randomUUID } from "node:crypto";
import { readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { currentInputs, inspectCoverage } from "./coverage-index.mjs";
import { prepareProjectDigest, publishProjectDigest } from "./digest.mjs";
import { readReportFindings } from "./findings.mjs";
import { validateManifest } from "./manifest.mjs";
import { reportEvidenceValue } from "./markdown.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { inspectManifestValue } from "./project-inspection.mjs";
import { assertRegularFile } from "./report-inputs.mjs";
import { prepareReviewBrief, publishReviewBrief } from "./review-brief.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { trackerAuditRunRows } from "./state-drift.mjs";
import { resolveProjectInput } from "./state-files.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";
import { trackerFindingHistory } from "./tracker-history.mjs";
import {
  TRACKER_STATUSES,
  cleanTrackerCell,
  splitTrackerRow,
  trackerFindingRows,
  trackerFindingsTable,
  trackerReportPath,
  validateTrackerFindingIds,
  validateTrackerMarkdown,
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

function rewriteRow(line, row, columns, { findingId, status, reason, updated, report }) {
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

  return {
    line: nextLine,
    previous_status: cleanTrackerCell(row.cells[columns.status]).toLowerCase(),
    report: resultingReport,
  };
}

function recordDecisions(markdown, decisions, bounded) {
  const { columns, rows, error } = trackerFindingsTable(markdown);
  if (!columns) throw new Error(error);
  const byId = new Map(rows.map((row) => [cleanTrackerCell(row.cells[columns.id]), row]));
  const lines = markdown.split(/(\r?\n)/);
  const results = [];
  for (const decision of decisions) {
    const { findingId, status, updated, reason } = decision;
    const row = byId.get(findingId);
    if (!row) {
      if (bounded && trackerFindingHistory(markdown).some((entry) => entry.id === findingId)) {
        throw new Error(`finding ${findingId} exists only in the bounded-retention finding history; decide records an author decision on an active Findings row`);
      }
      throw new Error(`finding ${findingId} is not in the Findings table`);
    }
    const index = row.lineIndex * 2;
    const { line, previous_status, report } = rewriteRow(lines[index], row, columns, decision);
    lines[index] = line;
    results.push({
      finding_id: findingId, previous_status, status, updated, report, reason,
      ...(decision.priorReason === undefined ? {} : { previous_reason: decision.priorReason }),
    });
  }
  return { markdown: lines.join(""), results };
}

export function recordFindingDecision(markdown, decision) {
  const { markdown: next, results: [row] } = recordDecisions(markdown, [decision], decision.bounded);
  if (row.previous_status === "stale" && ["open", "stale"].includes(row.status)) {
    throw new Error("preserve the recorded stale reason; use decide-batch to revalidate a stale finding");
  }
  if (row.status === "stale" && row.previous_status !== "open") {
    throw new Error("only undecided open findings may become stale");
  }
  return { markdown: next, previous_status: row.previous_status, report: row.report };
}

async function updateTracker(selection, manifest, prepare) {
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
    await assertRegularFile(projectRoot, trackerPath);
    const tracker = await readFile(trackerPath, "utf8");
    const trackerValidation = validateTrackerFindingIds(tracker);
    if (!trackerValidation.valid) throw new Error(trackerValidation.errors.map((error) => error.message).join("; "));

    const decision = await prepare(projectRoot, tracker);
    const validation = await validateTrackerV3Markdown(decision.markdown, projectRoot);
    if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));

    const temporary = `${trackerPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, decision.markdown, { encoding: "utf8", flag: "wx" });
      if (await readFile(temporary, "utf8") !== decision.markdown) {
        throw new Error("temporary tracker verification failed");
      }
      if (await readFile(trackerPath, "utf8") !== tracker || await readFile(selection.manifest, "utf8") !== manifestText) {
        throw new Error("project changed before tracker publication");
      }
      await rename(temporary, trackerPath);
      if (await readFile(trackerPath, "utf8") !== decision.markdown) {
        throw new Error("published tracker verification failed");
      }
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }

    return decision.afterCommit();
  });
}

export async function decideFinding(selection, manifest) {
  return updateTracker(selection, manifest, async (projectRoot, tracker) => {
    let report;
    if (selection.report !== undefined) {
      const resolved = resolveProjectInput(projectRoot, selection.report);
      const reportsRoot = path.resolve(projectRoot, manifest.paths.reports);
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
      bounded: manifest.evidence_retention?.mode === "bounded",
    });
    return {
      markdown: decision.markdown,
      afterCommit: () => ({
        finding_id: selection.findingId,
        previous_status: decision.previous_status,
        status: selection.status,
        updated: selection.updated,
        report: decision.report,
        reason: selection.reason,
      }),
    };
  });
}

// Snapshot tracker cells only. The caller selects affected evidence and supplies
// reasons. The locked batch still checks each report and the reviewed versions.
export async function previewStaleFindings({ manifest: manifestPath, findingIds }, manifest) {
  if (findingIds && (findingIds.some((id) => !FINDING_ID.test(id)) || new Set(findingIds).size !== findingIds.length)) {
    throw argumentError("expected distinct --finding-id values with an uppercase prefix and at least three digits");
  }
  const root = projectRootFromManifest(manifestPath);
  const file = path.resolve(root, manifest.paths.audit_tracker);
  await assertRegularFile(root, file);
  const tracker = await readFile(file, "utf8");
  const validation = await validateTrackerMarkdown(tracker, root);
  if (!validation.valid) throw new Error(validation.errors.map((error) => error.message).join("; "));
  const open = new Map(trackerFindingRows(tracker).filter((row) => row.status.toLowerCase() === "open")
    .map((row) => [row.id, row]));
  const batch = [];
  const previous_reasons = {};
  for (const id of findingIds ?? open.keys()) {
    const row = open.get(id);
    if (!row) throw new Error(`${id}: expected an existing open finding`);
    const report = trackerReportPath(row.report);
    if (!isInsideRoot(path.resolve(root, manifest.paths.reports), path.resolve(root, report))) {
      throw new Error(`report must be beneath registered reports path: ${report}`);
    }
    batch.push({ finding_id: id, status: "stale", report, expected_updated: row.updated });
    previous_reasons[id] = row.reason;
  }
  return { batch, previous_reasons };
}

function validateBatch(batch) {
  if (!Array.isArray(batch) || !batch.length) throw argumentError("--batch requires a non-empty JSON array");
  const ids = new Set();
  for (const [index, item] of batch.entries()) {
    if (typeof item?.finding_id !== "string" || !FINDING_ID.test(item.finding_id) ||
        !["open", "stale"].includes(item.status) || !validateRelativePath(item.report).valid) {
      throw argumentError(`batch[${index}] requires finding_id, status (open or stale) and a project-relative report`);
    }
    if (ids.has(item.finding_id)) throw argumentError(`duplicate finding ID: ${item.finding_id}`);
    ids.add(item.finding_id);
    const fields = ["finding_id", "status", "report",
      ...(item.status === "stale" ? ["reason", "expected_updated"] : ["unit_id"])];
    for (const key of Object.keys(item)) {
      if (!fields.includes(key)) throw argumentError(`batch[${index}]: unexpected ${key} for ${item.status}`);
    }
    if (item.status === "stale" && (typeof item.reason !== "string" || !item.reason.trim())) {
      throw argumentError(`batch[${index}]: stale requires a reason`);
    }
    if (item.status === "stale" && (typeof item.expected_updated !== "string" || !item.expected_updated)) {
      throw argumentError(`batch[${index}]: stale requires expected_updated from the reviewed row`);
    }
    if (item.unit_id !== undefined && (typeof item.unit_id !== "string" || !item.unit_id.trim())) {
      throw argumentError(`batch[${index}]: expected a coverage unit ID`);
    }
  }
}

async function evidenceDecisions(projectRoot, manifest, tracker, batch) {
  const scope = manifest.current_scope;
  const reportsRoot = path.resolve(projectRoot, manifest.paths.reports);
  const rows = new Map(trackerFindingRows(tracker).map((row) => [row.id, row]));
  const runs = new Map(trackerAuditRunRows(tracker).map((row) => [row.report, row]));
  const versions = new Map(scope.files.map((file) => [file.path, file.sha256]));
  const reports = new Map();
  const coverage = new Map();
  const verify = currentInputs(projectRoot, manifest);
  const updated = new Date().toISOString();
  const decisions = [];
  for (const { finding_id: id, status, report, reason, unit_id: unitId, expected_updated: expectedUpdated } of batch) {
    const row = rows.get(id);
    const expected = status === "open" ? "stale" : "open";
    if (!row || row.status.toLowerCase() !== expected || trackerReportPath(row.report) !== report) {
      throw new Error(`${id}: expected an existing ${expected} finding with Current report ${report}`);
    }
    // Accepting an issue for later work can leave both status and report unchanged.
    if (status === "stale" && row.updated !== expectedUpdated) {
      throw new Error(`${id}: Updated changed, recheck the author's decisions`);
    }
    if (!reports.has(report)) {
      const source = path.resolve(projectRoot, report);
      if (!isInsideRoot(reportsRoot, source)) throw new Error(`report must be beneath registered reports path: ${report}`);
      await assertRegularFile(reportsRoot, source);
      const { envelope } = await readReportFindings(source, projectRoot);
      const scopeId = reportEvidenceValue(envelope.engine.notes, "scope_id");
      const run = runs.get(report);
      const scopes = [...envelope.engine.notes.matchAll(/(?:^|[;\s])scope_id=([^;\s]*)/g)];
      if (run?.stage !== envelope.stage || run.scope !== scopeId || scopes.some((match) => match[1] !== scopeId)) {
        throw new Error(`expected a matching Audit runs entry: ${report}`);
      }
      reports.set(report, { envelope, scopeId });
    }
    const { envelope, scopeId } = reports.get(report);
    const finding = envelope.findings.find((entry) => entry.id === id);
    if (!finding || finding.audit !== row.audit || envelope.stage !== row.stage) {
      throw new Error(`${id}: report must contain the same finding ID, audit and stage`);
    }
    const file = finding.location.file;
    const input = envelope.inputs.find((entry) => entry.path === file);
    const source = `${scopeId} ${report} ${file}${input ? ` ${input.version_type}=${input.version}` : ""}`;
    if (status === "stale") {
      // Ingestion can replace Current report before the next revalidation.
      decisions.push({ findingId: id, status, updated, reason: `${reason.trim()} [${source}]`, priorReason: row.reason });
      continue;
    }

    if (!versions.has(file) || input?.version_type !== "sha256" || input.version.toLowerCase() !== versions.get(file) ||
        reportEvidenceValue(envelope.engine.notes, "operation_coverage") === "skipped") {
      throw new Error(`${id}: missing current in-scope manuscript input for ${file}`);
    }
    if (unitId) {
      if (!coverage.has(row.stage)) {
        const inspection = await inspectCoverage({ projectRoot, manifest, operation: row.stage });
        coverage.set(row.stage, inspection.usable);
      }
      if (!coverage.get(row.stage).some((unit) =>
        unit.unit_id === unitId && unit.source_report === report && unit.paths.includes(file))) {
        throw new Error(`${id}: no matching reusable coverage unit ${unitId} for ${file}`);
      }
    } else {
      if (scopeId !== scope.scope_id) throw new Error(`${id}: report scope_id must match the confirmed scope`);
      await verify(envelope);
    }
    const evidence = unitId ? `${source} unit=${unitId} target=${scope.scope_id}` : source;
    decisions.push({
      findingId: id, status, updated,
      reason: manifest.language.startsWith("zh")
        ? `复验 [${evidence}]，原失效记录（${row.updated}）${row.reason}`
        : `Revalidated [${evidence}] after stale (${row.updated}) ${row.reason}`,
    });
  }
  return decisions;
}

export async function decideFindingBatch(selection, manifest) {
  validateBatch(selection.batch);
  return updateTracker(selection, manifest, async (projectRoot, tracker) => {
    const scope = manifest.current_scope;
    if (scope?.status !== "confirmed") throw new Error("decide-batch requires a confirmed current scope");
    const inspection = await inspectManifestValue(manifest, selection.manifest, {
      scopeId: scope.scope_id, exactInventory: true,
    });
    if (!inspection.valid) {
      throw new Error(inspection.checks.flatMap((check) => check.errors.map((error) => error.message)).join("; "));
    }
    const briefPath = path.posix.join(manifest.paths.reports, "review_brief.md");
    const briefFile = path.resolve(projectRoot, briefPath);
    const root = await realpath(projectRoot);
    const reports = await realpath(path.dirname(briefFile));
    const protectedFiles = await Promise.all([manifest.paths.audit_tracker, manifest.paths.story_bible]
      .map((file) => realpath(path.resolve(projectRoot, file))));
    const targets = [path.join(reports, "review_brief.md"), path.join(root, "PROJECT_STATE.md")];
    if (!isInsideRoot(root, reports) || protectedFiles.some((file) => targets.includes(file))) {
      throw new Error("unsafe review brief or navigation cache destination");
    }
    const decisions = await evidenceDecisions(projectRoot, manifest, tracker, selection.batch);
    const { markdown, results } = recordDecisions(tracker, decisions);
    const brief = await prepareReviewBrief(markdown, manifest.paths.audit_tracker, briefFile);
    const digest = await prepareProjectDigest(projectRoot, inspection, markdown);
    return {
      markdown,
      async afterCommit() {
        try {
          await publishReviewBrief(briefFile, brief);
          await publishProjectDigest(projectRoot, digest);
        } catch (error) {
          throw new Error(`tracker committed; refresh review brief and digest without replaying the batch: ${error.message}`);
        }
        return {
          valid: true, results, review_brief: { path: briefPath, reused: brief.reused ?? false },
          digest: { path: "PROJECT_STATE.md", refreshed: true },
        };
      },
    };
  });
}
