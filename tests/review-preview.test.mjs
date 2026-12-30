import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { extractReportEnvelope } from "../scripts/lib/markdown.mjs";
import { sha256 } from "../scripts/lib/state-files.mjs";
import { exampleRoot, readManifest, root } from "./helpers.mjs";

async function fixture(t) {
  const out = path.join(root, ".test-output");
  await mkdir(out, { recursive: true });
  const project = await mkdtemp(path.join(out, "review-preview-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  const { current_scope: scope, paths, created_at, updated_at } = await readManifest();
  const [file] = scope.files;
  const jobPath = "sessions/review-preview.json";
  const job = {
    schema_version: "1.0.0", job_id: "preview-1", mode: "request", perspective: "standards",
    scope_id: scope.scope_id, status: "in_progress", coverage: "partial", files: [{ ...file, line_count: 91 }],
    chunks: [{ chunk_id: "part-1", sequence: 1, status: "pending", report: null,
      sources: [{ ...file, line_start: 3, line_end: 5 }] }],
    volumes: [{ volume_id: "phase-1", chunk_ids: ["part-1"], status: "pending", report: null }],
    book: { volume_ids: ["phase-1"], status: "pending", report: null },
    context_budget: { profile: "default", estimate_tokens: 4096 }, next_chunk_id: "part-1",
    reviewer_state_path: "sessions/unused.json", created_at, updated_at,
  };
  const saveJob = () => writeFile(path.join(project, jobPath), JSON.stringify(job));
  const tracker = path.join(project, paths.audit_tracker);
  const body = "## Language coverage\n\nfull\n\n## Review coverage\n\nRead lines 3 to 5.\n";
  const finding = {
    id: "STANDARD-002", audit: "author-review-standards", technique: "clarity", issue: "A cue is missing.",
    location: { file: file.path, scope: "line", line: 3, quote: "Tide Archive" }, severity: "suggestion", confidence: "judgment",
    recommendation: "Clarify the opening.",
  };
  const input = { path: file.path, version_type: "sha256", version: file.sha256 };
  const engine = {
    name: "conversational", version: "unknown", degraded: false,
    notes: `scope_id=${scope.scope_id}; review_mode=request; subchecks=standards; reviewer=preview-1; context_source=isolated; operation_coverage=partial; coverage=full`,
  };
  const attempt = {
    unit: "part-1", body, sources: [finding], inputs: [input], envelope: {},
    dispositions: [{ source_id: finding.id, finding_id: finding.id }],
  };
  async function run(extra, status = 0) {
    const draft = JSON.stringify({ body, engine: { notes: `${engine.notes}; unit=${attempt.unit}` },
      inputs: attempt.inputs, findings: attempt.sources });
    const envelope = { audit: finding.audit, skill: { name: "author-review" }, engine, ...attempt.envelope };
    const files = ["body.md", "draft.json", "rows.json", "final.json"].map((name) => path.join(project, name));
    const contents = [attempt.body, draft, JSON.stringify(attempt.dispositions), JSON.stringify(envelope)];
    await Promise.all(files.map((file, index) => writeFile(file, contents[index])));
    const result = spawnSync(process.execPath, [
      path.join(root, "scripts/scaffold-report.mjs"), "--manifest", path.join(project, ".author-toolkit/project.json"),
      "--body", files[0], "--review-draft", files[1], "--review-dispositions", files[2], "--envelope", files[3],
      "--review-draft-sha256", sha256(draft), "--review-draft-count", String(attempt.sources.length),
      "--preset", "current-scope-review", "--scope-id", scope.scope_id, "--input", file.path,
      "--record-findings", "--json", ...extra,
    ], { encoding: "utf8" });
    assert.equal(result.status, status, result.stderr || result.stdout);
    return status ? result.stderr : JSON.parse(result.stdout);
  }
  return { project, job, jobPath, saveJob, tracker, finding, attempt, run };
}

test("an adjusted synthesis binds preview to its child, original and reconciled review before ingestion", async (t) => {
  const { project, job, jobPath, saveJob, tracker, finding, attempt, run } = await fixture(t);
  await saveJob();
  const assignment = ["--review-job", jobPath];
  const child = await run([...assignment, "--output", "reports/part.md"]);
  Object.assign(job.chunks[0], { status: "complete", report: child.path });
  job.next_chunk_id = null;
  await saveJob();
  const prior = await readFile(tracker, "utf8");
  const source = { ...finding, id: "STANDARD-100", issue: "The cue remains absent across the phase." };
  const { technique, issue, ...final } = finding;
  attempt.unit = "phase-1";
  attempt.sources = [source];
  attempt.inputs.push({ path: child.path, version_type: "sha256", version: child.sha256 });
  attempt.dispositions = [{ source_id: source.id, finding_id: finding.id, adjustment_reason: "The gap affects the whole phase." }];
  attempt.envelope = { findings: [{ ...final, severity: "warning" }] };
  const common = [...assignment, "--reuse-finding-id", finding.id];
  const output = "reports/phase.md";
  const publish = [...common, "--output", output];
  assert.match(await run(publish, 1), /--preview-sha256/);
  const preview = await run([...common, "--preview"]);
  assert.equal(preview.changes[0].reused, true);
  assert.ok(preview.changes[0].changed_fields.includes("severity"));
  assert.match(preview.preview_sha256, /^[a-f0-9]{64}$/);
  const checked = [...publish, "--preview-sha256", preview.preview_sha256];
  job.chunks[0].sources[0].line_end = 4;
  await saveJob();
  assert.match(await run(checked, 1), /--preview-sha256/);
  job.chunks[0].sources[0].line_end = 5;
  await saveJob();
  for (const [target, key] of [
    [attempt, "body"], [source, "issue"], [attempt.dispositions[0], "adjustment_reason"],
    [attempt.envelope.findings[0], "recommendation"],
  ]) {
    const previous = target[key];
    target[key] += " Changed.";
    assert.match(await run(checked, 1), /--preview-sha256/);
    target[key] = previous;
  }
  await assert.rejects(readFile(path.join(project, output)), { code: "ENOENT" });
  assert.equal(await readFile(tracker, "utf8"), prior);
  const published = await run(checked);
  assert.equal(published.preview_sha256, preview.preview_sha256);
  assert.deepEqual(published.changes, preview.changes);
  assert.deepEqual(published.record_findings.updated, [finding.id]);
  const report = extractReportEnvelope(await readFile(path.join(project, output), "utf8"));
  assert.deepEqual(report.findings, [{ ...finding, severity: "warning" }]);
  assert.deepEqual(report.inputs, attempt.inputs);
});

test("preview and ingestion reject the same occupied IDs and untraceable tracker identities", async (t) => {
  const { project, tracker, attempt, run, finding } = await fixture(t);
  const prior = await run(["--output", "reports/first.md"]);
  const recorded = await readFile(tracker, "utf8");
  const output = "reports/new/again.md";
  async function reject(pattern) {
    const before = await readFile(tracker, "utf8");
    for (const args of [["--preview"], ["--output", output]]) {
      assert.match(await run(args, 1), pattern);
      assert.equal(await readFile(tracker, "utf8"), before);
      await assert.rejects(readFile(path.join(project, "reports/new")), { code: "ENOENT" });
    }
  }
  attempt.envelope = { report_id: prior.report_id };
  await reject(/duplicate report ID/);
  attempt.envelope = {};
  attempt.sources = [{ ...finding, issue: "A different issue." }];
  await reject(/conflicting finding identity/);
  attempt.sources = [finding];
  await writeFile(tracker, recorded.replace(prior.path, "reports/missing.md"));
  await reject(/conflicting finding identity/);
  await writeFile(tracker, recorded);
  const preview = await run(["--preview"]);
  await writeFile(path.join(project, finding.location.file), " Changed after preview.");
  await reject(/stale review input/);
  const error = await run(["--output", output, "--preview-sha256", preview.preview_sha256], 1);
  assert.match(error, /stale review input/);
  assert.equal(await readFile(tracker, "utf8"), recorded);
  await assert.rejects(readFile(path.join(project, "reports/new")), { code: "ENOENT" });
});

test("implicit job discovery still checks the required child, assignment ranges and durable paths", async (t) => {
  const { project, job, jobPath, saveJob, attempt, run, tracker } = await fixture(t);
  await saveJob();
  const original = await readFile(tracker, "utf8");
  const temporary = ".author-toolkit/.tmp";
  await mkdir(path.join(project, temporary), { recursive: true });
  await writeFile(path.join(project, temporary, "job.json"), JSON.stringify(job));
  assert.match(await run(["--review-job", temporary + "/job.json", "--preview"], 1), /registered sessions/);
  const [source] = attempt.sources;
  attempt.envelope = { findings: [{ ...source, location: { ...source.location, line: 9 } }] };
  assert.match(await run(["--preview"], 1), /outside the assigned source ranges/);
  assert.equal(await readFile(tracker, "utf8"), original);
  attempt.envelope = {};
  const report = await run(["--review-job", jobPath, "--output", "reports/child.md"]);
  Object.assign(job.chunks[0], { status: "complete", report: report.path });
  job.next_chunk_id = null;
  await saveJob();
  const after = await readFile(tracker, "utf8");
  Object.assign(attempt, { unit: "phase-1", sources: [], dispositions: [] });
  assert.match(await run(["--output", "reports/incomplete.md"], 1), /missing child report dependency/);
  await assert.rejects(readFile(path.join(project, "reports/incomplete.md")), { code: "ENOENT" });
  assert.equal(await readFile(tracker, "utf8"), after);
});

test("preview and publication check literal body references and the retained original and final independently", async (t) => {
  const { jobPath, saveJob, project, tracker, finding, attempt, run } = await fixture(t);
  await saveJob();
  const before = await readFile(tracker);
  const output = "reports/invalid-citation.md";
  const args = ["--review-job", jobPath];
  async function reject(pattern) {
    for (const flags of [["--preview"], ["--output", output]]) {
      assert.match(await run([...args, ...flags], 1), pattern);
    }
    assert.deepEqual(await readFile(tracker), before);
    await assert.rejects(readFile(path.join(project, output)), { code: "ENOENT" });
  }
  const body = attempt.body;
  attempt.body += `\n\`${finding.location.file}:5\`「Tide Archive」`;
  await reject(/body line .*quotation/);
  attempt.body = body;
  const withoutQuote = { ...finding, location: { ...finding.location, quote: undefined } };
  attempt.sources = [withoutQuote];
  attempt.envelope.findings = [finding];
  await reject(/STANDARD-002.*location.quote/);
  attempt.sources = [finding];
  attempt.envelope.findings = [withoutQuote];
  await reject(/STANDARD-002.*location.quote/);
  attempt.envelope.findings = [finding];
  attempt.body += `\n\`${finding.location.file}:3\`「Tide Archive」`;
  assert.equal((await run([...args, "--preview"])).preview, true);
});

test("unbound review publication checks new literal citations and cannot omit a line quotation", async (t) => {
  const { attempt, finding, run } = await fixture(t);
  const body = attempt.body;
  attempt.body += "\n`manuscript/missing.md:1`「not a source」";
  assert.match(await run(["--preview"], 1), /outside the assigned source ranges/);
  attempt.body = body;
  attempt.sources = [{ ...finding, location: { ...finding.location, quote: undefined } }];
  attempt.envelope.findings = [finding];
  assert.match(await run(["--preview"], 1), /location.quote/);
});
