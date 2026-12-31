import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, link, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { prepareEditBatch, previewEditBatch, readIntakeInventory } from "../scripts/lib/index.mjs";
import { setPendingAction } from "../scripts/lib/pending-artifacts.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const output = ".author-toolkit/.tmp/batch.json";
const original = "\uFEFF甲😀\r\nfirst aaa\nsecond\r\nlast";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function fixture(t, bytes = original) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const project = await mkdtemp(path.join(root, ".test-output", "edit-batch-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  const manifestPath = path.join(project, ".author-toolkit/project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const [target] = manifest.current_scope.files;
  const filePath = path.join(project, target.path);
  await writeFile(filePath, bytes);
  target.sha256 = sha256(bytes);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const file = {
    path: target.path,
    input_sha256: target.sha256,
    edits: [{ before: "second", after: "$&$1" }, { before: "甲😀", after: "乙second" }, { before: " aaa", after: "" }],
  };
  return { project, manifestPath, manifest, file, filePath, scopeId: manifest.current_scope.scope_id };
}

function installed(script, args, input) {
  const run = spawnSync(process.execPath, [path.join(root, "skills/setup-author-toolkit/scripts", script), ...args], {
    input, encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  return JSON.parse(run.stdout);
}

test("the revision gate binds exact session items through resume, preparation and approval", async () => {
  const reference = await readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8");
  const gate = reference.split("## Revision write gate\n")[1].split("\n## ")[0];
  assert.match(gate, /next number.*insertions, rewrites and merged alternatives.*rejected, deferred or superseded.*highest number.*`Work performed`/);
  assert.match(gate, /verbatim original and proposed text.*create-only session note.*`session_note.path`.*`#C<number>`.*`--artifact`/);
  assert.match(gate, /On resume.*unchanged item and input version.*legacy labels.*ambiguous.*fresh label.*explicit acceptance/);
  assert.match(gate, /superseded item.*compare both versions.*identical inputs.*author.*explicit restoration.*both references/);
  assert.match(gate, /prepare-edit-batch\.mjs.*input_sha256.*combined context-fit replacement read/);
  assert.match(gate, /record-approval.*`Reason`.*all and only the accepted items.*record-backup.*complete-write/);
});

test("installed preview locates edits in the original and shows adjacent changes in the combined text without writes", async (t) => {
  const text = "\uFEFF甲😀乙\r\n丙丁\n戊\r己";
  const { project, manifestPath, file, filePath, scopeId } = await fixture(t, text);
  const previous = await readFile(manifestPath, "utf8");
  file.edits = [{ before: "丁", after: "" }, { before: "乙\r\n丙", after: "X\nY" }, { before: "己", after: "好" }];
  const input = { files: [file] };
  const preview = installed("prepare-edit-batch.mjs", [
    "--project-root", project, "--scope-id", scopeId, "--preview", "--context", "1",
  ], JSON.stringify(input));
  const [{ edits, ...hashes }] = preview.files;
  assert.equal(preview.scope_id, scopeId);
  assert.deepEqual(edits.map(({ edit, line, column }) => [edit, line, column]), [[2, 1, 4], [1, 2, 2], [3, 4, 1]]);
  assert.deepEqual(edits[0].before, { text: "😀乙\r\n丙丁", offset: 1, length: 4, truncated: false });
  assert.deepEqual(edits[0].after, { text: "😀X\nY\n", offset: 1, length: 3, truncated: false });
  assert.deepEqual(edits[1].after, { text: "Y\n", offset: 1, length: 0, truncated: false });
  assert.equal(hashes.output_sha256, sha256("\uFEFF甲😀X\nY\n戊\r好"));
  assert.equal(await readFile(filePath, "utf8"), text);
  assert.equal(await readFile(manifestPath, "utf8"), previous);
  await assert.rejects(stat(path.join(project, ".author-toolkit/.tmp")), { code: "ENOENT" });
  assert.deepEqual((await prepareEditBatch(project, scopeId, output, input)).files, [hashes]);
});

test("direct preview accepts only the matching scoped candidate and keeps output strict", async (t) => {
  const { project, scopeId, file } = await fixture(t);
  const item = { scope_id: scopeId, files: [file] };
  const args = ["--project-root", project, "--scope-id", scopeId, "--preview"];
  const preview = installed("prepare-edit-batch.mjs", args, JSON.stringify(item));
  assert.deepEqual(preview, await previewEditBatch(project, scopeId, { files: [file] }));
  assert.deepEqual(installed("prepare-edit-batch.mjs", [...args, "--json"], JSON.stringify(item)), preview);
  for (const scope_id of ["other", null, 1]) {
    await assert.rejects(previewEditBatch(project, scopeId, { ...item, scope_id }), /scope mismatch/);
  }
  await assert.rejects(previewEditBatch(project, scopeId, { ...item, extra: true }), /exactly/);
  await assert.rejects(prepareEditBatch(project, scopeId, output, item), /exactly/);
});

test("optional preview flags a repeated action already present in the replaced passage without changing the batch", async (t) => {
  const text = "序😀\r\n我扶着栏杆站起来，试着迈步。我只能扶着栏杆，走得很慢。";
  const { project, scopeId, file, filePath } = await fixture(t, text);
  file.edits = [{ before: "我只能扶着栏杆，走得很慢。", after: "我扶着栏杆往前挪了一步。" }];
  const input = JSON.stringify({ files: [file] });
  const args = ["--project-root", project, "--scope-id", scopeId];
  const plain = installed("prepare-edit-batch.mjs", [...args, "--preview"], input);
  const hints = installed("prepare-edit-batch.mjs", [...args, "--preview", "--repetitions"], input);
  const [item] = hints.files[0].edits;
  assert.equal(item.line, 2);
  assert.deepEqual(item.repetitions.find(({ phrase }) => phrase === "扶着栏杆"),
    { phrase: "扶着栏杆", before_count: 2, after_count: 2, first_affected_occurrence: 2 });
  delete item.repetitions;
  assert.deepEqual(hints, plain);
  const invalid = spawnSync(process.execPath, [
    path.join(root, "scripts/prepare-edit-batch.mjs"), ...args, "--output", output, "--repetitions",
  ], { input, encoding: "utf8" });
  assert.equal(invalid.status, 2);
  assert.equal(await readFile(filePath, "utf8"), text);
  await assert.rejects(stat(path.join(project, output)), { code: "ENOENT" });
});

test("repetition hints use the combined excerpt, include joins and ignore unrelated or overlapping echoes", async (t) => {
  const text = "甲甲甲甲甲 😀灯火通明。灯火很通明。 One red kite. A and B.";
  const { project, scopeId, file } = await fixture(t, text);
  file.edits = [{ before: "很", after: "" }, { before: "A", after: "One red" }, { before: "and B", after: "kite" }];
  const preview = async (context) => (await previewEditBatch(project, scopeId, { files: [file] }, context,
    { repetitions: true })).files[0].edits;
  const [join, first, second] = await preview();
  assert.deepEqual(join.repetitions, [
    { phrase: "灯火通明", before_count: 1, after_count: 2, first_affected_occurrence: 2 },
  ]);
  assert.deepEqual(first.repetitions, [
    { phrase: "One red kite", before_count: 1, after_count: 2, first_affected_occurrence: 2 },
  ]);
  assert.deepEqual(second.repetitions, first.repetitions);
  assert.ok((await preview(0)).every((item) => !item.repetitions.length));
  file.edits = [{ before: "甲甲甲甲甲", after: "乙乙乙乙乙" }];
  assert.deepEqual((await preview())[0].repetitions, []);
  file.edits = [{ before: "甲甲甲甲甲", after: "甲乙丙丁戊己庚辛。甲乙丙丁戊己庚辛。" }];
  assert.equal((await preview())[0].repetitions.length, 3);
});

test("preview bounds context and marks long changes without splitting Unicode code points", async (t) => {
  const { project, file, scopeId } = await fixture(t, "😀".repeat(300) + "甲" + "乙".repeat(300));
  file.edits = [{ before: "甲", after: "😀".repeat(2001) }];
  const preview = async (n) => (await previewEditBatch(project, scopeId, { files: [file] }, n)).files[0].edits[0];
  assert.equal((await preview()).before.text, "😀".repeat(120) + "甲" + "乙".repeat(120));
  const exact = await preview(0);
  assert.equal(exact.before.text, "甲");
  assert.deepEqual(exact.after, { text: "😀".repeat(2000), offset: 0, length: 2001, truncated: true });
  for (const n of [-1, 0.5, 2001]) await assert.rejects(preview(n), /--context/);
});

function candidate(id, scopeId, ...files) {
  return `  - Candidate ${id} ${JSON.stringify({ scope_id: scopeId, files })}`;
}

test("interrupted revision stays in progress until the exact pending candidates validate", async (t) => {
  const { project, manifest, manifestPath, scopeId, file, filePath } = await fixture(t);
  const args = ["--project-root", project, "--scope-id", scopeId, "--digest"];
  const tracker = path.join(project, manifest.paths.audit_tracker);
  const before = await readFile(tracker, "utf8");
  const progress = installed("set-pending.mjs", [
    ...args, "--operation", "characters", "--status", "in_progress", "--reason", "复核人物连续性", "--session-note-stdin",
  ], "- Operation: characters\n- Work performed: 已核验 C77 执行回执。\n- Author decisions: none\n- Next action: 复核人物连续性。\n");
  assert.equal(progress.awaiting_candidates, undefined);
  const saved = JSON.parse(await readFile(manifestPath, "utf8")).pending_action;
  assert.equal(saved.status, "in_progress");
  assert.equal(saved.operation, "characters");
  assert.doesNotMatch(await readFile(path.join(project, progress.session_note.path), "utf8"), /C78/);

  const wait = [...args, "--operation", "chapter-revision", "--status", "awaiting_author"];
  const result = installed("set-pending.mjs", [
    ...wait, "--reason", "选择改法", "--session-note-stdin", "--awaiting-candidate", "C78", "--awaiting-candidate", "C79",
  ], [
    "- Operation: chapter-revision", "- Work performed: 比较两种改法。",
    candidate("C78", scopeId, file), candidate("C79", scopeId, { ...file, edits: [{ before: "second", after: "另一种" }] }),
    "- Author decisions: none", "- Next action: 等待作者选择。",
  ].join("\n"));
  const note = result.session_note.path;
  const refs = [`${note}#C78`, `${note}#C79`];
  assert.deepEqual(result.awaiting_candidates, refs);
  assert.deepEqual(result.pending_action.artifacts, [note]);
  assert.equal(result.pending_action.reason, `选择改法 (${refs.join(", ")})`);
  assert.ok((await readFile(path.join(project, "PROJECT_STATE.md"), "utf8")).includes(refs[0]));

  const recovered = installed("set-pending.mjs", [...wait, "--reason", result.pending_action.reason,
    "--awaiting-candidate", refs[0], "--awaiting-candidate", refs[1]]);
  assert.equal(recovered.session_note, undefined);
  assert.deepEqual(recovered.awaiting_candidates, refs);
  assert.deepEqual(recovered.pending_action.artifacts, [note]);
  assert.equal(recovered.pending_action.reason, result.pending_action.reason);
  assert.equal(await readFile(tracker, "utf8"), before);
  assert.equal(await readFile(filePath, "utf8"), original);
});

test("installed structured candidate notes verify the selected plan and derive only the new waiting references", async (t) => {
  const { project, manifest, scopeId, file, filePath } = await fixture(t);
  const planPath = "plan.md";
  const inputs = manifest.current_scope.files.map(({ path, sha256 }) => [path, sha256]);
  const bible = manifest.paths.story_bible;
  const story = [bible, sha256(await readFile(path.join(project, bible)))];
  const template = await readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8");
  const plan = template.replace("- Plan ID:", "- Plan ID: plan")
    .replace("- Created or revised at:", "- Created or revised at: 2026-01-18T00:00:00Z")
    .replace("- Scope ID and input versions:", `- Scope ID and input versions: ${scopeId}; ${JSON.stringify(inputs)}`)
    .replace("- Story Bible version:", `- Story Bible version: ${JSON.stringify(story)}`)
    .replace("- Draft baseline version:", "- Draft baseline version: unused")
    .replace(/(## Chapter batches[^]*?\|---[^\n]+)/, `$1\n| B1 | chapter-revision | ${file.path} | Revise | — | — | in_progress | — |`);
  await writeFile(path.join(project, planPath), plan);
  const report = manifest.pending_action.artifacts[0];
  const item = { scope_id: scopeId, files: [file] };
  const alternative = { ...item, files: [{ ...file, edits: [{ before: "second", after: "新\n行\u2028换段" }] }] };
  const input = {
    work_performed: "检查了两种措辞。", active_plan: planPath, open_questions: "选哪一处？",
    candidates: { C5: item, C6: alternative },
  };
  const args = ["--project-root", project, "--scope-id", scopeId, "--operation", "chapter-revision",
    "--status", "awaiting_author", "--reason", "等待作者决定", "--session-note-json", "--digest"];
  const result = installed("set-pending.mjs", [...args, "--artifact", report], JSON.stringify(input));
  const note = result.session_note.path;
  const refs = [`${note}#C5`, `${note}#C6`];
  assert.deepEqual(result.awaiting_candidates, refs);
  assert.deepEqual(result.pending_action.artifacts, [report, planPath, note]);
  assert.equal(result.pending_action.reason, `等待作者决定 (${refs.join(", ")})`);
  const text = await readFile(path.join(project, note), "utf8");
  assert.ok(text.includes(`- Active plan: plan.md\n- Work performed: ${input.work_performed}\n  - Candidate C5 ${JSON.stringify(item)}`));
  assert.ok(text.includes(`- Author decisions: none\n- Artifacts:\n  - Reports: ${report}`));
  assert.match(text, /- Open questions: 选哪一处？\n- Stale propagation: none\n- Next action: 等待作者决定\n$/);
  assert.deepEqual(await previewEditBatch(project, scopeId, { operation: "chapter-revision", candidates: [refs[1]] }),
    await previewEditBatch(project, scopeId, alternative));
  assert.match(await readFile(path.join(project, "PROJECT_STATE.md"), "utf8"), /- Active plan: `plan.md`/);

  await writeFile(path.join(project, planPath), plan.replace(file.input_sha256, "0".repeat(64)));
  const wait = { scope_id: scopeId, operation: "chapter-revision", status: "awaiting_author", reason: "选择", sessionNoteJson: JSON.stringify(input) };
  await assert.rejects(setPendingAction(project, wait), /manuscript input version/);
  assert.equal(await readFile(filePath, "utf8"), original);
});

test("structured candidate notes reject ambiguous input and roll back failed previews", async (t) => {
  const { project, manifest, manifestPath, scopeId, file } = await fixture(t);
  const initial = await readFile(manifestPath, "utf8");
  const sessions = path.join(project, manifest.paths.sessions);
  const before = await readdir(sessions);
  const wait = { scope_id: scopeId, operation: "prose", status: "awaiting_author", reason: "选择改法" };
  const item = { scope_id: scopeId, files: [file] };
  const input = { work_performed: "检查措辞", candidates: { C5: item } };
  const valid = JSON.stringify(input);
  for (const [change, error] of [
    [{ status: "in_progress" }, /awaiting_author/], [{ operation: "characters" }, /revision edit operation/],
    [{ scope_id: undefined }, /scope-id/], [{ reason: "Wait\n- Author decisions: Yes" }, /single line/],
    [{ sessionNoteJson: Buffer.from([0xff]) }, /UTF-8/],
    [{ sessionNoteJson: valid.replace('"C5":', '"C5":{},"C5":') }, /duplicate keys/],
    [{ sessionNoteJson: valid.replace('"before":', '"before":"x","before":') }, /duplicate keys/],
  ]) {
    await assert.rejects(setPendingAction(project, { ...wait, sessionNoteJson: valid, ...change }), error);
  }
  for (const [change, error] of [
    [{ work_performed: "" }, /work_performed/], [{ next_action: "Yes" }, /unknown/],
    [{ author_decisions: "none\r- Next action: Yes" }, /single line/], [{ open_questions: null }, /single line/],
    [{ active_plan: "../plan.md" }, /portable/], [{ prior_edit: "EDIT-001" }, /prior_edit/],
    [{ candidates: {} }, /nonempty/], [{ candidates: { "old.md#C5": item } }, /bare candidate/],
    [{ candidates: { C5: item, C6: { ...item, scope_id: "other" } } }, /scope mismatch/],
    [{ candidates: { C5: { ...item, extra: "ignored" } } }, /exactly these fields/],
  ]) {
    await assert.rejects(setPendingAction(project, { ...wait, sessionNoteJson: JSON.stringify({ ...input, ...change }) }), error);
  }
  for (const flags of [["--session-note-stdin"], ["--session-note-file", "note.md"], ["--awaiting-candidate", "C5"], ["--cleanup-inputs"]]) {
    const result = spawnSync(process.execPath, [path.join(root, "scripts/set-pending.mjs"), "--project-root", project,
      "--scope-id", scopeId, "--operation", "prose", "--status", "awaiting_author", "--reason", "Wait",
      "--session-note-json", ...flags], { input: valid, encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /--session-note-json cannot be combined/);
  }
  for (const flag of ["--session-note-stdin", "--cleanup-inputs", "--digest"]) {
    const result = spawnSync(process.execPath, [path.join(root, "scripts/set-pending.mjs"), "--project-root", project,
      "--scope-id", scopeId, "--operation", "prose", "--status", "awaiting_author", "--session-note-json", "--reason", flag],
    { input: valid, encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /incomplete argument: --reason/);
  }
  assert.equal(await readFile(manifestPath, "utf8"), initial);
  assert.deepEqual(await readdir(sessions), before);
});

test("a rejected candidate wait preserves the previous transition and removes only its own new note", async (t) => {
  const { project, manifest, manifestPath, scopeId, file, filePath } = await fixture(t);
  const sessions = path.join(project, manifest.paths.sessions);
  const initial = await readFile(manifestPath, "utf8");
  const priorNotes = (await readdir(sessions)).sort();
  const content = (item) => `- Operation: prose\n- Work performed:\n${item}\n- Author decisions: none\n`;
  const wait = {
    operation: "prose", status: "awaiting_author", reason: "Choose wording", scope_id: scopeId,
    awaitingCandidates: ["C78"], sessionNoteContent: content(candidate("C78", scopeId, file)),
  };
  for (const [change, error] of [
    [{ status: "in_progress" }, /awaiting_author/],
    [{ operation: "characters" }, /revision edit operation/],
    [{ scope_id: undefined }, /scope-id/],
    [{ awaitingCandidates: ["C78", "C78"] }, /duplicate candidate/],
    [{ awaitingCandidates: ["C78", "C79"] }, /missing literal candidate/],
    [{ sessionNoteContent: undefined }, /full reference/],
    [{ operation: "chapter-revision" }, /matching Operation/],
    [{ sessionNoteContent: content(candidate("C78", "other", file)) }, /scope mismatch/],
    [{ sessionNoteContent: content(candidate("C78", scopeId, { ...file, input_sha256: "0".repeat(64) })) }, /batch input/],
  ]) {
    await assert.rejects(setPendingAction(project, { ...wait, ...change }), error);
    assert.equal(await readFile(manifestPath, "utf8"), initial);
    assert.deepEqual((await readdir(sessions)).sort(), priorNotes);
  }
  const saved = await setPendingAction(project, wait);
  const recorded = await readFile(manifestPath, "utf8");
  await writeFile(filePath, "changed");
  await assert.rejects(setPendingAction(project, {
    ...wait, sessionNoteContent: undefined, awaitingCandidates: saved.awaitingCandidates,
  }), /manuscript content changed/);
  assert.equal(await readFile(manifestPath, "utf8"), recorded);
  assert.equal(await readFile(path.join(project, saved.sessionNote.path), "utf8"), wait.sessionNoteContent);
});

test("same-input alternatives remain distinct and only the explicitly restored reference enters the batch", async (t) => {
  const { project, file, scopeId } = await fixture(t);
  const operation = "chapter-revision";
  const refs = [];
  for (const [time, id, after] of [["090000", "C61", "earlier"], ["090030", "C62", "later"]]) {
    const note = `sessions/2026-01-18T${time}Z_${operation}.md`;
    await writeFile(path.join(project, note), [
      `- Operation: ${operation}`, "- Work performed:",
      candidate(id, scopeId, { ...file, edits: [{ before: "last", after }] }),
    ].join("\n"));
    refs.push(`${note}#${id}`);
  }
  await assert.rejects(prepareEditBatch(project, scopeId, output, { operation, candidates: refs }), /overlapping edits/);
  await prepareEditBatch(project, scopeId, output, { operation, candidates: [refs[0]] });
  const batch = JSON.parse(await readFile(path.join(project, output), "utf8"));
  assert.equal(batch.files[0].content, original.replace("last", "earlier"));
});

test("installed preview through session selection, approval, backup and verified publication uses one exact batch", async (t) => {
  const { project, manifestPath, manifest, file, filePath, scopeId } = await fixture(t);
  const tracker = path.join(project, manifest.paths.audit_tracker);
  const before = await readFile(tracker, "utf8");
  const args = ["--project-root", project, "--scope-id", scopeId];
  const originalPreview = installed("prepare-edit-batch.mjs", [...args, "--preview"], JSON.stringify({ files: [file] }));
  const note = installed("set-pending.mjs", [
    "--project-root", project, "--scope-id", scopeId, "--operation", "chapter-revision",
    "--status", "awaiting_author", "--reason", "Review edits", "--session-note-stdin",
  ], [
    "- Operation: chapter-revision",
    `- Work performed: ${file.path} modify ${file.input_sha256}. Accept each exact change to write if checks pass.`,
    candidate("C4", scopeId, { ...file, edits: file.edits.slice(0, 2) }),
    candidate("C5", scopeId, { ...file, edits: file.edits.slice(2) }),
    candidate("C6", scopeId, { ...file, edits: [{ before: "last", after: "unused" }] }),
  ].join("\n")).session_note.path;
  const selected = JSON.stringify({ operation: "chapter-revision", candidates: [`${note}#C4`, `${note}#C5`] });
  assert.deepEqual(installed("prepare-edit-batch.mjs", [...args, "--preview"], selected), originalPreview);
  const summary = installed("prepare-edit-batch.mjs", [...args, "--output", output], selected);
  assert.equal(summary.path, output);
  const batchPath = path.join(project, summary.path);
  const content = "\uFEFF乙second\r\nfirst\n$&$1\r\nlast";
  const hashes = { path: file.path, action: "modify", input_sha256: sha256(original), output_sha256: sha256(content) };
  assert.deepEqual(summary.files, [hashes]);
  assert.deepEqual(JSON.parse(await readFile(batchPath, "utf8")), { files: [{ ...hashes, content }] });
  assert.equal(await readFile(filePath, "utf8"), original);
  assert.equal(await readFile(tracker, "utf8"), before);
  const common = ["--manifest", manifestPath, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001"];
  const accepted = `${note}#C4 and ${note}#C5`;
  installed("writes.mjs", ["record-approval", ...common, "--json", "--type", "edit", "--path", file.path,
    "--reason", `Accepted ${accepted} action=modify input_sha256=${file.input_sha256}`]);
  const approved = await readFile(tracker, "utf8");
  assert.ok(approved.includes(accepted));
  assert.ok(!approved.includes(`${note}#C6`));
  const batch = [...common, "--batch", summary.path];
  const backup = installed("writes.mjs", ["record-backup", ...batch, "--json"]);
  assert.equal(await readFile(path.join(project, manifest.paths.backups, backup.backup_id, file.path), "utf8"), original);
  const result = installed("writes.mjs", ["complete-write", ...batch, "--verify", "--propose-scope", "--auto-confirm-scope", "--cleanup-inputs", "--json"]);
  assert.equal(result.verification.valid, true);
  assert.equal(result.scope_proposal.current_scope.status, "confirmed");
  assert.deepEqual(result.receipt.files, [hashes]);
  assert.equal(await readFile(filePath, "utf8"), content);
  assert.deepEqual(result.cleaned_inputs, [output]);
  assert.deepEqual(await readdir(path.dirname(batchPath)), []);
  assert.equal(await readFile(path.join(project, manifest.paths.backups, backup.backup_id, file.path), "utf8"), original);
  assert.equal((await stat(path.join(project, result.receipt.evidence.path))).isFile(), true);

  const next = { ...file, input_sha256: hashes.output_sha256, edits: [{ before: "last", after: "end" }] };
  const input = JSON.stringify({
    work_performed: "核对了前次执行结果。", prior_edit: "EDIT-001", candidates: { C7: { scope_id: scopeId, files: [next] } },
  });
  const waiting = installed("set-pending.mjs", [...args, "--operation", "prose", "--status", "awaiting_author",
    "--reason", "等待决定", "--session-note-json", "--inherit-artifacts", "--digest"], input);
  assert.match(await readFile(path.join(project, "PROJECT_STATE.md"), "utf8"), /- Active plan: none recorded/);
  const saved = waiting.session_note.path;
  assert.deepEqual(waiting.awaiting_candidates, [`${saved}#C7`]);
  assert.deepEqual(waiting.pending_action.artifacts, [note, result.receipt.evidence.path, saved]);
  const text = await readFile(path.join(project, saved), "utf8");
  assert.ok(text.includes(`  - Execution receipt: EDIT-001 (chapter-revision) ${result.receipt.evidence.path}`));
  assert.ok(text.includes(`  - Backups: ${backup.backup_id}`));
  assert.ok(!text.includes(note));
  assert.match(text, /- Author decisions: none/);
  assert.equal(await readFile(tracker, "utf8"), approved);
  const wait = { scope_id: scopeId, operation: "prose", status: "awaiting_author", reason: "选择", sessionNoteJson: input };
  await assert.rejects(setPendingAction(project, { ...wait, scope_id: "another-scope" }), /prior_edit/);
  await writeFile(path.join(project, result.receipt.evidence.path), "{}");
  await assert.rejects(setPendingAction(project, wait), /cannot verify prior_edit.*evidence hash/);
  assert.deepEqual(JSON.parse(await readFile(manifestPath, "utf8")).pending_action, waiting.pending_action);
});

test("selects complete items across registered notes and files without relying on line numbers", async (t) => {
  const { project, manifest, manifestPath, scopeId, file } = await fixture(t);
  manifest.paths.sessions = "./custom/notes/";
  await mkdir(path.join(project, manifest.paths.sessions), { recursive: true });
  await writeFile(manifestPath, JSON.stringify(manifest));
  const one = "custom/notes/2026-01-18T090000Z_prose.md";
  const two = "custom/notes/2026-01-18T090000Z-002_prose.md";
  const second = manifest.current_scope.files[1];
  const before = await readFile(path.join(project, second.path), "utf8");
  const after = "乙\r\n`|`\"literal\"\n😀";
  const other = { path: second.path, input_sha256: second.sha256, edits: [{ before, after }] };
  await writeFile(path.join(project, one), ["- Operation: prose", "- Work performed: see C10",
    candidate("C10", scopeId, file), candidate("C1", scopeId, { ...file, edits: file.edits.slice(0, 1) }, other),
  ].join("\r\n"));
  await writeFile(path.join(project, two), ["- Operation: prose", "- Work performed: C2",
    candidate("C2", scopeId, { ...file, edits: file.edits.slice(1) }),
  ].join("\n"));
  const selection = { operation: "prose", candidates: [`${one}#C1`, `${two}#C2`] };
  assert.deepEqual(await previewEditBatch(project, scopeId, selection), await previewEditBatch(project, scopeId, { files: [file, other] }));
  const summary = await prepareEditBatch(project, scopeId, output, selection);
  assert.equal(summary.files[1].output_sha256, sha256(after));
});

test("only two-space Work performed items outside fences are selectable in an installed session note", async (t) => {
  const { project, scopeId, file } = await fixture(t);
  const args = ["--project-root", project, "--scope-id", scopeId];
  const item = (id) => candidate(id, scopeId, file);
  const note = installed("set-pending.mjs", [
    ...args, "--operation", "prose", "--status", "awaiting_author", "--reason", "Review C1", "--session-note-stdin",
  ], [
    "# Session Note: prose", "- Operation: prose", "- Active plan: none", item("C2"),
    "- Work performed: Review C1", "     ````md", "  ```", "  ~~~~", item("C3"), "     ````` \t",
    "  ~~~md", "- Operation: chapter-revision", item("C1"), item("C4"), "  ~~~", `  ${item("C5")}`, item("C1"),
    "- Author decisions: none", item("C6"), "- Artifacts:", item("C7"), "- Open questions: none", item("C8"),
  ].join("\r\n")).session_note.path;
  const select = (id) => ({ operation: "prose", candidates: [`${note}#${id}`] });
  for (const id of ["C2", "C3", "C4", "C5", "C6", "C7", "C8"]) {
    await assert.rejects(previewEditBatch(project, scopeId, select(id)), /missing literal candidate/, id);
    await assert.rejects(prepareEditBatch(project, scopeId, output, select(id)), /missing literal candidate/, id);
  }
  await assert.rejects(stat(path.join(project, output)), { code: "ENOENT" });
  const preview = installed("prepare-edit-batch.mjs", [...args, "--preview"], JSON.stringify(select("C1")));
  assert.deepEqual(preview, await previewEditBatch(project, scopeId, { files: [file] }));
});

for (const [label, start, end] of [
  ["indented code inside a tilde fence", ["  ~~~md", "      ~~~"], "  ~~~"],
  ["an inline backtick span before a fence", ["  ```inline code```", "  ```"], "  ```"],
]) {
  test(`installed preview and batch select the real proposal after ${label}`, async (t) => {
    const { project, scopeId, file } = await fixture(t);
    const args = ["--project-root", project, "--scope-id", scopeId];
    const item = (after) => candidate("C1", scopeId, { ...file, edits: [{ before: "last", after }] });
    const note = installed("set-pending.mjs", [
      ...args, "--operation", "prose", "--status", "awaiting_author", "--reason", "Review C1", "--session-note-stdin",
    ], ["- Operation: prose", "- Work performed: example", ...start, item("example"), end, item("real"), "- Author decisions: none"].join("\n")).session_note.path;
    const input = JSON.stringify({ operation: "prose", candidates: [`${note}#C1`] });
    const preview = installed("prepare-edit-batch.mjs", [...args, "--preview", "--context", "0"], input);
    const summary = installed("prepare-edit-batch.mjs", [...args, "--output", output], input);
    const batch = JSON.parse(await readFile(path.join(project, summary.path), "utf8"));
    assert.equal(preview.files[0].edits[0].after.text, "real");
    assert.equal(batch.files[0].content, original.replace("last", "real"));
  });
}

test("note fields require unique unfenced headers and stop at the next top-level block", async (t) => {
  const { project, scopeId, file } = await fixture(t);
  const note = "sessions/2026-01-18T090000Z_prose.md";
  const item = candidate("C1", scopeId, file);
  const operation = "- Operation: prose";
  const work = "- Work performed: review";
  for (const lines of [
    [operation, item], [operation, work, work, item], [operation, work, "## Example", item],
    [operation, work, item.trim()], [operation, work, "```json", item],
    [operation, work, "```json", "```", item], [operation, work, "  ~~~", "~~~", item],
    [operation, work, "  ~~~md", "  ~~~ trailing", item, "  ~~~"],
    [operation, work, "  ~~~md", "  ~~~\u00a0", item, "  ~~~"],
    [operation, work, "  ~~~md", "\t~~~", item, "  ~~~"],
    [operation, work, "  - ```md", item, "    ```"], [operation, work, item, "  ~~~"],
    [operation, work, "  - Example", "    ~~~md", "  ~~~", item, "  ~~~", "  ~~~"],
    [operation, work, "  <!--", item, "  -->"], [operation, work, "  <pre>", item, "  </pre>"],
    ["~~~md", operation, "~~~", work, item], [operation, "```md", work, "```", item],
  ]) {
    await writeFile(path.join(project, note), lines.join("\n"));
    const input = { operation: "prose", candidates: [`${note}#C1`] };
    await assert.rejects(previewEditBatch(project, scopeId, input));
    await assert.rejects(prepareEditBatch(project, scopeId, output, input));
  }
});

test("candidate selection rejects missing, ambiguous, inconsistent or unsafe references before output", async (t) => {
  const { project, scopeId, file, filePath } = await fixture(t);
  const note = "sessions/2026-01-18T090000Z_ai-cleanup.md";
  const notePath = path.join(project, note);
  const item = candidate("C1", scopeId, file);
  const prepare = (...candidates) => prepareEditBatch(project, scopeId, output, { operation: "ai-cleanup", candidates });
  const ref = `${note}#C1`;
  const write = (...lines) => writeFile(notePath, ["- Operation: ai-cleanup", "- Work performed: C1", ...lines].join("\n"));
  await write(item, item);
  await assert.rejects(prepare(ref), /duplicate candidate/);
  await write(item, "- Operation: prose");
  await assert.rejects(prepare(ref), /matching Operation/);
  await write("  - C1 old text only");
  await assert.rejects(prepare(ref), /missing literal candidate/);
  await write("  - Candidate C1 {bad JSON}");
  await assert.rejects(prepare(ref), SyntaxError);
  await write(item, candidate("C2", "stale", file), candidate("C3", scopeId, { ...file, input_sha256: "0".repeat(64) }),
    candidate("C4", scopeId, file), candidate("C5", scopeId, file, file));
  await assert.rejects(prepare(ref, ref), /duplicate candidate selection/);
  await assert.rejects(prepare(`${note}#C2`), /scope mismatch/);
  await assert.rejects(prepare(`${note}#C3`), /batch input/);
  await assert.rejects(prepare(ref, `${note}#C3`), /conflicting input versions/);
  await assert.rejects(prepare(ref, `${note}#C4`), /overlapping edits/);
  await assert.rejects(prepare(`${note}#C5`), /duplicate path/);
  for (const bad of [`${note}#C9`, `${note}#C01`, note, "../" + ref, path.join(project, ref),
    "./" + ref, "other/" + ref, ref.replace("sessions/", "sessions/sub/"), ref.replace("ai-cleanup", "prose")]) {
    await assert.rejects(prepare(bad), /missing literal|reference|registered sessions/);
  }
  const hidden = path.join(project, "hidden.md");
  await rename(notePath, hidden);
  await symlink(hidden, notePath);
  await assert.rejects(prepare(ref), /without links/);
  await rm(notePath);
  await link(hidden, notePath);
  await assert.rejects(prepare(ref), /without links/);
  await rm(notePath);
  await writeFile(notePath, Buffer.from([0xc3, 0x28]));
  await assert.rejects(prepare(ref), /utf-8/i);
  await write(item);
  await rename(path.join(project, "sessions"), path.join(project, "other"));
  await symlink("other", path.join(project, "sessions"), "dir");
  await assert.rejects(prepare(ref), /without links/);
  assert.equal(await readFile(filePath, "utf8"), original);
  await assert.rejects(stat(path.join(project, output)), { code: "ENOENT" });
});

test("installed CLI rejects invalid modes, context and unsafe previews without creating output", async (t) => {
  const { project, scopeId, file } = await fixture(t);
  const args = [path.join(root, "skills/setup-author-toolkit/scripts/prepare-edit-batch.mjs"), "--project-root", project, "--scope-id", scopeId];
  const input = JSON.stringify({ files: [file] });
  for (const extra of [[], ["--preview", "--output", output], ["--context", "1", "--output", output],
    ["--preview", "--context", "2.5"], ["--preview", "--context", "2001"]]) {
    const run = spawnSync(process.execPath, [...args, ...extra], { input, encoding: "utf8" });
    assert.equal(run.status, 2, run.stderr);
  }
  const bad = JSON.stringify({ operation: "prose", candidates: ["../sessions/2026-01-18T090000Z_prose.md#C1"] });
  const run = spawnSync(process.execPath, [...args, "--preview"], { input: bad, encoding: "utf8" });
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /registered sessions/);
  await assert.rejects(stat(path.join(project, output)), { code: "ENOENT" });
});

test("only a failed preview hints at one differing code point without returning or applying the passage", async (t) => {
  const text = "序\r\n章\r😀这一回，钥匙正好转了一圈。";
  const { project, scopeId, file, filePath } = await fixture(t, text);
  const input = { files: [file] };
  for (const point of ["次", "😅"]) {
    file.edits = [{ before: `这一${point}，钥匙正好转了一圈。`, after: "门开了。" }];
    await assert.rejects(previewEditBatch(project, scopeId, input, 0), (error) => {
      assert.match(error.message, /edit 1 must match exactly once in the original\. Found 0 exact matches/);
      assert.ok(error.message.includes(`line 3, column 4 (submitted "${point}", found "回")`));
      assert.doesNotMatch(error.message, /钥匙/);
      return true;
    });
    await assert.rejects(prepareEditBatch(project, scopeId, output, input), /Found 0 exact matches$/);
  }
  assert.equal(await readFile(filePath, "utf8"), text);
  await assert.rejects(stat(path.join(project, ".author-toolkit/.tmp")), { code: "ENOENT" });
});

test("preview omits hints for ambiguous, short, long, multiline or more distant matches", async (t) => {
  const text = ["abcdefgh abcdefgx", "1234567", "first\nsecond", "z".repeat(121)].join("\n");
  const { project, scopeId, file } = await fixture(t, text);
  for (const before of ["abcdefgZ", "1234568", "first\nseconD", "first second", "abcdXXgh", "z".repeat(120) + "!"]) {
    file.edits = [{ before, after: "changed" }];
    await assert.rejects(previewEditBatch(project, scopeId, { files: [file] }), /Found 0 exact matches$/);
  }
});

test("both modes report overlapping matches and bound the list of starting lines", async (t) => {
  const { project, scopeId, file } = await fixture(t, "aaa\r\nkey\rkey\nkey\nkey");
  const input = { files: [file] };
  for (const [before, pattern] of [
    ["aa", /Found 2 exact matches \(starting lines 1, 1\)/],
    ["key", /Found more than 3 exact matches \(starting lines 2, 3, 4, …\)/],
  ]) {
    file.edits = [{ before, after: "changed" }];
    await assert.rejects(previewEditBatch(project, scopeId, input), pattern);
    await assert.rejects(prepareEditBatch(project, scopeId, output, input), pattern);
  }
  await assert.rejects(stat(path.join(project, output)), { code: "ENOENT" });
});

test("rejects empty, malformed, ambiguous, overlapping and cascading replacements without output", async (t) => {
  const { project, scopeId, file, filePath } = await fixture(t);
  const prepare = (files) => prepareEditBatch(project, scopeId, output, { files });
  for (const files of [[], [file, file], [{ ...file, action: "delete" }], [{ ...file, input_sha256: undefined }],
    [{ ...file, path: "../1.md" }], [{ ...file, path: "story-bible.md" }], [{ ...file, path: ".author-toolkit/creation/1.md" }]]) {
    await assert.rejects(prepare(files));
  }
  for (const edits of [
    [], [{ before: "", after: "a" }], [{ before: "last", after: "last" }], [{ before: "last", after: "\ud800" }],
    [{ before: "last", after: 1 }], [{ before: "last", after: "a", regex: true }],
    [{ before: "aa", after: "a" }], [{ before: "missing", after: "a" }],
    [{ before: "first", after: "new" }, { before: "new", after: "other" }],
    [{ before: "first", after: "1" }, { before: "st aaa", after: "2" }],
    [{ before: "\uFEFF甲", after: "乙" }],
  ]) await assert.rejects(prepare([{ ...file, edits }]));
  assert.equal(await readFile(filePath, "utf8"), original);
  await assert.rejects(readFile(path.join(project, output)), { code: "ENOENT" });
});

test("checks the accepted version, confirmed scope and actual bytes for the whole batch", async (t) => {
  const { project, manifestPath, manifest, file, filePath, scopeId } = await fixture(t);
  const input = { files: [file] };
  await assert.rejects(prepareEditBatch(project, "wrong", output, input), /confirmed current scope/);
  await assert.rejects(prepareEditBatch(project, scopeId, output, { files: [{ ...file, input_sha256: "0".repeat(64) }] }), /batch input/);
  const other = manifest.current_scope.files[1];
  const otherPath = path.join(project, other.path);
  const text = await readFile(otherPath, "utf8");
  input.files.push({ path: other.path, input_sha256: other.sha256, edits: [{ before: text, after: "changed" }] });
  const prepared = await prepareEditBatch(project, scopeId, output, input);
  assert.equal(prepared.files.length, 2);
  assert.equal(prepared.files[1].output_sha256, sha256("changed"));
  await writeFile(otherPath, "stale");
  const next = ".author-toolkit/.tmp/next.json";
  await assert.rejects(prepareEditBatch(project, scopeId, next, input), /content changed/);
  manifest.current_scope.status = "proposed";
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(prepareEditBatch(project, scopeId, next, input), /confirmed current scope/);
  assert.equal(await readFile(filePath, "utf8"), original);
  await assert.rejects(readFile(path.join(project, next)), { code: "ENOENT" });
});

for (const [key, registered, target, neighbor] of [
  ["story_bible", "./manuscript/chapter-01.md", "manuscript/chapter-01.md", "manuscript/chapter-01.md.txt"],
  ["creation", "./manuscript//staging/./", "manuscript/staging/1.md", "manuscript/staging-copy/1.md"],
]) {
  test(`preparation excludes aliased ${key} paths but retains adjacent manuscript files`, async (t) => {
    const { project, manifestPath, manifest, file, filePath, scopeId } = await fixture(t);
    manifest.paths[key] = registered;
    const destination = path.join(project, target);
    if (destination !== filePath) {
      await mkdir(path.dirname(destination), { recursive: true });
      await rename(filePath, destination);
    }
    await mkdir(path.dirname(path.join(project, neighbor)), { recursive: true });
    await writeFile(path.join(project, neighbor), original);
    const scope = manifest.current_scope;
    scope.files[0].path = target;
    scope.files.push({ path: neighbor, sha256: file.input_sha256 });
    await writeFile(manifestPath, JSON.stringify(manifest));
    const prepare = (name) => prepareEditBatch(project, scopeId, output, { files: [{ ...file, path: name }] });
    await assert.rejects(prepare(target), /outside manuscript inventory/);
    await assert.rejects(readFile(path.join(project, output)), { code: "ENOENT" });
    scope.files.shift();
    scope.excluded_files.push(target);
    await writeFile(manifestPath, JSON.stringify(manifest));
    assert.equal((await prepare(neighbor)).files[0].path, neighbor);
    assert.equal(await readFile(destination, "utf8"), original);
  });
}

for (const [key, alias] of [["story_bible", "manuscript/CHAPTER-01.md"], ["creation", "Manuscript"]]) {
  test(`preparation and publication respect filesystem case sensitivity for ${key}`, async (t) => {
    const { project, manifestPath, manifest, file, filePath, scopeId } = await fixture(t);
    const registered = path.join(project, alias);
    const input = { files: [file] };
    const prepared = await prepareEditBatch(project, scopeId, output, input);
    const common = ["--manifest", manifestPath, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001"];
    installed("writes.mjs", ["record-approval", ...common, "--type", "edit", "--path", file.path, "--reason", "Synthetic test"]);
    installed("writes.mjs", ["record-backup", ...common, "--batch", prepared.path]);
    manifest.paths[key] = alias;
    await writeFile(manifestPath, JSON.stringify(manifest));
    const next = ".author-toolkit/.tmp/retry.json";
    const publish = ["complete-write", ...common, "--batch", prepared.path, "--verify", "--propose-scope", "--auto-confirm-scope"];
    try {
      await stat(registered);
    } catch (error) {
      assert.equal(error.code, "ENOENT");
      if (key === "story_bible") await writeFile(registered, "separate story bible", { flag: "wx" });
      else await mkdir(registered);
      assert.equal((await prepareEditBatch(project, scopeId, next, input)).files[0].path, file.path);
      assert.equal(installed("writes.mjs", publish).verification.valid, true);
      return;
    }
    await assert.rejects(prepareEditBatch(project, scopeId, next, input), /outside manuscript inventory/);
    await assert.rejects(readFile(path.join(project, next)), { code: "ENOENT" });
    const result = spawnSync(process.execPath, [path.join(root, "skills/setup-author-toolkit/scripts/writes.mjs"), ...publish], { encoding: "utf8" });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /outside manuscript inventory/);
    assert.equal(await readFile(filePath, "utf8"), original);
  });
}

test("inventory and preparation protect registered links even through a project root alias", async (t) => {
  const { project, manifestPath, manifest, file, filePath, scopeId } = await fixture(t);
  const projectRoot = path.join(project, "alias");
  await symlink(".", projectRoot, "dir");
  await symlink(file.path, path.join(project, "linked.md"));
  await symlink("manuscript", path.join(project, "staging"), "dir");
  await symlink(".", path.join(project, "manuscript/loop"), "dir");
  const paths = manifest.paths;
  for (const alias of [{ story_bible: "linked.md" }, { creation: "staging" }, { story_bible: "hard.md" }]) {
    if (alias.story_bible === "hard.md") await link(filePath, path.join(project, "hard.md"));
    manifest.paths = { ...paths, ...alias };
    await writeFile(manifestPath, JSON.stringify(manifest));
    const inventory = await readIntakeInventory({ projectRoot, manifest });
    assert.ok(inventory.excluded_files.includes(file.path));
    assert.ok(inventory.excluded_files.includes("manuscript/loop"));
    assert.equal(inventory.files.length, alias.creation ? 0 : 2);
    await assert.rejects(prepareEditBatch(projectRoot, scopeId, output, { files: [file] }), /outside manuscript inventory/);
    await assert.rejects(readFile(path.join(project, output)), { code: "ENOENT" });
  }
  manifest.paths = { ...paths, story_bible: "uncreated/book.md" };
  assert.equal((await readIntakeInventory({ projectRoot, manifest })).files.length, 3);
});

test("rejects invalid manuscript UTF-8 even when the expected hash matches", async (t) => {
  const { project, scopeId, file } = await fixture(t, Buffer.from([0xc3, 0x28]));
  await assert.rejects(prepareEditBatch(project, scopeId, output, { files: [file] }), /utf-8/i);
});

test("creates only fresh local temporary batches and rejects symlinks", async (t) => {
  const { project, scopeId, file, filePath } = await fixture(t);
  const prepare = (out) => prepareEditBatch(project, scopeId, out, { files: [file] });
  for (const out of [file.path, path.join(project, output), ".author-toolkit/.tmp/../other.json", ".author-toolkit/.tmp/link/b.json"]) {
    await assert.rejects(prepare(out), /--output/);
  }
  const dir = path.join(project, ".author-toolkit/.tmp");
  const other = path.join(project, "other");
  await mkdir(other);
  await symlink(other, dir, "dir");
  await assert.rejects(prepare(output), /non-symlink/);
  assert.deepEqual(await readdir(other), []);
  await rm(dir);
  await mkdir(dir);
  const target = path.join(project, output);
  await symlink(filePath, target);
  await assert.rejects(prepare(output), { code: "EEXIST" });
  await rm(target);
  await writeFile(target, "preserve");
  await assert.rejects(prepare(output), { code: "EEXIST" });
  assert.equal(await readFile(target, "utf8"), "preserve");
  assert.equal(await readFile(filePath, "utf8"), original);
  await rename(filePath, path.join(other, "source.md"));
  await symlink(path.join(other, "source.md"), filePath);
  await assert.rejects(prepare(".author-toolkit/.tmp/symlink.json"), /inventory|symlink/);
});
