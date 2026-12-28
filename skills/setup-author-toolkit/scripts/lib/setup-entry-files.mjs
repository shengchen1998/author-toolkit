import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, readFile, readlink, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { inspectSetupPayload } from "./setup-payload.mjs";
import { sha256 } from "./state-files.mjs";

// Append each shipped START_HERE.md (byte length and SHA-256), including the current one.
// Filter by size before reading a potentially unrelated author file.
const startHereTemplates = [
  [778, "bb3435f0cacac06288debbba98bb98f4d17ade719fa82de48c7a64fc8a36e470"], // 0929587
  [892, "47c09f1d5bf589162c413d77b5eb034956d2d0933f9f40f2c7647fcb985cbe4f"], // 0bbcf6e
  [943, "2c17b432daf07bdb7a273b492d3d50c8a3690b10ae8c4237687a687967cbab66"], // 2a10f6d
  [914, "be6461bb71df2653ebc53460903b680d769d3c1e33238d0a35d5466632d9c0b4"], // c196a92
  [995, "8d8173270df175e2459399ce356c58d52c4142961964942ca162747cca3da05a"], // 4091577
  [1057, "ce9daffda51277a1719d413b4b0535a19134037c2a8827625177d859216a44c3"], // 162af53
  [1048, "801254332bb935d03deed09a13af94234efba01ee2cf4fa9a747319f731e78ba"], // 6b6c00d
  [1030, "ddbc1f748a5992e874f2c44d744d4169a6cd29980b0a0358e7748e14ecec08dd"], // d127d31
];

async function navigationStatus(target, template) {
  try {
    const stats = await lstat(target);
    if (!stats.isFile() || stats.nlink !== 1) return { status: "preserved" };
    const candidates = startHereTemplates.filter(([size]) => size === stats.size);
    if (!candidates.length) return { status: "preserved" };
    const contents = await readFile(target, { flag: constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK });
    const hash = sha256(contents);
    if (!candidates.some(([, expected]) => expected === hash)) return { status: "preserved" };
    if (contents.equals(template)) return { status: "unchanged" };
    return { status: "replaced", contents, mode: stats.mode & 0o777 };
  } catch (error) {
    if (error.code === "ENOENT") return { status: "created" };
    if (["EACCES", "EPERM", "EISDIR", "ELOOP"].includes(error.code)) return { status: "preserved" };
    throw error;
  }
}

async function installNavigation(target, template, previous, suffix) {
  if (previous.status === "created") {
    try {
      await writeFile(target, template, { flag: "wx" });
      return "created";
    } catch (error) {
      if (error.code === "EEXIST") return "preserved";
      throw error;
    }
  }
  if (previous.status !== "replaced") return previous.status;

  const temporary = path.join(path.dirname(target), `.START_HERE.md.${suffix}`);
  try {
    await writeFile(temporary, template, { flag: "wx", mode: 0o600 });
    if (!(await readFile(temporary)).equals(template)) {
      throw new Error("temporary START_HERE.md verification failed");
    }
    await chmod(temporary, previous.mode);
    // Leave an author's concurrent edit or a newly linked path alone.
    const latest = await navigationStatus(target, template);
    if (latest.mode !== previous.mode || !latest.contents?.equals(previous.contents)) return "preserved";
    await rename(temporary, target);
    return "replaced";
  } finally {
    await rm(temporary, { force: true });
  }
}

function targetError(file, reason) {
  const error = new Error(`${file}: ${reason}; neither target is replaceable`);
  error.code = "ERR_ENTRY_TARGET";
  return error;
}

async function targetStatus(target, file, expected) {
  let stats;
  try {
    stats = await lstat(target);
  } catch (error) {
    if (error.code === "ENOENT") return "created";
    throw error;
  }
  if (stats.isDirectory()) throw targetError(file, "is a directory");
  if (!stats.isFile() && !stats.isSymbolicLink()) {
    throw targetError(file, "is not a regular file or symbolic link");
  }
  if (file === "AGENTS.md") {
    return stats.isFile() && (await readFile(target)).equals(expected) ? "unchanged" : "replaced";
  }
  return stats.isSymbolicLink() && await readlink(target) === "AGENTS.md" ? "unchanged" : "replaced";
}

export async function installEntryFiles(setupRoot, projectRoot) {
  const payload = await inspectSetupPayload(setupRoot);
  if (!payload.valid) {
    const error = new Error("installed setup payload is incomplete; run doctor.mjs for failure paths");
    error.code = "ERR_PAYLOAD";
    throw error;
  }
  const rootStats = await lstat(projectRoot);
  if (!rootStats.isDirectory()) throw new Error("project root must be an existing directory");

  const template = await readFile(path.join(setupRoot, "assets", "AGENTS.md"));
  const navigation = await readFile(path.join(setupRoot, "assets", "START_HERE.md"));
  const agentsPath = path.join(projectRoot, "AGENTS.md");
  const claudePath = path.join(projectRoot, "CLAUDE.md");
  const startHerePath = path.join(projectRoot, "START_HERE.md");
  // Inspect all three before replacing an agent entry can change a hard link count.
  const [agents, claude, previous] = await Promise.all([
    targetStatus(agentsPath, "AGENTS.md", template),
    targetStatus(claudePath, "CLAUDE.md"),
    navigationStatus(startHerePath, navigation),
  ]);
  const suffix = `${process.pid}.${randomUUID()}.tmp`;
  const temporaryAgents = path.join(projectRoot, `.AGENTS.md.${suffix}`);
  const temporaryClaude = path.join(projectRoot, `.CLAUDE.md.${suffix}`);
  try {
    await writeFile(temporaryAgents, template, { flag: "wx" });
    await symlink("AGENTS.md", temporaryClaude);
    if (!(await readFile(temporaryAgents)).equals(template)) {
      throw new Error("temporary AGENTS.md verification failed");
    }
    if (await readlink(temporaryClaude) !== "AGENTS.md") {
      throw new Error("temporary CLAUDE.md verification failed");
    }
    if (agents !== "unchanged") await rename(temporaryAgents, agentsPath);
    if (claude !== "unchanged") await rename(temporaryClaude, claudePath);
  } finally {
    await Promise.all([
      rm(temporaryAgents, { force: true }),
      rm(temporaryClaude, { force: true }),
    ]);
  }
  const startHere = await installNavigation(startHerePath, navigation, previous, suffix);
  return {
    valid: true,
    project_root: projectRoot,
    agents: { path: "AGENTS.md", status: agents },
    claude: { path: "CLAUDE.md", target: "AGENTS.md", status: claude },
    start_here: { path: "START_HERE.md", status: startHere },
  };
}
