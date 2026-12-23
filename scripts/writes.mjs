#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  allocateApprovalIds,
  completeWrite,
  explainBackupIndex,
  prepareApprovalRecord,
  prepareStageBaseline,
  projectRootFromManifest,
  reconcileExecutions,
  recordApproval,
  recordBackup,
  recordExecution,
  resolveProjectInput,
  stageBaseline,
  validateManifest,
} from "./lib/index.mjs";
import { readJson } from "./lib/state-files.mjs";
import { withProjectWriteLock } from "./lib/write-lock.mjs";

const OPERATIONS = [
  "next-approval-id",
  "record-approval",
  "stage-baseline",
  "record-backup",
  "complete-write",
  "record-execution",
  "check-index",
  "reconcile-executions",
];

const SINGLE_VALUE_OPTIONS = {
  "--manifest": "manifest",
  "--count": "count",
  "--operation": "operation",
  "--scope-id": "scopeId",
  "--approval-id": "approvalId",
  "--batch": "batch",
  "--backup-id": "backupId",
  "--recorded-at": "recordedAt",
  "--commit": "commit",
  "--type": "type",
  "--reason": "reason",
  "--status": "status",
  "--updated-at": "updatedAt",
  "--proposal": "proposal",
  "--confirmation": "confirmation",
  "--target": "target",
  "--content-out": "contentOut",
  "--batch-out": "batchOut",
};

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/writes.mjs next-approval-id PREFIX --manifest FILE [--count N]
  node scripts/writes.mjs record-approval --manifest FILE --approval-id ID
    --type TYPE --operation ID --scope-id ID --path PATH [--path PATH]...
    --reason TEXT [--status approved|deferred|cancelled|superseded]
    [--supersede ID]... [--updated-at TIMESTAMP]
  node scripts/writes.mjs stage-baseline --manifest FILE --proposal PATH
    --confirmation TEXT [--target PATH] [--approval-id ID] [--updated-at TIMESTAMP]
    [--content-out PATH] [--batch-out PATH]
  node scripts/writes.mjs record-backup --manifest FILE --operation ID
    --scope-id ID --approval-id ID --batch FILE [--backup-id ID]
    [--recorded-at TIMESTAMP]
  node scripts/writes.mjs complete-write --manifest FILE --operation ID
    --scope-id ID --approval-id ID --batch FILE [--commit FILE]
    [--recorded-at TIMESTAMP] [--cleanup-inputs] [--verify] [--propose-scope]
  node scripts/writes.mjs record-execution --manifest FILE --evidence FILE
    [--recorded-at TIMESTAMP]
  node scripts/writes.mjs check-index --manifest FILE --explain
  node scripts/writes.mjs reconcile-executions --manifest FILE --evidence FILE...
    [--write] [--recorded-at TIMESTAMP]

next-approval-id is read-only (without acquiring the write lock) and allocates
consecutive unused approval IDs for an uppercase PREFIX from the tracker's
Approvals table. record-approval validates and atomically appends one approval
row to the tracker's Approvals table under the shared write lock, marking any
named --supersede approval rows superseded and updating only their Status and
Updated cells. stage-baseline is read-only with respect to authoritative project
state (without acquiring the write lock): it validates the confirmed current
scope, proposed draft-baseline file, target existence/hash, and unused approval
ID, transforms and validates the confirmed baseline Markdown, and atomically
writes only the staged confirmed content and a reusable publication batch JSON
strictly inside <project-root>/.author-toolkit/.tmp/ for subsequent
record-approval, record-backup, and complete-write --verify --cleanup-inputs.
Omitting --approval-id allocates the next unused EDIT-NNN ID and omitting
--updated-at uses the current UTC timestamp. stage-baseline automatically
formats the appended history entry as
"- <updated_at> (<approval_id>): <confirmation>", so do not repeat the
timestamp or approval ID in --confirmation.
Each backup batch file entry requires path, action, and
input_sha256, and may also include optional publication fields (content,
content_file, output_sha256) so one publication batch JSON can be reused for
both record-backup and complete-write. complete-write accepts either inline
UTF-8 content with output_sha256 or, for non-delete actions, content_file
instead of content with an optional output_sha256; delete requires null
output_sha256 and content and rejects content_file. It publishes each file
through a verified temporary sibling, preserves execution evidence, and appends
its receipt in one invocation. An optional creation commit journal records
written and verified transitions and remains in_progress for story-state and
scope publication. Multiple files are coordinated, not one filesystem
transaction. Evidence follows execution-evidence-schema.json. Backup refuses
every new edit batch while any unverified approval remains. Reconciliation is a
dry run unless --write is present; rejected evidence never creates a receipt.
check-index --explain is read-only and explains backup and approval identity
differences without selecting a historical repair or changing project state.
--cleanup-inputs is accepted only by complete-write; it removes --batch and any
referenced content_file inputs only after successful publication and receipt
recording, and only when each is a regular non-symlink file inside
<project-root>/.author-toolkit/.tmp/. Current scope exclusions are retained.
--verify is accepted only by complete-write; after publication and receipt
recording, it runs post-write project validation and the strict scoped
execution-gate check, attaches a structured verification object to JSON output,
and exits 1 when verification fails while still printing the complete JSON.
--propose-scope requires complete-write --verify without --commit. For modify-only
chapter-revision, prose or ai-cleanup batches in the matching confirmed scope,
it records a proposed scope from verified receipt hashes. Inspect scope_proposal;
run record-scope.mjs --confirm only after explicit author confirmation. Retries
only check the scope. Failed proposals retain temporary inputs and exit 1.
Relative --batch and --commit paths resolve against the manifest's project
root; absolute paths are preserved.`);
}

function options(args) {
  const result = { evidence: [], paths: [], supersede: [] };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--write") result.write = true;
    else if (argument === "--explain") result.explain = true;
    else if (argument === "--cleanup-inputs") result.cleanupInputs = true;
    else if (argument === "--verify") result.verify = true;
    else if (argument === "--propose-scope") result.proposeScope = true;
    else if (["--evidence", "--path", "--supersede"].includes(argument) && index + 1 < args.length) {
      const value = args[++index];
      const key = { "--evidence": "evidence", "--path": "paths", "--supersede": "supersede" }[argument];
      result[key].push(value);
    } else if (Object.hasOwn(SINGLE_VALUE_OPTIONS, argument) && index + 1 < args.length) {
      const key = SINGLE_VALUE_OPTIONS[argument];
      if (result[key] !== undefined) throw argumentError(`Duplicate argument: ${argument}`);
      result[key] = args[++index];
    } else throw argumentError(`Unknown or incomplete argument: ${argument}`);
  }
  return result;
}

function hasApprovalOnlyFlags(selection) {
  return (
    selection.type !== undefined ||
    selection.paths.length > 0 ||
    selection.reason !== undefined ||
    selection.status !== undefined ||
    selection.supersede.length > 0 ||
    selection.updatedAt !== undefined
  );
}

function hasStageBaselineOnlyFlags(selection) {
  return (
    selection.proposal !== undefined ||
    selection.confirmation !== undefined ||
    selection.target !== undefined ||
    selection.contentOut !== undefined ||
    selection.batchOut !== undefined
  );
}

function validateArguments(operation, selection) {
  if (!selection.manifest || !OPERATIONS.includes(operation)) {
    throw argumentError(
      "expected next-approval-id PREFIX, record-approval, stage-baseline, record-backup, complete-write, record-execution, check-index, or reconcile-executions, plus --manifest FILE",
    );
  }
  if (selection.cleanupInputs && operation !== "complete-write") {
    throw argumentError(`${operation} does not accept --cleanup-inputs`);
  }
  if (selection.proposeScope && (operation !== "complete-write" || !selection.verify || selection.commit !== undefined)) {
    throw argumentError("--propose-scope requires complete-write --verify without --commit");
  }
  if (selection.verify && operation !== "complete-write") {
    throw argumentError(`${operation} does not accept --verify`);
  }
  if (hasStageBaselineOnlyFlags(selection) && operation !== "stage-baseline") {
    throw argumentError(
      `${operation} does not accept --proposal, --confirmation, --target, --content-out, or --batch-out`,
    );
  }
  if (operation === "next-approval-id") {
    if (typeof selection.prefix !== "string" || !/^[A-Z][A-Z0-9]*$/.test(selection.prefix)) {
      throw argumentError("next-approval-id requires an uppercase PREFIX");
    }
    if (
      hasApprovalOnlyFlags(selection) ||
      selection.operation !== undefined ||
      selection.scopeId !== undefined ||
      selection.approvalId !== undefined ||
      selection.batch !== undefined ||
      selection.backupId !== undefined ||
      selection.commit !== undefined ||
      selection.recordedAt !== undefined ||
      selection.evidence.length > 0 ||
      selection.write ||
      selection.explain
    ) {
      throw argumentError("next-approval-id accepts only PREFIX, --manifest FILE, and optional --count N");
    }
    if (selection.count !== undefined) {
      if (!/^[1-9][0-9]*$/.test(selection.count) || !Number.isSafeInteger(Number(selection.count))) {
        throw argumentError("--count must be a positive integer");
      }
      selection.count = Number(selection.count);
    } else {
      selection.count = 1;
    }
    return null;
  }
  if (selection.count !== undefined) {
    throw argumentError(`${operation} does not accept --count`);
  }
  if (operation === "record-approval") {
    if (
      selection.batch !== undefined ||
      selection.backupId !== undefined ||
      selection.commit !== undefined ||
      selection.evidence.length > 0 ||
      selection.write ||
      selection.explain ||
      selection.recordedAt !== undefined
    ) {
      throw argumentError(
        "record-approval does not accept --batch, --backup-id, --commit, --evidence, --write, --explain, or --recorded-at",
      );
    }
    return prepareApprovalRecord(selection);
  }
  if (operation === "stage-baseline") {
    if (
      selection.type !== undefined ||
      selection.paths.length > 0 ||
      selection.reason !== undefined ||
      selection.status !== undefined ||
      selection.supersede.length > 0 ||
      selection.operation !== undefined ||
      selection.scopeId !== undefined ||
      selection.batch !== undefined ||
      selection.backupId !== undefined ||
      selection.commit !== undefined ||
      selection.recordedAt !== undefined ||
      selection.evidence.length > 0 ||
      selection.write ||
      selection.explain
    ) {
      throw argumentError(
        "stage-baseline accepts only --manifest, --proposal, --confirmation, and optional --target, --approval-id, --updated-at, --content-out, --batch-out",
      );
    }
    return prepareStageBaseline(selection);
  }
  if (hasApprovalOnlyFlags(selection)) {
    throw argumentError(`${operation} does not accept --type, --path, --reason, --status, --supersede, or --updated-at`);
  }
  if (operation === "check-index") {
    if (
      !selection.explain ||
      selection.operation !== undefined ||
      selection.scopeId !== undefined ||
      selection.approvalId !== undefined ||
      selection.batch !== undefined ||
      selection.backupId !== undefined ||
      selection.commit !== undefined ||
      selection.write ||
      selection.evidence.length > 0
    ) {
      throw argumentError("check-index requires --explain and no write or batch-selection arguments");
    }
    if (selection.recordedAt !== undefined && !Number.isFinite(Date.parse(selection.recordedAt))) {
      throw argumentError("--recorded-at must be a valid timestamp");
    }
    return null;
  }
  if (selection.explain) throw argumentError(`${operation} does not accept --explain`);
  selection.recordedAt ??= new Date().toISOString();
  if (!Number.isFinite(Date.parse(selection.recordedAt))) {
    throw argumentError("--recorded-at must be a valid timestamp");
  }
  if (operation === "record-backup") {
    if (
      !selection.operation ||
      !selection.scopeId ||
      !selection.approvalId ||
      !selection.batch ||
      selection.evidence.length > 0 ||
      selection.write ||
      selection.commit !== undefined
    ) {
      throw argumentError("record-backup requires operation, scope, approval, and one batch, without evidence, --commit, or --write");
    }
    if (selection.backupId !== undefined && !selection.backupId) {
      throw argumentError("--backup-id requires a non-empty value");
    }
    return null;
  }
  if (operation === "complete-write") {
    if (
      !selection.operation ||
      !selection.scopeId ||
      !selection.approvalId ||
      !selection.batch ||
      selection.evidence.length > 0 ||
      selection.write ||
      selection.backupId !== undefined
    ) {
      throw argumentError("complete-write requires operation, scope, approval, and one publication batch");
    }
    if (selection.commit !== undefined && !selection.commit) {
      throw argumentError("--commit requires a non-empty path");
    }
    return null;
  }
  if (
    selection.evidence.length === 0 ||
    selection.evidence.some((value) => !value) ||
    selection.operation !== undefined ||
    selection.scopeId !== undefined ||
    selection.approvalId !== undefined ||
    selection.batch !== undefined ||
    selection.backupId !== undefined ||
    selection.commit !== undefined
  ) {
    throw argumentError(`${operation} requires non-empty evidence and no batch-selection arguments`);
  }
  if (operation === "record-execution") {
    if (selection.evidence.length !== 1 || selection.write) {
      throw argumentError("record-execution requires exactly one evidence file and no --write");
    }
  }
  return null;
}

async function execute(operation, selection) {
  if (operation === "check-index") {
    const manifest = await readJson(selection.manifest);
    return explainBackupIndex(manifest, selection.manifest);
  }
  if (operation === "record-backup") {
    const batch = await readJson(path.resolve(selection.batch));
    if (!batch || !Array.isArray(batch.files) || batch.files.length === 0 || Object.keys(batch).some((key) => key !== "files")) {
      throw argumentError("batch JSON must contain only a nonempty files array");
    }
    return recordBackup(selection.manifest, { ...selection, files: batch.files });
  }
  if (operation === "complete-write") {
    const batchPath = path.resolve(selection.batch);
    const batch = await readJson(batchPath);
    if (!batch || !Array.isArray(batch.files) || batch.files.length === 0 || Object.keys(batch).some((key) => key !== "files")) {
      throw argumentError("batch JSON must contain only a nonempty files array");
    }
    return completeWrite(selection.manifest, {
      ...selection,
      batchPath,
      files: batch.files,
      cleanupInputs: Boolean(selection.cleanupInputs),
      verify: Boolean(selection.verify),
    }, { locked: true });
  }
  if (operation === "record-execution") {
    return recordExecution(selection.manifest, { ...selection, evidence: selection.evidence[0] });
  }
  return reconcileExecutions(selection.manifest, selection);
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const operation = args.shift();
    const prefix = operation === "next-approval-id" && args.length > 0 && !args[0].startsWith("-")
      ? args.shift()
      : undefined;
    const selection = options(args);
    if (prefix !== undefined) selection.prefix = prefix;
    const prepared = validateArguments(operation, selection);
    selection.manifest = path.resolve(selection.manifest);
    if (operation === "next-approval-id") {
      const manifest = await readJson(selection.manifest);
      if (!validateManifest(manifest).valid) {
        throw new Error("next-approval-id requires a valid v3.1 project manifest");
      }
      const projectRoot = projectRootFromManifest(selection.manifest);
      const trackerPath = path.resolve(projectRoot, manifest.paths.audit_tracker);
      const tracker = await readFile(trackerPath, "utf8");
      const result = allocateApprovalIds(tracker, selection.prefix, selection.count);
      console.log(JSON.stringify(result, null, 2));
    } else if (operation === "record-approval") {
      const manifest = await readJson(selection.manifest);
      if (!validateManifest(manifest).valid) {
        throw new Error("record-approval requires a valid v3.1 project manifest");
      }
      const result = await recordApproval({
        manifest: selection.manifest,
        ...prepared,
      }, manifest);
      console.log(JSON.stringify(result, null, 2));
    } else if (operation === "stage-baseline") {
      const result = await stageBaseline({
        manifest: selection.manifest,
        ...prepared,
      });
      console.log(JSON.stringify(result, null, 2));
    } else {
      const projectRoot = projectRootFromManifest(selection.manifest);
      for (const field of ["batch", "commit"]) {
        if (selection[field] !== undefined) selection[field] = resolveProjectInput(projectRoot, selection[field]);
      }
      const result = operation === "check-index"
        ? await execute(operation, selection)
        : await withProjectWriteLock(selection.manifest, await readJson(selection.manifest), () => execute(operation, selection));
      console.log(JSON.stringify(result, null, 2));
      if (operation === "check-index" && !result.valid) process.exitCode = 1;
      if (operation === "complete-write" && selection.verify && !result.verification?.valid) {
        process.exitCode = 1;
      }
    }
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
