#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  REPORT_STAGES,
  TRACKER_STATUSES,
  allocateFindingIds,
  decideFinding,
  decideFindingBatch,
  inspectFindings,
  prepareFindingDecision,
  previewStaleFindings,
  projectRootFromManifest,
  recordFindings,
  reportFindingIdentities,
  resolveProjectInput,
  reviewMatches,
  trackerFindingHistory,
  trackerFindingRows,
  validateManifest,
  validateRelativePath,
  validateTrackerFindingIds,
} from "./lib/index.mjs";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/findings.mjs inspect --manifest FILE --finding-id ID... [--json]
  node scripts/findings.mjs inspect --manifest FILE --status STATUS... [--stage STAGE] [--path PATH] [--offset N] [--json]
  node scripts/findings.mjs next-finding-id PREFIX --manifest FILE [--count N]
  node scripts/findings.mjs review-matches --manifest FILE --review-draft FILE --review-draft-sha256 HASH --review-draft-count N [--summary | --source-id ID ...] [--json]
  node scripts/findings.mjs record-findings --manifest FILE --report FILE...
  node scripts/findings.mjs decide --manifest FILE --finding-id ID --status STATUS --reason TEXT [--report PATH] [--updated-at TIMESTAMP]
  node scripts/findings.mjs decide-batch --manifest FILE --batch FILE|- [--json]
  node scripts/findings.mjs decide-batch --manifest FILE --preview-stale [--finding-id ID]... [--json]

JSON is the default output. The optional --json flag preserves it.

inspect reads tracker findings and linked observations without writing.
Repeat --finding-id for distinct IDs in request order, or repeat --status for
one or more of ${TRACKER_STATUSES.join(", ")} in tracker order.
Filter by report stage and exact project-relative location.file. Filtered
results show up to 12 rows. When omitted_count > 0 pass next_offset as the
zero-based --offset with the same filters. With --path, unlocated_count
counts rows without an observation. Omit --path to inspect those rows.
current_report is the tracker link. report names the observation or is null
when unavailable. observed_issues is null without a verified review trace.
Check author history, scope, inputs and dependencies separately.

review-matches is a read-only preview for the caller after independent review.
Pass the staged path (relative to the project root), digest and count unchanged.
Use one result throughout reconciliation of this draft. Rerun if the draft,
review mode, scope, manuscript versions, tracker, linked reports or author
decisions change or you cannot verify they are unchanged.
For each original observation it shows up to 12 tracker candidates and the
omitted_count. If a decision cites a clean report, report names the latest
registered observation and current_report names the decision's evidence.
Inspect unavailable and omitted_unavailable_count for missing observations.
--summary shows up to three leads per observation, including differing reviewer
issues and reasons for resolved, dismissed and deferred findings. Before assigning
a new ID with omitted_count > 0, replace --summary with --source-id ID. Repeat
for distinct provisional IDs to get all matches and full reasons in draft order.
Both views check the entire draft. Null observed_issues means the original trace is unavailable.
When assigning a new ID, give a comparisons reason in its source disposition
for each compare_if_new candidate, including those outside the summary.
Check the actual issue, text and decision in the linked reports.
Signals never assign IDs or decide whether to merge, reopen or exclude.

Allocate IDs from all tracker and immutable-report history. Record a complete
report batch under the shared write lock as one finding batch upsert, atomically
writing finding rows and audit run rows while preserving author decisions and
timestamps. New findings enter as open. Use decide for an explicit author decision
or a single invalidation, never for automatic inclusion in planning.

decide-batch --preview-stale reads open rows without writing. Select IDs or
inspect all open rows. Keep only affected undecided items from batch, verify
the prior reasons and add a reason for each before submitting with --batch.
The preview neither determines impact nor reserves versions.

decide-batch --batch takes a JSON array from a file or stdin (-). Submit only undecided
findings, once each. Match the exact project-relative Current report. Examples:
  [{"finding_id":"DIAG-001","status":"stale","report":"reports/old.md","reason":"EDIT-007 changed 1.md","expected_updated":"2026-01-17T18:00:00Z"}]
  [{"finding_id":"DIAG-001","status":"open","report":"reports/new.md"}]
stale requires open and expected_updated matching the reviewed Updated cell.
Only decide-batch can restore stale to open after ingestion.
Check same-issue recurrence and decision history first. Omit reason for open:
the CLI verifies the report and derives provenance from the locked row and inputs.
For local reuse include unit_id for the verified indexed unit. One tracker commit
precedes review brief and digest refresh. Never replay a committed batch.

decide updates one existing finding row under the same lock, changing only its Status,
Updated, and Decision or stale reason cells, plus its Current report when
--report is given. decide does not refresh the review brief, the navigation
cache, or session notes. Relative --report paths resolve against the manifest's
project root; absolute paths are preserved.`);
}

function options(args, operation) {
  const result = { reports: [] };
  const reviewFlags = {
    "--review-draft": "reviewDraftFile",
    "--review-draft-sha256": "reviewDraftSha256",
    "--review-draft-count": "reviewDraftCount",
  };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--json") continue;
    const hasValue = args[index + 1] && args[index + 1] !== "--json" &&
      !(operation === "decide-batch" && args[index + 1].startsWith("--"));
    if (operation === "inspect") {
      const flag = args[index];
      if (!hasValue || args[index + 1].startsWith("--")) throw argumentError(`missing value for ${flag}`);
      const value = args[++index];
      if (flag === "--finding-id" || flag === "--status") {
        const values = result[flag === "--finding-id" ? "findingIds" : "statuses"] ??= [];
        if (values.includes(value)) throw argumentError(`duplicate ${flag}: ${value}`);
        values.push(value);
      } else if (flag === "--manifest" && !result.manifest) result.manifest = path.resolve(value);
      else if (flag === "--stage" && !result.stage && REPORT_STAGES.includes(value)) result.stage = value;
      else if (flag === "--path" && !result.file && validateRelativePath(value).valid) result.file = value;
      else if (flag === "--offset" && result.offset === undefined && /^(0|[1-9]\d*)$/.test(value) &&
          Number.isSafeInteger(Number(value))) result.offset = Number(value);
      else throw argumentError(`unknown, duplicate or invalid inspect argument: ${flag} ${value}`);
    } else if (args[index] === "--manifest" && hasValue) result.manifest = path.resolve(args[++index]);
    else if (operation === "review-matches") {
      const flag = args[index];
      if (flag === "--summary" && !result.summary) {
        result.summary = true;
        continue;
      }
      if (flag === "--source-id" && hasValue && !args[index + 1].startsWith("--")) {
        const id = args[++index];
        result.sourceIds ??= [];
        if (result.sourceIds.includes(id)) throw argumentError(`duplicate --source-id: ${id}`);
        result.sourceIds.push(id);
        continue;
      }
      if (!Object.hasOwn(reviewFlags, flag) || !hasValue || args[index + 1].startsWith("--") || result[reviewFlags[flag]] !== undefined) {
        throw argumentError(`Unknown, duplicate or incomplete review-matches argument: ${flag}`);
      }
      result[reviewFlags[flag]] = args[++index];
    } else if (operation === "decide-batch" && args[index] === "--preview-stale" && !result.previewStale) {
      result.previewStale = true;
    } else if (operation === "decide-batch" && args[index] === "--finding-id" && hasValue) {
      (result.findingIds ??= []).push(args[++index]);
    } else if (args[index] === "--count" && hasValue) result.count = Number(args[++index]);
    else if (args[index] === "--report" && hasValue) result.reports.push(args[++index]);
    else if (args[index] === "--finding-id" && hasValue) result.findingId = args[++index];
    else if (args[index] === "--status" && hasValue) result.status = args[++index];
    else if (args[index] === "--reason" && hasValue) result.reason = args[++index];
    else if (args[index] === "--updated-at" && hasValue) result.updatedAt = args[++index];
    else if (args[index] === "--batch" && hasValue && result.batch === undefined) result.batch = args[++index];
    else {
      throw argumentError(`Unknown or incomplete argument: ${args[index]}`);
    }
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
    return;
  }
  const operation = args.shift();
  if (operation?.startsWith("-")) {
    console.error("Put the subcommand before options, e.g. node scripts/findings.mjs decide-batch --manifest FILE --preview-stale");
    process.exitCode = 2;
    return;
  }
  const prefix = operation === "next-finding-id" ? args.shift() : undefined;
  const selection = options(args, operation);
  if (!selection.manifest || !["inspect", "next-finding-id", "review-matches", "record-findings", "decide", "decide-batch"].includes(operation)) {
    throw argumentError("expected inspect, next-finding-id PREFIX, review-matches, record-findings, decide or decide-batch, plus --manifest FILE");
  }
  const decisionFlags = ["findingId", "status", "reason", "updatedAt"]
    .filter((name) => selection[name] !== undefined);
  if (operation === "inspect") {
    if (selection.findingIds) {
      if (selection.statuses || selection.stage || selection.file || selection.offset !== undefined) {
        throw argumentError("choose --finding-id or --status with filters");
      }
      if (selection.findingIds.some((id) => !/^[A-Z][A-Z0-9]*-[0-9]{3,}$/.test(id))) {
        throw argumentError("--finding-id must be an uppercase prefix with at least three digits");
      }
    } else if (!selection.statuses || selection.statuses.some((status) => !TRACKER_STATUSES.includes(status))) {
      throw argumentError(`inspect requires --finding-id or --status (${TRACKER_STATUSES.join(", ")})`);
    }
  } else if (operation === "review-matches") {
    if (selection.summary && selection.sourceIds) throw argumentError("choose --summary or --source-id ID");
    if (!selection.reviewDraftFile || !selection.reviewDraftSha256 || !/^(0|[1-9]\d*)$/.test(selection.reviewDraftCount) ||
        !Number.isSafeInteger(Number(selection.reviewDraftCount))) {
      throw argumentError("review-matches requires --review-draft FILE --review-draft-sha256 HASH --review-draft-count N");
    }
    selection.reviewDraftCount = Number(selection.reviewDraftCount);
  } else if (operation === "decide-batch") {
    if (selection.reports.length || selection.count !== undefined || decisionFlags.length ||
        (selection.previewStale ? selection.batch !== undefined : !selection.batch || selection.findingIds)) {
      throw argumentError("decide-batch requires --batch FILE|- or --preview-stale [--finding-id ID]...");
    }
  } else if (selection.batch !== undefined) {
    throw argumentError("--batch is only valid for decide-batch");
  } else if (operation === "next-finding-id") {
    if (!prefix || !/^[A-Z][A-Z0-9]*$/.test(prefix) || selection.reports.length > 0 || decisionFlags.length > 0) {
      throw argumentError("next-finding-id requires one uppercase PREFIX and no --report or decision flags");
    }
    if (!Number.isInteger(selection.count ?? 1) || (selection.count ?? 1) < 1) throw argumentError("count must be a positive integer");
  } else if (operation === "record-findings") {
    if (selection.reports.length === 0 || selection.count !== undefined || decisionFlags.length > 0) {
      throw argumentError("record-findings requires at least one --report and no --count or decision flags");
    }
  } else if (selection.count !== undefined || selection.reports.length > 1) {
    throw argumentError("decide accepts at most one --report and no --count");
  }
  const decision = operation === "decide"
    ? prepareFindingDecision({ ...selection, report: selection.reports[0] })
    : undefined;

  const projectRoot = projectRootFromManifest(selection.manifest);
  const manifest = JSON.parse(await readFile(selection.manifest, "utf8"));
  if (!validateManifest(manifest).valid) {
    throw new Error("findings tools require a valid v3.1 project manifest");
  }
  selection.reports = selection.reports.map((report) => resolveProjectInput(projectRoot, report));
  if (operation === "inspect") {
    console.log(JSON.stringify(await inspectFindings(selection, manifest), null, 2));
    return;
  }
  if (operation === "review-matches") {
    console.log(JSON.stringify(await reviewMatches(selection, manifest), null, selection.summary ? 0 : 2));
    return;
  }
  if (operation === "decide-batch") {
    if (selection.previewStale) {
      console.log(JSON.stringify(await previewStaleFindings(selection, manifest), null, 2));
      return;
    }
    const input = selection.batch === "-" ? await text(process.stdin)
      : await readFile(resolveProjectInput(projectRoot, selection.batch), "utf8");
    try {
      selection.batch = JSON.parse(input);
    } catch (error) {
      throw argumentError(`invalid --batch JSON: ${error.message}`);
    }
    const result = await decideFindingBatch(selection, manifest);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (operation === "next-finding-id") {
    const trackerPath = path.resolve(projectRoot, manifest.paths.audit_tracker);
    const tracker = await readFile(trackerPath, "utf8");
    const trackerValidation = validateTrackerFindingIds(tracker);
    if (!trackerValidation.valid) throw new Error(trackerValidation.errors.map((error) => error.message).join("; "));
    const history = await reportFindingIdentities(projectRoot, manifest.paths.reports);
    const bounded = manifest.evidence_retention?.mode === "bounded";
    const occupied = [
      ...trackerFindingRows(tracker).map((row) => row.id),
      ...history.flatMap((report) => report.envelope.findings.map((finding) => finding.id)),
      ...(bounded ? trackerFindingHistory(tracker).map((finding) => finding.id) : []),
    ];
    console.log(JSON.stringify({ ids: allocateFindingIds(prefix, occupied, selection.count ?? 1) }, null, 2));
    return;
  }
  if (operation === "decide") {
    const result = await decideFinding({
      manifest: selection.manifest,
      findingId: decision.findingId,
      status: decision.status,
      reason: decision.reason,
      updated: decision.updated,
      report: selection.reports[0],
    }, manifest);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const result = await recordFindings(selection, manifest);
  console.log(JSON.stringify(result, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
