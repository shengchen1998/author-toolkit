import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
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
  function run(script, args, input, error, failure) {
    const result = spawnSync(process.execPath, [
      path.join(root, "skills/setup-author-toolkit/scripts", script + ".mjs"), ...args, "--json",
    ], {
      cwd: project, encoding: "utf8", input: JSON.stringify(input),
      env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: failure },
    });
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
  function stage(unit, inputs = unit.inputs, unbound = false) {
    const { stage, audit, sources, inputs: assigned, ...identity } = unit;
    const notes = Object.entries(identity).map(([key, value]) => `${key}=${value}`).join("; ");
    const engine = {
      name: "conversational", version: "unknown", degraded: false,
      notes: `${notes}; operation_coverage=full; coverage=full`,
    };
    const body = "## Language coverage\n\nfull\n\n## Review coverage\n\nAssigned passages examined.";
    const draft = { body, engine, inputs, findings: [] };
    const staged = run("stage-review", unbound ? ["--project-root", "."] : selection, draft);
    const target = `reports/units/${unit.unit}.md`;
    const envelope = {
      schema_version: "2.0.0", stage, language: "en", skill: { name: "author-review" }, audit, inputs, engine,
    };
    const evidence = ["--review-draft-count", "0", "--review-draft-sha256", staged.sha256];
    run("stage-review", ["--project-root", ".", "--finalize", staged.path, ...evidence],
      { body, envelope, dispositions: [] });
    const args = [
      "--manifest", ".author-toolkit/project.json", "--review-job", job.path,
      "--body", staged.body_path, "--envelope", staged.envelope_path, "--review-draft", staged.path,
      "--review-dispositions", staged.dispositions_path, ...evidence, "--record-findings",
    ];
    return { args, staged, target };
  }
  async function publish(unit, inputs = unit.inputs, error, extra = []) {
    const before = await readFile(tracker, "utf8");
    const { args, staged, target } = stage(unit, inputs, Boolean(error));
    const result = run("scaffold-report", [
      ...args, ...(extra.includes("--preview") ? [] : ["--output", target, "--cleanup-inputs"]), ...extra,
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
  return { project, job, jobFile, validate, stage, publish, advance, projectNext, tracker, run };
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

test("combined publication binds each advance to this job, report and dispatch through the book", async (t) => {
  const { project, job, jobFile, validate, publish, stage, tracker, run } = await fixture(t);
  const unit = validate().review_unit;
  const flags = ["--advance-job", job.sha256];
  await publish({ ...unit, reviewer: "old-job" }, undefined, /reviewer does not match/, flags);
  await publish(unit, undefined, /review job changed/, ["--advance-job", "0".repeat(64)]);
  await publish(unit, undefined, /applies only/, [...flags, "--synthesis-input-sha256", job.sha256]);
  const { args, target, staged } = stage(unit);
  const before = await readFile(tracker, "utf8");
  const original = path.join(project, staged.path);
  const file = path.join(project, target);
  await mkdir(path.dirname(file));
  await writeFile(file, "Earlier attempt");
  run("scaffold-report", [...args, "--output", target, "--cleanup-inputs", ...flags], undefined, /already exists/);
  assert.equal(await readFile(file, "utf8"), "Earlier attempt");
  assert.equal(await readFile(tracker, "utf8"), before);
  assert.equal(sha256(await readFile(original)), staged.sha256);
  assert.equal(sha256(await readFile(jobFile)), job.sha256);
  await rm(file);

  const attempt = [...args, "--output-dir", "reports/units", ...flags];
  const chunk = run("scaffold-report", attempt);
  const volume = chunk.review_job;
  assert.equal(volume.next, "volume:volume-1");
  assert.equal((await readJson(jobFile)).chunks[0].report, chunk.path);
  assert.equal(volume.synthesis_input.inputs.at(-1).version, chunk.sha256);
  const registered = await readFile(tracker, "utf8");
  run("scaffold-report", attempt, undefined, /review job changed/);
  assert.equal(await readFile(tracker, "utf8"), registered);
  assert.equal(sha256(await readFile(jobFile)), volume.sha256);

  const publishFlags = (step) => ["--advance-job", step.sha256, "--synthesis-input-sha256", step.synthesis_input_sha256];
  await publish(volume.review_unit, undefined, /require --synthesis-input-sha256/, ["--advance-job", volume.sha256]);
  await publish(volume.review_unit, undefined, /mismatch with dispatch/, [...publishFlags(volume).slice(0, -1), job.sha256]);
  assert.equal(sha256(await readFile(jobFile)), volume.sha256);
  const parent = await publish(volume.review_unit, undefined, undefined, publishFlags(volume));
  assert.equal(parent.cleaned_inputs.length, 4);
  const book = parent.review_job;
  assert.equal(book.synthesis.report, parent.path);
  assert.equal(book.synthesis.synthesis_input_sha256, volume.synthesis_input_sha256);
  assert.equal(book.next, "book");
  const final = await publish(book.review_unit, undefined, undefined, publishFlags(book));
  assert.equal(final.review_job.next, "collect");
  assert.equal(final.review_job.synthesis.report_sha256, final.sha256);
  assert.equal(validate().job_sha256, final.review_job.sha256);
});

test("interrupted review registration preserves the four inputs and resumes without another report", async (t) => {
  const { project, job, jobFile, validate, stage, advance, tracker, run } = await fixture(t, "intent");
  const { args, staged } = stage(validate().review_unit);
  const dir = "reports/units";
  const attempt = [...args, "--output-dir", dir, "--advance-job", job.sha256, "--cleanup-inputs"];
  const before = await readFile(tracker, "utf8");
  run("scaffold-report", attempt, undefined, /report recorded at .*review-job advance.*injected failure/, "review-job-advance");
  const registered = await readFile(tracker, "utf8");
  assert.notEqual(registered, before);
  const files = await readdir(path.join(project, dir));
  assert.equal(files.length, 1);
  const report = path.posix.join(dir, files[0]);
  assert.ok(registered.includes(report));
  run("scaffold-report", attempt, undefined, /already exists.*resume with review-job advance/);
  assert.equal(sha256(await readFile(jobFile)), job.sha256);
  assert.equal(await readFile(tracker, "utf8"), registered);
  await writeFile(tracker, before);
  run("scaffold-report", attempt, undefined, /already exists.*missing Audit runs entry/);
  assert.deepEqual(await readdir(path.join(project, dir)), files);
  for (const relative of [staged.path, staged.envelope_path, staged.body_path, staged.dispositions_path]) {
    assert.ok((await readFile(path.join(project, relative))).length);
  }
  await writeFile(tracker, registered);
  const sha = sha256(await readFile(path.join(project, report)));
  assert.equal(advance(job.sha256, { path: report, sha256: sha }).next, "volume:volume-1");
  assert.equal(await readFile(tracker, "utf8"), registered);
});

test("combined publication leaves fresh review to its reader-state transition", async (t) => {
  const { job, validate, publish } = await fixture(t, "fresh");
  await publish(validate().review_unit, undefined, /save fresh reader-state/, ["--advance-job", job.sha256]);
  assert.equal(validate().job_sha256, job.sha256);
});

test("combined publication requires a complete original draft and a direct report path", async (t) => {
  const { project, job, validate, stage, tracker, run } = await fixture(t);
  const { args, staged } = stage(validate().review_unit);
  const before = await readFile(tracker, "utf8");
  const attempt = [...args, "--advance-job", job.sha256];
  const out = ["--output", "./reports//units/c1.md"];
  const older = stage(validate().review_unit).staged;
  for (const field of ["body_path", "envelope_path", "dispositions_path"]) {
    const mixed = attempt.map((value) => value === staged[field] ? older[field] : value);
    run("scaffold-report", [...mixed, ...out, "--cleanup-inputs"], undefined, /same stage-review attempt/);
    assert.ok((await readFile(path.join(project, older[field]))).length);
  }
  const original = path.join(project, staged.path);
  const bytes = await readFile(original);
  const incomplete = '{"findings":[]}';
  await writeFile(original, incomplete);
  run("scaffold-report", [...attempt.map((value) => value === staged.sha256 ? sha256(incomplete) : value), ...out],
    undefined, /draft requires a body/);
  await writeFile(original, bytes);
  const alias = path.join(project, "reports/alias");
  await symlink(path.join(project, "manuscript"), alias);
  for (const target of [["--output", "reports/alias/unit.md"], ["--output-dir", "reports/alias/new"]]) {
    run("scaffold-report", [...attempt, ...target], undefined, /non-symlink report directory/);
  }
  await assert.rejects(readdir(path.join(project, "manuscript/new")), { code: "ENOENT" });
  assert.equal(await readFile(tracker, "utf8"), before);
  assert.equal(validate().job_sha256, job.sha256);
  const published = run("scaffold-report", [...attempt, ...out]);
  assert.equal(published.path, "reports/units/c1.md");
  assert.equal(published.review_job.synthesis_input.inputs.at(-1).path, published.path);
});

test("failed tracker readback retains the registered report for verification and advance only", async (t) => {
  const { project, job, validate, stage, tracker, run, advance } = await fixture(t);
  const { args, target, staged } = stage(validate().review_unit);
  run("scaffold-report", [...args, "--advance-job", job.sha256, "--output", target, "--cleanup-inputs"],
    undefined, /report retained.*tracker replaced/, "record-findings-verification");
  assert.equal(validate().job_sha256, job.sha256);
  assert.ok((await readFile(tracker, "utf8")).includes(target));
  assert.equal(sha256(await readFile(path.join(project, staged.path))), staged.sha256);
  const report = await readFile(path.join(project, target));
  assert.equal(advance(job.sha256, { path: target, sha256: sha256(report) }).next, "volume:volume-1");
});
