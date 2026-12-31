import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
  const { stale_findings, ...blockers } = result.status.recorded_blockers;
  assert.deepEqual(stale_findings, []);
  assert.deepEqual(compact.status, { ...result.status, recorded_blockers: { ...blockers, stale_by_operation: {} } });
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

test("successful full and digest summaries bound project-wide stale findings and preserve the selected blocker", async (t) => {
  const { file, manifest, manifestPath, args, check } = await fixture(t);
  const blocked = { operation: "structure", scope_id: evidenceScopeId, reason: "Check the affected chapters." };
  Object.assign(manifest.pending_action, blocked, { status: "blocked" });
  await writeFile(manifestPath, JSON.stringify(manifest));
  const before = check("--summary");

  const tracker = file(manifest.paths.audit_tracker);
  const original = await readFile(tracker, "utf8");
  const rows = Array.from({ length: 125 }, (_, index) => {
    const stage = index < 100 ? "current-scope-review" : index < 120 ? "structure" : `legacy-${index}`;
    const report = index < 100 ? intent : "reports/structure/2026-01-17_structure.md";
    return `| STALE-${100 + index} | ${stage} | audit | ${chapter} | stale | ${report} | 2026-11-17T00:00:00Z | ${"旧版记录".repeat(100)} |`;
  });
  await writeFile(tracker, original.replace("\n\n## Audit runs", `\n${rows.join("\n")}\n\n## Audit runs`));
  const summary = check("--summary");
  assert.deepEqual(summary.status.recorded_blockers, {
    stale_finding_count: rows.length,
    stale_by_operation: { "current-scope-review": 100, structure: 20, other: 5 },
    blocked_pending_action: blocked,
  });
  assert.ok(JSON.stringify(summary).length < JSON.stringify(before).length + 128);
  const statusArgs = ["--manifest", manifestPath, "--scope-id", evidenceScopeId, "--require-execution", "--json", "--summary"];
  assert.deepEqual(JSON.parse(run("scripts/status.mjs", statusArgs)), summary.status);
  assert.deepEqual(JSON.parse(run(path.join(setup, "scripts/status.mjs"), statusArgs)), summary.status);
  const complete = check().status.recorded_blockers;
  assert.equal(complete.stale_findings.length, rows.length);
  assert.deepEqual(check("--details").status.recorded_blockers, complete);

  const digest = ["--project-root", file("."), "--digest", "--json"];
  const ordinary = JSON.parse(run("scripts/check.mjs", digest));
  assert.deepEqual(ordinary.status.recorded_blockers, complete);
  const startup = JSON.parse(run(path.join(setup, "scripts/check.mjs"), [...digest, "--summary"]));
  assert.deepEqual(startup.status, summary.status);
  assert.deepEqual(startup.projection, ordinary.projection);
  assert.deepEqual(startup.state_drift_warnings, ordinary.state_drift_warnings);
  assert.equal(startup.digest.refreshed, true);
  assert.equal(startup.execution_gate, null);
  assert.equal(startup.evidence, null);

  await writeFile(file(indexPath), "{}");
  const failed = JSON.parse(run(path.join(setup, "scripts/check.mjs"), [...args, "--json", "--summary"], 1));
  assert.deepEqual(failed.status.recorded_blockers, complete);
  assert.ok(failed.evidence.checks.some((row) => !row.valid && row.path === indexPath));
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
  assert.equal(check("--scope-id", "older").evidence.review_coverage, null);
});

test("full check separates selected review jobs from current versions, modes and completion", async (t) => {
  const { file, manifest, manifestPath, args, check } = await fixture(t);
  const jobs = ".author-toolkit/reviews";
  const read = async (name) => JSON.parse(await readFile(file(name), "utf8"));
  const save = (name, value) => writeFile(file(name), JSON.stringify(value));
  const intentJob = `${jobs}/review-intent-r2.json`;
  const original = await read(intentJob);
  await save("sessions/request.json", { ...original, mode: "request", job_id: "request" });
  const files = manifest.current_scope.files;
  const fourth = { ...files[0], path: "manuscript/chapter-04.md" };
  await writeFile(file(fourth.path), await readFile(file(chapter)));
  files.push(fourth);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const sources = await Promise.all(files.map(async (source) => {
    const text = await readFile(file(source.path), "utf8");
    return { ...source, line_count: text.replace(/\n$/, "").split("\n").length };
  }));
  for (const perspective of ["intent", "standards", "fresh"]) {
    const name = `${jobs}/review-${perspective}-r2.json`;
    const job = await read(name);
    job.files = sources;
    job.chunks[0].sources = sources.map(({ line_count, ...source }) => ({ ...source, line_start: 1, line_end: line_count }));
    await save(name, job);
    if (perspective === "fresh") {
      const reader = await read(job.reviewer_state_path);
      reader.chunks[0].sources = job.chunks[0].sources;
      await save(job.reviewer_state_path, reader);
    }
  }
  const all = check().evidence.review_coverage;
  assert.equal(all["current-scope"].jobs_complete, true);
  assert.equal(all.request.intent.inputs_match_scope, true);
  assert.equal(all.request.intent.path, "sessions/request.json");
  assert.equal(all.request.standards, null);
  assert.equal(all.request.jobs_complete, false);
  const changed = await read(intentJob);
  const shortened = structuredClone(changed);
  shortened.files[1].line_count -= 1;
  shortened.chunks[0].sources[1].line_end -= 1;
  await save(intentJob, shortened);
  const failed = JSON.parse(run(path.join(setup, "scripts/check.mjs"), [...args, "--json", "--summary"], 1));
  const coverage = failed.evidence.review_coverage["current-scope"];
  assert.equal(coverage.jobs_complete, false);
  assert.equal(coverage.intent.valid, false);
  assert.equal(coverage.fresh.valid, true);
  assert.equal(failed.evidence.checks.find((row) => row.path === intentJob).errors[0].instancePath, "/files/1/line_count");
  // A historical version is still inspectable, but never satisfies current coverage.
  shortened.files[1].sha256 = mismatch.version;
  shortened.chunks[0].sources[1].sha256 = mismatch.version;
  await save(intentJob, shortened);
  assert.equal(check().evidence.review_coverage["current-scope"].intent.inputs_match_scope, false);
  changed.files[3].sha256 = mismatch.version;
  changed.chunks[0].sources[3].sha256 = mismatch.version;
  await save(intentJob, changed);
  const result = check("--summary");
  assert.ok(result.valid && result.validation.valid && result.evidence.valid);
  const current = result.evidence.review_coverage["current-scope"];
  assert.equal(current.jobs_complete, false);
  assert.equal(current.intent.path, intentJob);
  assert.equal(current.intent.status, "complete");
  assert.equal(current.intent.inputs_match_scope, false);
  assert.equal(current.intent.omitted_file_count, 1);
  assert.deepEqual(current.intent.files, files.slice(0, 3));
  assert.equal(current.standards.inputs_match_scope, true);
  assert.equal(current.fresh.inputs_match_scope, true);
  const full = check("--details").evidence.review_coverage["current-scope"];
  assert.equal(full.intent.files[3].sha256, mismatch.version);
  assert.equal(full.intent.omitted_file_count, 0);
  assert.match(run("scripts/check.mjs", args), /intent: complete, inputs differ from scope/);
  changed.files[3].sha256 = fourth.sha256;
  changed.chunks[0].sources[3].sha256 = fourth.sha256;
  changed.status = "in_progress";
  changed.coverage = "partial";
  await save(intentJob, changed);
  const partial = check().evidence.review_coverage["current-scope"];
  assert.equal(partial.intent.inputs_match_scope, true);
  assert.equal(partial.jobs_complete, false);
});

test("explicit JSON report checks batch bounded metadata and compare only safe declared input versions", async (t) => {
  const { file, args, report, matching } = await fixture(t);
  const second = "reports/current-scope-review/standards-r2.md";
  const query = [...args.slice(0, 2), "--json", "--report", second, "--report", intent];
  const checks = (...extra) => JSON.parse(run("scripts/validate.mjs", [...query, ...extra])).checks
    .filter((check) => check.report).map((check) => check.report);
  const digest = createHash("sha256").update(await readFile(file(second))).digest("hex");
  const dependency = { ...matching, path: second, version: digest };
  await report(intent, { inputs: [matching, dependency] });
  const [source, parent] = checks();
  assert.equal(source.sha256, digest);
  assert.equal(parent.scope_id, evidenceScopeId);
  assert.equal(parent.review_mode, "current-scope");
  assert.equal(parent.operation_coverage, "full");
  assert.equal(parent.subchecks, "intent");
  assert.deepEqual(parent.finding_ids, []);
  assert.equal(parent.inputs_match, true);
  assert.deepEqual(parent.inputs[1], { ...dependency, actual_sha256: digest, matches: true });
  await writeFile(file(second), (await readFile(file(second), "utf8")) + "\n");
  const changed = checks();
  assert.equal(changed[1].inputs_match, false);
  assert.equal(changed[1].inputs[1].matches, false);
  assert.equal(changed[1].inputs[1].actual_sha256, changed[0].sha256);
  await symlink(root, file("outside"));
  await symlink(file(chapter), file("link"));
  const external = "examples/fiction-revision-en/reports/structure/2026-01-17_structure.md";
  await symlink(path.join(root, external), file("alias.md"));
  for (const report of ["alias.md", `outside/${external}`]) {
    const failed = JSON.parse(run("scripts/validate.mjs", [...args.slice(0, 2), "--json", "--report", report], 1));
    assert.equal(failed.checks.some((row) => row.report), false);
    assert.match(failed.checks.at(-1).errors[0].message, /expected a regular file/);
  }
  const unverifiable = ["outside/package.json", "link", "absent.md"].map((path) => ({ ...matching, path }));
  await report(intent, { inputs: [
    ...unverifiable, { ...matching, version_type: "author" }, ...Array(10).fill(dependency),
  ] });
  const bounded = checks()[1];
  assert.equal(bounded.inputs_match, false);
  assert.ok(bounded.inputs.slice(0, 4).every((input) => input.actual_sha256 === null && input.matches === null));
  assert.equal(bounded.inputs.length, 12);
  assert.equal(bounded.omitted_input_count, 2);
  assert.equal(checks("--details")[1].inputs.length, 14);
  await report(intent, { inputs: [matching, matching] });
  assert.equal(checks()[1].inputs_match, false);
  run("scripts/validate.mjs", ["--report", file(intent), "--json", "--details"], 2);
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
