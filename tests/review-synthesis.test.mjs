import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { scaffoldReport } from "../scripts/lib/report-scaffold.mjs";
import { inspectReviewReports, synthesisInput } from "../scripts/lib/review-synthesis.mjs";
import { sha256 } from "../scripts/lib/state-files.mjs";
import { exampleRoot, readManifest, root } from "./helpers.mjs";

const original = {
  id: "STANDARD-160", audit: "author-review-standards", technique: "current technique",
  issue: "current observation with `code` and <markup>", severity: "suggestion", confidence: "judgment",
  location: { file: "manuscript/chapter-01.md", scope: "passage", line: 3, quote: "Tide Archive…years" },
  recommendation: "current recommendation",
};
const jobPath = "sessions/job.json";

async function fixture(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "review-synthesis-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  const manifest = await readManifest();
  const scope = manifest.current_scope;
  const [file] = scope.files;
  const chunks = [3, 9].map((start, index) => ({
    chunk_id: `chunk-${index + 1}`, sequence: index + 1, status: "complete",
    sources: [{ ...file, line_start: start, line_end: start + 2 }],
    report: `reports/chunk=${index + 1}.md`,
  }));
  const volume = {
    volume_id: "phase-1", chunk_ids: chunks.map((chunk) => chunk.chunk_id), status: "pending", report: null,
  };
  const job = {
    schema_version: "1.0.0", job_id: "job-1", mode: "request", perspective: "standards", scope_id: scope.scope_id,
    status: "in_progress", coverage: "partial", files: [{ ...file, line_count: 91 }], chunks, volumes: [volume],
    book: { volume_ids: [volume.volume_id], status: "pending", report: null }, next_chunk_id: null,
    context_budget: { profile: "caller-only profile", estimate_tokens: 4096 },
    reviewer_state_path: "sessions/caller-only.json", created_at: manifest.created_at, updated_at: manifest.updated_at,
  };
  const hash = new Map();
  async function publish(child, observation, dependencies = [], overrides = {}) {
    const unit = child.chunk_id ?? child.volume_id;
    const draft = { findings: observation ? [observation, { ...observation, id: "STANDARD-161", issue: "excluded issue" }] : [] };
    const final = {
      ...observation, id: "STANDARD-042", technique: "historical technique", issue: "historical issue",
      recommendation: "caller recommendation", severity: "warning",
    };
    const envelope = {
      schema_version: "2.0.0", stage: "current-scope-review", language: "en", audit: `author-review-${job.perspective}`,
      skill: { name: "author-review", version: "3.2.0" }, report_id: unit,
      inputs: [{ path: file.path, version: file.sha256, version_type: "sha256" }, ...dependencies],
      engine: {
        name: "conversational", version: "unknown", degraded: false,
        notes: `scope_id=${scope.scope_id}; review_mode=request; subchecks=${job.perspective}; unit=${unit}; reviewer=job-1; context_source=isolated; operation_coverage=partial; coverage=full; caller-only comments`,
      },
      findings: observation ? [final] : [],
      ...overrides,
    };
    const { markdown } = scaffoldReport({
      body: "## Language coverage\n\nfull\n\n## Review coverage\n\ncaller-only decisions",
      envelope, reviewDraft: draft,
      draftEvidence: { sha256: sha256(JSON.stringify(draft)), finding_count: draft.findings.length },
      reviewDispositions: observation ? [
        { source_id: observation.id, finding_id: final.id, adjustment_reason: "caller adjustment" },
        { source_id: "STANDARD-161", exclude_reason: "caller exclusion" },
      ] : [],
    });
    await writeFile(path.join(project, child.report), markdown);
    hash.set(child.report, sha256(markdown));
  }
  await publish(chunks[0], original);
  await publish(chunks[1]);
  await writeFile(path.join(project, jobPath), JSON.stringify(job));

  function run(versions, extra = []) {
    return spawnSync(process.execPath, [
      path.join(root, "scripts/validate.mjs"), "--project-root", project, "--review-job", jobPath,
      "--json", "--synthesis-input", ...versions.flatMap(([name, value]) => ["--child-sha256", `${name}=${value}`]), ...extra,
    ], { encoding: "utf8" });
  }
  const inspect = (next = "volume:phase-1", versions = hash) => synthesisInput(project, manifest, job, next, versions);
  return { project, job, hash, run, inspect, chunks, volume, publish };
}

test("validate projects retained current observations only, in child order with exact dependency hashes", async (t) => {
  const { project, job, chunks, run, hash } = await fixture(t);
  const result = run([...hash].reverse());
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const { synthesis_input: input, synthesis_input_sha256: digest, next } = JSON.parse(result.stdout).checks.at(-1);
  assert.equal(digest, sha256(JSON.stringify(input)));
  assert.equal(next, "volume:phase-1");
  assert.equal(input.unit, "phase-1");
  assert.deepEqual(input.inputs, [
    { path: job.files[0].path, version_type: "sha256", version: job.files[0].sha256 },
    ...[...hash].map(([path, version]) => ({ path, version, version_type: "sha256" })),
  ]);
  const check = JSON.parse(result.stdout).checks.at(-1);
  assert.deepEqual(check.review_unit.inputs, input.inputs);
  assert.equal(check.job_sha256, sha256(JSON.stringify(job)));
  const { id, audit, ...observation } = original;
  assert.deepEqual(input.children, chunks.map((chunk, index) => ({
    unit: chunk.chunk_id, sources: chunk.sources, operation_coverage: "partial", language_coverage: "full",
    observations: index === 0 ? [observation] : [],
  })));
  assert.doesNotMatch(JSON.stringify(input), /caller|historical|excluded|STANDARD-|Review reconciliation/);
  assert.equal(await readFile(path.join(project, jobPath), "utf8"), JSON.stringify(job));
  for (const [file, expected] of hash) assert.equal(sha256(await readFile(path.join(project, file))), expected);
});

test("projection requires exactly the expected set of path-bound child hashes and a valid current job", async (t) => {
  const { project, run, hash, job } = await fixture(t);
  const [first, second] = [...hash];
  for (const versions of [[], [first, first], [[first[0], "bad-hash"]]]) {
    assert.equal(run(versions).status, 2);
  }
  for (const versions of [[first], [[first[0], second[1]], [second[0], first[1]]]]) {
    const result = run(versions);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /synthesis_input|current observation/);
  }
  job.files[0].line_count += 1;
  await writeFile(path.join(project, jobPath), JSON.stringify(job));
  const stale = run([...hash]);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /line_count/);
  assert.doesNotMatch(stale.stdout, /synthesis_input/);
});

test("book synthesis checks chunk links and dependencies but exposes only the volume's own observations", async (t) => {
  const { project, inspect, volume, chunks, publish, hash } = await fixture(t);
  const { inputs } = await inspect();
  Object.assign(volume, { status: "complete", report: "reports/phase-1.md" });
  const book = () => inspect("book", new Map([[volume.report, hash.get(volume.report)]]));
  await publish(volume, undefined, inputs.slice(2));
  await assert.rejects(book(), /missing child report dependency/);
  await publish(volume, { ...original, issue: "wider observation" }, inputs.slice(1));
  const input = await book();
  assert.equal(input.unit, "book");
  assert.deepEqual(input.children[0].sources, chunks.flatMap((chunk) => chunk.sources));
  assert.equal(input.children[0].observations[0].issue, "wider observation");
  assert.doesNotMatch(JSON.stringify(input), /current observation|chunk=|caller|historical/);
  await writeFile(path.join(project, chunks[0].report), "changed");
  await assert.rejects(book(), /stale/);
});

test("intent advancement verifies the dispatched observations and child versions without returning reviewer text", async (t) => {
  const { project, job, volume, chunks, hash, inspect, publish } = await fixture(t);
  const manifest = await readManifest();
  job.perspective = "intent";
  await publish(chunks[0], { ...original, audit: "author-review-intent" });
  await publish(chunks[1]);
  const input = await inspect();
  const digest = sha256(JSON.stringify(input));
  Object.assign(volume, { status: "complete", report: "reports/phase-1.md" });
  const verify = () => inspectReviewReports(project, manifest, job, { next: "book" }, {
    verifyReport: { path: volume.report, sha256: hash.get(volume.report), synthesisInputSha256: digest },
  });
  await publish(volume, undefined, input.inputs.slice(1));
  const result = await verify();
  assert.equal(result.synthesis.synthesis_input_sha256, digest);
  assert.doesNotMatch(JSON.stringify(result), /current observation|historical issue|caller|STANDARD-|observations/);

  // A changed child and a correspondingly changed parent agree internally but
  // no longer represent the projection handed to the reviewer.
  await publish(chunks[0], { ...original, audit: "author-review-intent", issue: "changed reading" });
  await assert.rejects(verify(), /stale child report dependency/);
  const children = input.inputs.slice(1).map((item) => ({ ...item, version: hash.get(item.path) }));
  await publish(volume, undefined, children);
  await assert.rejects(verify(), /synthesis input SHA-256 mismatch/);
});

test("projection refuses fresh, cross-assignment, out-of-range, untraced and aliased reports", async (t) => {
  const { project, job, chunks, inspect, publish, hash } = await fixture(t);
  await assert.rejects(inspect("chunk:chunk-1"), /volume or book/);
  for (const [key, value, error] of [
    ["perspective", "fresh", /reader-state/], ["job_id", "other", /reviewer/],
    ["perspective", "intent", /audit/], ["mode", "current-scope", /review_mode/], ["scope_id", "other", /scope_id/],
  ]) {
    const previous = job[key];
    job[key] = value;
    await assert.rejects(inspect(), error);
    job[key] = previous;
  }
  const child = chunks[0];
  for (const location of [
    { file: original.location.file, scope: "line", line: 9, quote: "Tide Archive" },
    { ...original.location, end_line: 6 },
    { file: original.location.file, scope: "passage", quote: "Ning pressed COPY again" },
  ]) {
    await publish(child, { ...original, location });
    await assert.rejects(inspect(), /assigned source ranges/);
  }
  const file = path.join(project, child.report);
  await link(file, file + ".link");
  await assert.rejects(inspect(), /alias/);
  await rm(file + ".link");
  const legacy = (await readFile(file, "utf8")).replace(/## Review reconciliation[\s\S]*?```json/, "```json");
  await writeFile(file, legacy);
  hash.set(child.report, sha256(legacy));
  await assert.rejects(inspect(), /Review reconciliation/);
  await rename(file, file + ".original");
  await symlink(file + ".original", file);
  await assert.rejects(inspect(), /regular file/);
});

test("intent verifies permitted dependencies without adding plan or baseline information to the projection", async (t) => {
  const { project, job, chunks, inspect, publish } = await fixture(t);
  const { current_scope: scope } = await readManifest();
  const bible = "story-bible.md";
  const version = sha256(await readFile(path.join(project, bible)));
  const planPath = "reports/my-plan.md";
  const pairs = scope.files.map(({ path, sha256 }) => [path, sha256]);
  const template = await readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8");
  const plan = template.replace("- Plan ID:", "- Plan ID: my-plan")
    .replace("- Created or revised at:", "- Created or revised at: 2026-01-18T00:00:00Z")
    .replace("- Scope ID and input versions:", `- Scope ID and input versions: ${scope.scope_id}; ${JSON.stringify(pairs)}`)
    .replace("- Story Bible version:", `- Story Bible version: ${JSON.stringify([bible, version])}`)
    .replace("- Draft baseline version:", "- Draft baseline version: unused")
    .replace(/(## Chapter batches[^]*?\|---[^\n]+)/, `$1\n| B1 | chapter-revision | ${pairs[0][0]} | task | — | — | proposed | — |`);
  await writeFile(path.join(project, planPath), plan);
  const dependencies = [
    { path: bible, version, version_type: "sha256" },
    { path: planPath, version: sha256(plan), version_type: "sha256" },
  ];
  await publish(chunks[0], undefined, dependencies);
  await assert.rejects(inspect(), /unexpected standards dependency/);
  job.perspective = "intent";
  for (const chunk of chunks) await publish(chunk, undefined, dependencies);
  const result = await inspect();
  assert.equal(result.perspective, "intent");
  assert.doesNotMatch(JSON.stringify(result), /my-plan|story-bible|caller/);
  await writeFile(path.join(project, planPath), "changed");
  await assert.rejects(inspect(), /stale/);
});

test("plain project validation catches a completed synthesis missing manuscript inputs without a parent projection", async (t) => {
  const { project, job, volume, hash, publish } = await fixture(t);
  const inputs = [...hash].map(([path, version]) => ({ path, version, version_type: "sha256" }));
  Object.assign(volume, { status: "complete", report: "reports/phase-1.md" });
  await publish(volume, undefined, [], { inputs });
  await writeFile(path.join(project, jobPath), JSON.stringify(job));
  const validate = () => spawnSync(process.execPath, [
    path.join(root, "scripts/validate.mjs"), "--project-root", project, "--review-job", jobPath, "--json",
  ], { encoding: "utf8" });
  const bad = validate();
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /phase-1: missing or mismatched manuscript inputs/);
  assert.doesNotMatch(bad.stdout, /"next":|"review_unit":/);
  await publish(volume, undefined, inputs);
  assert.equal(JSON.parse(validate().stdout).checks.at(-1).next, "book");
});

test("unrelated legacy chunks need no trace for another volume's projection", async (t) => {
  const { project, job, chunks, volume, inspect, hash } = await fixture(t);
  volume.chunk_ids = [chunks[0].chunk_id];
  job.volumes.push({ volume_id: "other", chunk_ids: [chunks[1].chunk_id], status: "pending", report: null });
  job.book.volume_ids.push("other");
  const other = path.join(project, chunks[1].report);
  await writeFile(other, (await readFile(other, "utf8")).replace(/## Review reconciliation[\s\S]*?```json/, "```json"));
  const input = await inspect("volume:phase-1", new Map([[chunks[0].report, hash.get(chunks[0].report)]]));
  assert.deepEqual(input.children.map((child) => child.unit), [chunks[0].chunk_id]);
});

test("a corrected final location cannot lend its quotation to a legacy original in a new synthesis", async (t) => {
  const { inspect, chunks, publish } = await fixture(t);
  const legacy = { ...original, location: { file: original.location.file, scope: "line", line: 5 } };
  const findings = [{ ...original, id: "STANDARD-042", severity: "warning" }];
  await publish(chunks[0], legacy, [], { findings });
  await assert.rejects(inspect(), /STANDARD-160.*location.quote/);
  await publish(chunks[0], { ...legacy, location: { ...legacy.location, quote: "Tide Archive" } }, [], { findings });
  await assert.rejects(inspect(), /STANDARD-160.*quotation does not match/);
});
