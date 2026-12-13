import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { inspectSetupPayload } from "../scripts/lib/setup-payload.mjs";
import { root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "doctor.mjs");
const installedSource = path.join(root, "skills", "setup-author-toolkit");
const siblingSource = path.join(root, "skills", "author-project");

function run(args = [], options = {}) {
  return spawnSync(process.execPath, [options.tool ?? tool, ...args], {
    cwd: options.cwd ?? root,
    encoding: "utf8",
  });
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "doctor-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const setupRoot = path.join(temporary, "setup-author-toolkit");
  await cp(installedSource, setupRoot, { recursive: true });
  const doctorSource = await readFile(tool);
  await writeFile(path.join(setupRoot, "scripts", "doctor.mjs"), doctorSource);
  const manifestPath = path.join(setupRoot, "assets", "payload-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const doctorEntry = manifest.files.find((entry) => entry.path === "scripts/doctor.mjs");
  if (doctorEntry) {
    doctorEntry.sha256 = createHash("sha256").update(doctorSource).digest("hex");
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  const siblingRoot = path.join(temporary, "author-project");
  await cp(siblingSource, siblingRoot, { recursive: true });
  for (const name of ["revise-fiction", "revise-draft"]) {
    await cp(path.join(root, "skills", name), path.join(temporary, name), { recursive: true });
  }
  const projectRoot = path.join(temporary, "writing-project");
  await mkdir(projectRoot);
  await cp(path.join(setupRoot, "assets", "AGENTS.md"), path.join(projectRoot, "AGENTS.md"));
  await symlink("AGENTS.md", path.join(projectRoot, "CLAUDE.md"));
  return { temporary, setupRoot, siblingRoot, projectRoot };
}

test("doctor reports a bounded summary for a complete installed payload", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const json = run(["--project-root", projectRoot, "--json"], {
    tool: path.join(setupRoot, "scripts", "doctor.mjs"),
  });
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.payload_manifest, "payload-manifest.json");
  assert.match(parsed.payload_digest, /^[a-f\d]{64}$/);
  assert.equal(parsed.version, "3.2.0");
  assert.equal(parsed.clis, 24);
  assert.deepEqual(parsed.sibling, { checked: false, name: null, files: 0 });
  assert.deepEqual(parsed.siblings, []);
  assert.equal(parsed.project.agents, "ok");
  assert.equal(parsed.project.claude, "ok");
  assert.deepEqual(parsed.failures, []);
  assert.deepEqual(parsed.payload_failures, []);
  assert.deepEqual(parsed.entry_failures, []);

  const result = run(["--project-root", projectRoot], {
    tool: path.join(setupRoot, "scripts", "doctor.mjs"),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    new RegExp(
      `^Setup payload: \\d+ files \\(\\d+ references, 24 CLIs\\); digest ${parsed.payload_digest.slice(0, 8)}; project entry files included\\nPayload failures: 0\\nProject entry failures: 0\\nProject state: not checked\\n$`,
    ),
  );
  assert.equal(result.stderr, "");
});

test("doctor payload digest identifies normalized payload content", async (t) => {
  const { setupRoot } = await fixture(t);
  const installedTool = path.join(setupRoot, "scripts", "doctor.mjs");
  const initialResult = run(["--json"], { tool: installedTool });
  assert.equal(initialResult.status, 0, initialResult.stderr);
  const initial = JSON.parse(initialResult.stdout);
  assert.match(initial.payload_digest, /^[a-f\d]{64}$/);

  const manifestPath = path.join(setupRoot, "assets", "payload-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.files.reverse();
  await writeFile(manifestPath, JSON.stringify(manifest));
  const reformattedResult = run(["--json"], { tool: installedTool });
  assert.equal(reformattedResult.status, 0, reformattedResult.stderr);
  assert.equal(JSON.parse(reformattedResult.stdout).payload_digest, initial.payload_digest);

  const skillPath = path.join(setupRoot, "SKILL.md");
  const skill = `${await readFile(skillPath, "utf8")}\n`;
  await writeFile(skillPath, skill);
  manifest.files.find((entry) => entry.path === "SKILL.md").sha256 = createHash("sha256")
    .update(skill)
    .digest("hex");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const changedResult = run(["--json"], { tool: installedTool });
  assert.equal(changedResult.status, 0, changedResult.stderr);
  const changed = JSON.parse(changedResult.stdout);
  assert.equal(changed.valid, true);
  assert.notEqual(changed.payload_digest, initial.payload_digest);
});

test("source doctor resolves the checked-in setup skill", () => {
  const json = run(["--json"]);
  assert.equal(json.status, 0, json.stderr);
  const digestPrefix = JSON.parse(json.stdout).payload_digest.slice(0, 8);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    new RegExp(
      `Setup payload: \\d+ files \\(\\d+ references, 24 CLIs\\); digest ${digestPrefix}\\nPayload failures: 0\\nProject entry check: skipped \\(no --project-root\\)\\nProject state: not checked`,
    ),
  );
  assert.doesNotMatch(result.stdout, /Project entry failures:/);
});

test("doctor optionally checks the required author-project sibling files", async (t) => {
  const { setupRoot, siblingRoot } = await fixture(t);
  const installedTool = path.join(setupRoot, "scripts", "doctor.mjs");
  const args = ["--require-sibling", "author-project"];
  const help = run(["--help"], { tool: installedTool });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Repeat --require-sibling to verify required regular files/);
  const complete = run(args, { tool: installedTool });
  assert.equal(complete.status, 0, complete.stderr);
  assert.match(
    complete.stdout,
    /Sibling author-project: 7 required files\nSibling author-project failures: 0\n/,
  );

  const json = run([...args, "--json"], { tool: installedTool });
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.deepEqual(parsed.sibling, { checked: true, name: "author-project", files: 7 });
  assert.deepEqual(parsed.siblings, [{ name: "author-project", files: 7 }]);
  assert.deepEqual(parsed.sibling_failures, []);

  await rm(path.join(siblingRoot, "references", "operations.md"));
  const ordinary = run([], { tool: installedTool });
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.doesNotMatch(ordinary.stdout, /Sibling author-project/);

  const missing = run(args, { tool: installedTool });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Payload failures: 0\nSibling author-project: 7 required files/);
  assert.match(missing.stdout, /Sibling author-project failures: 1/);
  assert.match(missing.stdout, /sibling:author-project\/references\/operations\.md: missing or unreadable/);
  assert.match(missing.stdout, /Exit reason: incomplete toolkit installation; stop setup/);
  assert.doesNotMatch(missing.stdout, /SKILL\.md|read-operations\.md/);

  const missingJson = run([...args, "--json"], { tool: installedTool });
  assert.equal(missingJson.status, 1);
  const missingParsed = JSON.parse(missingJson.stdout);
  assert.equal(missingParsed.valid, false);
  assert.deepEqual(missingParsed.payload_failures, []);
  assert.deepEqual(missingParsed.entry_failures, []);
  assert.deepEqual(missingParsed.failures, missingParsed.sibling_failures);
  assert.equal(missingParsed.sibling_failures.length, 1);
});

test("doctor checks every requested strategy sibling and deduplicates repeated names", async (t) => {
  const { temporary, setupRoot } = await fixture(t);
  const installedTool = path.join(setupRoot, "scripts", "doctor.mjs");
  const args = [
    "--require-sibling", "author-project",
    "--require-sibling", "revise-fiction",
    "--require-sibling", "revise-fiction",
    "--require-sibling", "revise-draft",
  ];
  const complete = run([...args, "--json"], { tool: installedTool });
  assert.equal(complete.status, 0, complete.stderr);
  assert.deepEqual(JSON.parse(complete.stdout).siblings, [
    { name: "author-project", files: 7 },
    { name: "revise-fiction", files: 2 },
    { name: "revise-draft", files: 4 },
  ]);

  await rm(path.join(temporary, "revise-fiction"), { recursive: true });
  await rm(path.join(temporary, "revise-draft", "references", "stage-gates.md"));
  await rm(path.join(temporary, "revise-draft", "assets", "draft-baseline-template.md"));
  await rm(path.join(temporary, "revise-draft", "assets", "intake-report-template.md"));
  await rm(path.join(temporary, "revise-draft", "assets", "source-fidelity-reviewer-prompt.md"));
  const missing = run([...args, "--json"], { tool: installedTool });
  assert.equal(missing.status, 1, missing.stderr);
  const parsed = JSON.parse(missing.stdout);
  assert.equal(parsed.valid, false);
  assert.deepEqual(parsed.payload_failures, []);
  assert.deepEqual(parsed.entry_failures, []);
  assert.deepEqual(parsed.sibling_failures.map((failure) => failure.path), [
    "sibling:revise-fiction/references/state-and-findings.md",
    "sibling:revise-fiction/assets/revision-plan-template.md",
    "sibling:revise-draft/references/stage-gates.md",
    "sibling:revise-draft/assets/draft-baseline-template.md",
    "sibling:revise-draft/assets/intake-report-template.md",
    "sibling:revise-draft/assets/source-fidelity-reviewer-prompt.md",
  ]);

  const text = run(args, { tool: installedTool });
  assert.equal(text.status, 1, text.stderr);
  assert.match(text.stdout, /Sibling author-project failures: 0/);
  assert.match(text.stdout, /Sibling revise-fiction: 2 required files\nSibling revise-fiction failures: 2/);
  assert.match(text.stdout, /Sibling revise-draft: 4 required files\nSibling revise-draft failures: 4/);
  assert.match(text.stdout, /Exit reason: incomplete toolkit installation; stop setup/);
});

test("doctor reports only failed payload paths, including missing internal modules and drift", async (t) => {
  const { setupRoot } = await fixture(t);
  await rm(path.join(setupRoot, "scripts", "lib", "digest.mjs"));
  await writeFile(path.join(setupRoot, "assets", "references", "terminology.md"), "drift\n");
  await rm(path.join(setupRoot, "assets", "references", "state-and-findings.md"), { force: true });

  const result = run([], { tool: path.join(setupRoot, "scripts", "doctor.mjs") });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^Setup payload: \d+ files \(\d+ references, 24 CLIs\); digest [a-f\d]{8}\nPayload failures: 2\n/);
  assert.match(result.stdout, /scripts\/lib\/digest\.mjs: missing or unreadable/);
  assert.match(result.stdout, /assets\/references\/terminology\.md: SHA-256 differs/);
  assert.match(result.stdout, /Project entry check: skipped \(no --project-root\)\nProject state: not checked\nExit reason: incomplete installed payload; stop shared work\n$/);
  assert.equal(result.stderr, "");
  assert.doesNotMatch(result.stdout, /state-and-findings/);
  assert.doesNotMatch(result.stdout, /AGENTS\.md|project entry files/);
});

test("doctor detects a missing setup branch reference", async (t) => {
  const { setupRoot } = await fixture(t);
  await rm(path.join(setupRoot, "assets", "setup", "existing-project.md"));
  const result = run([], { tool: path.join(setupRoot, "scripts", "doctor.mjs") });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Payload failures: 1/);
  assert.match(result.stdout, /assets\/setup\/existing-project\.md: missing or unreadable/);
});

test("doctor distinguishes repairable project entry failures without reading project state", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  await writeFile(path.join(projectRoot, "AGENTS.md"), "custom\n");
  await rm(path.join(projectRoot, "CLAUDE.md"));
  await writeFile(path.join(projectRoot, "CLAUDE.md"), "custom\n");
  await mkdir(path.join(projectRoot, ".author-toolkit"));
  await writeFile(path.join(projectRoot, ".author-toolkit", "project.json"), "{ invalid\n");
  const result = run(["--project-root", projectRoot], {
    tool: path.join(setupRoot, "scripts", "doctor.mjs"),
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Payload failures: 0\nProject entry failures: 2\n/);
  assert.match(result.stdout, /- project:AGENTS\.md: different from installed template\n- project:CLAUDE\.md: not a symbolic link\n/);
  assert.match(result.stdout, /Exit reason: project entry files need repair; continue setup entry-file repair\n$/);
  assert.doesNotMatch(result.stdout, /incomplete installed payload|project\.json/);
  assert.equal(result.stderr, "");

  const json = run(["--project-root", projectRoot, "--json"], {
    tool: path.join(setupRoot, "scripts", "doctor.mjs"),
  });
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.files > 0, true);
  assert.equal(parsed.project.agents, "different from installed template");
  assert.equal(parsed.project.claude, "not a symbolic link");
  assert.deepEqual(parsed.payload_failures, []);
  assert.deepEqual(parsed.entry_failures, parsed.failures);
  assert.deepEqual(parsed.failures.map((failure) => failure.path), [
    "project:AGENTS.md",
    "project:CLAUDE.md",
  ]);
});

test("doctor reports payload and entry failures separately when both occur", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  await writeFile(path.join(setupRoot, "assets", "references", "terminology.md"), "drift\n");
  await rm(path.join(projectRoot, "CLAUDE.md"));
  const result = run(["--project-root", projectRoot], {
    tool: path.join(setupRoot, "scripts", "doctor.mjs"),
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Payload failures: 1\n- assets\/references\/terminology\.md: SHA-256 differs/);
  assert.match(result.stdout, /Project entry failures: 1\n- project:CLAUDE\.md: missing or unreadable/);
  assert.match(result.stdout, /Exit reason: incomplete installed payload; stop shared work\n$/);
  assert.doesNotMatch(result.stdout, /continue setup entry-file repair/);
  assert.equal(result.stderr, "");

  const json = run(["--project-root", projectRoot, "--json"], {
    tool: path.join(setupRoot, "scripts", "doctor.mjs"),
  });
  const parsed = JSON.parse(json.stdout);
  assert.deepEqual(parsed.payload_failures.map((failure) => failure.path), [
    "assets/references/terminology.md",
  ]);
  assert.deepEqual(parsed.entry_failures.map((failure) => failure.path), ["project:CLAUDE.md"]);
  assert.deepEqual(parsed.failures, [...parsed.payload_failures, ...parsed.entry_failures]);
});

test("doctor does not guess required files from a missing or invalid manifest", async (t) => {
  const { setupRoot } = await fixture(t);
  const installedTool = path.join(setupRoot, "scripts", "doctor.mjs");
  const manifestPath = path.join(setupRoot, "assets", "payload-manifest.json");
  const original = await readFile(manifestPath, "utf8");
  await rm(manifestPath);
  const missingJson = run(["--json"], { tool: installedTool });
  assert.equal(missingJson.status, 1);
  assert.equal(JSON.parse(missingJson.stdout).payload_digest, null);
  const missing = run([], { tool: installedTool });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Setup payload: 0 files \(0 references, 0 CLIs\); digest unavailable\nPayload failures: 1/);
  assert.match(missing.stdout, /payload-manifest\.json: missing or unreadable/);
  assert.doesNotMatch(missing.stdout, /validate\.mjs|terminology\.md/);

  await writeFile(manifestPath, "{ invalid\n");
  const invalid = run([], { tool: installedTool });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout, /Setup payload: 0 files \(0 references, 0 CLIs\); digest unavailable\nPayload failures: 1/);
  assert.match(invalid.stdout, /payload-manifest\.json: invalid JSON/);
  await writeFile(manifestPath, original);
});

test("doctor rejects unsupported manifest shapes and unsafe paths", async () => {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const temporary = await mkdtemp(path.join(output, "doctor-manifest-"));
  try {
    await mkdir(path.join(temporary, "assets"));
    for (const files of [
      [{ path: "../outside", sha256: "a".repeat(64) }],
      [{ path: "assets/payload-manifest.json", sha256: "a".repeat(64) }],
      [{ path: "assets/AGENTS.md", sha256: "a".repeat(64), extra: true }],
      [{ path: "assets/AGENTS.md", sha256: "invalid" }],
      [
        { path: "assets/AGENTS.md", sha256: "a".repeat(64) },
        { path: "assets/AGENTS.md", sha256: "a".repeat(64) },
      ],
      null,
    ]) {
      await writeFile(
        path.join(temporary, "assets", "payload-manifest.json"),
        JSON.stringify({ schema_version: "1.1", version: "3.1.0", files }),
      );
      const result = await inspectSetupPayload(temporary);
      assert.equal(result.valid, false);
      assert.equal(result.files, 0);
      assert.ok(result.failures.every((failure) => failure.path === "assets/payload-manifest.json"));
    }
    const files = [{ path: "assets/AGENTS.md", sha256: "a".repeat(64) }];
    for (const manifest of [
      { schema_version: "1.0", version: "3.1.0", files },
      { schema_version: "1.1", files },
      { schema_version: "1.1", version: "unversioned", files },
      { schema_version: "1.1", version: "3.1.0", files, extra: true },
    ]) {
      await writeFile(
        path.join(temporary, "assets", "payload-manifest.json"),
        JSON.stringify(manifest),
      );
      const result = await inspectSetupPayload(temporary);
      assert.equal(result.valid, false);
      assert.equal(result.version, null);
      assert.ok(result.failures.every((failure) => failure.path === "assets/payload-manifest.json"));
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test("doctor exposes help and argument errors", async (t) => {
  const { setupRoot } = await fixture(t);
  const installedTool = path.join(setupRoot, "scripts", "doctor.mjs");
  const help = run(["--help"], { tool: installedTool });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /payload-manifest\.json/);
  assert.match(help.stdout, /--require-sibling NAME/);
  assert.match(help.stdout, /author-project, revise-draft, revise-fiction/);
  assert.match(help.stdout, /writes nothing/);
  for (const args of [
    ["--project-root"],
    ["--require-sibling"],
    ["--require-sibling", "author-review"],
    ["--unknown"],
    ["extra"],
  ]) {
    const result = run(args, { tool: installedTool });
    assert.equal(result.status, 2);
    assert.match(result.stdout, /Usage:/);
  }
});
