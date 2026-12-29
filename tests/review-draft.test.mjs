import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { extractReportEnvelope, stageReviewDraft } from "../scripts/lib/index.mjs";
import { readReport, root } from "./helpers.mjs";

async function fixture(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "stage-review-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  return project;
}

const finding = extractReportEnvelope(await readReport()).findings[0];
const notes = "scope_id=s1; unit=volume-1; review_mode=current-scope; subchecks=standards; reviewer=job-1; context_source=isolated; operation_coverage=full; coverage=partial";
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

test("review staging rejects incomplete observations, conflicting identity and ambiguous JSON before writing", async (t) => {
  const project = await fixture(t);
  await mkdir(path.join(project, ".author-toolkit"));
  for (const [patch, message] of [
    [{ body: " " }, /body/],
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
