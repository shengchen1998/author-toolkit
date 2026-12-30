import { lstat, mkdir, open, readFile, realpath, rm } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { parseJson } from "./state-files.mjs";

export async function withVerifiedProjectWriteLock(projectRoot, operation) {
  const root = await realpath(projectRoot);
  const manifestPath = path.join(root, ".author-toolkit/project.json");
  if (await realpath(manifestPath) !== manifestPath || !(await lstat(manifestPath)).isFile()) {
    throw new Error("expected a regular project manifest without symlinks");
  }
  const original = await readFile(manifestPath);
  const manifest = parseJson(new TextDecoder("utf8", { fatal: true }).decode(original), "project manifest");
  const result = validateManifest(manifest);
  if (!result.valid) throw new Error(result.errors.map((e) => `${e.instancePath} ${e.message}`).join("; "));
  const backupRoot = path.resolve(root, manifest.paths.backups);
  if (await realpath(backupRoot) !== backupRoot) throw new Error("backup path must not traverse symlinks");
  return withProjectWriteLock(manifestPath, manifest, async () => {
    if (!(await readFile(manifestPath)).equals(original)) throw new Error("project manifest changed before update");
    return operation(root, manifest);
  });
}

export async function withProjectWriteLock(manifestPath, manifest, operation) {
  const backupRoot = path.resolve(projectRootFromManifest(manifestPath), manifest.paths.backups);
  await mkdir(backupRoot, { recursive: true });
  const lockPath = path.join(backupRoot, ".writes.lock");
  const lock = await open(lockPath, "wx").catch((error) => {
    if (error.code === "EEXIST") {
      const locked = new Error("another project write is active or left a lock; reconcile it before continuing");
      locked.code = "ERR_WRITE_GATE";
      throw locked;
    }
    throw error;
  });
  try {
    await lock.writeFile(`${process.pid}\n`);
    return await operation();
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}
