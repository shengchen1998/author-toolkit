import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { extractReportEnvelope } from "../scripts/lib/index.mjs";
import { createEvidenceFixture, evidenceScopeId } from "./evidence-fixture.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const setup = path.join(root, "skills/setup-author-toolkit");
const chapter = "manuscript/chapter-01.md";
const intent = "reports/current-scope-review/intent-r2.md";
const indexPath = "reports/coverage-index.json";
const mismatch = { path: chapter, version_type: "sha256", version: "a".repeat(64) };

function run(script, args, status = 0) {
  const result = spawnSync(process.execPath, [path.resolve(root, script), ...args], { encoding: "utf8" });
  assert.equal(result.status, status, result.stderr || result.stdout);
  return result.stdout;
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const directory = await mkdtemp(path.join(root, ".test-output", "evidence-inputs-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { projectRoot, manifest } = await createEvidenceFixture(exampleRoot(), path.join(setup, "assets"), directory);
  const file = (name) => path.join(projectRoot, name);
  const manifestPath = file(".author-toolkit/project.json");
  const args = ["--project-root", projectRoot, "--full"];
  const check = (...extra) => JSON.parse(run("scripts/check.mjs", [...args, "--json", ...extra]));
  const matching = { ...mismatch, version: manifest.current_scope.files[0].sha256 };
  const report = async (name, fields) => {
    const text = await readFile(file(intent), "utf8");
    const envelope = { ...extractReportEnvelope(text), inputs: [matching], ...fields };
    await writeFile(file(name), text.replace(/```json\n[\s\S]*?\n```/, `\`\`\`json\n${JSON.stringify(envelope)}\n\`\`\``));
  };
  const register = (reports) => run("scripts/findings.mjs", [
    "record-findings", "--manifest", manifestPath, ...reports.flatMap((name) => ["--report", name]),
  ]);
  for (const perspective of ["intent", "standards", "fresh"]) {
    const target = file(`reports/current-scope-review/${perspective}-r2.md`);
    await writeFile(target, (await readFile(target, "utf8")).replace(mismatch.version, matching.version));
  }
  return { file, manifest, manifestPath, args, check, matching, report, register };
}

test("full check surfaces downstream input changes after a same-scope manuscript update without failing gates", async (t) => {
  const { file, manifest, manifestPath, args, check, report, register } = await fixture(t);
  for (const stage of ["prose", "ai-cleanup"]) {
    await report(`reports/${stage}.md`, { stage, audit: stage, report_id: stage });
  }
  register(["reports/prose.md", "reports/ai-cleanup.md"]);
  assert.equal(check().evidence.input_mismatches.count, 0);

  await writeFile(file(chapter), "A revised chapter.\n");
  assert.equal(JSON.parse(run("scripts/check.mjs", [...args, "--json"], 1)).evidence, null);
  const failed = JSON.parse(run("scripts/check.mjs", [...args, "--json", "--summary"], 1));
  assert.equal(failed.valid, false);
  assert.ok(failed.validation.checks.some((check) => !check.valid));
  run("scripts/check.mjs", [...args, "--summary"], 2);
  run("scripts/check.mjs", [...args, "--json", "--summary", "--details"], 2);
  const scopeArgs = ["--manifest", manifestPath, "--scope-id", evidenceScopeId];
  run("scripts/record-scope.mjs", [...scopeArgs, "--status", "proposed", "--description", "Updated text",
    ...manifest.current_scope.files.flatMap(({ path }) => ["--file", path])]);
  run("scripts/record-scope.mjs", [...scopeArgs, "--confirm"]);

  const result = check();
  assert.ok(result.valid && result.evidence.valid && result.execution_gate.valid);
  const summary = result.evidence.input_mismatches;
  assert.deepEqual(summary.operations, ["ai-cleanup", "current-scope-review", "prose"]);
  const compact = JSON.parse(run("scripts/check.mjs", [...args, "--json", "--summary"]));
  assert.deepEqual(compact.evidence.input_mismatches, summary);
  assert.deepEqual(compact.status, result.status);
  assert.deepEqual(compact.execution_gate, result.execution_gate);
  assert.ok(compact.evidence.omitted_passed_checks > 0);
  assert.deepEqual(compact.evidence.checks, result.evidence.checks.filter((check) => check.status));
  assert.equal(summary.count, 8);
  assert.equal(summary.omitted_count, 0);
  assert.ok(summary.items.every((item) => item.reason === "current_scope_sha256_mismatch" && item.input_path === chapter));
  assert.ok(summary.items.some((item) => item.path === "reports/coverage/unit-intent-r2.json" && item.source_report === intent));
  assert.equal(summary.items.filter((item) => item.path === intent).length, 1);
  assert.ok(summary.items.every((item) => !item.path.includes("-r1")));
  assert.deepEqual(JSON.parse(run(path.join(setup, "scripts/check.mjs"), [...args, "--json"])).evidence.input_mismatches, summary);
  const text = run("scripts/check.mjs", args);
  assert.match(text, /Non-blocking evidence input mismatches: 8 \(ai-cleanup, current-scope-review, prose\)/);
  assert.match(text, /prose: reports\/prose.md: manuscript\/chapter-01.md SHA-256 differs from current scope/);
  assert.match(text, /Preflight: passed/);
});

test("only explicit current-scope manuscript hashes are comparable, even on linked reports", async (t) => {
  const { file, report, matching, args, check } = await fixture(t);
  await report(intent, { inputs: [
    { ...matching, version: matching.version.toUpperCase() },
    { ...mismatch, path: "manuscript/chapter-02.md", version_type: "author" },
    { ...mismatch, path: "manuscript/chapter-03.md", version: "unknown" },
    { ...mismatch, path: "story-bible.md" },
    { ...mismatch, path: "missing.md" },
  ] });
  assert.deepEqual(check().evidence.input_mismatches, { count: 0, operations: [], items: [], omitted_count: 0 });
  assert.doesNotMatch(run("scripts/check.mjs", args), /evidence input mismatches/);

  for (const round of [1, 2]) {
    const target = file(`reports/current-scope-review/intent-r${round}.md`);
    const text = await readFile(target, "utf8");
    await writeFile(target, text.replace(evidenceScopeId, "older").replace(matching.version.toUpperCase(), mismatch.version));
  }
  assert.equal(check().evidence.input_mismatches.count, 0);
  await rm(file(indexPath));
  assert.equal(check("--scope-id", "older").evidence.input_mismatches, null);
});

test("active synthesis and indexed unit paths remain comparable when source reports are superseded", async (t) => {
  const { file, report, register, check } = await fixture(t);
  const index = JSON.parse(await readFile(file(indexPath), "utf8"));
  const source = "reports/local.md";
  const synthesis = "reports/synthesis.md";
  for (const [name, input] of [[source, { ...mismatch, path: "manuscript/chapter-02.md" }], [synthesis, mismatch]]) {
    await report(name, { report_id: path.basename(name, ".md"), inputs: [input], created_at: "2026-11-15T01:00:00Z" });
  }
  register([source, synthesis]);
  index.entries[0].synthesis_report = synthesis;
  await writeFile(file(indexPath), JSON.stringify(index));
  const unitPath = index.entries[0].units[0].path;
  const unit = JSON.parse(await readFile(file(unitPath), "utf8"));
  unit.scope_id = "earlier";
  unit.source_report = source;
  unit.paths[0].sha256 = mismatch.version;
  await writeFile(file(unitPath), JSON.stringify(unit));
  const summary = check().evidence.input_mismatches;
  assert.deepEqual(summary.items.map((item) => item.path), [synthesis, unitPath]);
  assert.ok(summary.items.every((item) => item.input_path === chapter));
});

test("source-only reports compare the union of indexed unit paths even when unit hashes match", async (t) => {
  const { file, report, register, manifest, check, args } = await fixture(t);
  const source = "reports/local.md";
  const files = manifest.current_scope.files;
  await report(source, {
    report_id: "local",
    created_at: "2026-11-15T01:00:00Z",
    inputs: files.map(({ path }) => ({ ...mismatch, path })),
  });
  register([source]);
  const index = JSON.parse(await readFile(file(indexPath), "utf8"));
  for (const [i, ref] of index.entries[0].units.slice(0, 2).entries()) {
    const unit = JSON.parse(await readFile(file(ref.path), "utf8"));
    unit.source_report = source;
    unit.paths = [files[i]];
    await writeFile(file(ref.path), JSON.stringify(unit));
  }
  const summary = check().evidence.input_mismatches;
  assert.deepEqual(summary.items.map((item) => [item.path, item.input_path]), [
    [source, chapter],
    [source, "manuscript/chapter-02.md"],
  ]);
  const installed = JSON.parse(run(path.join(setup, "scripts/check.mjs"), [...args, "--json"]));
  assert.deepEqual(installed.evidence.input_mismatches, summary);
});

test("bounded mismatch details preserve every affected operation including those past the limit", async (t) => {
  const { report, register, args, check } = await fixture(t);
  const names = [];
  for (let i = 0; i < 14; i += 1) {
    const id = `audit-${String(i).padStart(2, "0")}`;
    const name = `reports/${id}.md`;
    await report(name, { stage: i < 13 ? "prose" : "ai-cleanup", report_id: id, audit: id, inputs: [mismatch, mismatch] });
    names.push(name);
  }
  register(names);
  const summary = check("--details").evidence.input_mismatches;
  assert.deepEqual(summary.operations, ["ai-cleanup", "prose"]);
  assert.equal(summary.count, 14);
  assert.equal(summary.items.length, 12);
  assert.equal(summary.omitted_count, 2);
  assert.match(run("scripts/check.mjs", args), /2 more evidence input mismatches/);
});
