import { readFile } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { collectManuscriptInventory } from "./manuscript.mjs";
import { inspectManifestValue } from "./project-inspection.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { sha256, writeJsonAtomic } from "./state-files.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

function validationDetails(inspection) {
  return inspection.checks
    .filter((check) => !check.valid)
    .flatMap((check) => check.errors.map((error) => `${check.path}: ${error.instancePath || "/"} ${error.message}`))
    .join("; ");
}

function assertUniquePortablePaths(values, label) {
  const seen = new Set();
  for (const value of values) {
    if (!validateRelativePath(value).valid) {
      throw new Error(`${label} must be a portable project-relative path: ${value}`);
    }
    if (seen.has(value)) throw new Error(`${label} is duplicated: ${value}`);
    seen.add(value);
  }
}

function sameScopeIdentity(current, files, excludedFiles) {
  return JSON.stringify(current.files.map((file) => file.path)) === JSON.stringify(files) &&
    JSON.stringify(current.excluded_files) === JSON.stringify(excludedFiles);
}

async function assertNonManuscriptExclusions(projectRoot, manifest, excludedFiles) {
  const inventory = await collectManuscriptInventory(projectRoot, manifest.manuscript_root, manifest.paths);
  const available = new Set(inventory.excludedFiles);
  for (const file of excludedFiles) {
    if (!available.has(file)) {
      throw new Error(`scope exclusion is not a non-manuscript inventory exclusion: ${file}`);
    }
  }
  return inventory;
}

async function scopeWithCurrentHashes(projectRoot, files) {
  const result = [];
  for (const file of files) {
    let contents;
    try {
      contents = await readFile(path.resolve(projectRoot, file));
    } catch (error) {
      throw new Error(`cannot read scope file ${file}: ${error.message}`);
    }
    result.push({ path: file, sha256: sha256(contents) });
  }
  return result;
}

function withProposedScope(manifest, scope, timestamp) {
  return {
    ...manifest,
    current_scope: { ...scope, status: "proposed", created_at: timestamp },
    updated_at: timestamp,
  };
}

async function proposedManifest(manifest, projectRoot, selection, timestamp) {
  const files = selection.files;
  const excludedFiles = selection.excludedFiles ?? [];
  assertUniquePortablePaths(files, "scope file");
  assertUniquePortablePaths(excludedFiles, "scope exclusion");
  const current = manifest.current_scope;
  if (
    current?.status === "confirmed" &&
    current.scope_id === selection.scopeId &&
    !sameScopeIdentity(current, files, excludedFiles)
  ) {
    throw new Error("membership, reading order, or exclusion changes require a new scope ID");
  }
  await assertNonManuscriptExclusions(projectRoot, manifest, excludedFiles);
  return withProposedScope(manifest, {
    scope_id: selection.scopeId,
    description: selection.description,
    files: await scopeWithCurrentHashes(projectRoot, files),
    excluded_files: excludedFiles,
  }, timestamp);
}

async function confirmedManifest(manifest, projectRoot, selection, timestamp) {
  const current = manifest.current_scope;
  if (!current || current.status !== "proposed" || current.scope_id !== selection.scopeId) {
    throw new Error("scope confirmation requires the matching proposed current scope");
  }
  await assertNonManuscriptExclusions(projectRoot, manifest, current.excluded_files);
  for (const file of current.files) {
    let contents;
    try {
      contents = await readFile(path.resolve(projectRoot, file.path));
    } catch (error) {
      throw new Error(`cannot read current manuscript ${file.path}: ${error.message}`);
    }
    if (sha256(contents) !== file.sha256) {
      throw new Error(`manuscript content changed since the scope was recorded: ${file.path}`);
    }
  }
  return {
    ...manifest,
    current_scope: { ...current, status: "confirmed" },
    updated_at: timestamp,
  };
}

async function assertSameManifest(manifestPath, manifest) {
  const recorded = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!validateManifest(recorded).valid || JSON.stringify(recorded) !== JSON.stringify(manifest)) {
    throw new Error("project manifest changed before scope recording; reread it before retrying");
  }
}

async function validateScopeCandidate(manifestPath, next, { revision = false, receipt } = {}) {
  const candidate = await inspectManifestValue(next, manifestPath, {
    scopeId: receipt?.scope_id,
    exactInventory: revision,
    expectedReceipt: receipt,
  });
  if (!candidate.valid) {
    throw new Error(`scope candidate failed project validation: ${validationDetails(candidate)}`);
  }
  if (receipt && candidate.checks.find((check) => check.path === "executions")?.summary.unverified_count !== 0) {
    throw new Error("execution gate failed before scope confirmation");
  }
}

async function publishScope(manifestPath, manifest, next, options) {
  async function verify(expected) {
    if (options?.receipt) {
      await assertNonManuscriptExclusions(projectRootFromManifest(manifestPath), next, next.current_scope.excluded_files);
    }
    await validateScopeCandidate(manifestPath, next, options);
    await assertSameManifest(manifestPath, expected);
  }

  await writeJsonAtomic(manifestPath, next, { beforeRename: () => verify(manifest) });
  await assertSameManifest(manifestPath, next);
  await verify(next);
  return { manifest: next, current_scope: next.current_scope };
}

export async function revisionScope(manifestPath, manifest, { scopeId, files, recordedAt, expectedReceipt }, phase) {
  const current = manifest.current_scope;
  if (current?.scope_id !== scopeId || (phase !== "retry" && current.status !== "confirmed")) {
    throw new Error("--propose-scope requires the matching confirmed current scope for a new write");
  }
  const paths = current.files.map((file) => file.path);
  assertUniquePortablePaths(paths, "scope file");
  assertUniquePortablePaths(current.excluded_files, "scope exclusion");
  const inventory = await assertNonManuscriptExclusions(projectRootFromManifest(manifestPath), manifest, current.excluded_files);
  const manuscript = new Set(inventory.files.map((file) => file.path));
  for (const file of paths) {
    if (!manuscript.has(file)) throw new Error(`scope file is outside manuscript inventory: ${file}`);
  }
  const hashes = new Map(current.files.map((file) => [file.path, file.sha256]));
  for (const file of files) {
    const expected = phase === "retry" ? file.output_sha256 : file.input_sha256;
    if (hashes.get(file.path) !== expected) {
      throw new Error(`${phase === "retry" ? "receipt output" : "batch input"} does not match the current scope: ${file.path}`);
    }
    if (phase === "propose") hashes.set(file.path, file.output_sha256);
  }
  const next = phase === "retry" ? manifest : withProposedScope(manifest, {
    ...current,
    files: paths.map((file) => ({ path: file, sha256: hashes.get(file) })),
  }, recordedAt);
  if (phase === "propose") return publishScope(manifestPath, manifest, next, { revision: true });
  await validateScopeCandidate(manifestPath, next, { revision: true, receipt: expectedReceipt });
  await assertSameManifest(manifestPath, manifest);
  return { manifest: next, current_scope: next.current_scope };
}

export async function confirmRevisionScope(manifestPath, proposal, receipt) {
  const projectRoot = projectRootFromManifest(manifestPath);
  const next = await confirmedManifest(proposal, projectRoot, { scopeId: receipt.scope_id }, receipt.recorded_at);
  return publishScope(manifestPath, proposal, next, { revision: true, receipt });
}

export async function recordScope({
  manifestPath,
  manifest,
  scopeId,
  description,
  files = [],
  excludedFiles = [],
  createdAt,
  updatedAt,
  confirm = false,
}) {
  const projectRoot = projectRootFromManifest(manifestPath);
  return withProjectWriteLock(manifestPath, manifest, async () => {
    await assertSameManifest(manifestPath, manifest);
    const timestamp = (confirm ? updatedAt : createdAt) ?? new Date().toISOString();
    const next = confirm
      ? await confirmedManifest(manifest, projectRoot, { scopeId }, timestamp)
      : await proposedManifest(manifest, projectRoot, { scopeId, description, files, excludedFiles }, timestamp);
    return publishScope(manifestPath, manifest, next);
  });
}
