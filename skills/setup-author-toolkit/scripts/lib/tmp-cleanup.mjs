import { lstat, realpath, unlink } from "node:fs/promises";
import path from "node:path";

export function isInsideRoot(rootReal, targetReal) {
  const relative = path.relative(rootReal, targetReal);
  return Boolean(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function cleanupTemporaryInputs(projectRoot, inputFiles) {
  const projectReal = await realpath(projectRoot);
  const tmpPath = path.join(projectRoot, ".author-toolkit", ".tmp");
  let tmpStats;
  try {
    tmpStats = await lstat(tmpPath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
    throw error;
  }
  if (tmpStats.isSymbolicLink() || !tmpStats.isDirectory()) return [];
  const tmpReal = await realpath(tmpPath);
  if (tmpReal !== path.join(projectReal, ".author-toolkit", ".tmp")) return [];

  const cleaned = [];
  const seenReal = new Set();
  for (const candidate of inputFiles) {
    if (typeof candidate !== "string" || candidate.length === 0) continue;
    const resolvedPath = path.resolve(candidate);
    let stats;
    try {
      stats = await lstat(resolvedPath);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
      throw error;
    }
    if (stats.isSymbolicLink() || !stats.isFile()) continue;
    const fileReal = await realpath(resolvedPath);
    if (seenReal.has(fileReal)) continue;
    if (!isInsideRoot(tmpReal, fileReal)) continue;
    await unlink(fileReal);
    seenReal.add(fileReal);
    cleaned.push(path.relative(projectReal, fileReal).split(path.sep).join("/"));
  }
  return cleaned;
}
