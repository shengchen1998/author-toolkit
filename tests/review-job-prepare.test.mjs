import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { prepareReviewJob } from "../scripts/lib/review-job-prepare.mjs";
import { validateReviewJobWithProject } from "../scripts/lib/review.mjs";
import { readJson, sha256 } from "../scripts/lib/state-files.mjs";
import { readManifest, root } from "./helpers.mjs";

const first = "manuscript/乙.md";
const second = "manuscript/1.txt";
const spec = {
  job_id: "review-1", scope_id: "scope-1", mode: "current-scope", perspective: "standards",
  context_budget: { profile: "chapter", estimate_tokens: 4096 },
};
const range = (path, line_start, line_end) => ({ path, line_start, line_end });
const chunk = (chunk_id, ...sources) => ({ chunk_id, sources });

async function fixture(t, files = [[first, "甲\r\n乙\r\n丙\r\n"]]) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "prepare-review-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  for (const directory of ["manuscript", ".author-toolkit", "backups"]) await mkdir(path.join(project, directory));
  const manifest = await readManifest();
  delete manifest.pending_action;
  manifest.current_scope.scope_id = spec.scope_id;
  manifest.current_scope.files = files.map(([path, text]) => ({ path, sha256: sha256(text) }));
  for (const [file, text] of files) await writeFile(path.join(project, file), text);
  const manifestPath = path.join(project, ".author-toolkit/project.json");
  await writeFile(manifestPath, JSON.stringify(manifest));
  return { project, manifest, manifestPath, reviews: path.join(project, ".author-toolkit/reviews") };
}

test("prepare creates and hashes a pending single-file job from the current manuscript", async (t) => {
  const { project, manifest, reviews } = await fixture(t);
  const result = spawnSync(process.execPath, [
    path.join(root, "scripts/review-job.mjs"), "prepare", "--project-root", project, "--json",
  ], { encoding: "utf8", input: JSON.stringify(spec) });
  assert.equal(result.status, 0, result.stderr);
  const { job, path: relative, next, sha256: hash } = JSON.parse(result.stdout);
  assert.equal(relative, ".author-toolkit/reviews/review-1.json");
  const bytes = await readFile(path.join(project, relative));
  assert.equal(sha256(bytes), hash);
  assert.deepEqual(JSON.parse(bytes), job);
  assert.deepEqual(await readdir(reviews), ["review-1.json"]);
  const [file] = manifest.current_scope.files;
  assert.deepEqual(job.files, [{ ...file, line_count: 3 }]);
  assert.deepEqual(job.chunks, [{
    chunk_id: "chunk-1", sequence: 1, status: "pending", report: null, sources: [{ ...file, line_start: 1, line_end: 3 }],
  }]);
  assert.deepEqual(job.volumes, [{ volume_id: "volume-1", chunk_ids: ["chunk-1"], status: "pending", report: null }]);
  assert.deepEqual(job.book, { volume_ids: ["volume-1"], status: "pending", report: null });
  assert.equal(next, "chunk:chunk-1");
  assert.equal(job.status, "prepared");
  assert.equal(job.coverage, "partial");
  assert.equal((await validateReviewJobWithProject(job, project, manifest.current_scope)).valid, true);
});

test("fresh jobs preserve confirmed reading order and create a separate zero-progress state exactly once", async (t) => {
  const { project, manifest } = await fixture(t, [[first, "甲\n乙"], [second, "a\nb\n"]]);
  const input = {
    ...spec, mode: "final", perspective: "fresh",
    chunks: [chunk("start", range(first, 1, 1)), chunk("end", range(first, 2, 2), second)],
    volumes: [{ volume_id: "a", chunk_ids: ["start"] }, { volume_id: "b", chunk_ids: ["end"] }],
  };
  const { job, next } = await prepareReviewJob(project, input);
  assert.equal(next, "chunk:start");
  assert.deepEqual(job.files.map((file) => file.path), [first, second]);
  assert.deepEqual(job.book.volume_ids, ["a", "b"]);
  assert.equal(job.reviewer_state_path, ".author-toolkit/reviews/review-1-state.json");
  const target = path.join(project, job.reviewer_state_path);
  const state = await readJson(target);
  assert.equal(state.next_sequence, 1);
  assert.deepEqual(state.chunks, []);
  assert.deepEqual(state.open_questions, []);
  assert.equal(state.summary, "");
  assert.equal((await validateReviewJobWithProject(job, project, manifest.current_scope)).valid, true);
  await assert.rejects(prepareReviewJob(project, input), { code: "EEXIST" });
  assert.deepEqual(await readJson(target), state);
});

test("request review uses only explicit ordered ranges and keeps the actual file length", async (t) => {
  const { project, manifest } = await fixture(t, [[first, "ab"], [second, "1\n2\n3\n4\n5"]]);
  const input = { ...spec, mode: "request", perspective: "intent" };
  const a = range(second, 1, 1);
  const b = range(second, 3, 4);
  for (const chunks of [undefined, [chunk("c", second)], [chunk("c", b, a)], [chunk("c", b, b)]]) {
    await assert.rejects(prepareReviewJob(project, { ...input, chunks }), /explicit|non-overlapping/);
  }
  const { job } = await prepareReviewJob(project, { ...input, chunks: [chunk("c", a, b)] });
  const file = manifest.current_scope.files[1];
  assert.deepEqual(job.files, [{ ...file, line_count: 5 }]);
  assert.deepEqual(job.chunks[0].sources, [a, b].map((source) => ({ ...source, sha256: file.sha256 })));
  assert.equal((await validateReviewJobWithProject(job, project, manifest.current_scope)).valid, true);
});

test("preparation rejects inherited fields, unsafe IDs, invalid ranges, gaps and ambiguous grouping", async (t) => {
  const { project, reviews } = await fixture(t, [[first, "1\n2"], [second, "3"]]);
  const chunks = [chunk("a", first), chunk("b", second)];
  for (const override of [
    { job_id: "../overwritten" }, { scope_id: "other" }, { files: [] }, { status: "in_progress" },
    { chunks: undefined }, { chunks: [] }, { chunks: null }, { context_budget: { ...spec.context_budget, extra: 1 } },
    { chunks: [{ ...chunks[0], report: "reports/old.md" }, chunks[1]] },
    { chunks: [chunk("a", { ...range(first, 1, 2), sha256: "f".repeat(64) }, second)] },
    { chunks: [chunk("a", "../other.md")] }, { chunks: [chunk("a", range(first, 1, 3), second)] },
    { chunks: [chunk("a", first, first, second)] }, { chunks: [chunk("a", first)] },
    { chunks: [chunk("a", range(first, 2, 2), second)] }, { chunks: [chunk("a", second, first)] },
    { chunks: [chunk("book", first, second)] }, { volumes: [{ volume_id: "a", chunk_ids: ["a", "b"] }] },
    { volumes: [{ volume_id: "v", chunk_ids: ["b", "a"] }] },
    { volumes: [{ volume_id: "v", chunk_ids: ["a"] }] },
    { volumes: [{ volume_id: "v", chunk_ids: ["a", "b"], status: "pending" }] },
  ]) {
    await assert.rejects(prepareReviewJob(project, { ...spec, chunks, ...override }), JSON.stringify(override));
  }
  await assert.rejects(readdir(reviews), { code: "ENOENT" });
});

test("drift, external locks, invalid encodings and empty sources block new jobs", async (t) => {
  const { project, manifest, manifestPath, reviews } = await fixture(t);
  const target = path.join(project, first);
  const lock = path.join(project, "backups/.writes.lock");
  await writeFile(lock, "active");
  await assert.rejects(prepareReviewJob(project, spec), /another project write/);
  assert.equal(await readFile(lock, "utf8"), "active");
  await rm(lock);
  await writeFile(target, "changed");
  await assert.rejects(prepareReviewJob(project, spec), /SHA-256/);
  for (const bytes of [Buffer.from([255]), Buffer.alloc(0)]) {
    await writeFile(target, bytes);
    manifest.current_scope.files[0].sha256 = sha256(bytes);
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(prepareReviewJob(project, spec), /UTF-8|line_count/);
  }
  await writeFile(path.join(project, second), "extra");
  await assert.rejects(prepareReviewJob(project, spec), /inventory/);
  manifest.current_scope.status = "proposed";
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(prepareReviewJob(project, spec), /confirmed/);
  await assert.rejects(readdir(reviews), { code: "ENOENT" });
});

test("creation refuses directory aliases and rolls back only a newly created fresh reader-state", async (t) => {
  const { project, reviews } = await fixture(t);
  const fresh = { ...spec, perspective: "fresh" };
  await symlink("../manuscript", reviews);
  await assert.rejects(prepareReviewJob(project, fresh), /symlinks/);
  assert.deepEqual(await readdir(path.join(project, "manuscript")), [path.basename(first)]);
  await rm(reviews);
  await mkdir(reviews);
  const existing = path.join(reviews, "review-1.json");
  await writeFile(existing, "preserve existing");
  await assert.rejects(prepareReviewJob(project, fresh), { code: "EEXIST" });
  assert.deepEqual(await readdir(reviews), ["review-1.json"]);
  assert.equal(await readFile(existing, "utf8"), "preserve existing");
});
