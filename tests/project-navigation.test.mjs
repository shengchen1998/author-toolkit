import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { validatePendingArtifactIndex, validateProjectFiles, validateProjectSchema } from "../scripts/lib/index.mjs";
import { preparePendingAction, setPendingAction } from "../scripts/lib/pending-artifacts.mjs";
import { withProjectWriteLock } from "../scripts/lib/write-lock.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const timestamp = "2026-11-11T00:00:00Z";

function run(script, args, extra = {}) {
  return spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], {
    cwd: root,
    encoding: "utf8",
    ...extra,
  });
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "navigation-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const projectRoot = path.join(temporary, "project");
  await cp(exampleRoot("en"), projectRoot, { recursive: true });
  return projectRoot;
}

test("read returns a bounded validated projection and leaves legacy artifacts unchanged", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const original = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(original);
  manifest.pending_action.reason = "Confirm this decision. ".repeat(100);
  manifest.current_scope.excluded_files = ["manuscript/cover.png"];
  manifest.pending_action.artifacts = Array.from({ length: 115 }, (_, index) => `reports/structure/2026-01-17_structure.md#${index}`);
  for (const artifact of manifest.pending_action.artifacts) {
    await writeFile(path.join(projectRoot, artifact), "Historical pointer\n");
  }
  await writeFile(manifestPath, JSON.stringify(manifest));
  const legacy = await readFile(manifestPath, "utf8");

  const result = run("read.mjs", ["--manifest", manifestPath]);
  assert.equal(result.status, 0, result.stderr);
  const explicit = run("read.mjs", ["--manifest", manifestPath, "--json"]);
  assert.equal(explicit.status, result.status, explicit.stderr);
  assert.equal(explicit.stdout, result.stdout);
  assert.equal(explicit.stderr, "");
  const projected = JSON.parse(result.stdout);
  assert.deepEqual(projected.pending_action.artifacts, manifest.pending_action.artifacts.slice(0, 2));
  assert.deepEqual(projected.current_scope.excluded_files, manifest.current_scope.excluded_files);
  assert.equal(projected.pending_action.artifact_count, 115);
  assert.equal(projected.pending_action.artifact_index, null);
  assert.ok(projected.pending_action.reason.length <= 240);
  assert.equal(projected.current_scope.files[0].sha256, manifest.current_scope.files[0].sha256);
  assert.equal(await readFile(manifestPath, "utf8"), legacy);
});

test("set-pending preserves legacy tracker summaries instead of synchronizing them", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const originalTracker = await readFile(trackerPath, "utf8");
  const historicalTracker = originalTracker.replace(
    /- Pending action:.*$/,
    "- Pending action: `prose` (`awaiting_author`) — historical summary",
  );
  await writeFile(trackerPath, historicalTracker);

  const result = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "current-scope-review",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Await the current review decision.",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(await readFile(manifestPath, "utf8")).pending_action.operation, "current-scope-review");
  assert.equal(await readFile(trackerPath, "utf8"), historicalTracker);
});

test("read bounds failed diagnostics by default and preserves complete details on request", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const approvalTable = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";
  const rows = Array.from({ length: 94 }, (_, index) =>
    `| EDIT-${String(index + 1).padStart(3, "0")} | edit | chapter-revision | ${manifest.current_scope.scope_id} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |`,
  );
  await writeFile(trackerPath, (await readFile(trackerPath, "utf8")).replace(approvalTable, `${approvalTable}\n${rows.join("\n")}`));
  const indexPath = path.join(projectRoot, manifest.paths.backups, "index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.backups = Array.from({ length: 14 }, (_, position) => ({
    backup_id: `backup-${position}`,
    approval_id: `MISSING-${String(position + 1).padStart(3, "0")}`,
    operation: "chapter-revision",
    scope_id: manifest.current_scope.scope_id,
    input_hashes: {},
    manifest_path: `backups/backup-${position}/manifest.json`,
  }));
  await writeFile(indexPath, JSON.stringify(index));

  const result = run("read.mjs", ["--project-root", projectRoot]);
  assert.equal(result.status, 1);
  const failed = JSON.parse(result.stderr);
  assert.equal(failed.valid, false);
  assert.equal(failed.current_scope, undefined);
  assert.deepEqual(failed.checks.map((check) => check.path), ["executions"]);
  assert.equal(failed.checks[0].errors.length, 12);
  assert.equal(failed.checks[0].omitted_error_count, 16);
  assert.equal(failed.checks[0].summary.unverified, undefined);
  assert.equal(failed.checks[0].summary.unverified_count, 94);
  assert.deepEqual(failed.checks[0].summary.unverified_by_operation, [
    { operation: "chapter-revision", count: 94, first: "EDIT-001", last: "EDIT-094" },
  ]);
  assert.doesNotMatch(result.stderr, /"paths": \[/);

  const detailed = run("read.mjs", ["--json", "--project-root", projectRoot, "--details"]);
  assert.equal(detailed.status, 1);
  assert.equal(detailed.stdout, "");
  const complete = JSON.parse(detailed.stderr);
  assert.equal(complete.checks.length, 1);
  assert.equal(complete.checks[0].errors.length, 28);
  assert.equal(complete.checks[0].summary.unverified.length, 94);
  assert.equal(complete.checks[0].summary.unverified.at(-1).approval_id, "EDIT-094");
});

test("set-pending indexes long lists and validates index identity and existence", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const uniqueArtifacts = await Promise.all(Array.from({ length: 9 }, async (_, index) => {
    const artifact = `reports/structure/pending-${index}.md`;
    await writeFile(path.join(projectRoot, artifact), "Current evidence\n");
    return artifact;
  }));
  const artifacts = Array.from({ length: 115 }, (_, index) => uniqueArtifacts[index % uniqueArtifacts.length]);
  const result = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", manifest.pending_action.operation,
    "--status", manifest.pending_action.status,
    "--scope-id", manifest.pending_action.scope_id,
    "--reason", "Await the current author decision.",
    "--updated-at", timestamp,
    ...artifacts.flatMap((artifact) => ["--artifact", artifact]),
  ]);
  assert.equal(result.status, 0, result.stderr);
  const updated = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(updated.pending_action.artifacts.length, 8);
  assert.equal(updated.pending_action.artifact_index, ".author-toolkit/pending-artifacts.json");
  assert.equal((await validatePendingArtifactIndex(updated, manifestPath)).valid, true);

  const index = JSON.parse(await readFile(path.join(projectRoot, updated.pending_action.artifact_index), "utf8"));
  assert.equal(index.artifacts.length, 9);
  index.operation = "diagnostics";
  await writeFile(path.join(projectRoot, updated.pending_action.artifact_index), JSON.stringify(index));
  const mismatched = await validatePendingArtifactIndex(updated, manifestPath);
  assert.equal(mismatched.valid, false);
  assert.ok(mismatched.errors.some((error) => error.instancePath === "/pending_action/artifact_index/operation"));

  const missing = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "blocked",
    "--reason", "Missing input.",
    "--artifact", "reports/missing.md",
  ]);
  assert.equal(missing.status, 1, `${missing.stderr}${missing.stdout}`);
  assert.match(missing.stderr, /required project path does not exist/);
  assert.equal(JSON.parse(await readFile(manifestPath, "utf8")).pending_action.updated_at, timestamp);

  await writeFile(path.join(projectRoot, ".author-toolkit", "pending-artifacts.json"), JSON.stringify({
    schema_version: "1.0.0",
    operation: "diagnostics",
    artifacts: ["reports/missing.md"],
    updated_at: "2026-11-11T01:00:00Z",
  }));
  const missingShort = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "blocked",
    "--reason", "Missing input.",
    "--updated-at", "2026-11-11T01:00:00Z",
    "--artifact", "reports/missing.md",
  ]);
  assert.equal(missingShort.status, 1);
  assert.match(missingShort.stderr, /required project path does not exist/);
  assert.equal(JSON.parse(await readFile(manifestPath, "utf8")).pending_action.updated_at, timestamp);
});

test("set-pending --inherit-artifacts carries only paths across transitions and reuses a recovered note", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit/project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const original = manifest.pending_action.artifacts[0];
  const additions = Array.from({ length: 7 }, (_, index) => `reports/item-${index}.md`);
  for (const artifact of additions) await writeFile(path.join(projectRoot, artifact), "Evidence\n");
  const base = [
    "--project-root", projectRoot, "--operation", "diagnostics", "--status", "in_progress",
    "--reason", "Check current diagnostics.", "--updated-at", timestamp,
  ];
  const transition = run("set-pending.mjs", [
    ...base, "--inherit-artifacts", "--artifact", original,
    ...additions.flatMap((item) => ["--artifact", item]), "--session-note-stdin", "--digest",
  ], { input: "Current session\n" });
  assert.equal(transition.status, 0, transition.stderr);
  const { pending_action: pending, artifact_count: count, session_note: note } = JSON.parse(transition.stdout);
  assert.equal(count, 9);
  assert.equal(pending.operation, "diagnostics");
  assert.equal(pending.scope_id, undefined);
  assert.deepEqual(pending.artifacts, [original, ...additions]);
  const read = run("read.mjs", ["--project-root", projectRoot]);
  assert.equal(read.status, 0, read.stderr);
  assert.deepEqual(JSON.parse(read.stdout).pending_action.artifacts, [note.path, additions.at(-1)]);
  const indexPath = path.join(projectRoot, pending.artifact_index);
  const recovery = run("set-pending.mjs", [
    ...base, "--inherit-artifacts", "--artifact", note.path, "--artifact", "story-bible.md", "--digest",
  ]);
  assert.equal(recovery.status, 0, recovery.stderr);
  assert.equal(JSON.parse(recovery.stdout).session_note, undefined);
  assert.equal(await readFile(path.join(projectRoot, note.path), "utf8"), "Current session\n");
  assert.deepEqual(JSON.parse(await readFile(indexPath, "utf8")).artifacts,
    [original, ...additions, note.path, "story-bible.md"]);
  const initialized = run("initialize.mjs", ["--project-root", projectRoot, "--json"]);
  assert.equal(initialized.status, 0, initialized.stderr);
  assert.deepEqual(JSON.parse(initialized.stdout).projection.pending_action.artifacts, [note.path, "story-bible.md"]);
  assert.equal((await validatePendingArtifactIndex(JSON.parse(await readFile(manifestPath, "utf8")), manifestPath)).valid, true);

  const replace = run("set-pending.mjs", [...base, "--artifact", note.path]);
  assert.equal(replace.status, 0, replace.stderr);
  assert.equal(JSON.parse(replace.stdout).pending_action.artifact_index, undefined);
  const next = run("set-pending.mjs", [...base, "--inherit-artifacts"]);
  assert.equal(next.status, 0, next.stderr);
  assert.deepEqual(JSON.parse(next.stdout).pending_action.artifacts, [note.path]);
});

test("pending updates reject concurrent writes and invalid inherited paths or indexes without publishing", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit/project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const update = { operation: "characters", status: "in_progress", reason: "Continue.", sessionNoteContent: "Note\n" };
  await withProjectWriteLock(manifestPath, manifest, async () => {
    for (const inheritArtifacts of [false, true]) {
      await assert.rejects(setPendingAction(projectRoot, { ...update, inheritArtifacts }, timestamp), { code: "ERR_WRITE_GATE" });
    }
  });
  const inherit = { ...update, inheritArtifacts: true };
  for (const invalid of ["../escape", "missing.md", "backups/.writes.lock"]) {
    await assert.rejects(setPendingAction(projectRoot, { ...inherit, artifacts: [invalid] }, timestamp),
      /invalid pending artifact path|required project path does not exist|write lock/);
  }
  manifest.pending_action.artifacts = [".author-toolkit/.tmp/legacy.md"];
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(setPendingAction(projectRoot, inherit, timestamp), /persistent project file/);

  const artifacts = Array.from({ length: 9 }, (_, index) => `reports/pending-${index}.md`);
  for (const artifact of artifacts) await writeFile(path.join(projectRoot, artifact), "Evidence\n");
  const seed = await setPendingAction(projectRoot, { ...manifest.pending_action, artifacts }, timestamp);
  const indexPath = path.join(projectRoot, seed.manifest.pending_action.artifact_index);
  const before = await readFile(manifestPath, "utf8");
  const index = await readFile(indexPath, "utf8");
  // Block only the manifest rename preparation, after the new index and note have been published.
  const collision = path.join(projectRoot, ".author-toolkit", `.project.json.${process.pid}.tmp`);
  await mkdir(collision);
  await assert.rejects(setPendingAction(projectRoot, inherit, timestamp), /EISDIR|EEXIST/);
  await rm(collision, { recursive: true });
  assert.equal(await readFile(indexPath, "utf8"), index);
  const stale = JSON.stringify({ ...seed.index, operation: "characters" });
  await writeFile(indexPath, stale);
  await assert.rejects(setPendingAction(projectRoot, inherit, timestamp), /index operation must match/);
  assert.equal(await readFile(indexPath, "utf8"), stale);
  assert.equal(await readFile(manifestPath, "utf8"), before);
  await assert.rejects(readFile(path.join(projectRoot, "sessions/2026-11-11T000000Z_characters.md")), { code: "ENOENT" });
});

test("set-pending rejects write lock aliases and cannot replace missing inherited session evidence", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit/project.json");
  const original = await readFile(manifestPath, "utf8");
  const update = { operation: "characters", status: "in_progress", reason: "Continue." };
  await symlink("backups", path.join(projectRoot, "backup-alias"));
  await symlink("backups/.writes.lock", path.join(projectRoot, "lock-alias"));
  for (const artifact of ["backup-alias/.writes.lock", "lock-alias"]) {
    await assert.rejects(setPendingAction(projectRoot, { ...update, artifacts: [artifact] }, timestamp), /write lock/);
  }
  assert.equal(await readFile(manifestPath, "utf8"), original);

  const note = "sessions/2026-11-11T000000Z_characters.md";
  const manifest = JSON.parse(original);
  manifest.pending_action.artifacts = [note];
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(setPendingAction(projectRoot, {
    ...update, inheritArtifacts: true, sessionNoteContent: "Different evidence\n",
  }, timestamp), /required project path does not exist/);
  await assert.rejects(readFile(path.join(projectRoot, note)), { code: "ENOENT" });
  assert.equal(await readFile(manifestPath, "utf8"), JSON.stringify(manifest));
});

test("indexed pending actions cap inline artifacts without invalidating legacy lists", async () => {
  const manifest = {
    schema_version: "3.1.0",
    project_type: "fiction",
    language: "en",
    manuscript_root: "manuscript",
    paths: {
      story_bible: "story-bible.md",
      audit_tracker: "audit-tracker.md",
      reports: "reports",
      sessions: "sessions",
      backups: "backups",
      handoffs: "handoffs",
      creation: "creation",
    },
    pending_action: {
      operation: "diagnostics",
      status: "awaiting_author",
      reason: "Await author.",
      artifacts: Array.from({ length: 9 }, (_, index) => `reports/${index}.md`),
      artifact_index: ".author-toolkit/pending-artifacts.json",
      updated_at: timestamp,
    },
    created_at: timestamp,
    updated_at: timestamp,
  };
  assert.equal(validateProjectSchema(manifest).valid, false);
  delete manifest.pending_action.artifact_index;
  assert.equal(validateProjectSchema(manifest).valid, true);
});

test("read and set-pending expose bounded help and argument errors", async (t) => {
  const projectRoot = await fixture(t);
  for (const script of ["read.mjs", "set-pending.mjs"]) {
    assert.equal(run(script, ["--help"]).status, 0);
    assert.equal(run(script, []).status, 2);
  }
  assert.match(run("set-pending.mjs", ["--help"]).stdout, /--digest/);
  assert.match(run("read.mjs", ["--help"]).stdout, /--json/);
  const missing = run("read.mjs", ["--project-root", "--json"]);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, "");
  assert.equal(JSON.parse(missing.stderr).valid, false);
  assert.equal(run("read.mjs", ["--project-root", projectRoot, "--json", "--unknown"]).status, 2);
  assert.equal(run("read.mjs", ["--project-root", projectRoot, "--manifest", path.join(projectRoot, ".author-toolkit/project.json")]).status, 2);
});

test("set-pending --digest refreshes PROJECT_STATE.md only after updating pending_action", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const digestPath = path.join(projectRoot, "PROJECT_STATE.md");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

  await writeFile(digestPath, "# Stale digest\n", "utf8");
  const withoutDigest = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Wait without refreshing digest.",
    "--updated-at", timestamp,
  ]);
  assert.equal(withoutDigest.status, 0, withoutDigest.stderr);
  const withoutDigestOutput = JSON.parse(withoutDigest.stdout);
  assert.equal(withoutDigestOutput.valid, true);
  assert.equal(withoutDigestOutput.digest, undefined);
  assert.equal(await readFile(digestPath, "utf8"), "# Stale digest\n");

  const withDigest = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "current-scope-review",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Await review confirmation.",
    "--updated-at", "2026-11-12T00:00:00Z",
    "--digest",
  ]);
  assert.equal(withDigest.status, 0, withDigest.stderr);
  const withDigestOutput = JSON.parse(withDigest.stdout);
  assert.equal(withDigestOutput.valid, true);
  assert.deepEqual(withDigestOutput.digest, { path: "PROJECT_STATE.md", refreshed: true });
  assert.equal(withDigestOutput.pending_action.operation, "current-scope-review");
  const refreshedDigest = await readFile(digestPath, "utf8");
  assert.match(refreshedDigest, /^# Project State/m);
  assert.match(refreshedDigest, /`current-scope-review`/);
  assert.match(refreshedDigest, /Await review confirmation\./);

  const failedWithDigest = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "blocked",
    "--reason", "Missing artifact should not refresh digest.",
    "--artifact", "reports/does-not-exist.md",
    "--digest",
  ]);
  assert.equal(failedWithDigest.status, 1, failedWithDigest.stdout);
  assert.equal(await readFile(digestPath, "utf8"), refreshedDigest);
});

test("set-pending --session-note-file creates a timestamped session note, deduplicates artifacts, and integrates with --digest and --cleanup-inputs", async (t) => {
  const help = run("set-pending.mjs", ["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--session-note-file/);
  assert.match(help.stdout, /--cleanup-inputs/);

  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const digestPath = path.join(projectRoot, "PROJECT_STATE.md");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const tmpDir = path.join(projectRoot, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });

  const noteContent = "# Session Note\n\n- Next action: Review the newly scaffolded session note.\n";
  const relTmpNote = ".author-toolkit/.tmp/session-draft.md";
  await writeFile(path.join(projectRoot, relTmpNote), noteContent, "utf8");

  const expectedNotePath = "sessions/2026-11-12T000000Z_current-scope-review.md";
  const offsetTimestamp = "2026-11-12T08:00:00+08:00";
  const first = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "current-scope-review",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Await review with session note.",
    "--artifact", expectedNotePath,
    "--updated-at", offsetTimestamp,
    "--session-note-file", relTmpNote,
  ]);
  assert.equal(first.status, 0, first.stderr);
  const firstOut = JSON.parse(first.stdout);
  assert.equal(firstOut.valid, true);
  assert.deepEqual(firstOut.session_note, { path: expectedNotePath });
  assert.equal(firstOut.cleaned_inputs, undefined);
  assert.equal(firstOut.pending_action.updated_at, offsetTimestamp);
  assert.deepEqual(firstOut.pending_action.artifacts, [expectedNotePath]);
  assert.equal(await readFile(path.join(projectRoot, expectedNotePath), "utf8"), noteContent);
  assert.equal(await readFile(path.join(projectRoot, relTmpNote), "utf8"), noteContent);
  const updatedManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(updatedManifest.updated_at, offsetTimestamp);
  assert.equal(updatedManifest.pending_action.updated_at, offsetTimestamp);

  const secondRelTmpNote = ".author-toolkit/.tmp/session-auto-ts.md";
  const secondContent = "# Session Auto\n\n- Next action: Continue after automatic UTC timestamp.\n";
  await writeFile(path.join(projectRoot, secondRelTmpNote), secondContent, "utf8");
  const second = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Await diagnostics decision.",
    "--session-note-file", secondRelTmpNote,
    "--cleanup-inputs",
    "--digest",
  ]);
  assert.equal(second.status, 0, second.stderr);
  const secondOut = JSON.parse(second.stdout);
  assert.equal(secondOut.valid, true);
  const recordedTs = secondOut.pending_action.updated_at;
  const expectedCompact = new Date(recordedTs).toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "");
  const expectedSecondPath = `sessions/${expectedCompact}_diagnostics.md`;
  assert.deepEqual(secondOut.session_note, { path: expectedSecondPath });
  assert.deepEqual(secondOut.digest, { path: "PROJECT_STATE.md", refreshed: true });
  assert.deepEqual(secondOut.cleaned_inputs, [secondRelTmpNote]);
  assert.equal(await readFile(path.join(projectRoot, expectedSecondPath), "utf8"), secondContent);
  await assert.rejects(readFile(path.join(projectRoot, secondRelTmpNote), "utf8"), { code: "ENOENT" });
  const digestText = await readFile(digestPath, "utf8");
  assert.match(digestText, new RegExp(`Latest session: \`${expectedSecondPath.replaceAll(".", "\\.")}\``));
  assert.match(digestText, /Continue after automatic UTC timestamp\./);

  const eightArtifacts = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const artifact = `reports/structure/note-idx-${index}.md`;
    await writeFile(path.join(projectRoot, artifact), "Evidence\n", "utf8");
    return artifact;
  }));
  const absExternalNote = path.join(projectRoot, "external-note.md");
  await writeFile(absExternalNote, "# Indexed Session\n", "utf8");
  const indexed = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "prose",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Overflow inline artifact cap with session note.",
    "--updated-at", "2026-11-13T00:00:00Z",
    ...eightArtifacts.flatMap((artifact) => ["--artifact", artifact]),
    "--session-note-file", absExternalNote,
    "--cleanup-inputs",
  ]);
  assert.equal(indexed.status, 0, indexed.stderr);
  const indexedOut = JSON.parse(indexed.stdout);
  assert.equal(indexedOut.artifact_count, 9);
  assert.deepEqual(indexedOut.session_note, { path: "sessions/2026-11-13T000000Z_prose.md" });
  assert.deepEqual(indexedOut.cleaned_inputs, []);
  assert.ok(await readFile(absExternalNote, "utf8"));
  const indexJson = JSON.parse(await readFile(path.join(projectRoot, ".author-toolkit", "pending-artifacts.json"), "utf8"));
  assert.ok(indexJson.artifacts.includes("sessions/2026-11-13T000000Z_prose.md"));
});

test("set-pending validates --session-note-file arguments, input safety, create-only semantics, and tmp cleanup boundaries", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const originalManifest = await readFile(manifestPath, "utf8");
  const baseArgs = [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "awaiting_author",
    "--reason", "Check argument validation.",
  ];

  for (const badArgs of [
    [...baseArgs, "--cleanup-inputs"],
    [...baseArgs, "--session-note-file"],
    [...baseArgs, "--session-note-file", ""],
    [...baseArgs, "--session-note-file", "   "],
    [...baseArgs, "--session-note-file", "--digest"],
  ]) {
    assert.equal(run("set-pending.mjs", badArgs).status, 2, `expected exit 2 for ${badArgs.join(" ")}`);
  }

  const tmpDir = path.join(projectRoot, ".author-toolkit", ".tmp");
  const siblingTmpDir = path.join(projectRoot, ".author-toolkit", ".tmp-other");
  const outsideDir = path.join(projectRoot, "..", "outside-session-cleanup");
  await Promise.all([
    mkdir(tmpDir, { recursive: true }),
    mkdir(siblingTmpDir, { recursive: true }),
    mkdir(outsideDir, { recursive: true }),
  ]);

  const missingNote = run("set-pending.mjs", [...baseArgs, "--session-note-file", ".author-toolkit/.tmp/nope.md"]);
  assert.equal(missingNote.status, 1);

  const realNote = path.join(tmpDir, "real-note.md");
  await writeFile(realNote, "# Real note\n", "utf8");
  const symlinkNote = path.join(tmpDir, "link-note.md");
  await symlink(realNote, symlinkNote);
  const symlinkResult = run("set-pending.mjs", [...baseArgs, "--session-note-file", ".author-toolkit/.tmp/link-note.md"]);
  assert.equal(symlinkResult.status, 1);
  assert.match(symlinkResult.stderr, /regular non-symlink file/);

  const dirResult = run("set-pending.mjs", [...baseArgs, "--session-note-file", ".author-toolkit/.tmp"]);
  assert.equal(dirResult.status, 1);

  const invalidUtf8 = path.join(tmpDir, "bad-utf8.md");
  await writeFile(invalidUtf8, Buffer.from([0xff, 0xfe, 0xfd]));
  const utf8Result = run("set-pending.mjs", [...baseArgs, "--session-note-file", ".author-toolkit/.tmp/bad-utf8.md"]);
  assert.equal(utf8Result.status, 1);
  assert.match(utf8Result.stderr, /UTF-8/);

  const emptyNote = path.join(tmpDir, "empty.md");
  await writeFile(emptyNote, "   \n\t\n", "utf8");
  const emptyResult = run("set-pending.mjs", [...baseArgs, "--session-note-file", ".author-toolkit/.tmp/empty.md"]);
  assert.equal(emptyResult.status, 1);
  assert.match(emptyResult.stderr, /must not be empty/);

  const missingArtifactResult = run("set-pending.mjs", [
    ...baseArgs,
    "--updated-at", "2026-11-14T00:00:00Z",
    "--artifact", "reports/does-not-exist.md",
    "--session-note-file", ".author-toolkit/.tmp/real-note.md",
  ]);
  assert.equal(missingArtifactResult.status, 1);
  await assert.rejects(
    readFile(path.join(projectRoot, "sessions/2026-11-14T000000Z_diagnostics.md"), "utf8"),
    { code: "ENOENT" },
  );

  const existingSessionPath = path.join(projectRoot, "sessions/2026-11-14T010000Z_diagnostics.md");
  await writeFile(existingSessionPath, "# Existing note\n", "utf8");
  const overwriteResult = run("set-pending.mjs", [
    ...baseArgs,
    "--updated-at", "2026-11-14T01:00:00Z",
    "--session-note-file", ".author-toolkit/.tmp/real-note.md",
  ]);
  assert.equal(overwriteResult.status, 1);
  assert.match(overwriteResult.stderr, /already exists/);
  assert.equal(await readFile(existingSessionPath, "utf8"), "# Existing note\n");
  assert.equal(await readFile(manifestPath, "utf8"), originalManifest);

  const siblingNoteRel = ".author-toolkit/.tmp-other/sibling-note.md";
  await writeFile(path.join(projectRoot, siblingNoteRel), "# Sibling note\n", "utf8");
  const siblingResult = run("set-pending.mjs", [
    ...baseArgs,
    "--updated-at", "2026-11-14T02:00:00Z",
    "--session-note-file", siblingNoteRel,
    "--cleanup-inputs",
  ]);
  assert.equal(siblingResult.status, 0, siblingResult.stderr);
  assert.deepEqual(JSON.parse(siblingResult.stdout).cleaned_inputs, []);
  assert.ok(await readFile(path.join(projectRoot, siblingNoteRel), "utf8"));

  const outsideNote = path.join(outsideDir, "outside-note.md");
  await writeFile(outsideNote, "# Outside note\n", "utf8");
  await symlink(outsideDir, path.join(tmpDir, "escaped"));
  const escapedResult = run("set-pending.mjs", [
    ...baseArgs,
    "--updated-at", "2026-11-14T03:00:00Z",
    "--session-note-file", ".author-toolkit/.tmp/escaped/outside-note.md",
    "--cleanup-inputs",
  ]);
  assert.equal(escapedResult.status, 0, escapedResult.stderr);
  assert.deepEqual(JSON.parse(escapedResult.stdout).cleaned_inputs, []);
  assert.ok(await readFile(outsideNote, "utf8"));
});

test("set-pending rolls back newly created session notes on write failure and keeps tmp input on --digest failure", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const originalManifest = await readFile(manifestPath, "utf8");
  const tmpDir = path.join(projectRoot, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });

  const relTmpNote = ".author-toolkit/.tmp/rollback-note.md";
  await writeFile(path.join(projectRoot, relTmpNote), "# Rollback test\n", "utf8");

  const eightArtifacts = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const artifact = `reports/structure/rb-${index}.md`;
    await writeFile(path.join(projectRoot, artifact), "Evidence\n", "utf8");
    return artifact;
  }));
  const indexAsDir = path.join(projectRoot, ".author-toolkit", "pending-artifacts.json");
  await mkdir(indexAsDir);
  const indexFail = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "awaiting_author",
    "--reason", "Index write should fail and remove orphan session note.",
    "--updated-at", "2026-11-15T00:00:00Z",
    ...eightArtifacts.flatMap((artifact) => ["--artifact", artifact]),
    "--session-note-file", relTmpNote,
    "--cleanup-inputs",
  ]);
  assert.equal(indexFail.status, 1);
  await assert.rejects(
    readFile(path.join(projectRoot, "sessions/2026-11-15T000000Z_diagnostics.md"), "utf8"),
    { code: "ENOENT" },
  );
  assert.equal(await readFile(manifestPath, "utf8"), originalManifest);
  assert.ok(await readFile(path.join(projectRoot, relTmpNote), "utf8"));
  await rm(indexAsDir, { recursive: true, force: true });

  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    const metaDir = path.join(projectRoot, ".author-toolkit");
    await chmod(metaDir, 0o555);
    try {
      const manifestWriteFail = run("set-pending.mjs", [
        "--project-root", projectRoot,
        "--operation", "diagnostics",
        "--status", "awaiting_author",
        "--reason", "Manifest write failure should remove orphan session note.",
        "--updated-at", "2026-11-15T01:00:00Z",
        "--session-note-file", relTmpNote,
        "--cleanup-inputs",
      ]);
      assert.equal(manifestWriteFail.status, 1);
      await assert.rejects(
        readFile(path.join(projectRoot, "sessions/2026-11-15T010000Z_diagnostics.md"), "utf8"),
        { code: "ENOENT" },
      );
      assert.equal(await readFile(manifestPath, "utf8"), originalManifest);
      assert.ok(await readFile(path.join(projectRoot, relTmpNote), "utf8"));
    } finally {
      await chmod(metaDir, 0o755);
    }
  }

  const manifest = JSON.parse(originalManifest);
  await writeFile(path.join(projectRoot, manifest.paths.audit_tracker), "# Broken tracker\n", "utf8");
  const digestFail = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "awaiting_author",
    "--reason", "Digest failure must not clean tmp input.",
    "--updated-at", "2026-11-15T02:00:00Z",
    "--session-note-file", relTmpNote,
    "--cleanup-inputs",
    "--digest",
  ]);
  assert.equal(digestFail.status, 1);
  assert.ok(await readFile(path.join(projectRoot, "sessions/2026-11-15T020000Z_diagnostics.md"), "utf8"));
  assert.ok(await readFile(path.join(projectRoot, relTmpNote), "utf8"));
});

test("set-pending --session-note-stdin creates a timestamped session note, supports --digest and indexing, and validates arguments and UTF-8", async (t) => {
  const help = run("set-pending.mjs", ["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--session-note-stdin/);

  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const digestPath = path.join(projectRoot, "PROJECT_STATE.md");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

  const stdinContent = "# 会话记录\n\n- Next action: Continue review from stdin session note.\n";
  const expectedPath = "sessions/2026-11-16T000000Z_current-scope-review.md";
  const offsetTimestamp = "2026-11-16T08:00:00+08:00";
  const first = run(
    "set-pending.mjs",
    [
      "--project-root", projectRoot,
      "--operation", "current-scope-review",
      "--status", "awaiting_author",
      "--scope-id", manifest.current_scope.scope_id,
      "--reason", "Await review with stdin session note.",
      "--artifact", expectedPath,
      "--updated-at", offsetTimestamp,
      "--session-note-stdin",
      "--digest",
    ],
    { input: stdinContent },
  );
  assert.equal(first.status, 0, first.stderr);
  const firstOut = JSON.parse(first.stdout);
  assert.equal(firstOut.valid, true);
  assert.deepEqual(firstOut.session_note, { path: expectedPath });
  assert.deepEqual(firstOut.digest, { path: "PROJECT_STATE.md", refreshed: true });
  assert.equal(firstOut.cleaned_inputs, undefined);
  assert.deepEqual(firstOut.pending_action.artifacts, [expectedPath]);
  assert.equal(firstOut.pending_action.updated_at, offsetTimestamp);
  assert.equal(await readFile(path.join(projectRoot, expectedPath), "utf8"), stdinContent);
  const digestText = await readFile(digestPath, "utf8");
  assert.match(digestText, new RegExp(`Latest session: \`${expectedPath.replaceAll(".", "\\.")}\``));
  assert.match(digestText, /Continue review from stdin session note\./);

  const eightArtifacts = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const artifact = `reports/structure/stdin-idx-${index}.md`;
    await writeFile(path.join(projectRoot, artifact), "Evidence\n", "utf8");
    return artifact;
  }));
  const indexed = run(
    "set-pending.mjs",
    [
      "--project-root", projectRoot,
      "--operation", "prose",
      "--status", "awaiting_author",
      "--scope-id", manifest.current_scope.scope_id,
      "--reason", "Overflow inline cap using stdin note.",
      "--updated-at", "2026-11-16T01:00:00Z",
      ...eightArtifacts.flatMap((artifact) => ["--artifact", artifact]),
      "--session-note-stdin",
    ],
    { input: "# Indexed stdin note\n" },
  );
  assert.equal(indexed.status, 0, indexed.stderr);
  const indexedOut = JSON.parse(indexed.stdout);
  assert.equal(indexedOut.artifact_count, 9);
  assert.deepEqual(indexedOut.session_note, { path: "sessions/2026-11-16T010000Z_prose.md" });
  const indexJson = JSON.parse(await readFile(path.join(projectRoot, ".author-toolkit", "pending-artifacts.json"), "utf8"));
  assert.ok(indexJson.artifacts.includes("sessions/2026-11-16T010000Z_prose.md"));

  const baseArgs = [
    "--project-root", projectRoot,
    "--operation", "diagnostics",
    "--status", "awaiting_author",
    "--reason", "Check stdin validation.",
  ];
  for (const [badArgs, pattern] of [
    [[...baseArgs, "--session-note-stdin", "--session-note-file", "note.md"], /mutually exclusive/],
    [[...baseArgs, "--session-note-file", "note.md", "--session-note-stdin"], /mutually exclusive/],
    [[...baseArgs, "--session-note-stdin", "--cleanup-inputs"], /cannot be used with --session-note-stdin/],
    [[...baseArgs, "--session-note-file", "--session-note-stdin"], /Unknown or incomplete argument/],
    [[...baseArgs, "--session-note-stdin", "unexpected.md"], /Unknown or incomplete argument/],
  ]) {
    const invalid = run("set-pending.mjs", badArgs, { input: "# Ignored\n" });
    assert.equal(invalid.status, 2, `expected exit 2 for ${badArgs.join(" ")}: ${invalid.stderr}`);
    assert.match(invalid.stderr, pattern);
  }

  const manifestBeforeErrors = await readFile(manifestPath, "utf8");
  for (const [label, input, pattern] of [
    ["empty stdin", "", /must not be empty/],
    ["whitespace stdin", "   \n\t\r\n", /must not be empty/],
    ["invalid UTF-8 bytes", Buffer.from([0xff, 0xfe, 0xfd]), /UTF-8/],
  ]) {
    const failed = run(
      "set-pending.mjs",
      [...baseArgs, "--updated-at", "2026-11-16T02:00:00Z", "--session-note-stdin"],
      { input },
    );
    assert.equal(failed.status, 1, `${label}: ${failed.stdout}`);
    assert.match(failed.stderr, pattern, label);
    await assert.rejects(
      readFile(path.join(projectRoot, "sessions/2026-11-16T020000Z_diagnostics.md"), "utf8"),
      { code: "ENOENT" },
    );
    assert.equal(await readFile(manifestPath, "utf8"), manifestBeforeErrors);
  }

  const overwrite = run(
    "set-pending.mjs",
    [
      "--project-root", projectRoot,
      "--operation", "current-scope-review",
      "--status", "awaiting_author",
      "--reason", "Must refuse overwriting existing session note.",
      "--updated-at", offsetTimestamp,
      "--session-note-stdin",
    ],
    { input: "# Overwrite attempt\n" },
  );
  assert.equal(overwrite.status, 1, overwrite.stdout);
  assert.match(overwrite.stderr, /already exists/);
  assert.equal(await readFile(path.join(projectRoot, expectedPath), "utf8"), stdinContent);
  assert.equal(await readFile(manifestPath, "utf8"), manifestBeforeErrors);
});

test("set-pending --session-note-stdin and setPendingAction roll back newly created session notes on manifest/index failure", async (t) => {
  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const originalManifest = await readFile(manifestPath, "utf8");

  const eightArtifacts = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const artifact = `reports/structure/stdin-rb-${index}.md`;
    await writeFile(path.join(projectRoot, artifact), "Evidence\n", "utf8");
    return artifact;
  }));
  const indexAsDir = path.join(projectRoot, ".author-toolkit", "pending-artifacts.json");
  await mkdir(indexAsDir);
  const indexFail = run(
    "set-pending.mjs",
    [
      "--project-root", projectRoot,
      "--operation", "diagnostics",
      "--status", "awaiting_author",
      "--reason", "Index write failure should roll back stdin session note.",
      "--updated-at", "2026-11-17T00:00:00Z",
      ...eightArtifacts.flatMap((artifact) => ["--artifact", artifact]),
      "--session-note-stdin",
    ],
    { input: "# Stdin rollback on index failure\n" },
  );
  assert.equal(indexFail.status, 1, indexFail.stdout);
  await assert.rejects(
    readFile(path.join(projectRoot, "sessions/2026-11-17T000000Z_diagnostics.md"), "utf8"),
    { code: "ENOENT" },
  );
  assert.equal(await readFile(manifestPath, "utf8"), originalManifest);
  await rm(indexAsDir, { recursive: true, force: true });

  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    const metaDir = path.join(projectRoot, ".author-toolkit");
    await chmod(metaDir, 0o555);
    try {
      const manifestFail = run(
        "set-pending.mjs",
        [
          "--project-root", projectRoot,
          "--operation", "diagnostics",
          "--status", "awaiting_author",
          "--reason", "Manifest write failure should roll back stdin session note.",
          "--updated-at", "2026-11-17T01:00:00Z",
          "--session-note-stdin",
        ],
        { input: "# Stdin rollback on manifest failure\n" },
      );
      assert.equal(manifestFail.status, 1, manifestFail.stdout);
      await assert.rejects(
        readFile(path.join(projectRoot, "sessions/2026-11-17T010000Z_diagnostics.md"), "utf8"),
        { code: "ENOENT" },
      );
      assert.equal(await readFile(manifestPath, "utf8"), originalManifest);
    } finally {
      await chmod(metaDir, 0o755);
    }
  }

  await assert.rejects(
    setPendingAction(
      projectRoot,
      {
        operation: "diagnostics",
        status: "awaiting_author",
        reason: "Both file and stdin content must be rejected.",
        sessionNoteFile: ".author-toolkit/.tmp/any.md",
        sessionNoteContent: Buffer.from("# Note\n", "utf8"),
      },
      "2026-11-17T02:00:00Z",
    ),
    /mutually exclusive/,
  );

  await assert.rejects(
    setPendingAction(
      projectRoot,
      {
        operation: "diagnostics",
        status: "awaiting_author",
        reason: "Invalid UTF-8 buffer must be rejected.",
        sessionNoteContent: Buffer.from([0xc3, 0x28]),
      },
      "2026-11-17T02:00:00Z",
    ),
    /UTF-8/,
  );

  const direct = await setPendingAction(
    projectRoot,
    {
      operation: "diagnostics",
      status: "awaiting_author",
      reason: "Direct library stdin content succeeds.",
      sessionNoteContent: Buffer.from("# Direct library note\n", "utf8"),
    },
    "2026-11-17T03:00:00Z",
  );
  assert.deepEqual(direct.sessionNote, { path: "sessions/2026-11-17T030000Z_diagnostics.md" });
  assert.equal(
    await readFile(path.join(projectRoot, "sessions/2026-11-17T030000Z_diagnostics.md"), "utf8"),
    "# Direct library note\n",
  );
});

test("preparePendingAction and set-pending reject ephemeral .author-toolkit/.tmp artifact paths while allowing siblings, tmp session-note inputs, and legacy read-only validation", async (t) => {
  const help = run("set-pending.mjs", ["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /persistent project file outside[\s\S]*\.author-toolkit\/\.tmp\//);
  assert.match(help.stdout, /--reason/);

  const projectRoot = await fixture(t);
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const originalManifestText = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(originalManifestText);

  for (const tmpArtifact of [
    ".author-toolkit/.tmp",
    ".author-toolkit/.tmp/",
    ".author-toolkit/.tmp/foo.json",
    ".author-toolkit/.tmp/sub/bar.md",
    ".author-toolkit//.tmp/foo.json",
  ]) {
    assert.throws(
      () => preparePendingAction(
        manifest,
        {
          operation: "draft-baseline",
          status: "awaiting_author",
          scope_id: manifest.current_scope.scope_id,
          reason: "Reject ephemeral staging path.",
          artifacts: [tmpArtifact],
        },
        timestamp,
      ),
      /\.author-toolkit\/\.tmp\/[\s\S]*--reason/,
      `expected preparePendingAction to reject ${tmpArtifact}`,
    );
  }

  const siblingPrepared = preparePendingAction(
    manifest,
    {
      operation: "draft-baseline",
      status: "awaiting_author",
      scope_id: manifest.current_scope.scope_id,
      reason: "Allow sibling directory outside .author-toolkit/.tmp/.",
      artifacts: [".author-toolkit/.tmp-other/file.md"],
    },
    timestamp,
  );
  assert.deepEqual(siblingPrepared.manifest.pending_action.artifacts, [".author-toolkit/.tmp-other/file.md"]);

  const tmpDir = path.join(projectRoot, ".author-toolkit", ".tmp");
  const tmpSubDir = path.join(tmpDir, "sub");
  const siblingDir = path.join(projectRoot, ".author-toolkit", ".tmp-other");
  await Promise.all([
    mkdir(tmpSubDir, { recursive: true }),
    mkdir(siblingDir, { recursive: true }),
  ]);
  await Promise.all([
    writeFile(path.join(tmpDir, "foo.json"), "{}\n", "utf8"),
    writeFile(path.join(tmpSubDir, "bar.md"), "# Staged\n", "utf8"),
    writeFile(path.join(tmpDir, "session-input.md"), "# Session Note Input\n", "utf8"),
    writeFile(path.join(siblingDir, "file.md"), "# Persistent sibling\n", "utf8"),
  ]);

  for (const [index, rejectedArtifact] of [
    ".author-toolkit/.tmp",
    ".author-toolkit/.tmp/foo.json",
    ".author-toolkit/.tmp/sub/bar.md",
  ].entries()) {
    const rejectedTs = `2026-11-18T0${index}:00:00Z`;
    const rejected = run("set-pending.mjs", [
      "--project-root", projectRoot,
      "--operation", "draft-baseline",
      "--status", "awaiting_author",
      "--scope-id", manifest.current_scope.scope_id,
      "--reason", "Must reject temporary staging artifact.",
      "--updated-at", rejectedTs,
      "--artifact", rejectedArtifact,
      "--session-note-file", ".author-toolkit/.tmp/session-input.md",
    ]);
    assert.equal(rejected.status, 1, `expected exit 1 for ${rejectedArtifact}: ${rejected.stdout}`);
    assert.match(rejected.stderr, /\.author-toolkit\/\.tmp\//, rejectedArtifact);
    assert.match(rejected.stderr, /--reason/, rejectedArtifact);
    assert.equal(await readFile(manifestPath, "utf8"), originalManifestText);
    await assert.rejects(
      readFile(path.join(projectRoot, `sessions/2026-11-18T0${index}0000Z_draft-baseline.md`), "utf8"),
      { code: "ENOENT" },
    );
  }

  const allowed = run("set-pending.mjs", [
    "--project-root", projectRoot,
    "--operation", "draft-baseline",
    "--status", "awaiting_author",
    "--scope-id", manifest.current_scope.scope_id,
    "--reason", "Temporary staging files at .author-toolkit/.tmp/foo.json; sibling artifact and tmp session-note input are allowed.",
    "--updated-at", "2026-11-18T05:00:00Z",
    "--artifact", ".author-toolkit/.tmp-other/file.md",
    "--session-note-file", ".author-toolkit/.tmp/session-input.md",
    "--cleanup-inputs",
  ]);
  assert.equal(allowed.status, 0, allowed.stderr);
  const allowedOut = JSON.parse(allowed.stdout);
  assert.equal(allowedOut.valid, true);
  assert.deepEqual(allowedOut.pending_action.artifacts, [
    ".author-toolkit/.tmp-other/file.md",
    "sessions/2026-11-18T050000Z_draft-baseline.md",
  ]);
  assert.deepEqual(allowedOut.cleaned_inputs, [".author-toolkit/.tmp/session-input.md"]);
  await assert.rejects(readFile(path.join(tmpDir, "session-input.md"), "utf8"), { code: "ENOENT" });

  const legacyManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  legacyManifest.pending_action.artifacts = [".author-toolkit/.tmp/foo.json"];
  await writeFile(manifestPath, `${JSON.stringify(legacyManifest, null, 2)}\n`, "utf8");
  const legacyFiles = await validateProjectFiles(legacyManifest, manifestPath);
  assert.equal(legacyFiles.valid, true, JSON.stringify(legacyFiles.errors));
  const legacyRead = run("read.mjs", ["--manifest", manifestPath]);
  assert.equal(legacyRead.status, 0, legacyRead.stderr);
  assert.deepEqual(JSON.parse(legacyRead.stdout).pending_action.artifacts, [".author-toolkit/.tmp/foo.json"]);
});
