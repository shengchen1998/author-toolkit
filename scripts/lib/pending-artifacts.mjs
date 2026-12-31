import { constants } from "node:fs";
import { copyFile, lstat, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

import { compactUtcTimestamp, nextArtifactSuffix } from "./artifact-time.mjs";
import { writeJsonAtomic } from "./atomic-json.mjs";
import { prepareCandidateNote } from "./candidate-note.mjs";
import { previewEditBatch } from "./edit-batch.mjs";
import { validateManifest } from "./manifest.mjs";
import { validatePendingArtifactIndex, validateProjectFiles } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

export const PENDING_ARTIFACT_INDEX = ".author-toolkit/pending-artifacts.json";
export const MAX_INLINE_PENDING_ARTIFACTS = 8;

function decodeSessionNoteContent(raw, label) {
  let content;
  if (typeof raw === "string") {
    content = raw;
  } else if (raw instanceof Uint8Array) {
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    } catch (error) {
      throw new Error(`${label} must be valid UTF-8: ${error.message}`);
    }
  } else {
    throw new Error(`${label} must be a UTF-8 string or byte buffer`);
  }
  if (!content.trim()) {
    throw new Error(`${label} must not be empty`);
  }
  return content;
}

async function readSessionNoteInput(projectRoot, sessionNoteFile) {
  const resolvedPath = path.isAbsolute(sessionNoteFile)
    ? sessionNoteFile
    : path.resolve(projectRoot, sessionNoteFile);
  let stats;
  try {
    stats = await lstat(resolvedPath);
  } catch (error) {
    throw new Error(`session note file is missing or unreadable: ${sessionNoteFile}: ${error.message}`);
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new Error(`session note file must be a regular non-symlink file: ${sessionNoteFile}`);
  }
  const bytes = await readFile(resolvedPath);
  const content = decodeSessionNoteContent(bytes, "session note file");
  return { resolvedPath, content };
}

async function resolveSessionNoteDestination(projectRoot, manifest, operation, updatedAt, automatic) {
  if (typeof operation !== "string" || !operation || operation.includes("/") || operation.includes("\\")) {
    throw new Error(`invalid operation for session note filename: ${operation}`);
  }
  const normalizedSessions = manifest.paths.sessions.replace(/\/+$/, "");
  const sessionsRoot = path.resolve(projectRoot, manifest.paths.sessions);
  const [projectReal, sessionsReal] = await Promise.all([realpath(projectRoot), realpath(sessionsRoot)]);
  if (!isInsideRoot(projectRoot, sessionsRoot) || !isInsideRoot(projectReal, sessionsReal)) {
    throw new Error("registered sessions path must stay inside the project root");
  }
  const stamp = compactUtcTimestamp(updatedAt, "updated_at");
  const suffix = automatic ? await nextArtifactSuffix({ directory: sessionsRoot, stamp }) : "";
  const relativePath = path.posix.join(normalizedSessions, `${stamp}${suffix}_${operation}.md`);
  if (!validateRelativePath(relativePath).valid) {
    throw new Error(`derived session note path is not portable: ${relativePath}`);
  }
  const target = path.resolve(projectRoot, relativePath);
  if (path.dirname(target) !== sessionsRoot) {
    throw new Error(`derived session note path must stay directly inside registered sessions path: ${relativePath}`);
  }
  return { relativePath, target };
}

async function assertAbsent(target, relativePath) {
  try {
    await lstat(target);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`session note destination already exists: ${relativePath}`);
}

async function writeSessionNoteCreateOnly(target, content) {
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${process.pid}.${randomUUID()}.tmp`,
  );
  let created = false;
  try {
    await writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
    if (await readFile(temporary, "utf8") !== content) {
      throw new Error("temporary session note verification failed");
    }
    await copyFile(temporary, target, constants.COPYFILE_EXCL);
    created = true;
    if (await readFile(target, "utf8") !== content) {
      throw new Error("published session note verification failed");
    }
  } catch (error) {
    if (created) {
      await rm(target, { force: true }).catch(() => {});
    }
    throw error;
  } finally {
    await rm(temporary, { force: true });
  }
}

async function verifyPreExistingArtifacts(projectRoot, artifacts, excludedPath, lock) {
  for (const artifact of artifacts) {
    if (artifact === excludedPath) continue;
    let file;
    try {
      file = await stat(path.resolve(projectRoot, artifact), { bigint: true });
    } catch (error) {
      if (error.code === "ENOENT") {
        throw new Error(`required project path does not exist: ${artifact}`);
      }
      throw new Error(`cannot access project path ${artifact}: ${error.message}`);
    }
    if (file.dev === lock.dev && file.ino === lock.ino) {
      throw new Error("the project write lock is not a persistent pending artifact");
    }
  }
}

export async function readPendingArtifactIndex(projectRoot) {
  return JSON.parse(await readFile(path.join(projectRoot, PENDING_ARTIFACT_INDEX), "utf8"));
}

function requireValid(result) {
  if (!result.valid) {
    throw new Error(result.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
  }
}

export async function pendingArtifactPaths(projectRoot, pending, { manifest, manifestPath } = {}) {
  if (!pending?.artifact_index) return pending?.artifacts ?? [];
  const index = await readPendingArtifactIndex(projectRoot);
  if (manifest) requireValid(await validatePendingArtifactIndex(manifest, manifestPath, index));
  return index.artifacts;
}

export function preparePendingAction(manifest, values, updatedAt) {
  const artifacts = [...new Set(values.artifacts ?? [])];
  for (const artifact of artifacts) {
    if (!validateRelativePath(artifact).valid) throw new Error(`invalid pending artifact path: ${artifact}`);
    const normalized = path.posix.normalize(artifact);
    if (normalized === path.posix.join(manifest.paths.backups, ".writes.lock")) {
      throw new Error("the project write lock is not a persistent pending artifact");
    }
    if (normalized === ".author-toolkit/.tmp" || normalized.startsWith(".author-toolkit/.tmp/")) {
      throw new Error(
        `pending artifact path must reference a persistent project file outside .author-toolkit/.tmp/: ${artifact}. Record temporary staging paths in --reason instead.`,
      );
    }
  }
  const pending = {
    operation: values.operation,
    status: values.status,
    ...(values.scope_id ? { scope_id: values.scope_id } : {}),
    reason: values.reason,
    ...(artifacts.length > MAX_INLINE_PENDING_ARTIFACTS
      ? { artifacts: artifacts.slice(0, MAX_INLINE_PENDING_ARTIFACTS), artifact_index: PENDING_ARTIFACT_INDEX }
      : { artifacts }),
    updated_at: updatedAt,
  };
  const next = { ...manifest, pending_action: pending, updated_at: updatedAt };
  requireValid(validateManifest(next));
  const index = pending.artifact_index
    ? {
        schema_version: "1.0.0",
        operation: pending.operation,
        ...(pending.scope_id ? { scope_id: pending.scope_id } : {}),
        artifacts,
        updated_at: updatedAt,
      }
    : null;
  return { manifest: next, index };
}

export async function setPendingAction(projectRoot, values, explicitUpdatedAt) {
  if (values.sessionNoteJson !== undefined) checkCandidateWait(values);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const original = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(original);
  if (!validateManifest(manifest).valid) throw new Error("existing manifest is invalid");
  const backupRoot = await realpath(path.resolve(projectRoot, manifest.paths.backups));
  if (!isInsideRoot(await realpath(projectRoot), backupRoot)) {
    throw new Error("registered backups path must stay inside the project root");
  }
  return withProjectWriteLock(manifestPath, manifest, async () => {
    if (await readFile(manifestPath, "utf8") !== original) {
      throw new Error("project manifest changed before pending action update; reread it before retrying");
    }
    const current = values.inheritArtifacts
      ? await pendingArtifactPaths(projectRoot, manifest.pending_action, { manifest, manifestPath })
      : [];
    const additions = values.sessionNoteJson !== undefined
      ? await prepareCandidateNote(projectRoot, manifestPath, manifest, values,
          decodeSessionNoteContent(values.sessionNoteJson, "session note JSON"))
      : values;
    const lock = await stat(path.join(backupRoot, ".writes.lock"), { bigint: true });
    return publishPendingAction(projectRoot, manifestPath, manifest, {
      ...values,
      ...additions,
      artifacts: [...current, ...(additions.artifacts ?? [])],
    }, explicitUpdatedAt, lock);
  });
}

export function checkCandidateWait(values) {
  const json = values.sessionNoteJson !== undefined;
  if (json && (values.sessionNoteFile !== undefined || values.sessionNoteStdin || values.sessionNoteContent !== undefined ||
      values.cleanupInputs || values.awaitingCandidates?.length)) {
    throw Object.assign(new Error("--session-note-json cannot be combined with --session-note-stdin, --session-note-file, --cleanup-inputs or --awaiting-candidate"), { code: "ERR_ARGUMENT" });
  }
  if (values.status !== "awaiting_author" || !values.scope_id || !["chapter-revision", "prose", "ai-cleanup"].includes(values.operation)) {
    const flag = json ? "--session-note-json" : "--awaiting-candidate";
    throw Object.assign(new Error(`${flag} requires --status awaiting_author, --scope-id and a revision edit operation`), { code: "ERR_ARGUMENT" });
  }
}

function resolveAwaitingCandidates({ awaitingCandidates = [], status, scope_id, operation }, newNote) {
  function invalid(message) {
    return Object.assign(new Error(`--awaiting-candidate ${message}`), { code: "ERR_ARGUMENT" });
  }
  if (!Array.isArray(awaitingCandidates)) throw invalid("requires a list of candidate references");
  if (!awaitingCandidates.length) return [];
  checkCandidateWait({ status, scope_id, operation });
  const ids = new Set();
  return awaitingCandidates.map((item) => {
    const match = typeof item === "string" && item.match(/^(?:(.+)#)?(C[1-9]\d*)$/);
    if (!match) throw invalid("expects C<number> or session_note.path#C<number>");
    const [, existing, id] = match;
    if (!existing && !newNote) throw invalid(`${id} requires a new session note or a full reference`);
    if (existing === newNote) throw invalid("use the bare candidate ID for a new note");
    if (ids.has(id)) throw invalid(`has duplicate candidate ID: ${id}`);
    ids.add(id);
    const note = existing ?? newNote;
    return { note, ref: `${note}#${id}` };
  });
}

async function publishPendingAction(projectRoot, manifestPath, manifest, values, explicitUpdatedAt, lock) {
  const updatedAt = explicitUpdatedAt ?? new Date().toISOString();
  const hasSessionNoteFile = values.sessionNoteFile !== undefined;
  const hasSessionNoteContent = values.sessionNoteContent !== undefined;
  if (hasSessionNoteFile && hasSessionNoteContent) {
    throw new Error("--session-note-file and --session-note-stdin are mutually exclusive");
  }

  let sessionNoteInput = null;
  if (hasSessionNoteFile) {
    sessionNoteInput = await readSessionNoteInput(projectRoot, values.sessionNoteFile);
  } else if (hasSessionNoteContent) {
    sessionNoteInput = {
      resolvedPath: null,
      content: decodeSessionNoteContent(values.sessionNoteContent, "session note stdin"),
    };
  }
  const sessionNoteTarget = sessionNoteInput
    ? await resolveSessionNoteDestination(projectRoot, manifest, values.operation, updatedAt, explicitUpdatedAt === undefined)
    : null;

  const candidates = resolveAwaitingCandidates(values, sessionNoteTarget?.relativePath);
  const refs = candidates.map(({ ref }) => ref);
  const artifacts = [...(values.artifacts ?? [])];
  for (const { note } of candidates) {
    if (note !== sessionNoteTarget?.relativePath) artifacts.push(note);
  }
  if (sessionNoteTarget) artifacts.push(sessionNoteTarget.relativePath);
  const suffix = ` (${refs.join(", ")})`;
  const reason = refs.length && values.reason && !values.reason.endsWith(suffix)
    ? values.reason + suffix : values.reason;
  const prepared = preparePendingAction(manifest, { ...values, reason, artifacts }, updatedAt);

  if (lock) {
    // A missing inherited note must not be recreated with new content under its old name.
    const target = sessionNoteTarget?.relativePath;
    const inherited = values.inheritArtifacts && manifest.pending_action?.artifacts?.includes(target);
    const allArtifacts = prepared.index?.artifacts ?? prepared.manifest.pending_action.artifacts;
    await verifyPreExistingArtifacts(projectRoot, allArtifacts, inherited ? undefined : target, lock);
  }
  if (sessionNoteTarget) {
    requireValid(await validateProjectFiles(prepared.manifest, manifestPath, { skipPendingArtifacts: true }));
    await assertAbsent(sessionNoteTarget.target, sessionNoteTarget.relativePath);
    await writeSessionNoteCreateOnly(sessionNoteTarget.target, sessionNoteInput.content);
  }

  try {
    // Alternatives can overlap. Only accepted items undergo a combined check.
    for (const ref of refs) {
      await previewEditBatch(projectRoot, values.scope_id, { operation: values.operation, candidates: [ref] }, 0);
    }
    if (refs.length) prepared.awaitingCandidates = refs;
    requireValid(await validateProjectFiles(prepared.manifest, manifestPath, {
      skipPendingArtifacts: Boolean(prepared.index || (lock && !sessionNoteTarget)),
    }));
    const indexPath = path.join(projectRoot, PENDING_ARTIFACT_INDEX);
    const previousIndex = prepared.index
      ? await readFile(indexPath, "utf8").catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        })
      : null;
    if (prepared.index) {
      requireValid(await validatePendingArtifactIndex(prepared.manifest, manifestPath, prepared.index));
      await writeJsonAtomic(indexPath, prepared.index);
    }
    try {
      await writeJsonAtomic(manifestPath, prepared.manifest);
    } catch (error) {
      if (prepared.index) {
        if (previousIndex === null) await rm(indexPath, { force: true });
        else await writeFile(indexPath, previousIndex, "utf8");
      }
      throw error;
    }
  } catch (error) {
    if (sessionNoteTarget) {
      await rm(sessionNoteTarget.target, { force: true }).catch(() => {});
    }
    throw error;
  }

  return sessionNoteTarget
    ? {
        ...prepared,
        sessionNote: {
          path: sessionNoteTarget.relativePath,
          ...(sessionNoteInput.resolvedPath !== null
            ? { resolvedInputPath: sessionNoteInput.resolvedPath }
            : {}),
        },
      }
    : prepared;
}

export async function refreshPendingForEvidence({ projectRoot, manifestPath, operation, artifacts, updatedAt }) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const pending = manifest.pending_action;
  if (pending?.status !== "awaiting_author" || pending.operation !== operation) return manifest;
  const current = await pendingArtifactPaths(projectRoot, pending);
  if (!current.some((artifact) => artifacts.includes(artifact))) return manifest;
  // The retention caller already holds the project write lock.
  const prepared = await publishPendingAction(projectRoot, manifestPath, manifest, {
    ...pending,
    artifacts: [...current, ...artifacts],
  }, updatedAt);
  return prepared.manifest;
}
