import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { extractReportEnvelope, finalizeReviewDraft, prepareReviewJob, stageReviewDraft } from "../scripts/lib/index.mjs";
import { trackerAuditRunReports } from "../scripts/lib/tracker.mjs";
import { exampleRoot, readManifest, readReport, root } from "./helpers.mjs";

async function fixture(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "stage-review-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  return project;
}

const finding = extractReportEnvelope(await readReport()).findings[0];
const { current_scope: scope, paths } = await readManifest();
const notes = `scope_id=${scope.scope_id}; unit=volume-1; review_mode=current-scope; subchecks=standards; reviewer=job-1; context_source=isolated; operation_coverage=full; coverage=partial`;
const draft = {
  body: "观察依据\n\n## Language coverage\n\npartial\n\n## Review coverage\n\n第一卷",
  engine: { notes },
  findings: [{ ...finding, id: "STANDARD-012", audit: "author-review-standards", issue: "第73行的对白缺乏说话人提示。" }],
};

test("concurrent review attempts need no project history and stage exact bytes at distinct paths", async (t) => {
  const project = await fixture(t);
  await mkdir(path.join(project, ".author-toolkit"));
  const bytes = Buffer.from(`\uFEFF${JSON.stringify(draft, null, 2)}\r\n`);
  const attempts = await Promise.all([stageReviewDraft(project, bytes), stageReviewDraft(project, bytes)]);
  const names = new Set();
  for (const item of attempts) {
    assert.equal(item.sha256, createHash("sha256").update(bytes).digest("hex"));
    assert.equal(item.finding_count, 1);
    assert.equal(item.unit, "volume-1");
    assert.equal(item.reviewer, "job-1");
    for (const file of [item.path, item.body_path, item.envelope_path, item.dispositions_path]) {
      assert.equal(path.posix.dirname(file), ".author-toolkit/.tmp");
      names.add(file);
    }
    assert.deepEqual(await readFile(path.join(project, item.path)), bytes);
  }
  assert.equal(names.size, 8);
  assert.equal((await readdir(path.join(project, ".author-toolkit/.tmp"))).length, 2);
});

test("review staging rejects invalid bodies, observations, identity and ambiguous JSON before writing", async (t) => {
  const project = await fixture(t);
  await mkdir(path.join(project, ".author-toolkit"));
  for (const [patch, message] of [
    [{ body: " " }, /body/],
    [{ body: `${draft.body}\n## Review reconciliation\n` }, /CLI supplies the Review reconciliation heading/],
    [{ body: `${draft.body}\r\n   ##\tReview reconciliation ##\r\n` }, /CLI supplies the Review reconciliation heading/],
    [{ engine: {} }, /scope_id/],
    [{ engine: { notes: notes.replace("unit=volume-1", "") } }, /unit/],
    [{ engine: { notes: notes + "; reviewer=job-2" } }, /conflicting.*reviewer/],
    [{ findings: undefined }, /explicit findings/],
    [{ findings: [{ id: "STANDARD-012" }] }, /invalid review draft/],
    [{ findings: [...draft.findings, ...draft.findings] }, /duplicate review draft ID/],
  ]) await assert.rejects(stageReviewDraft(project, Buffer.from(JSON.stringify({ ...draft, ...patch }))), message);
  await assert.rejects(stageReviewDraft(project, Buffer.from(JSON.stringify(draft).replace(/}$/, ',"findings":[]}'))), /duplicate keys/);
  await assert.rejects(stageReviewDraft(project, Buffer.from([255])), /utf-8/i);
  assert.deepEqual(await readdir(path.join(project, ".author-toolkit")), []);
});

test("review staging leaves linked toolkit or temporary directories untouched", async (t) => {
  for (const linked of [".author-toolkit", ".author-toolkit/.tmp"]) {
    const project = await fixture(t);
    const target = path.join(project, "other");
    await mkdir(target);
    await mkdir(path.dirname(path.join(project, linked)), { recursive: true });
    await symlink(target, path.join(project, linked), "dir");
    await assert.rejects(stageReviewDraft(project, Buffer.from(JSON.stringify(draft))), /non-symlink/);
    assert.deepEqual(await readdir(target), []);
  }
});

test("caller finalization requires the exact draft, paths and strict UTF-8 JSON without project history", async (t) => {
  const project = await fixture(t);
  await mkdir(path.join(project, ".author-toolkit"));
  const original = Buffer.from(JSON.stringify({ ...draft, findings: [] }));
  const staged = await stageReviewDraft(project, original);
  const inputs = { body: "第一卷\r\n「灯熄了。」\n", envelope: { engine: draft.engine }, dispositions: [] };
  const bytes = Buffer.from(JSON.stringify(inputs));
  const finalize = (data, patch = {}) => finalizeReviewDraft(project, data, { ...staged, ...patch });
  await assert.rejects(finalize(bytes, { sha256: "f".repeat(64) }), /--review-draft-sha256/);
  await assert.rejects(finalize(bytes, { finding_count: 1 }), /--review-draft-count/);
  for (const file of [path.join(project, staged.path), `./${staged.path}`, staged.path.replace("/.tmp", "/x/../.tmp"),
    staged.path.replace(/review-.*\.draft/, "manual.draft"), staged.envelope_path]) {
    await assert.rejects(finalize(bytes, { path: file }), /staged draft path/);
  }
  await assert.rejects(finalize(Buffer.from([255])), /utf-8/i);
  await assert.rejects(finalize(Buffer.from(bytes.toString().replace(/}$/, ',"body":"x"}'))), /duplicate keys/);
  for (const patch of [{ body: "" }, { body: "\ud800" }, { envelope: [] }, { dispositions: {} }, { path: "x" }]) {
    await assert.rejects(finalize(Buffer.from(JSON.stringify({ ...inputs, ...patch }))), /requires exactly/);
  }
  assert.deepEqual(await readdir(path.join(project, ".author-toolkit/.tmp")), [path.basename(staged.path)]);
  assert.deepEqual(await finalize(bytes), staged);
  await assert.rejects(finalize(Buffer.from(JSON.stringify({ ...inputs, body: "重试" }))), { code: "EEXIST" });
  assert.deepEqual(await readFile(path.join(project, staged.path)), original);
  assert.equal(await readFile(path.join(project, staged.body_path), "utf8"), inputs.body);
  assert.equal(await readFile(path.join(project, staged.dispositions_path), "utf8"), "[]");
});

test("caller finalization rejects aliases and rolls back only files created by this attempt", async (t) => {
  const project = await fixture(t);
  await mkdir(path.join(project, ".author-toolkit"));
  const original = Buffer.from(JSON.stringify(draft));
  const staged = await stageReviewDraft(project, original);
  const bytes = Buffer.from(JSON.stringify({ body: draft.body, envelope: {}, dispositions: [] }));
  const finalize = () => finalizeReviewDraft(project, bytes, staged);
  const temporary = path.join(project, ".author-toolkit/.tmp");
  const file = path.join(project, staged.path);
  const existing = path.join(project, "prior.json");
  await writeFile(existing, original);
  await symlink(existing, path.join(project, staged.dispositions_path));
  await assert.rejects(finalize(), { code: "EEXIST" });
  assert.deepEqual((await readdir(temporary)).sort(), [staged.path, staged.dispositions_path].map((p) => path.basename(p)).sort());
  assert.deepEqual(await readFile(existing), original);
  assert.deepEqual(await readFile(file), original);
  await rm(file);
  await link(existing, file);
  await assert.rejects(finalize(), /without aliases/);
  await rm(file);
  await symlink(existing, file);
  await assert.rejects(finalize(), /without aliases/);
  await rm(file);
  await writeFile(file, original);
  const other = path.join(project, "other");
  await rename(temporary, other);
  await symlink(other, temporary, "dir");
  await assert.rejects(finalize(), /without aliases/);
});

test("installed review CLIs retain all four inputs on failure and clean them after registration", async (t) => {
  const project = await fixture(t);
  await cp(exampleRoot(), project, { recursive: true });
  const scripts = path.join(root, "skills/setup-author-toolkit/scripts");
  const options = { cwd: project, encoding: "utf8" };
  const engine = { name: "conversational", version: "unknown", degraded: false, notes };
  const input = JSON.stringify(draft);
  const staged = spawnSync(process.execPath, [path.join(scripts, "stage-review.mjs"), "--project-root", ".", "--json"],
    { ...options, input });
  assert.equal(staged.status, 0, staged.stderr);
  const review = JSON.parse(staged.stdout);
  const { id, audit } = draft.findings[0];
  const files = [review.path, review.body_path, review.envelope_path, review.dispositions_path];
  const body = `${draft.body}\n## Review reconciliation`;
  const envelope = { audit, skill: { name: "author-review" }, engine, findings: draft.findings };
  const dispositions = [{ source_id: id, finding_id: id }];
  const contents = [input, body, JSON.stringify(envelope), JSON.stringify(dispositions)];
  const finalize = (...args) => spawnSync(process.execPath, [
    path.join(scripts, "stage-review.mjs"), "--project-root", ".", "--finalize", review.path, "--json", ...args,
  ], { ...options, input: JSON.stringify({ body, envelope, dispositions }) });
  const evidence = ["--review-draft-sha256", review.sha256, "--review-draft-count", String(review.finding_count)];
  assert.equal(finalize().status, 2);
  assert.equal(finalize(...evidence, "--review-job", "unexpected").status, 2);
  const finalized = finalize(...evidence);
  assert.equal(finalized.status, 0, finalized.stderr);
  assert.deepEqual(JSON.parse(finalized.stdout), review);
  const publish = () => spawnSync(process.execPath, [
    path.join(scripts, "scaffold-report.mjs"), "--manifest", ".author-toolkit/project.json",
    "--preset", "current-scope-review", "--scope-id", scope.scope_id, "--output-dir", "reports/reviews",
    "--body", review.body_path, "--envelope", review.envelope_path,
    "--review-draft", review.path, "--review-dispositions", review.dispositions_path,
    "--review-draft-sha256", review.sha256, "--review-draft-count", String(review.finding_count),
    "--record-findings", "--cleanup-inputs", "--json",
  ], options);
  const rejected = publish();
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.match(rejected.stderr, /CLI supplies the Review reconciliation heading/);
  assert.deepEqual(await Promise.all(files.map((file) => readFile(path.join(project, file), "utf8"))), contents);

  await writeFile(path.join(project, review.body_path), draft.body);
  const published = publish();
  assert.equal(published.status, 0, published.stderr);
  const output = JSON.parse(published.stdout);
  assert.deepEqual(output.cleaned_inputs.sort(), files.sort());
  assert.deepEqual(await readdir(path.join(project, ".author-toolkit/.tmp")), []);
  const report = await readFile(path.join(project, output.path), "utf8");
  assert.equal(createHash("sha256").update(report).digest("hex"), output.sha256);
  assert.deepEqual(extractReportEnvelope(report).findings, draft.findings);
  const tracker = await readFile(path.join(project, paths.audit_tracker), "utf8");
  assert.ok(trackerAuditRunReports(tracker).reports.has(output.path));
});

test("the isolated reviewer can correct shifted citations only within the dispatched ranges before staging", async (t) => {
  const project = await fixture(t);
  await cp(exampleRoot(), project, { recursive: true });
  const manifest = await readManifest();
  const [source] = manifest.current_scope.files;
  const file = source.path;
  const lines = Array(85).fill("");
  const shifted = [[41, 39, "借书证"], [55, 57, "笔尖一点点移过纸面"], [69, 71, "空椅子"], [73, 75, "他合上书"]];
  for (const [, actual, quote] of shifted) lines[actual - 1] = quote;
  lines[82] = "天一点点暗下来";
  lines[48] = "范围外的钟声";
  const text = "\uFEFF" + lines.join("\r\n") + "\r\n";
  source.sha256 = createHash("sha256").update(text).digest("hex");
  await writeFile(path.join(project, file), text);
  await writeFile(path.join(project, ".author-toolkit/project.json"), JSON.stringify(manifest));
  const job = await prepareReviewJob(project, {
    job_id: "job-1", scope_id: scope.scope_id, mode: "request", perspective: "standards",
    context_budget: { profile: "two scenes", estimate_tokens: 2048 },
    chunks: [{ chunk_id: "part", sources: [
      { path: file, line_start: 39, line_end: 45 }, { path: file, line_start: 55, line_end: 84 },
    ] }],
  });
  const engine = { notes: notes.replace("current-scope", "request").replace("volume-1", "part") };
  const row = (line, quote) => ({ ...draft.findings[0], location: { scope: "line", file, line, quote } });
  const bytes = (findings, body = draft.body) => Buffer.from(JSON.stringify({ body, engine, findings }));
  const stage = (input) => stageReviewDraft(project, input, job.path);
  const errors = shifted.map(([wrong, , quote], i) => ({ ...row(wrong, quote), id: `STANDARD-${434 + i}` }));
  await assert.rejects(stage(bytes(errors)), (error) => {
    for (const [i, [wrong, actual]] of shifted.entries()) {
      assert.match(error.message, new RegExp(`STANDARD-${434 + i}.*:${wrong}.*check .*:${actual} `));
    }
    return true;
  });
  for (const quote of [undefined, " ", "… ..."]) await assert.rejects(stage(bytes([row(39, quote)])), /location.quote/);
  for (const quote of ["一点点", "钟声", "不存在"]) {
    await assert.rejects(stage(bytes([row(55, quote)])), (error) => {
      assert.match(error.message, /quotation/);
      assert.doesNotMatch(error.message, /check |:49/);
      return true;
    });
  }
  await assert.rejects(stage(bytes([row(49, "钟声")])), /outside the assigned/);
  const passage = row(39, "借书证…笔尖");
  Object.assign(passage.location, { scope: "passage", end_line: 57 });
  await assert.rejects(stage(bytes([passage])), /outside the assigned/);
  await assert.rejects(stage(bytes([], `Heading\n\n\`${file}:55\`「笔尖」`)), /body line 3.*:55.*check .*:57/);
  await assert.rejects(stage(bytes([], `\`${file}:0\`「借书证」`)), /invalid location/);
  await assert.rejects(readdir(path.join(project, ".author-toolkit/.tmp")), { code: "ENOENT" });
  const input = bytes([row(39, "借书证")], `\`${file}:57-75\`「笔尖…他合上书」`);
  const result = spawnSync(process.execPath, [path.join(root, "skills/setup-author-toolkit/scripts/stage-review.mjs"),
    "--project-root", project, "--review-job", job.path], { input, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readFile(path.join(project, JSON.parse(result.stdout).path)), input);
  await writeFile(path.join(project, file), text + "changed");
  await assert.rejects(stage(input), /manuscript changed/);
});
