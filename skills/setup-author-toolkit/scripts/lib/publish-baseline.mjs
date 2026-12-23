import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { deriveDraftBaseline, draftBaselineStatus, validateDraftBaseline, validateDraftBaselineWithProject } from "./draft-baseline.mjs";
import { validateManifest } from "./manifest.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { inspectManifestValue } from "./project-inspection.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { sha256 } from "./state-files.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

const MANIFEST = ".author-toolkit/project.json";
const TARGET = "draft-baseline.md";
const HISTORY = ".author-toolkit/baseline-history";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function pathKey(relative) {
  return path.posix.normalize(relative).replace(/\/$/, "").toLowerCase();
}

function overlaps(first, second) {
  const left = pathKey(first);
  const right = pathKey(second);
  return left === "." || right === "." || left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

async function inspectPath(root, relative, { optional = false, directory = false } = {}) {
  const segments = path.posix.normalize(relative).replace(/\/$/, "").split("/");
  let current = root;
  for (const [index, segment] of segments.entries()) {
    current = path.join(current, segment);
    const parent = index < segments.length - 1;
    let stats;
    try {
      stats = await lstat(current);
    } catch (error) {
      if (optional && !parent && error.code === "ENOENT") return null;
      throw error;
    }
    if (parent || directory) {
      if (!stats.isDirectory()) throw new Error(`expected a non-symlink directory: ${current}`);
    } else if (!stats.isFile() || stats.nlink !== 1) {
      throw new Error(`expected a regular, unlinked non-symlink file: ${relative}`);
    }
  }
  return current;
}

async function readBytes(root, relative, optional = false) {
  const name = await inspectPath(root, relative, { optional });
  return name ? readFile(name) : null;
}

function decode(bytes, name) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${name} is not valid UTF-8`);
  }
}

async function checkPaths(root, manifest, proposal) {
  const registered = { ...manifest.paths, manuscript_root: manifest.manuscript_root };
  for (const [key, relative] of Object.entries(registered)) {
    if (key === "manuscript_root" && path.resolve(root, relative) === root) continue;
    if (overlaps(relative, TARGET) || overlaps(relative, HISTORY)) {
      throw new Error(`reserved baseline path conflicts with ${key}: ${relative}`);
    }
    if (["audit_tracker", "story_bible", "manuscript_root"].includes(key) && overlaps(proposal, relative)) {
      throw new Error(`proposal conflicts with ${key}: ${relative}`);
    }
    if (key !== "manuscript_root") {
      await inspectPath(root, relative, { directory: !["story_bible", "audit_tracker"].includes(key) });
    } else {
      const normalized = path.posix.normalize(relative);
      const file = manifest.current_scope.files.some((entry) => path.posix.normalize(entry.path) === normalized);
      await inspectPath(root, relative, { directory: !file });
    }
  }
  for (const file of manifest.current_scope.files) {
    if (overlaps(file.path, TARGET) || overlaps(file.path, HISTORY) || overlaps(file.path, proposal)) {
      throw new Error(`baseline path conflicts with current manuscript: ${file.path}`);
    }
    await inspectPath(root, file.path);
  }
  await inspectPath(root, HISTORY, { optional: true, directory: true });
}

async function publishFile(root, relative, bytes, beforeCommit, createOnly) {
  const destination = path.join(root, relative);
  const temporary = path.join(root, `.draft-baseline.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    if (!(await readFile(temporary)).equals(bytes)) throw new Error(`temporary file verification failed: ${relative}`);
    await beforeCommit();
    if (createOnly) await link(temporary, destination);
    else await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  if (!(await readBytes(root, relative)).equals(bytes)) throw new Error(`publication verification failed: ${relative}`);
}

async function preservePrevious(root, previous) {
  await mkdir(path.join(root, HISTORY), { recursive: true });
  const relative = `${HISTORY}/${sha256(previous)}.md`;
  const existing = await readBytes(root, relative, true);
  if (existing) {
    if (!existing.equals(previous)) throw new Error(`baseline history does not match its hash: ${relative}`);
    return;
  }
  await publishFile(root, relative, previous, () => inspectPath(root, HISTORY, { directory: true }), true);
}

function details(errors) {
  return errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; ");
}

export async function publishBaseline({ manifest: file, proposal }) {
  if (!file || typeof file !== "string") throw argumentError("--manifest FILE is required");
  if (!validateRelativePath(proposal).valid || proposal.endsWith("/") || overlaps(proposal, TARGET) || overlaps(proposal, HISTORY)) {
    throw argumentError("--proposal requires a portable project-relative file path distinct from the published baseline and history");
  }
  const project = projectRootFromManifest(file);
  if (path.resolve(file) !== path.join(project, MANIFEST)) throw argumentError(`--manifest must select ${MANIFEST}`);
  const root = await realpath(project);
  const manifestPath = path.join(root, MANIFEST);
  const original = await readBytes(root, MANIFEST);
  const manifest = JSON.parse(decode(original, MANIFEST));
  if (!validateManifest(manifest).valid) throw new Error("publish-baseline requires a valid v3.1 project manifest");
  if (manifest.current_scope?.status !== "confirmed") throw new Error("publish-baseline requires a confirmed current_scope");
  await checkPaths(root, manifest, proposal);
  return withProjectWriteLock(manifestPath, manifest, async () => {
    if (!(await readBytes(root, MANIFEST)).equals(original)) throw new Error("project manifest changed before publication");
    const previous = await readBytes(root, TARGET, true);
    if (previous) {
      const text = decode(previous, TARGET);
      if (!["confirmed", "derived"].includes(draftBaselineStatus(text)) || !validateDraftBaseline(text).valid) {
        throw new Error(`refusing to replace ${TARGET}: expected a valid confirmed or derived draft baseline`);
      }
    }
    const input = await readBytes(root, proposal);
    const updatedAt = new Date().toISOString();
    const markdown = deriveDraftBaseline(decode(input, proposal), updatedAt);
    const validation = await validateDraftBaselineWithProject(markdown, root);
    if (!validation.valid) throw new Error(`draft-baseline validation failed: ${details(validation.errors)}`);
    const output = Buffer.from(markdown);
    await publishFile(root, TARGET, output, async () => {
      const inspection = await inspectManifestValue(manifest, manifestPath);
      if (!inspection.valid) throw new Error(`project validation failed: ${details(inspection.checks.flatMap((check) => check.errors))}`);
      const executions = inspection.checks.find((check) => check.path === "executions");
      if (executions.summary.unverified.some((approval) => approval.paths.some((name) => overlaps(name, TARGET)))) {
        throw new Error(`reconcile the unverified write affecting ${TARGET} before publication`);
      }
      if (previous) await preservePrevious(root, previous);
      if (!(await readBytes(root, MANIFEST)).equals(original) || !(await readBytes(root, proposal)).equals(input)) {
        throw new Error("project manifest or proposal changed during publication");
      }
      if (previous && !previous.equals(await readBytes(root, TARGET))) throw new Error(`${TARGET} changed during publication`);
    }, previous === null);
    return {
      target: TARGET,
      scope_id: manifest.current_scope.scope_id,
      action: previous ? "modify" : "create",
      output_sha256: sha256(output),
      updated_at: updatedAt,
    };
  });
}
