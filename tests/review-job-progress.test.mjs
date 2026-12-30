import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { readJson, sha256 } from "../scripts/lib/state-files.mjs";
import { exampleRoot, readManifest, root } from "./helpers.mjs";

async function fixture(t, perspective = "standards", chunkCount = 1) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "review-progress-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  function run(script, args, input, error) {
    const result = spawnSync(process.execPath, [
      path.join(root, "skills/setup-author-toolkit/scripts", script + ".mjs"), ...args, "--json",
    ], { cwd: project, encoding: "utf8", input: JSON.stringify(input) });
    if (error) {
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr + result.stdout, error);
      return;
    }
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return JSON.parse(result.stdout);
  }
  const { current_scope: scope, paths } = await readManifest();
  const job = run("review-job", ["prepare", "--project-root", "."], {
    job_id: "round-1", scope_id: scope.scope_id, mode: "request", perspective,
    context_budget: { profile: "scene", estimate_tokens: 2048 },
    chunks: scope.files.slice(0, chunkCount).map((file, index) => ({
      chunk_id: `c${index + 1}`, sources: [{ path: file.path, line_start: 2, line_end: 6 }],
    })),
  });
  const jobFile = path.join(project, job.path);
  const selection = ["--project-root", ".", "--review-job", job.path];
  function validate(extra = [], error) {
    return run("validate", [...selection, ...extra], undefined, error)?.checks.at(-1);
  }
  const tracker = path.join(project, paths.audit_tracker);
  async function publish(unit, inputs = unit.inputs, error, extra = []) {
    const { stage, audit, sources, inputs: assigned, ...identity } = unit;
    const notes = Object.entries(identity).map(([key, value]) => `${key}=${value}`).join("; ");
    const engine = {
      name: "conversational", version: "unknown", degraded: false,
      notes: `${notes}; operation_coverage=full; coverage=full`,
    };
    const body = "## Language coverage\n\nfull\n\n## Review coverage\n\nAssigned passages examined.";
    const draft = { body, engine, inputs, findings: [] };
    const staged = run("stage-review", error ? ["--project-root", "."] : selection, draft);
    const target = `reports/units/${unit.unit}.md`;
    const envelope = {
      schema_version: "2.0.0", stage, language: "en", skill: { name: "author-review" }, audit, inputs, engine,
    };
    const before = await readFile(tracker, "utf8");
    await writeFile(path.join(project, staged.body_path), body);
    await writeFile(path.join(project, staged.envelope_path), JSON.stringify(envelope));
    await writeFile(path.join(project, staged.dispositions_path), "[]");
    const result = run("scaffold-report", [
      "--manifest", ".author-toolkit/project.json", "--review-job", job.path,
      "--body", staged.body_path, "--envelope", staged.envelope_path, "--review-draft", staged.path,
      "--review-dispositions", staged.dispositions_path, "--review-draft-count", "0", "--review-draft-sha256", staged.sha256,
      "--record-findings", ...(extra.includes("--preview") ? [] : ["--output", target, "--cleanup-inputs"]), ...extra,
    ], undefined, error);
    if (error) {
      assert.equal(await readFile(tracker, "utf8"), before);
      assert.equal(sha256(await readFile(path.join(project, staged.path))), staged.sha256);
      await assert.rejects(readFile(path.join(project, target)), { code: "ENOENT" });
    }
    return result;
  }
  function advance(hash, report, error, digest, extra = []) {
    return run("review-job", [
      "advance", ...selection, "--job-sha256", hash, "--report", report.path, "--report-sha256", report.sha256,
      ...(digest === undefined ? [] : ["--synthesis-input-sha256", digest]),
      ...extra,
    ], undefined, error);
  }
  function projectNext(previous, report, error, digest = previous.synthesis_input_sha256) {
    return advance(previous.sha256, report, error, digest, ["--next-synthesis-input"]);
  }
  return { project, job, jobFile, validate, publish, advance, projectNext, tracker };
}

function noProjection(result) {
  assert.equal(result.synthesis_input, undefined);
  assert.equal(result.synthesis_input_sha256, undefined);
}

for (const perspective of ["intent", "standards"]) {
  test(`advance returns the same single-child ${perspective} projections as validate`, async (t) => {
    const { job, jobFile, validate, publish, projectNext } = await fixture(t, perspective);
    function compare(result, child) {
      const expected = validate(["--synthesis-input", "--child-sha256", `${child.path}=${child.sha256}`]);
      assert.deepEqual(result.synthesis_input, expected.synthesis_input);
      assert.equal(result.synthesis_input_sha256, expected.synthesis_input_sha256);
      assert.equal(result.synthesis_input.unit, result.review_unit.unit);
    }
    const chunk = await publish(validate().review_unit);
    const volume = projectNext(job, chunk);
    assert.equal(volume.next, "volume:volume-1");
    assert.equal(volume.synthesis, undefined);
    compare(volume, chunk);
    const report = await publish(volume.review_unit);
    projectNext(volume, report, /synthesis input SHA-256 mismatch/, chunk.sha256);
    assert.equal(sha256(await readFile(jobFile)), volume.sha256);
    const book = projectNext(volume, report);
    assert.equal(book.next, "book");
    assert.equal(book.synthesis.synthesis_input_sha256, volume.synthesis_input_sha256);
    compare(book, report);
    const final = await publish(book.review_unit);
    projectNext(book, final, /synthesis input SHA-256 mismatch/, volume.synthesis_input_sha256);
    const done = projectNext(book, final);
    assert.equal(done.next, "collect");
    assert.equal(done.synthesis.synthesis_input_sha256, book.synthesis_input_sha256);
    noProjection(done);
  });
}

test("installed review jobs reject incomplete synthesis inputs before publishing, then advance through the book", async (t) => {
  const { project, job, jobFile, validate, publish, advance, projectNext, tracker } = await fixture(t, "standards", 2);
  const first = validate();
  assert.equal(first.job_sha256, job.sha256);
  assert.equal(first.review_unit.unit, "c1");
  const c1 = await publish(first.review_unit);
  advance(job.sha256, c1, /applies only to intent and standards syntheses/, c1.sha256);
  advance(job.sha256, { ...c1, sha256: "0".repeat(64) }, /SHA-256 mismatch/);
  assert.equal(sha256(await readFile(jobFile)), job.sha256);
  const unexpected = path.join(project, "manuscript/new.md");
  await writeFile(unexpected, "New chapter");
  advance(job.sha256, c1, /inventory/);
  assert.equal(sha256(await readFile(jobFile)), job.sha256);
  await rm(unexpected);
  const second = projectNext(job, c1);
  assert.equal(second.next, "chunk:c2");
  assert.equal(second.synthesis, undefined);
  noProjection(second);
  advance(job.sha256, c1, /job changed/);
  const c2 = await publish(second.review_unit);
  const volume = projectNext(second, c2);
  assert.equal(volume.next, "volume:volume-1");
  noProjection(volume);
  const projection = validate(["--synthesis-input", ...[c1, c2].flatMap(({ path, sha256 }) =>
    ["--child-sha256", `${path}=${sha256}`])]);
  const unit = volume.review_unit;
  const [a, b, child1, child2] = unit.inputs;
  assert.deepEqual(projection.synthesis_input.inputs, unit.inputs);
  assert.deepEqual([child1.path, child2.path], [c1.path, c2.path]);
  for (const [inputs, error] of [
    [[child1, child2], /missing or mismatched manuscript inputs/],
    [[a, child1, child2], /chapter-02/],
    [[a, { ...b, version: a.version }, child1, child2], /missing or mismatched manuscript inputs/],
    [[a, b, child2], /missing child report dependency/],
    [[a, b, { ...child1, version: child2.version }, child2], /stale child report/],
  ]) await publish(unit, inputs, error);
  await publish(unit, [a, b, child1], /missing child report dependency/, ["--preview"]);
  assert.equal(sha256(await readFile(jobFile)), volume.sha256);
  assert.equal((await readJson(jobFile)).volumes[0].status, "pending");
  const v1 = await publish(unit);
  advance(volume.sha256, v1, /require --synthesis-input-sha256/);
  advance(volume.sha256, v1, /synthesis input SHA-256 mismatch/, v1.sha256);
  assert.equal(sha256(await readFile(jobFile)), volume.sha256);
  const book = advance(volume.sha256, v1, undefined, projection.synthesis_input_sha256);
  assert.deepEqual(book.synthesis, {
    job_id: job.job.job_id, unit: unit.unit, report: v1.path, report_sha256: v1.sha256,
    synthesis_input_sha256: projection.synthesis_input_sha256,
  });
  noProjection(book);
  assert.equal(book.next, "book");
  assert.deepEqual(book.review_unit.inputs, [a, b, { path: v1.path, version_type: "sha256", version: v1.sha256 }]);
  const { synthesis_input_sha256: bookDigest } = validate([
    "--synthesis-input", "--child-sha256", `${v1.path}=${v1.sha256}`,
  ]);
  await publish(book.review_unit, [a, b], /missing child report dependency/);
  const final = await publish(book.review_unit);
  const registered = await readFile(tracker, "utf8");
  await writeFile(tracker, registered.replace(final.path, "reports/not-registered.md"));
  advance(book.sha256, final, /Audit runs/, bookDigest);
  assert.equal(sha256(await readFile(jobFile)), book.sha256);
  await writeFile(tracker, registered);
  advance(book.sha256, final, /synthesis input SHA-256 mismatch/, projection.synthesis_input_sha256);
  assert.equal(sha256(await readFile(jobFile)), book.sha256);
  const done = advance(book.sha256, final, undefined, bookDigest);
  assert.deepEqual(done.synthesis, {
    job_id: job.job.job_id, unit: "book", report: final.path, report_sha256: final.sha256,
    synthesis_input_sha256: bookDigest,
  });
  assert.equal(done.next, "collect");
  assert.equal(done.review_unit, undefined);
  validate(["--synthesis-input", "--child-sha256", `${final.path}=${final.sha256}`], /requires a volume or book/);
  assert.equal(validate().job_sha256, done.sha256);
  advance(done.sha256, final, /cannot link report/);

  // Even the last unit, with no parent to project, must still match the job.
  const file = path.join(project, final.path);
  const content = await readFile(file, "utf8");
  await writeFile(file, content.replace(v1.sha256, "0".repeat(64)));
  validate([], /stale child report dependency/);
  assert.equal(sha256(await readFile(jobFile)), done.sha256);
});

test("fresh progress requires the reader's own state and never exports a synthesis projection", async (t) => {
  const { project, job, jobFile, validate, publish, advance, projectNext } = await fixture(t, "fresh");
  const { review_unit: unit } = validate();
  assert.equal(unit.context_source, "isolated");
  const report = await publish(unit);
  advance(job.sha256, report, /reader state/);
  assert.equal(sha256(await readFile(jobFile)), job.sha256);
  const file = path.join(project, job.job.reviewer_state_path);
  const state = await readJson(file);
  const { chunk_id, sequence, sources } = job.job.chunks[0];
  state.chunks.push({ chunk_id, sequence, sources, report: report.path });
  state.next_sequence = 2;
  await writeFile(file, JSON.stringify(state));
  // Interruption after saving reader-state must not require a reset or a new reading.
  validate([], /reader state/);
  advance(job.sha256, { ...report, sha256: "1".repeat(64) }, /SHA-256 mismatch/);
  assert.deepEqual(await readJson(file), state);
  assert.equal(sha256(await readFile(jobFile)), job.sha256);
  const volume = projectNext(job, report);
  noProjection(volume);
  assert.equal(volume.review_unit.context_source, `reader-state:${state.state_id}:2`);
  validate(["--synthesis-input", "--child-sha256", report.path + "=" + report.sha256], /only its own reader-state/);
  const v1 = await publish(volume.review_unit);
  advance(volume.sha256, v1, /applies only to intent and standards syntheses/, v1.sha256);
  const book = projectNext(volume, v1);
  noProjection(book);
  assert.equal(book.synthesis, undefined);
  assert.equal(book.review_unit.context_source, volume.review_unit.context_source);
  assert.equal(advance(book.sha256, await publish(book.review_unit)).next, "collect");
});
