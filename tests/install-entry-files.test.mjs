import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, cp, link, lstat, mkdir, mkdtemp, readFile, readlink, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "install-entry-files.mjs");
const installedSource = path.join(root, "skills", "setup-author-toolkit");
const oldNavigation = path.join(root, "tests", "fixtures", "start-here-6b6c00d.md");

function run(args, options = {}) {
  return spawnSync(process.execPath, [options.tool ?? tool, ...args], {
    cwd: options.cwd ?? root,
    encoding: "utf8",
  });
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "entry-files-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const setupRoot = path.join(temporary, "setup-author-toolkit");
  await cp(installedSource, setupRoot, { recursive: true });
  const projectRoot = path.join(temporary, "writing project");
  await mkdir(projectRoot);
  return { temporary, setupRoot, projectRoot };
}

async function validEntries(setupRoot, projectRoot) {
  assert.equal(
    await readFile(path.join(projectRoot, "AGENTS.md"), "utf8"),
    await readFile(path.join(setupRoot, "assets", "AGENTS.md"), "utf8"),
  );
  assert.equal((await lstat(path.join(projectRoot, "AGENTS.md"))).isFile(), true);
  assert.equal(await readlink(path.join(projectRoot, "CLAUDE.md")), "AGENTS.md");
  assert.equal(
    await readFile(path.join(projectRoot, "START_HERE.md"), "utf8"),
    await readFile(path.join(setupRoot, "assets", "START_HERE.md"), "utf8"),
  );
  assert.deepEqual((await readdir(projectRoot)).sort(), ["AGENTS.md", "CLAUDE.md", "START_HERE.md"]);
}

test("install-entry-files creates both agent entries and navigation from an unrelated cwd and is idempotent", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const created = run(["--project-root", projectRoot, "--json"], { cwd: setupRoot });
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.stderr, "");
  assert.deepEqual(JSON.parse(created.stdout), {
    valid: true,
    project_root: projectRoot,
    agents: { path: "AGENTS.md", status: "created" },
    claude: { path: "CLAUDE.md", target: "AGENTS.md", status: "created" },
    start_here: { path: "START_HERE.md", status: "created" },
  });
  await validEntries(setupRoot, projectRoot);
  const agentsStats = await lstat(path.join(projectRoot, "AGENTS.md"));
  const claudeStats = await lstat(path.join(projectRoot, "CLAUDE.md"));
  const navigationStats = await lstat(path.join(projectRoot, "START_HERE.md"));

  const unchanged = run(["--project-root", projectRoot], { cwd: setupRoot });
  assert.equal(unchanged.status, 0, unchanged.stderr);
  assert.equal(
    unchanged.stdout,
    "AGENTS.md: unchanged\nCLAUDE.md -> AGENTS.md: unchanged\nSTART_HERE.md: unchanged\nEntry files: unchanged\n",
    "Register each new START_HERE.md template in startHereTemplates so the next release can upgrade it",
  );
  assert.equal((await lstat(path.join(projectRoot, "AGENTS.md"))).ino, agentsStats.ino);
  assert.equal((await lstat(path.join(projectRoot, "CLAUDE.md"))).ino, claudeStats.ino);
  assert.equal((await lstat(path.join(projectRoot, "START_HERE.md"))).ino, navigationStats.ino);
});

test("installed CLI upgrades an old navigation template even when both agent entries are current", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const installed = { tool: path.join(setupRoot, "scripts", "install-entry-files.mjs") };
  const startHere = path.join(projectRoot, "START_HERE.md");
  const initial = run(["--project-root", projectRoot], installed);
  assert.equal(initial.status, 0, initial.stderr);
  await writeFile(startHere, await readFile(oldNavigation));
  await chmod(startHere, 0o664);
  const old = await lstat(startHere);

  const upgraded = run(["--project-root", projectRoot], installed);
  assert.equal(upgraded.status, 0, upgraded.stderr);
  assert.equal(
    upgraded.stdout,
    "AGENTS.md: unchanged\nCLAUDE.md -> AGENTS.md: unchanged\nSTART_HERE.md: replaced\nEntry files: updated\n",
  );
  await validEntries(setupRoot, projectRoot);
  const current = await lstat(startHere);
  assert.notEqual(current.ino, old.ino);
  assert.equal(current.mode & 0o777, old.mode & 0o777);
  const repeated = run(["--project-root", projectRoot, "--json"], installed);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.equal(JSON.parse(repeated.stdout).start_here.status, "unchanged");
  assert.equal((await lstat(startHere)).ino, current.ino);
});

test("install-entry-files preserves edits and links even if they resemble an old template", async (t) => {
  const { projectRoot } = await fixture(t);
  const startHere = path.join(projectRoot, "START_HERE.md");
  const source = path.join(projectRoot, "original.md");
  const original = await readFile(oldNavigation, "utf8");
  const edited = original.replace("# Start here", "# Start Here");
  assert.notEqual(edited, original);
  assert.equal(Buffer.byteLength(edited), Buffer.byteLength(original));

  async function verifyPreserved() {
    const before = await lstat(startHere);
    const result = run(["--project-root", projectRoot, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).start_here.status, "preserved");
    assert.equal((await lstat(startHere)).ino, before.ino);
  }
  await writeFile(startHere, edited);
  await verifyPreserved();
  assert.equal(await readFile(startHere, "utf8"), edited);
  await rm(startHere);
  await writeFile(source, original);
  await link(source, startHere);
  await verifyPreserved();
  await rm(startHere);
  await symlink("original.md", startHere);
  await verifyPreserved();
  assert.equal(await readlink(startHere), "original.md");
  assert.equal(await readFile(source, "utf8"), original);
  await rm(source);
  await verifyPreserved();
  assert.equal(await readlink(startHere), "original.md");
});

test("repairing a hard-linked agent entry cannot make navigation eligible for replacement", async (t) => {
  const { projectRoot } = await fixture(t);
  const startHere = path.join(projectRoot, "START_HERE.md");
  const agents = path.join(projectRoot, "AGENTS.md");
  await cp(oldNavigation, startHere);
  await link(startHere, agents);
  const result = run(["--project-root", projectRoot, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const entries = JSON.parse(result.stdout);
  assert.equal(entries.agents.status, "replaced");
  assert.equal(entries.start_here.status, "preserved");
  assert.deepEqual(await readFile(startHere), await readFile(oldNavigation));
  assert.deepEqual(await readFile(agents), await readFile(path.join(installedSource, "assets", "AGENTS.md")));
});

test("install-entry-files preserves existing navigation files and directories", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const startHere = path.join(projectRoot, "START_HERE.md");
  await writeFile(startHere, "author navigation\n");
  await writeFile(path.join(projectRoot, "README.md"), "author readme\n");

  const preserved = run(["--project-root", projectRoot, "--json"]);
  assert.equal(preserved.status, 0, preserved.stderr);
  assert.equal(JSON.parse(preserved.stdout).start_here.status, "preserved");
  assert.equal(await readFile(startHere, "utf8"), "author navigation\n");
  assert.equal(await readFile(path.join(projectRoot, "README.md"), "utf8"), "author readme\n");

  await rm(startHere);
  await symlink("README.md", startHere);
  const linked = run(["--project-root", projectRoot]);
  assert.equal(linked.status, 0, linked.stderr);
  assert.match(linked.stdout, /START_HERE\.md: preserved/);
  assert.equal(await readlink(startHere), "README.md");

  await rm(startHere);
  await mkdir(startHere);
  await writeFile(path.join(startHere, "own.md"), "preserve\n");
  const directory = run(["--project-root", projectRoot]);
  assert.equal(directory.status, 0, directory.stderr);
  assert.match(directory.stdout, /START_HERE\.md: preserved/);
  assert.equal((await lstat(startHere)).isDirectory(), true);
  await rm(startHere, { recursive: true });
  await rm(path.join(projectRoot, "README.md"));
  const recreated = run(["--project-root", projectRoot]);
  assert.equal(recreated.status, 0, recreated.stderr);
  assert.match(recreated.stdout, /START_HERE\.md: created/);
  assert.match(recreated.stdout, /Entry files: updated/);
  await validEntries(setupRoot, projectRoot);
});

test("install-entry-files replaces regular files, symlinks, and dangling links", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const sentinel = path.join(projectRoot, "sentinel.txt");
  await writeFile(sentinel, "preserve\n");
  await writeFile(path.join(projectRoot, "AGENTS.md"), "custom agents\n");
  await symlink("other.md", path.join(projectRoot, "CLAUDE.md"));

  const replaced = run(["--project-root", projectRoot]);
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(
    replaced.stdout,
    "AGENTS.md: replaced\nCLAUDE.md -> AGENTS.md: replaced\nSTART_HERE.md: created\nEntry files: updated\n",
  );
  assert.equal(await readFile(sentinel, "utf8"), "preserve\n");
  await writeFile(path.join(projectRoot, "AGENTS.md"), "custom again\n");
  await rm(path.join(projectRoot, "CLAUDE.md"));
  await symlink("missing-target", path.join(projectRoot, "CLAUDE.md"));
  const dangling = run(["--project-root", projectRoot, "--json"]);
  assert.equal(dangling.status, 0, dangling.stderr);
  assert.equal(JSON.parse(dangling.stdout).agents.status, "replaced");
  assert.equal(JSON.parse(dangling.stdout).claude.status, "replaced");
  assert.equal(await readFile(sentinel, "utf8"), "preserve\n");
  const files = await readdir(projectRoot);
  assert.deepEqual(files.filter((file) => file.endsWith(".tmp")), []);
});

test("install-entry-files rejects a directory before changing either target", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  await writeFile(path.join(projectRoot, "AGENTS.md"), "preserve\n");
  await mkdir(path.join(projectRoot, "CLAUDE.md"));
  const blocked = run(["--project-root", projectRoot, "--json"]);
  assert.equal(blocked.status, 1);
  assert.equal(blocked.stdout, "");
  assert.match(blocked.stderr, /CLAUDE\.md: is a directory/);
  assert.equal(await readFile(path.join(projectRoot, "AGENTS.md"), "utf8"), "preserve\n");
  assert.equal((await lstat(path.join(projectRoot, "CLAUDE.md"))).isDirectory(), true);
  assert.deepEqual((await readdir(projectRoot)).sort(), ["AGENTS.md", "CLAUDE.md"]);

  await rm(path.join(projectRoot, "CLAUDE.md"), { recursive: true });
  await writeFile(path.join(projectRoot, "CLAUDE.md"), "preserve link\n");
  await rm(path.join(projectRoot, "AGENTS.md"));
  await mkdir(path.join(projectRoot, "AGENTS.md"));
  const agentsBlocked = run(["--project-root", projectRoot]);
  assert.equal(agentsBlocked.status, 1);
  assert.match(agentsBlocked.stderr, /AGENTS\.md: is a directory/);
  assert.equal(await readFile(path.join(projectRoot, "CLAUDE.md"), "utf8"), "preserve link\n");
  assert.equal((await lstat(path.join(projectRoot, "AGENTS.md"))).isDirectory(), true);
  await assert.rejects(readFile(path.join(projectRoot, "START_HERE.md"), "utf8"), { code: "ENOENT" });
});

test("install-entry-files verifies the installed copy and reports argument errors", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const installedTool = path.join(setupRoot, "scripts", "install-entry-files.mjs");
  const installed = run(["--project-root", projectRoot, "--json"], { tool: installedTool });
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(JSON.parse(installed.stdout).claude.status, "created");
  await validEntries(setupRoot, projectRoot);

  const help = run(["--help"], { tool: installedTool });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /check\.mjs --project-root DIR --diagnose/);
  assert.match(help.stdout, /START_HERE\.md is created when absent.*known older template/);
  assert.doesNotMatch(help.stdout, /Run doctor\.mjs/);
  for (const args of [[], ["--project-root"], ["--unknown"], ["--project-root", projectRoot, "extra"]]) {
    const invalid = run(args);
    assert.equal(invalid.status, 2);
    assert.match(invalid.stdout, /Usage:/);
  }

  await writeFile(path.join(setupRoot, "assets", "references", "terminology.md"), "drift\n");
  await writeFile(path.join(projectRoot, "AGENTS.md"), "preserve\n");
  await writeFile(path.join(projectRoot, "START_HERE.md"), await readFile(oldNavigation));
  const payloadFailure = run(["--project-root", projectRoot], { tool: installedTool });
  assert.equal(payloadFailure.status, 1);
  assert.match(payloadFailure.stderr, /payload is incomplete/);
  assert.equal(await readFile(path.join(projectRoot, "AGENTS.md"), "utf8"), "preserve\n");
  assert.deepEqual(await readFile(path.join(projectRoot, "START_HERE.md")), await readFile(oldNavigation));

  const missingRoot = run(["--project-root", path.join(projectRoot, "missing")]);
  assert.equal(missingRoot.status, 1);
  assert.match(missingRoot.stderr, /ENOENT/);
});
