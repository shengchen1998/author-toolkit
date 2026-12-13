import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { validatePendingArtifactIndex, validateProjectFiles } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";

export const PENDING_ARTIFACT_INDEX = ".author-toolkit/pending-artifacts.json";
export const MAX_INLINE_PENDING_ARTIFACTS = 8;

function formatCompactUtcTimestamp(isoTimestamp) {
  const date = new Date(isoTimestamp);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`invalid updated_at timestamp: ${isoTimestamp}`);
  }
  return date.toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "");
}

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

function resolveSessionNoteDestination(projectRoot, manifest, operation, updatedAt) {
  if (typeof operation !== "string" || !operation || operation.includes("/") || operation.includes("\\")) {
    throw new Error(`invalid operation for session note filename: ${operation}`);
  }
  const normalizedSessions = manifest.paths.sessions.replace(/\/+$/, "");
  const filename = `${formatCompactUtcTimestamp(updatedAt)}_${operation}.md`;
  const relativePath = path.posix.join(normalizedSessions, filename);
  if (!validateRelativePath(relativePath).valid) {
    throw new Error(`derived session note path is not portable: ${relativePath}`);
  }
  const sessionsRoot = path.resolve(projectRoot, manifest.paths.sessions);
  const target = path.resolve(projectRoot, relativePath);
  const relSessions = path.relative(projectRoot, sessionsRoot);
  if (!relSessions || relSessions === ".." || relSessions.startsWith(`..${path.sep}`) || path.isAbsolute(relSessions)) {
    throw new Error("registered sessions path must stay inside the project root");
  }
  if (path.dirname(target) !== sessionsRoot) {
    throw new Error(`derived session note path must stay directly inside registered sessions path: ${relativePath}`);
  }
  return { relativePath, sessionsRoot, target };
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

async function verifyPreExistingArtifacts(projectRoot, artifacts, excludedPath) {
  for (const artifact of artifacts) {
    if (artifact === excludedPath) continue;
    try {
      await stat(path.resolve(projectRoot, artifact));
    } catch (error) {
      if (error.code === "ENOENT") {
        throw new Error(`required project path does not exist: ${artifact}`);
      }
      throw new Error(`cannot access project path ${artifact}: ${error.message}`);
    }
  }
}

export async function readPendingArtifactIndex(projectRoot) {
  return JSON.parse(await readFile(path.join(projectRoot, PENDING_ARTIFACT_INDEX), "utf8"));
}

export function preparePendingAction(manifest, values, updatedAt) {
  const artifacts = [...new Set(values.artifacts ?? [])];
  for (const artifact of artifacts) {
    if (!validateRelativePath(artifact).valid) throw new Error(`invalid pending artifact path: ${artifact}`);
    const normalized = path.posix.normalize(artifact);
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
  const validation = validateManifest(next);
  if (!validation.valid) {
    throw new Error(validation.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
  }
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

async function writeAtomic(file, value) {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function setPendingAction(projectRoot, values, updatedAt = new Date().toISOString()) {
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const baseManifestValidation = validateManifest(manifest);
  if (!baseManifestValidation.valid) throw new Error("existing manifest is invalid");

  const hasSessionNoteFile = values.sessionNoteFile !== undefined;
  const hasSessionNoteContent = values.sessionNoteContent !== undefined;
  if (hasSessionNoteFile && hasSessionNoteContent) {
    throw new Error("--session-note-file and --session-note-stdin are mutually exclusive");
  }

  let sessionNoteInput = null;
  let sessionNoteTarget = null;
  if (hasSessionNoteFile) {
    sessionNoteInput = await readSessionNoteInput(projectRoot, values.sessionNoteFile);
    sessionNoteTarget = resolveSessionNoteDestination(projectRoot, manifest, values.operation, updatedAt);
  } else if (hasSessionNoteContent) {
    sessionNoteInput = {
      resolvedPath: null,
      content: decodeSessionNoteContent(values.sessionNoteContent, "session note stdin"),
    };
    sessionNoteTarget = resolveSessionNoteDestination(projectRoot, manifest, values.operation, updatedAt);
  }

  const combinedArtifacts = sessionNoteTarget
    ? [...(values.artifacts ?? []), sessionNoteTarget.relativePath]
    : (values.artifacts ?? []);
  const prepared = preparePendingAction(manifest, { ...values, artifacts: combinedArtifacts }, updatedAt);

  if (sessionNoteTarget) {
    const projectFiles = await validateProjectFiles(prepared.manifest, manifestPath, { skipPendingArtifacts: true });
    if (!projectFiles.valid) {
      throw new Error(projectFiles.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
    }
    const [projectReal, sessionsReal] = await Promise.all([
      realpath(projectRoot),
      realpath(sessionNoteTarget.sessionsRoot),
    ]);
    if (!isInsideRoot(projectReal, sessionsReal)) {
      throw new Error("registered sessions path must stay inside the project root");
    }
    await assertAbsent(sessionNoteTarget.target, sessionNoteTarget.relativePath);
    const allArtifacts = prepared.index?.artifacts ?? prepared.manifest.pending_action.artifacts ?? [];
    await verifyPreExistingArtifacts(projectRoot, allArtifacts, sessionNoteTarget.relativePath);
    await writeSessionNoteCreateOnly(sessionNoteTarget.target, sessionNoteInput.content);
  }

  try {
    const files = await validateProjectFiles(prepared.manifest, manifestPath, { skipPendingArtifacts: Boolean(prepared.index) });
    if (!files.valid) {
      throw new Error(files.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
    }
    const previousIndex = prepared.index
      ? await readFile(path.join(projectRoot, PENDING_ARTIFACT_INDEX), "utf8").catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        })
      : null;
    if (prepared.index) {
      const validation = await validatePendingArtifactIndex(prepared.manifest, manifestPath, prepared.index);
      if (!validation.valid) {
        throw new Error(validation.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
      }
      await mkdir(path.join(projectRoot, ".author-toolkit"), { recursive: true });
      await writeAtomic(path.join(projectRoot, PENDING_ARTIFACT_INDEX), prepared.index);
    }
    let previousManifest;
    try {
      previousManifest = await readFile(manifestPath, "utf8");
      await writeAtomic(manifestPath, prepared.manifest);
    } catch (error) {
      if (prepared.index) {
        const indexPath = path.join(projectRoot, PENDING_ARTIFACT_INDEX);
        if (previousIndex === null) await rm(indexPath, { force: true });
        else await writeFile(indexPath, previousIndex, "utf8");
      }
      if (previousManifest !== undefined) {
        await writeFile(manifestPath, previousManifest, "utf8").catch(() => {});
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
  if (!(pending.artifacts ?? []).some((artifact) => artifacts.includes(artifact))) return manifest;
  const prepared = preparePendingAction(manifest, {
    ...pending,
    artifacts: [...new Set([...pending.artifacts ?? [], ...artifacts])],
  }, updatedAt);
  await writeAtomic(manifestPath, prepared.manifest);
  if (prepared.index) await writeAtomic(path.join(projectRoot, PENDING_ARTIFACT_INDEX), prepared.index);
  return prepared.manifest;
}
