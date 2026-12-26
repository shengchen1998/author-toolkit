import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { patchRevisionPlan, verifyRevisionPlan } from "../scripts/lib/index.mjs";
import { sha256 } from "../scripts/lib/state-files.mjs";
import { exampleRoot, readManifest, root } from "./helpers.mjs";

const template = await readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8");
const { current_scope: scope } = await readManifest();
const file = scope.files[0];
const finding = `| STRUCT-001 | warning | 复核 \\| 线索 | \`${file.path}\` | 无 | B3 | — |`;
const batch = `| B3 | chapter-revision | \`${file.path}\` | 修改 \`a|b\` 的提示 | — | — | proposed | — |`;
const dependent = `| B4 | chapter-revision | ${file.path} | 依赖 B3 | — | — | in_progress | — |`;
const story = "| B3 | story-bible | story-bible.md | Clarify motivation | — | — | deferred | — |";
const plan = template.replace("- Scope ID and input versions:", `- Scope ID and input versions: ${scope.scope_id}; ${file.path} ${file.sha256}`)
  .replace(/(## Finding actions[^]*?\|---[^\n]+)/, `$1\n${finding}`)
  .replace(/(## Chapter batches[^]*?\|---[^\n]+)/, `$1\n${batch}\n${dependent}`)
  .replace(/(## Story Bible batches[^]*?\|---[^\n]+)/, `$1\n${story}`);

function patch(markdown, set, id = "B3", section = "Chapter batches") {
  return patchRevisionPlan(markdown, { section, id, set });
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const project = await mkdtemp(path.join(root, ".test-output/revision-plan-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  return project;
}

function run(script, args, status = 0) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], { encoding: "utf8" });
  assert.equal(result.status, status, result.stderr);
  return result;
}

test("installed patch changes a finding decision without putting it into B4's approval or a fenced example", async (t) => {
  const project = await fixture(t);
  const source = `\uFEFF${plan.trimEnd().replaceAll("\n", "\r\n")}\n~~~\n## Finding actions\n${finding}\n~~~`;
  const input = path.join(project, "plan.md");
  await writeFile(input, source);
  const args = ["--project-root", project, "--plan", "plan.md"];
  const cli = "skills/setup-author-toolkit/scripts/revision-plan.mjs";
  const { stdout } = run(cli, ["patch", ...args, "--section", "Finding actions", "--id", "STRUCT-001", "--set", "Author decision=接受 C15"]);
  assert.equal(stdout, source.replace(finding, finding.replace("—", "接受 C15")));
  assert.equal(await readFile(input, "utf8"), source);
  await writeFile(path.join(project, "new.md"), stdout);
  const verified = run(cli, ["verify", "--project-root", project, "--plan", "new.md"]);
  assert.deepEqual(JSON.parse(verified.stdout), { valid: true, batches: 3, findings: 1 });
  await writeFile(input, source.replaceAll("B3 | — |", "B3 | 接受 C15 |"));
  assert.match(run(cli, ["verify", ...args], 1).stderr, /Chapter batches line \d+ \(B4\).*Edit approval ID/);
  assert.equal(run(cli, ["patch", ...args, "--id", "B3", "--id", "B4", "--section", "Chapter batches", "--set", "Files=x"], 2).stdout, "");
});

test("patch addresses exact non-ID cells, retains whitespace and rejects ambiguous or unsafe changes", () => {
  const source = plan.replace(batch, batch.replace(" proposed | — |", "\tproposed  |  |  "));
  assert.equal(patch(source, ["Revision status=in_progress", "Result or follow-up=说明 `x|y` = z"]),
    source.replace("\tproposed  |  |  ", "\tin_progress  |  说明 `x|y` = z|  "));
  assert.equal(patch(plan, ["Revision status=proposed"], "B3", "Story Bible batches"), plan.replace(story, story.replace("deferred", "proposed")));
  assert.throws(() => patch(plan.replace(batch, `${batch}\n${batch}`), ["Files=x"]), /duplicate ID B3/);
  assert.throws(() => patch(plan.replace(finding, `${finding}\n${finding}`), ["Files=x"]), /duplicate ID STRUCT-001/);
  assert.throws(() => patch(`${plan}\n## Chapter batches`, ["Files=x"]), /duplicate section/);
  assert.throws(() => patch(plan.replace(batch, "| B3 | x |"), ["Files=x"]), /expected 8 columns/);
  assert.throws(() => patch(plan.replace("| Batch | Operation", "| ID | Operation"), ["Files=x"]), /template header/);
  assert.throws(() => patch(plan, ["Files=x"], "B"), /no row/);
  for (const set of [["Batch=B4"], ["Files=x", "Files=y"], ["Files=x\ny"], ["Files=x|y"], ["Files=`x"], ["Result or follow-up=`unfinished"], ["Unknown=x"]]) {
    assert.throws(() => patch(plan, set), /column|one line|single Markdown cell/);
  }
});

test("verify checks scope, targets, statuses, approval identity and operation without requiring approval of proposals", async (t) => {
  const project = await fixture(t);
  assert.equal((await verifyRevisionPlan(project, plan)).valid, true);
  const stale = plan.replace(scope.scope_id, "old");
  await assert.rejects(verifyRevisionPlan(project, stale), /scope ID/);
  await assert.rejects(verifyRevisionPlan(project, `~~~\n- Scope ID and input versions: ${scope.scope_id}\n~~~\n${stale}`), /scope ID/);
  await assert.rejects(verifyRevisionPlan(project, `- Scope ID and input versions: ${scope.scope_id}\n${stale}`), /duplicate Scope ID/);
  for (const set of [["Intended changes=—"], ["Operation=revision-plan"], ["Files=../x"], ["Backup ID=orphan"],
    ["Revision status=accepted"], ["Revision status=done"], ["Revision status=approved", "Edit approval ID=EDIT-001"]]) {
    await assert.rejects(verifyRevisionPlan(project, patch(plan, set)), /Chapter batches line \d+ \(B3\)/);
  }
  const approved = patch(plan, ["Revision status=approved", "Edit approval ID=EDIT-001"]);
  const tracker = path.join(project, "audit-tracker.md");
  const original = await readFile(tracker, "utf8");
  const row = `| EDIT-001 | edit | chapter-revision | ${scope.scope_id} | ${file.path} | approved | Test. | 2026-01-18T00:00:00Z |`;
  for (const invalid of [row.replace("edit", "plan"), row.replace("approved", "superseded"), row.replace("chapter-revision", "story-bible"),
    row.replace(scope.scope_id, "old"), row.replace(file.path, "other.md")]) {
    await writeFile(tracker, original.replace("\n\n## Open questions", `\n${invalid}\n\n## Open questions`));
    await assert.rejects(verifyRevisionPlan(project, approved), /expected approved edit/);
  }
});

test("verify distinguishes approval, pending backup, validated receipt and tampered evidence on a real write", async (t) => {
  const project = await fixture(t);
  const manifest = path.join(project, ".author-toolkit/project.json");
  const common = ["--manifest", manifest, "--operation", "chapter-revision", "--scope-id", scope.scope_id, "--approval-id", "EDIT-001"];
  const writes = "scripts/writes.mjs";
  run(writes, ["record-approval", ...common, "--type", "edit", "--path", file.path, "--reason", "Test approval."]);
  const approved = patch(plan, ["Revision status=approved", "Edit approval ID=EDIT-001"]);
  assert.equal((await verifyRevisionPlan(project, approved)).valid, true);
  await assert.rejects(verifyRevisionPlan(project, patch(approved, ["Revision status=approved", "Edit approval ID=EDIT-001"], "B4")), /duplicate Edit approval ID/);
  const content = "Synthetic revision\n";
  const batchPath = path.join(project, "batch.json");
  await writeFile(batchPath, JSON.stringify({ files: [{ path: file.path, action: "modify", input_sha256: file.sha256, content, output_sha256: sha256(content) }] }));
  const { backup_id: backup } = JSON.parse(run(writes, ["record-backup", ...common, "--batch", batchPath]).stdout);
  const pending = patch(approved, [`Backup ID=${backup}`]);
  assert.equal((await verifyRevisionPlan(project, pending)).valid, true);
  const tracker = path.join(project, "audit-tracker.md");
  const original = await readFile(tracker, "utf8");
  const other = scope.files[1].path;
  await writeFile(tracker, original.replace(/^(\| EDIT-001 \|.*)$/m, (row) => row.replace(file.path, other)));
  await assert.rejects(verifyRevisionPlan(project, patch(pending, [`Files=${other}`])), /backup source paths.*Files/);
  await writeFile(tracker, original);
  await assert.rejects(verifyRevisionPlan(project, patch(approved, ["Backup ID=other"])), /Backup ID/);
  const done = patch(pending, ["Revision status=done"]);
  await assert.rejects(verifyRevisionPlan(project, done), /missing execution receipt/);
  run(writes, ["complete-write", ...common, "--batch", batchPath, "--verify", "--propose-scope", "--auto-confirm-scope"]);
  assert.equal((await verifyRevisionPlan(project, done)).valid, true);
  await assert.rejects(verifyRevisionPlan(project, pending), /execution receipt exists/);
  await assert.rejects(verifyRevisionPlan(project, patch(done, ["Backup ID=—"])), /Backup ID/);
  const index = JSON.parse(await readFile(path.join(project, "backups/index.json"), "utf8"));
  await writeFile(path.join(project, index.executions[0].evidence.path), "{}");
  await assert.rejects(verifyRevisionPlan(project, done), /evidence hash/);
});

for (const [existing, create] of [[2, false], [0, true], [2, true]]) {
  test(`verify checks completed backups for ${existing} modified files (create=${create})`, async (t) => {
    const project = await fixture(t);
    const manifest = path.join(project, ".author-toolkit/project.json");
    const scopeArgs = ["--manifest", manifest, "--scope-id", create ? "expanded" : scope.scope_id];
    const common = [...scopeArgs, "--operation", "chapter-revision", "--approval-id", "EDIT-001"];
    const writes = "scripts/writes.mjs";
    const targets = scope.files.slice(0, existing);
    if (create) targets.push({ path: "manuscript/new.md", sha256: null });
    const files = targets.map(({ path, sha256: input_sha256 }) => {
      const content = `Synthetic revision of ${path}\n`;
      return { path, action: input_sha256 ? "modify" : "create", input_sha256, content, output_sha256: sha256(content) };
    });
    const paths = files.map((item) => item.path);
    run(writes, ["record-approval", ...common, "--type", "edit", ...paths.flatMap((file) => ["--path", file]), "--reason", "Test."]);
    const selected = create ? plan.replace(scope.scope_id, "expanded") : plan;
    const approved = patch(selected, ["Revision status=approved", "Edit approval ID=EDIT-001", `Files=${paths.join(", ")}`]);
    if (!create) assert.equal((await verifyRevisionPlan(project, approved)).valid, true);
    const batchPath = path.join(project, "batch.json");
    await writeFile(batchPath, JSON.stringify({ files }));
    const { backup_id: backup } = JSON.parse(run(writes, ["record-backup", ...common, "--batch", batchPath]).stdout);
    if (!create) assert.equal((await verifyRevisionPlan(project, patch(approved, [`Backup ID=${backup}`]))).valid, true);
    const flags = create ? [] : ["--verify", "--propose-scope", "--auto-confirm-scope"];
    run(writes, ["complete-write", ...common, "--batch", batchPath, ...flags]);
    if (create) {
      const ordered = [...scope.files.map((file) => file.path), "manuscript/new.md"];
      run("scripts/record-scope.mjs", [...scopeArgs, "--status", "proposed", "--description", "Include new chapter",
        ...ordered.flatMap((file) => ["--file", file])]);
      run("scripts/record-scope.mjs", [...scopeArgs, "--confirm"]);
    }
    const done = patch(approved, ["Revision status=done", `Backup ID=${existing ? backup : "—"}`]);
    assert.equal((await verifyRevisionPlan(project, done)).valid, true);
    if (!existing) return;
    const cli = "skills/setup-author-toolkit/scripts/revision-plan.mjs";
    const args = ["verify", "--project-root", project, "--plan", "done.md"];
    await writeFile(path.join(project, "done.md"), done);
    assert.equal(JSON.parse(run(cli, args).stdout).valid, true);
    const indexPath = path.join(project, "backups/index.json");
    const original = JSON.parse(await readFile(indexPath, "utf8"));
    for (const corrupt of [
      (record) => {
        const unrelated = { source_path: scope.files[2].path, backup_path: null };
        if (create) record.files[2] = unrelated;
        else record.files.push(unrelated);
      },
      ...(create ? [
        (record) => record.files.pop(),
        (record) => { record.files[2].backup_path = record.files[0].backup_path; },
      ] : []),
      (record) => record.files.push({ ...record.files[0] }),
      (record) => record.files.splice(1, 1),
      (record) => { record.files[1].backup_path = null; },
      (record) => { record.files[1].backup_path = record.files[0].backup_path; },
      (record) => { delete record.manifest_path; },
    ]) {
      const index = structuredClone(original);
      corrupt(index.backups[0]);
      await writeFile(indexPath, JSON.stringify(index));
      await assert.rejects(verifyRevisionPlan(project, done), /backup/i);
      const sources = index.backups[0].files.map((file) => file.source_path);
      if (sources.length !== files.length || !sources.includes(paths.at(-1))) {
        const error = run(cli, args, 1).stderr;
        assert.match(error, /B3.*backup source paths.*Files/);
        const missing = paths.find((file) => !sources.includes(file));
        if (missing) assert.ok(error.includes(missing));
      }
    }
  });
}
