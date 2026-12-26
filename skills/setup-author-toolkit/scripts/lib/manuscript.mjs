import { lstat, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

const MANUSCRIPT_EXTENSIONS = new Set([".md", ".markdown", ".txt"]);
const ALWAYS_OPERATIONAL = [".author-toolkit", "draft-baseline.md", "PROJECT_STATE.md", "START_HERE.md"];

function portablePath(value) {
  return value.split(path.sep).join("/");
}

function fileIdentity(stats) {
  return `${stats.dev}:${stats.ino}`;
}

async function operationalRoots(projectRoot, paths) {
  const roots = new Set([...ALWAYS_OPERATIONAL, ...Object.values(paths)]
    .filter((value) => typeof value === "string" && value)
    .map((value) => path.posix.normalize(value).replace(/\/$/, "")));
  const linkedFiles = new Set();
  await Promise.all([...roots].map(async (root) => {
    const target = path.resolve(projectRoot, root);
    let resolved;
    try {
      resolved = await realpath(target);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return;
      throw error;
    }
    roots.add(portablePath(path.relative(projectRoot, resolved)) || ".");
    const stats = await stat(resolved, { bigint: true });
    if (stats.isFile() && stats.nlink > 1n) linkedFiles.add(fileIdentity(stats));
  }));
  return { roots: [...roots], linkedFiles };
}

function isOperational(relativePath, roots) {
  return roots.some(
    (root) =>
      root === "." || relativePath === root || relativePath.startsWith(`${root}/`),
  );
}

export async function collectManuscriptInventory(projectRoot, manuscriptRoot, paths = {}) {
  const absoluteRoot = path.resolve(projectRoot, manuscriptRoot);
  const [projectReal, manuscriptReal] = await Promise.all([realpath(projectRoot), realpath(absoluteRoot)]);
  const { roots, linkedFiles } = await operationalRoots(projectReal, paths);
  const physicalRoot = path.relative(projectReal, manuscriptReal);
  const rootAlias = physicalRoot !== path.relative(projectRoot, absoluteRoot);
  const entries = [];

  async function add(absolute, file) {
    const relativePath = portablePath(path.relative(projectRoot, absolute));
    const extension = path.extname(relativePath).toLowerCase();
    let operational = isOperational(relativePath, roots);
    if (!operational && rootAlias) {
      const physical = path.join(physicalRoot, path.relative(absoluteRoot, absolute));
      operational = isOperational(portablePath(physical), roots);
    }
    if (!operational && file && linkedFiles.size && MANUSCRIPT_EXTENSIONS.has(extension)) {
      operational = linkedFiles.has(fileIdentity(await lstat(absolute, { bigint: true })));
    }
    entries.push({ absolute, path: relativePath, extension, file, operational });
  }

  async function visit(directory) {
    const children = await readdir(directory, { withFileTypes: true });
    children.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of children) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else await add(absolute, entry.isFile());
    }
  }

  const rootStat = await stat(absoluteRoot);
  if (rootStat.isFile()) await add(absoluteRoot, true);
  else await visit(absoluteRoot);

  return {
    files: entries.filter(
      (entry) =>
        entry.file && !entry.operational && MANUSCRIPT_EXTENSIONS.has(entry.extension),
    ),
    excludedFiles: entries
      .filter(
        (entry) =>
          !entry.file || entry.operational || !MANUSCRIPT_EXTENSIONS.has(entry.extension),
      )
      .map((entry) => entry.path),
  };
}
