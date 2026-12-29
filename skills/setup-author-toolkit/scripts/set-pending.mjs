#!/usr/bin/env node

import path from "node:path";

import { timestampWarnings } from "./lib/artifact-time.mjs";
import { hasHelpFlag } from "./lib/cli-help.mjs";
import { generateProjectDigest } from "./lib/digest.mjs";
import { setPendingAction } from "./lib/pending-artifacts.mjs";
import { cleanupTemporaryInputs } from "./lib/tmp-cleanup.mjs";

const STATUSES = new Set(["in_progress", "awaiting_author", "blocked"]);

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/set-pending.mjs --project-root DIR --operation ID
    --status in_progress|awaiting_author|blocked --reason TEXT
    [--scope-id ID] [--inherit-artifacts] [--artifact PATH]... [--updated-at TIMESTAMP]
    [--session-note-file FILE [--cleanup-inputs] | --session-note-stdin] [--digest]

JSON is the default output. The optional --json flag preserves it.

At transitions, use the next authorized --operation with --status in_progress.
Use awaiting_author for a required author decision and blocked for a blocker.
pending_action has no completed status: at an explicit pause or the end of
requested work, keep the current --operation with --status awaiting_author
and explain the pause or end in --reason.
Record --reason, persistent --artifact paths and --digest with the session note
(--session-note-stdin or --session-note-file). Match its Operation to --operation.
On recovery, reuse an existing note via --artifact instead of duplicating it.
By default the new artifact list replaces the previous one. Only when all
previous paths still apply, use --inherit-artifacts and pass just additions.
Under the project write lock this keeps the complete current list (or an
empty list), then adds --artifact paths and the new session note, keeping
the first occurrence of each path. No other fields are inherited.
Store at most eight artifacts inline. Longer lists use
.author-toolkit/pending-artifacts.json; its complete unique list is validated
and linked from the manifest. Existing legacy manifests are not migrated.
Each --artifact must reference a persistent project file outside
.author-toolkit/.tmp/; record temporary staging paths in --reason instead.
--session-note-file reads a regular non-symlink UTF-8 file (resolved relative
to --project-root when not absolute), creates
<paths.sessions>/<YYYY-MM-DDTHHMMSSZ>_<operation>.md create-only using the same
UTC timestamp as pending_action.updated_at and manifest.updated_at, and adds
the derived path to the deduplicated pending artifacts list. --session-note-stdin
(mutually exclusive with --session-note-file and incompatible with
--cleanup-inputs) reads strict non-empty UTF-8 content from standard input and
creates the same timestamped create-only session note. Omit --updated-at to
add -002, -003, ... after Z for same-second notes. Explicit timestamps keep
exact names and warn if over 5 minutes in the future. If updating the manifest
or pending artifact index fails, the newly created session note is removed.
--digest also refreshes PROJECT_STATE.md after updating pending_action.
--cleanup-inputs requires --session-note-file and removes it only after
set-pending and optional --digest succeed, and only when it is a regular
non-symlink file strictly inside <project-root>/.author-toolkit/.tmp/.`);
}

async function readStdinBytes(stream = process.stdin) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }
  return Buffer.concat(chunks);
}

function options(args) {
  const result = { artifacts: [], digest: false, cleanupInputs: false, sessionNoteStdin: false };
  const valueFlags = {
    "--project-root": "projectRoot",
    "--operation": "operation",
    "--status": "status",
    "--reason": "reason",
    "--scope-id": "scope_id",
    "--updated-at": "updatedAt",
  };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--json") continue;
    const hasValue = args[index + 1] && !["--json", "--inherit-artifacts"].includes(args[index + 1]);
    const argument = args[index];
    if (argument === "--digest") {
      result.digest = true;
    } else if (argument === "--inherit-artifacts") {
      result.inheritArtifacts = true;
    } else if (argument === "--cleanup-inputs") {
      result.cleanupInputs = true;
    } else if (argument === "--session-note-stdin") {
      result.sessionNoteStdin = true;
    } else if (argument === "--session-note-file") {
      const value = args[index + 1];
      if (!value || !value.trim() || value.startsWith("-")) {
        throw argumentError("Unknown or incomplete argument: --session-note-file");
      }
      result.sessionNoteFile = value;
      index += 1;
    } else if (argument === "--artifact" && hasValue) {
      result.artifacts.push(args[++index]);
    } else if (valueFlags[argument] && hasValue) {
      result[valueFlags[argument]] = args[++index];
    } else {
      throw argumentError(`Unknown or incomplete argument: ${argument}`);
    }
  }
  if (!result.projectRoot || !result.operation || !STATUSES.has(result.status) || !result.reason) {
    throw argumentError("project root, operation, valid status, and nonempty reason are required");
  }
  if (result.sessionNoteFile && result.sessionNoteStdin) {
    throw argumentError("--session-note-file and --session-note-stdin are mutually exclusive");
  }
  if (result.cleanupInputs && result.sessionNoteStdin) {
    throw argumentError("--cleanup-inputs cannot be used with --session-note-stdin");
  }
  if (result.cleanupInputs && !result.sessionNoteFile) {
    throw argumentError("--cleanup-inputs requires --session-note-file");
  }
  result.projectRoot = path.resolve(result.projectRoot);
  if (result.updatedAt && !Number.isFinite(Date.parse(result.updatedAt))) {
    throw argumentError("--updated-at must be a valid timestamp");
  }
  return result;
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const selection = options(args);
    const pendingValues = selection.sessionNoteStdin
      ? { ...selection, sessionNoteContent: await readStdinBytes() }
      : selection;
    const result = await setPendingAction(selection.projectRoot, pendingValues, selection.updatedAt);
    const warnings = timestampWarnings(result.manifest.updated_at, "updated_at");
    const output = {
      valid: true,
      ...(warnings.length ? { warnings } : {}),
      pending_action: result.manifest.pending_action,
      artifact_count: result.index?.artifacts.length ?? result.manifest.pending_action.artifacts.length,
    };
    if (result.sessionNote) {
      output.session_note = { path: result.sessionNote.path };
    }
    if (selection.digest) {
      const digest = await generateProjectDigest(selection.projectRoot);
      output.digest = { path: path.basename(digest.path), refreshed: true };
    }
    if (selection.cleanupInputs) {
      output.cleaned_inputs = await cleanupTemporaryInputs(selection.projectRoot, [
        result.sessionNote.resolvedInputPath,
      ]);
    }
    console.log(JSON.stringify(output, null, 2));
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
