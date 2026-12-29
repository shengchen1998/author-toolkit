import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, cp, link, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { completeWrite } from "../scripts/lib/index.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const scopeId = "scope-example-revision";
const timestamp = "2026-11-11T00:00:00Z";
const approvalTable = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";

function run(args, nodeArgs = []) {
  return spawnSync(process.execPath, [...nodeArgs, path.join(root, "scripts", "writes.mjs"), ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: undefined },
  });
}

async function fixture(t, { approvals = true } = {}) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "write-operations-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const projectRoot = path.join(temporary, "project");
  await cp(exampleRoot("en"), projectRoot, { recursive: true });
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const original = await readFile(path.join(projectRoot, "manuscript/chapter-01.md"));
  const { createHash } = await import("node:crypto");
  const inputHash = createHash("sha256").update(original).digest("hex");
  const output = "Revised text\n";
  const outputHash = createHash("sha256").update(output).digest("hex");
  if (approvals) {
    const tracker = await readFile(trackerPath, "utf8");
    const rows = [
      `| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact first batch. | ${timestamp} |`,
      `| EDIT-002 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-02.md\` | approved | Exact second batch. | ${timestamp} |`,
    ];
    await writeFile(trackerPath, tracker.replace(approvalTable, `${approvalTable}\n${rows.join("\n")}`));
  }
  const evidencePath = path.join(projectRoot, "evidence.json");
  const evidence = {
    schema_version: "1.0.0",
    approval_id: "EDIT-001",
    operation: "chapter-revision",
    scope_id: scopeId,
    backup_ids: ["backup-edit-001"],
    files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: inputHash, output_sha256: outputHash }],
    completed_at: timestamp,
  };
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  return { projectRoot, manifestPath, manifest, evidencePath, evidence, inputHash, output, outputHash };
}

function backup(project, files, approvalId = "EDIT-001") {
  return run([
    "record-backup", "--manifest", project.manifestPath,
    "--operation", "chapter-revision", "--scope-id", scopeId,
    "--approval-id", approvalId, "--batch", files,
    "--recorded-at", timestamp,
  ]);
}

test("backup gate blocks legacy debt without changing the index, including create-only batches", async (t) => {
  const project = await fixture(t);
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const before = await readFile(indexPath, "utf8");
  const batchPath = path.join(project.projectRoot, "batch.json");
  await writeFile(batchPath, JSON.stringify({ files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash }] }));
  const blocked = backup(project, batchPath);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /write gate closed: 1 unverified approvals/);
  assert.equal(await readFile(indexPath, "utf8"), before);

  const createPath = path.join(project.projectRoot, "create.json");
  await writeFile(createPath, JSON.stringify({ files: [{ path: "manuscript/new.md", action: "create", input_sha256: null }] }));
  const createBlocked = backup(project, createPath);
  assert.equal(createBlocked.status, 1);
  assert.equal(await readFile(indexPath, "utf8"), before);
  const ordinary = spawnSync(process.execPath, [path.join(root, "scripts/status.mjs"), "--manifest", project.manifestPath], { encoding: "utf8" });
  assert.equal(ordinary.status, 0, ordinary.stderr);
});

test("backup and execution form a fail-closed cycle with exact files and current hashes", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(trackerPath, tracker.replace(approvalTable, `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact first batch. | ${timestamp} |`));
  const batchPath = path.join(project.projectRoot, "batch.json");
  await writeFile(batchPath, JSON.stringify({ files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash }] }));
  const recorded = backup(project, batchPath);
  assert.equal(recorded.status, 0, recorded.stderr);
  const { backup_id: backupId } = JSON.parse(recorded.stdout);
  const backupContents = await readFile(path.join(project.projectRoot, project.manifest.paths.backups, backupId, "manuscript/chapter-01.md"));
  assert.equal(backupContents.toString("utf8"), await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"));

  await writeFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), project.output);
  project.evidence.backup_ids = [backupId];
  await writeFile(project.evidencePath, `${JSON.stringify(project.evidence, null, 2)}\n`);
  const executed = run(["record-execution", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--recorded-at", timestamp]);
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(JSON.parse(executed.stdout).unverified_count, 0);
  const validated = spawnSync(process.execPath, [path.join(root, "scripts/validate.mjs"), "--manifest", project.manifestPath], { encoding: "utf8" });
  assert.equal(validated.status, 1, "the test edit intentionally makes the recorded current scope stale");

  const duplicate = run(["record-execution", "--manifest", project.manifestPath, "--evidence", project.evidencePath]);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /duplicate execution receipt/);
  await writeFile(project.evidencePath, JSON.stringify({ ...project.evidence, completed_at: "2026-11-11T01:00:00Z" }));
  const tampered = spawnSync(process.execPath, [path.join(root, "scripts/validate.mjs"), "--manifest", project.manifestPath], { encoding: "utf8" });
  assert.match(tampered.stdout + tampered.stderr, /evidence hash does not match/);
});

test("backup rejects mismatched current hashes before writing a backup", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(trackerPath, tracker.replace(approvalTable, `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact batch. | ${timestamp} |`));
  const batchPath = path.join(project.projectRoot, "batch.json");
  await writeFile(batchPath, JSON.stringify({ files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: "0".repeat(64) }] }));
  const result = backup(project, batchPath);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /input hash mismatch immediately before backup/);
  const index = JSON.parse(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"), "utf8"));
  assert.equal(index.backups.length, 0);
});

test("backup rejects approval operation, scope, and path mismatches without writing state", async (t) => {
  for (const mismatch of ["operation", "scope", "paths"]) {
    await t.test(mismatch, async (t) => {
      const project = await fixture(t, { approvals: false });
      const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
      const tracker = await readFile(trackerPath, "utf8");
      await writeFile(trackerPath, tracker.replace(approvalTable, `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact batch. | ${timestamp} |`));
      const batchPath = path.join(project.projectRoot, "batch.json");
      const batchPathInProject = mismatch === "paths" ? "manuscript/chapter-02.md" : "manuscript/chapter-01.md";
      await writeFile(batchPath, JSON.stringify({ files: [{ path: batchPathInProject, action: "modify", input_sha256: project.inputHash }] }));
      const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
      const before = await readFile(indexPath, "utf8");
      const result = run([
        "record-backup", "--manifest", project.manifestPath,
        "--operation", mismatch === "operation" ? "prose" : "chapter-revision",
        "--scope-id", mismatch === "scope" ? "scope-other" : scopeId,
        "--approval-id", "EDIT-001", "--batch", batchPath,
        "--recorded-at", timestamp,
      ]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, mismatch === "paths" ? /approval paths must exactly match/ : /approval operation and scope must match/);
      assert.equal(await readFile(indexPath, "utf8"), before);
    });
  }
});

test("reconciliation previews valid evidence, preserves rejected approvals, and is idempotent", async (t) => {
  const project = await fixture(t);
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.backups.push({ backup_id: "backup-edit-001", approval_id: "EDIT-001", input_hashes: { "manuscript/chapter-01.md": project.inputHash } });
  await writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`);
  const invalidPath = path.join(project.projectRoot, "invalid.json");
  await writeFile(invalidPath, JSON.stringify({ ...project.evidence, output_sha256: "wrong" }));
  const before = await readFile(indexPath, "utf8");

  const preview = run(["reconcile-executions", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--evidence", invalidPath, "--recorded-at", timestamp]);
  assert.equal(preview.status, 0, preview.stderr);
  const previewResult = JSON.parse(preview.stdout);
  assert.equal(previewResult.dry_run, true);
  assert.deepEqual(previewResult.reconciled, ["EDIT-001"]);
  assert.equal(previewResult.rejected.length, 1);
  assert.equal(previewResult.unverified_count, 1);
  assert.equal(await readFile(indexPath, "utf8"), before);

  const committed = run(["reconcile-executions", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--evidence", invalidPath, "--write", "--recorded-at", timestamp]);
  assert.equal(committed.status, 0, committed.stderr);
  const saved = JSON.parse(await readFile(indexPath, "utf8"));
  assert.equal(saved.executions.length, 1);
  assert.equal(saved.executions[0].approval_id, "EDIT-001");
  assert.ok(saved.executions[0].evidence.sha256);

  const repeated = run(["reconcile-executions", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--write"]);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.deepEqual(JSON.parse(repeated.stdout).already_recorded, ["EDIT-001"]);
  assert.equal(JSON.parse(await readFile(indexPath, "utf8")).executions.length, 1);

  const remaining = JSON.parse(await readFile(indexPath, "utf8"));
  assert.equal(remaining.executions.some((receipt) => receipt.approval_id === "EDIT-002"), false);
  const status = spawnSync(process.execPath, [path.join(root, "scripts/status.mjs"), "--manifest", project.manifestPath, "--json"], { encoding: "utf8" });
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual(JSON.parse(status.stdout).execution.unverified.map((approval) => approval.approval_id), ["EDIT-002"]);
});

test("a create-only batch remains gated until its execution receipt clears its pending record", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(trackerPath, tracker.replace(approvalTable, `${approvalTable}\n| CREATE-001 | edit | creation-commit | ${scopeId} | \`manuscript/new.md\` | approved | Exact create batch. | ${timestamp} |`));
  const batchPath = path.join(project.projectRoot, "create.json");
  await writeFile(batchPath, JSON.stringify({ files: [{ path: "manuscript/new.md", action: "create", input_sha256: null }] }));
  const created = run(["record-backup", "--manifest", project.manifestPath, "--operation", "creation-commit", "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", batchPath, "--recorded-at", timestamp]);
  assert.equal(created.status, 0, created.stderr);
  const blocked = run(["record-backup", "--manifest", project.manifestPath, "--operation", "creation-commit", "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", batchPath, "--backup-id", "other"]);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /write gate closed: 1 unverified approvals/);
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  assert.equal(JSON.parse(await readFile(indexPath, "utf8")).pending_backups.length, 1);
  const validated = spawnSync(process.execPath, [path.join(root, "scripts/validate.mjs"), "--manifest", project.manifestPath], { encoding: "utf8" });
  assert.equal(validated.status, 0, validated.stderr);
  await writeFile(path.join(project.projectRoot, "manuscript/new.md"), project.output);
  project.evidence.approval_id = "CREATE-001";
  project.evidence.operation = "creation-commit";
  project.evidence.backup_ids = [];
  project.evidence.files = [{ path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: project.outputHash }];
  await writeFile(project.evidencePath, `${JSON.stringify(project.evidence, null, 2)}\n`);
  const executed = run(["record-execution", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--recorded-at", timestamp]);
  assert.equal(executed.status, 0, executed.stderr);
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  assert.equal(index.pending_backups.length, 0);
  assert.equal(index.executions[0].approval_id, "CREATE-001");
});

async function publicationFixture(t, { creation = false, projectRelative = false } = {}) {
  const project = await fixture(t, { approvals: false });
  const operation = creation ? "creation-commit" : "chapter-revision";
  const approvalId = creation ? "CREATE-001" : "EDIT-001";
  const tracker = await readFile(path.join(project.projectRoot, project.manifest.paths.audit_tracker), "utf8");
  await writeFile(
    path.join(project.projectRoot, project.manifest.paths.audit_tracker),
    tracker.replace(approvalTable, `${approvalTable}\n| ${approvalId} | edit | ${operation} | ${scopeId} | \`manuscript/chapter-01.md\`, \`manuscript/new.md\`, \`manuscript/chapter-02.md\` | approved | Exact publication batch. | ${timestamp} |`),
  );
  const input2 = await readFile(path.join(project.projectRoot, "manuscript/chapter-02.md"));
  const { createHash } = await import("node:crypto");
  const files = [
    { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash, output_sha256: project.outputHash, content: project.output },
    { path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: project.outputHash, content: project.output },
    { path: "manuscript/chapter-02.md", action: "delete", input_sha256: createHash("sha256").update(input2).digest("hex"), output_sha256: null, content: null },
  ];
  const backupPath = path.join(project.projectRoot, "backup-batch.json");
  await writeFile(backupPath, JSON.stringify({ files: files.map(({ path, action, input_sha256 }) => ({ path, action, input_sha256 })) }));
  const batchPath = path.join(project.projectRoot, "publication-batch.json");
  await writeFile(batchPath, `${JSON.stringify({ files }, null, 2)}\n`);
  const backupResult = run([
    "record-backup", "--manifest", project.manifestPath, "--operation", operation,
    "--scope-id", scopeId, "--approval-id", approvalId,
    "--batch", projectRelative ? path.relative(project.projectRoot, backupPath) : backupPath,
    "--recorded-at", timestamp,
  ]);
  assert.equal(backupResult.status, 0, backupResult.stderr);
  const backupId = JSON.parse(backupResult.stdout).backup_id;
  let commitPath;
  if (creation) {
    commitPath = path.join(project.projectRoot, ".author-toolkit/creation/batches/commit-001.json");
    await mkdir(path.dirname(commitPath), { recursive: true });
    await writeFile(commitPath, JSON.stringify({
      schema_version: "1.0.0",
      batch_id: "batch-001",
      commit_id: "commit-001",
      status: "in_progress",
      scope_before_id: scopeId,
      scope_after_id: "scope-after",
      files: files.map(({ path, action, input_sha256, output_sha256 }) => ({ path, action, input_sha256, output_sha256, backup_id: action === "create" ? null : backupId, status: "pending" })),
      created_at: timestamp,
      updated_at: timestamp,
    }));
  }
  return { ...project, operation, approvalId, files, batchPath, backupId, commitPath, projectRelative };
}

function complete(project, args = [], nodeArgs = []) {
  const input = (file) => project.projectRelative ? path.relative(project.projectRoot, file) : file;
  const batch = input(project.batchPath);
  const commit = project.commitPath ? input(project.commitPath) : null;
  return run([
    "complete-write", "--manifest", project.manifestPath, "--operation", project.operation,
    "--scope-id", scopeId, "--approval-id", project.approvalId, "--batch", batch,
    ...(commit ? ["--commit", commit] : []),
    "--recorded-at", timestamp, ...args,
  ], nodeArgs);
}

function completeWithFailure(project, failure, args = []) {
  return spawnSync(process.execPath, [
    path.join(root, "scripts", "writes.mjs"), "complete-write", "--manifest", project.manifestPath,
    "--operation", project.operation, "--scope-id", scopeId, "--approval-id", project.approvalId,
    "--batch", project.batchPath, ...(project.commitPath ? ["--commit", project.commitPath] : []), "--recorded-at", timestamp, ...args,
  ], { cwd: root, encoding: "utf8", env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: failure } });
}

test("write commands resolve project-relative batch and commit inputs outside the project cwd", async (t) => {
  const project = await publicationFixture(t, { creation: true, projectRelative: true });
  const result = complete(project);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).commit_journal, ".author-toolkit/creation/batches/commit-001.json");
});

test("complete-write publishes exact content and generates immutable evidence and its receipt", async (t) => {
  const project = await publicationFixture(t);
  const result = complete(project);
  assert.equal(result.status, 0, result.stderr);
  const completed = JSON.parse(result.stdout);
  assert.equal(completed.already_recorded, false);
  assert.equal(completed.unverified_count, 0);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), project.output);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/new.md"), "utf8"), project.output);
  assert.equal(await lstat(path.join(project.projectRoot, "manuscript/chapter-02.md")).then(() => true).catch(() => false), false);
  project.manifest.current_scope = {
    ...project.manifest.current_scope,
    files: [{ path: "manuscript/chapter-03.md", sha256: project.manifest.current_scope.files[2].sha256 }],
  };
  await writeFile(project.manifestPath, JSON.stringify(project.manifest));
  const evidence = JSON.parse(await readFile(path.join(project.projectRoot, completed.evidence_path), "utf8"));
  assert.deepEqual(evidence.backup_ids, [project.backupId]);
  assert.equal(evidence.completed_at, timestamp);
  assert.deepEqual(evidence.files, project.files.map(({ path, action, input_sha256, output_sha256 }) => ({ path, action, input_sha256, output_sha256 })));
  const index = JSON.parse(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json")));
  assert.equal(index.pending_backups.length, 0);
  assert.equal(index.executions[0].evidence.sha256, completed.receipt.evidence.sha256);
  const repeated = complete(project);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.equal(JSON.parse(repeated.stdout).already_recorded, true);
  assert.equal(JSON.parse(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"))).executions.length, 1);
});

test("complete-write rejects hash, content, backup, and path-boundary failures before publication", async (t) => {
  for (const failure of ["input", "output", "backup", "boundary", "argument"]) {
    await t.test(failure, async (t) => {
      const project = await publicationFixture(t);
      const before = await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"), "utf8");
      if (failure === "input") await writeFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "External edit\n");
      if (failure === "output") {
        const batch = JSON.parse(await readFile(project.batchPath, "utf8"));
        batch.files[0].content = "Hash mismatch\n";
        await writeFile(project.batchPath, JSON.stringify(batch));
      }
      if (failure === "backup") {
        const batch = JSON.parse(await readFile(project.batchPath, "utf8"));
        batch.files.pop();
        await writeFile(project.batchPath, JSON.stringify(batch));
      }
      if (failure === "boundary") {
        const batch = JSON.parse(await readFile(project.batchPath, "utf8"));
        batch.files[0].path = "manuscript/escape.md";
        await writeFile(project.batchPath, JSON.stringify(batch));
        await symlink(temporaryOutside(project), path.join(project.projectRoot, "manuscript/escape.md"));
      }
      const result = complete(project, failure === "argument" ? ["--evidence", project.evidencePath] : []);
      assert.notEqual(result.status, 0);
      assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), failure === "input" ? "External edit\n" : await readFile(path.join(project.projectRoot, project.manifest.paths.backups, project.backupId, "manuscript/chapter-01.md"), "utf8"));
      assert.equal(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"), "utf8"), before);
      assert.equal(await lstat(path.join(project.projectRoot, "manuscript/new.md")).then(() => true).catch(() => false), false);
    });
  }
});

function temporaryOutside(project) {
  return path.join(project.projectRoot, "..", "outside.md");
}

test("complete-write advances a creation journal and resumes after receipt interruption", async (t) => {
  const project = await publicationFixture(t, { creation: true });
  const result = complete(project);
  assert.equal(result.status, 0, result.stderr);
  const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
  assert.equal(journal.status, "in_progress");
  assert.ok(journal.files.every((file) => file.status === "verified"));
  assert.equal(JSON.parse(result.stdout).commit_journal, ".author-toolkit/creation/batches/commit-001.json");
  assert.equal((await readdir(path.join(project.projectRoot, project.manifest.paths.backups, "executions"))).length, 1);

  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.executions = [];
  index.pending_backups = index.backups;
  index.backups = [];
  await writeFile(indexPath, JSON.stringify(index));
  journal.status = "interrupted";
  await writeFile(project.commitPath, JSON.stringify(journal));
  const resumed = complete(project);
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(JSON.parse(resumed.stdout).receipt.evidence.path, JSON.parse(result.stdout).receipt.evidence.path);
  assert.equal(JSON.parse(await readFile(indexPath, "utf8")).executions.length, 1);
});

test("complete-write requires an in_progress creation journal with exact file identities", async (t) => {
  const project = await publicationFixture(t, { creation: true });
  const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
  journal.files[0].output_sha256 = "0".repeat(64);
  await writeFile(project.commitPath, JSON.stringify(journal));
  const before = await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8");
  const result = complete(project);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /commit journal entry does not match/);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), before);
});

test("complete-write resumes evidence and receipt interruptions without republishing", async (t) => {
  for (const failure of ["complete-write-evidence", "complete-write-index"]) {
    await t.test(failure, async (t) => {
      const project = await publicationFixture(t, { creation: true });
      const interrupted = completeWithFailure(project, failure);
      assert.equal(interrupted.status, 1);
      assert.match(interrupted.stderr, /interrupted/);
      const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
      assert.equal(journal.status, "interrupted");
      assert.ok(journal.files.every((file) => file.status === "verified"));
      const evidencePath = path.join(project.projectRoot, project.manifest.paths.backups, "executions", `${project.approvalId}.json`);
      assert.equal(await lstat(evidencePath).then(() => true).catch(() => false), failure === "complete-write-index");
      const resumed = complete(project);
      assert.equal(resumed.status, 0, resumed.stderr);
      assert.equal(JSON.parse(resumed.stdout).unverified_count, 0);
      const completedJournal = JSON.parse(await readFile(project.commitPath, "utf8"));
      assert.equal(completedJournal.status, "in_progress");
  project.manifest.current_scope = { ...project.manifest.current_scope, files: [{ path: "manuscript/chapter-03.md", sha256: project.manifest.current_scope.files[2].sha256 }] };
  await writeFile(project.manifestPath, JSON.stringify(project.manifest));
      const index = JSON.parse(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json")));
      assert.equal(index.executions.length, 1);
    });
  }
});

test("complete-write resumes a verified partial publication without changing completed files", async (t) => {
  const project = await publicationFixture(t, { creation: true });
  const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
  journal.status = "interrupted";
  journal.files[0].status = "verified";
  await writeFile(project.commitPath, JSON.stringify(journal));
  await writeFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), project.output);
  const result = complete(project);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(await readFile(project.commitPath, "utf8")).status, "in_progress");
  const index = JSON.parse(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json")));
  assert.equal(index.executions.length, 1);
});

test("complete-write resumes matching outputs from before journal updates without replacing them", async (t) => {
  const project = await publicationFixture(t, { creation: true });
  const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
  journal.status = "interrupted";
  await writeFile(project.commitPath, JSON.stringify(journal));
  const written = new Map();
  for (const file of project.files) {
    const target = path.join(project.projectRoot, file.path);
    if (file.action === "delete") await rm(target);
    else {
      await writeFile(target, file.content);
      written.set(target, (await lstat(target)).ino);
    }
  }
  const result = complete(project);
  assert.equal(result.status, 0, result.stderr);
  for (const [target, ino] of written) assert.equal((await lstat(target)).ino, ino);
  const resumed = JSON.parse(await readFile(project.commitPath, "utf8"));
  assert.ok(resumed.files.every((file) => file.status === "verified"));
});

test("complete-write resumes create-only evidence interruption", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(trackerPath, tracker.replace(approvalTable, `${approvalTable}\n| CREATE-001 | edit | creation-commit | ${scopeId} | \`manuscript/new.md\` | approved | Exact create batch. | ${timestamp} |`));
  const backupPath = path.join(project.projectRoot, "create-backup.json");
  const batchPath = path.join(project.projectRoot, "create-publication.json");
  await writeFile(backupPath, JSON.stringify({ files: [{ path: "manuscript/new.md", action: "create", input_sha256: null }] }));
  await writeFile(batchPath, JSON.stringify({ files: [{ path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: project.outputHash, content: project.output }] }));
  const recorded = run(["record-backup", "--manifest", project.manifestPath, "--operation", "creation-commit", "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", backupPath, "--recorded-at", timestamp]);
  assert.equal(recorded.status, 0, recorded.stderr);
  const commitPath = path.join(project.projectRoot, ".author-toolkit/creation/batches/commit-create.json");
  await mkdir(path.dirname(commitPath), { recursive: true });
  await writeFile(commitPath, JSON.stringify({ schema_version: "1.0.0", batch_id: "batch-create", commit_id: "commit-create", status: "in_progress", scope_before_id: scopeId, scope_after_id: "scope-after", files: [{ path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: project.outputHash, backup_id: null, status: "pending" }], created_at: timestamp, updated_at: timestamp }));
  const interrupted = spawnSync(process.execPath, [path.join(root, "scripts", "writes.mjs"), "complete-write", "--manifest", project.manifestPath, "--operation", "creation-commit", "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", batchPath, "--commit", commitPath, "--recorded-at", timestamp], { encoding: "utf8", env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: "complete-write-evidence" } });
  assert.equal(interrupted.status, 1);
  const resumed = run(["complete-write", "--manifest", project.manifestPath, "--operation", "creation-commit", "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", batchPath, "--commit", commitPath, "--recorded-at", timestamp]);
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(JSON.parse(resumed.stdout).unverified_count, 0);
});

async function contentFileFixture(t, { creation = false, withOutputHash = false } = {}) {
  const project = await fixture(t, { approvals: false });
  const operation = creation ? "creation-commit" : "chapter-revision";
  const approvalId = creation ? "CREATE-001" : "EDIT-001";
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| ${approvalId} | edit | ${operation} | ${scopeId} | \`manuscript/chapter-01.md\`, \`manuscript/new.md\`, \`manuscript/chapter-02.md\` | approved | Exact content_file publication batch. | ${timestamp} |`,
    ),
  );
  const { createHash } = await import("node:crypto");
  const input2 = await readFile(path.join(project.projectRoot, "manuscript/chapter-02.md"));
  const input2Hash = createHash("sha256").update(input2).digest("hex");

  const stagingDir = path.join(project.projectRoot, ".author-toolkit/creation/staging/batch-cf");
  await mkdir(stagingDir, { recursive: true });
  const modifiedBytes = Buffer.from("\uFEFFRevised UTF-8 中文内容\r\nSecond line.\r\n", "utf8");
  const createdBytes = Buffer.from("Created chapter via content_file.\n", "utf8");
  const modifiedSource = ".author-toolkit/creation/staging/batch-cf/chapter-01.md";
  const createdSource = ".author-toolkit/creation/staging/batch-cf/new.md";
  await writeFile(path.join(project.projectRoot, modifiedSource), modifiedBytes);
  await writeFile(path.join(project.projectRoot, createdSource), createdBytes);
  const modifiedHash = createHash("sha256").update(modifiedBytes).digest("hex");
  const createdHash = createHash("sha256").update(createdBytes).digest("hex");

  const backupFiles = [
    { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash },
    { path: "manuscript/new.md", action: "create", input_sha256: null },
    { path: "manuscript/chapter-02.md", action: "delete", input_sha256: input2Hash },
  ];
  const backupPath = path.join(project.projectRoot, "cf-backup.json");
  await writeFile(backupPath, JSON.stringify({ files: backupFiles }));
  const backupResult = run([
    "record-backup", "--manifest", project.manifestPath, "--operation", operation,
    "--scope-id", scopeId, "--approval-id", approvalId, "--batch", backupPath,
    "--recorded-at", timestamp,
  ]);
  assert.equal(backupResult.status, 0, backupResult.stderr);
  const backupId = JSON.parse(backupResult.stdout).backup_id;

  const files = [
    {
      path: "manuscript/chapter-01.md",
      action: "modify",
      input_sha256: project.inputHash,
      content_file: modifiedSource,
      ...(withOutputHash ? { output_sha256: modifiedHash } : {}),
    },
    {
      path: "manuscript/new.md",
      action: "create",
      input_sha256: null,
      content_file: createdSource,
      ...(withOutputHash ? { output_sha256: createdHash } : {}),
    },
    {
      path: "manuscript/chapter-02.md",
      action: "delete",
      input_sha256: input2Hash,
      output_sha256: null,
      content: null,
    },
  ];
  const batchPath = path.join(project.projectRoot, "cf-publication.json");
  await writeFile(batchPath, `${JSON.stringify({ files }, null, 2)}\n`);

  let commitPath;
  if (creation) {
    commitPath = path.join(project.projectRoot, ".author-toolkit/creation/batches/commit-cf.json");
    await mkdir(path.dirname(commitPath), { recursive: true });
    await writeFile(commitPath, JSON.stringify({
      schema_version: "1.0.0",
      batch_id: "batch-cf",
      commit_id: "commit-cf",
      status: "in_progress",
      scope_before_id: scopeId,
      scope_after_id: "scope-after",
      files: [
        { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash, output_sha256: modifiedHash, backup_id: backupId, status: "pending" },
        { path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: createdHash, backup_id: null, status: "pending" },
        { path: "manuscript/chapter-02.md", action: "delete", input_sha256: input2Hash, output_sha256: null, backup_id: backupId, status: "pending" },
      ],
      created_at: timestamp,
      updated_at: timestamp,
    }));
  }

  return {
    ...project,
    operation,
    approvalId,
    files,
    batchPath,
    backupId,
    commitPath,
    modifiedBytes,
    createdBytes,
    modifiedHash,
    createdHash,
    modifiedSource,
    createdSource,
    input2Hash,
  };
}

test("complete-write publishes content_file entries with omitted or matching output_sha256", async (t) => {
  for (const withOutputHash of [false, true]) {
    await t.test(withOutputHash ? "with output_sha256" : "without output_sha256", async (t) => {
      const project = await contentFileFixture(t, { withOutputHash });
      const result = complete(project);
      assert.equal(result.status, 0, result.stderr);
      const completed = JSON.parse(result.stdout);
      assert.equal(completed.already_recorded, false);
      assert.equal(completed.unverified_count, 0);
      assert.deepEqual(
        await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md")),
        project.modifiedBytes,
      );
      assert.deepEqual(
        await readFile(path.join(project.projectRoot, "manuscript/new.md")),
        project.createdBytes,
      );
      assert.equal(
        await lstat(path.join(project.projectRoot, "manuscript/chapter-02.md")).then(() => true).catch(() => false),
        false,
      );
      const evidence = JSON.parse(await readFile(path.join(project.projectRoot, completed.evidence_path), "utf8"));
      assert.deepEqual(evidence.files, [
        { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash, output_sha256: project.modifiedHash },
        { path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: project.createdHash },
        { path: "manuscript/chapter-02.md", action: "delete", input_sha256: project.input2Hash, output_sha256: null },
      ]);
      const repeated = complete(project);
      assert.equal(repeated.status, 0, repeated.stderr);
      assert.equal(JSON.parse(repeated.stdout).already_recorded, true);
    });
  }
});

test("complete-write rejects invalid content_file arguments with exit 2 before publication", async (t) => {
  const cases = [
    ["both content and content_file", (files, p) => { files[0].content = "inline"; files[0].output_sha256 = p.modifiedHash; }],
    ["content_file on delete", (files, p) => { files[2].content_file = p.modifiedSource; }],
    ["neither content nor content_file", (files) => { delete files[0].content_file; }],
    ["content_file equals target path", (files) => { files[0].content_file = "manuscript/chapter-01.md"; }],
    ["content_file normalized equals target path", (files) => { files[0].content_file = "./manuscript/chapter-01.md"; }],
    ["content_file escapes via ..", (files) => { files[0].content_file = "../outside.md"; }],
    ["content_file absolute path", (files) => { files[0].content_file = "/tmp/outside.md"; }],
    ["invalid output_sha256 format", (files) => { files[0].output_sha256 = "not-a-sha256"; }],
    ["null output_sha256 with content_file", (files) => { files[0].output_sha256 = null; }],
    ["extra unknown field", (files) => { files[0].extra = true; }],
  ];
  for (const [name, mutate] of cases) {
    await t.test(name, async (t) => {
      const project = await contentFileFixture(t);
      const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
      const indexBefore = await readFile(indexPath, "utf8");
      const chapterBefore = await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8");
      const batch = JSON.parse(await readFile(project.batchPath, "utf8"));
      mutate(batch.files, project);
      await writeFile(project.batchPath, JSON.stringify(batch));
      const result = complete(project);
      assert.equal(result.status, 2, `${name}: status=${result.status} stderr=${result.stderr}`);
      assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), chapterBefore);
      assert.equal(await readFile(indexPath, "utf8"), indexBefore);
      assert.equal(await lstat(path.join(project.projectRoot, "manuscript/new.md")).then(() => true).catch(() => false), false);
    });
  }
});

test("complete-write rejects content_file hash mismatch, symlink, escape, directory, missing, and invalid UTF-8", async (t) => {
  const cases = [
    ["hash mismatch", async (project, batch) => {
      batch.files[0].output_sha256 = "0".repeat(64);
    }, /output content does not match its hash/],
    ["missing file", async (project, batch) => {
      batch.files[0].content_file = ".author-toolkit/creation/staging/batch-cf/missing.md";
    }, /content_file does not exist/],
    ["directory", async (project, batch) => {
      batch.files[0].content_file = ".author-toolkit/creation/staging/batch-cf";
    }, /content_file must be a regular file/],
    ["symlink inside project", async (project, batch) => {
      const linkPath = path.join(project.projectRoot, ".author-toolkit/creation/staging/batch-cf/link.md");
      await symlink(path.join(project.projectRoot, project.modifiedSource), linkPath);
      batch.files[0].content_file = ".author-toolkit/creation/staging/batch-cf/link.md";
    }, /content_file must be a regular file/],
    ["symlinked parent escaping project root", async (project, batch) => {
      const outsideDir = path.join(project.projectRoot, "..", "outside-content");
      await mkdir(outsideDir, { recursive: true });
      await writeFile(path.join(outsideDir, "secret.md"), "Outside content.\n");
      await symlink(outsideDir, path.join(project.projectRoot, ".author-toolkit/creation/staging/escape-dir"));
      batch.files[0].content_file = ".author-toolkit/creation/staging/escape-dir/secret.md";
    }, /content_file escapes the project root/],
    ["invalid UTF-8 bytes", async (project, batch) => {
      const badPath = ".author-toolkit/creation/staging/batch-cf/bad-utf8.md";
      await writeFile(path.join(project.projectRoot, badPath), Buffer.from([0xff, 0xfe, 0x80, 0x0a]));
      batch.files[0].content_file = badPath;
    }, /content_file is not valid UTF-8/],
  ];
  for (const [name, setup, pattern] of cases) {
    await t.test(name, async (t) => {
      const project = await contentFileFixture(t);
      const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
      const indexBefore = await readFile(indexPath, "utf8");
      const chapterBefore = await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8");
      const batch = JSON.parse(await readFile(project.batchPath, "utf8"));
      await setup(project, batch);
      await writeFile(project.batchPath, JSON.stringify(batch));
      const result = complete(project);
      assert.equal(result.status, 1, `${name}: status=${result.status} stderr=${result.stderr}`);
      assert.match(result.stderr, pattern);
      assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), chapterBefore);
      assert.equal(await readFile(indexPath, "utf8"), indexBefore);
      assert.equal(await lstat(path.join(project.projectRoot, "manuscript/new.md")).then(() => true).catch(() => false), false);
    });
  }
});

test("complete-write with content_file enforces creation commit journal hashes and resumes interruptions", async (t) => {
  await t.test("journal mismatch stops before publication", async (t) => {
    const project = await contentFileFixture(t, { creation: true });
    const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
    journal.files[0].output_sha256 = "0".repeat(64);
    await writeFile(project.commitPath, JSON.stringify(journal));
    const chapterBefore = await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8");
    const result = complete(project);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /commit journal entry does not match/);
    assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), chapterBefore);
  });

  for (const failure of ["complete-write-evidence", "complete-write-index"]) {
    await t.test(`resumes ${failure} with content_file`, async (t) => {
      const project = await contentFileFixture(t, { creation: true });
      const interrupted = completeWithFailure(project, failure);
      assert.equal(interrupted.status, 1);
      assert.match(interrupted.stderr, /interrupted/);
      const resumed = complete(project);
      assert.equal(resumed.status, 0, resumed.stderr);
      assert.equal(JSON.parse(resumed.stdout).unverified_count, 0);
      const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
      assert.equal(journal.status, "in_progress");
      assert.ok(journal.files.every((file) => file.status === "verified"));
      const repeated = complete(project);
      assert.equal(repeated.status, 0, repeated.stderr);
      assert.equal(JSON.parse(repeated.stdout).already_recorded, true);
    });
  }
});

test("complete-write supports content_file for reorder actions", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact reorder batch. | ${timestamp} |`,
    ),
  );
  const sourceRel = ".author-toolkit/.tmp/reordered-ch1.md";
  await mkdir(path.join(project.projectRoot, ".author-toolkit/.tmp"), { recursive: true });
  const reorderedText = "Reordered chapter content.\n";
  await writeFile(path.join(project.projectRoot, sourceRel), reorderedText, "utf8");
  const backupPath = path.join(project.projectRoot, "reorder-backup.json");
  await writeFile(backupPath, JSON.stringify({
    files: [{ path: "manuscript/chapter-01.md", action: "reorder", input_sha256: project.inputHash }],
  }));
  const backed = backup(project, backupPath);
  assert.equal(backed.status, 0, backed.stderr);

  const batchPath = path.join(project.projectRoot, "reorder-pub.json");
  await writeFile(batchPath, JSON.stringify({
    files: [{ path: "manuscript/chapter-01.md", action: "reorder", input_sha256: project.inputHash, content_file: sourceRel }],
  }));
  const completed = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "chapter-revision", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", batchPath, "--recorded-at", timestamp,
  ]);
  assert.equal(completed.status, 0, completed.stderr);
  assert.equal(JSON.parse(completed.stdout).unverified_count, 0);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), reorderedText);
});

test("writes CLI rejects empty-string optional and forbidden flags with exit 2 before reading project state", async (t) => {
  const missingManifest = path.join(root, ".test-output", "nonexistent-writes-manifest.json");
  const upfrontRejections = [
    ["record-backup", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json", "--commit", ""],
    ["record-backup", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json", "--backup-id", ""],
    ["record-backup", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json", "--recorded-at", ""],
    ["complete-write", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json", "--commit", ""],
    ["complete-write", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json", "--backup-id", ""],
    ["complete-write", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json", "--recorded-at", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--operation", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--scope-id", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--approval-id", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--batch", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--backup-id", ""],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--commit", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--evidence", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--operation", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--scope-id", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--approval-id", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--batch", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--backup-id", ""],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--commit", ""],
    ["check-index", "--manifest", missingManifest, "--explain", "--recorded-at", ""],
  ];

  for (const args of upfrontRejections) {
    const result = run(args);
    assert.equal(result.status, 2, `${args.join(" ")}: status=${result.status} stderr=${result.stderr}`);
  }

  const project = await publicationFixture(t, { creation: true });
  const chapterBefore = await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8");
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const indexBefore = await readFile(indexPath, "utf8");
  const journalBefore = await readFile(project.commitPath, "utf8");

  const emptyCommit = run([
    "complete-write", "--manifest", project.manifestPath, "--operation", project.operation,
    "--scope-id", scopeId, "--approval-id", project.approvalId, "--batch", project.batchPath,
    "--commit", "", "--recorded-at", timestamp,
  ]);
  assert.equal(emptyCommit.status, 2, emptyCommit.stderr);
  assert.match(emptyCommit.stderr, /--commit requires a non-empty path/);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), chapterBefore);
  assert.equal(await readFile(indexPath, "utf8"), indexBefore);
  assert.equal(await readFile(project.commitPath, "utf8"), journalBefore);
  assert.equal(await lstat(path.join(project.projectRoot, "manuscript/new.md")).then(() => true).catch(() => false), false);
});

test("record-backup reuses an inline-content publication batch and completes end-to-end with the same file", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\`, \`manuscript/new.md\`, \`manuscript/chapter-02.md\` | approved | Shared inline publication batch. | ${timestamp} |`,
    ),
  );
  const { createHash } = await import("node:crypto");
  const input2 = await readFile(path.join(project.projectRoot, "manuscript/chapter-02.md"));
  const input2Hash = createHash("sha256").update(input2).digest("hex");
  const sharedBatchPath = path.join(project.projectRoot, "shared-inline-batch.json");
  await writeFile(sharedBatchPath, JSON.stringify({
    files: [
      { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash, output_sha256: project.outputHash, content: project.output },
      { path: "manuscript/new.md", action: "create", input_sha256: null, output_sha256: project.outputHash, content: project.output },
      { path: "manuscript/chapter-02.md", action: "delete", input_sha256: input2Hash, output_sha256: null, content: null },
    ],
  }, null, 2));

  const backed = backup(project, sharedBatchPath);
  assert.equal(backed.status, 0, backed.stderr);
  const backupOut = JSON.parse(backed.stdout);
  assert.deepEqual(backupOut.files, [
    { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash },
    { path: "manuscript/new.md", action: "create", input_sha256: null },
    { path: "manuscript/chapter-02.md", action: "delete", input_sha256: input2Hash },
  ]);
  assert.equal(
    await readFile(path.join(project.projectRoot, project.manifest.paths.backups, backupOut.backup_id, "manuscript/chapter-01.md"), "utf8"),
    await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"),
  );

  const completed = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "chapter-revision", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", sharedBatchPath,
    "--recorded-at", timestamp,
  ]);
  assert.equal(completed.status, 0, completed.stderr);
  assert.equal(JSON.parse(completed.stdout).unverified_count, 0);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), project.output);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/new.md"), "utf8"), project.output);
  assert.equal(await lstat(path.join(project.projectRoot, "manuscript/chapter-02.md")).then(() => true).catch(() => false), false);
});

test("record-backup reuses a content_file publication batch with or without output_sha256", async (t) => {
  for (const withOutputHash of [false, true]) {
    await t.test(withOutputHash ? "with output_sha256" : "without output_sha256", async (t) => {
      const project = await fixture(t, { approvals: false });
      const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
      const tracker = await readFile(trackerPath, "utf8");
      await writeFile(
        trackerPath,
        tracker.replace(
          approvalTable,
          `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\`, \`manuscript/new.md\`, \`manuscript/chapter-02.md\` | approved | Shared content_file batch. | ${timestamp} |`,
        ),
      );
      const { createHash } = await import("node:crypto");
      const input2 = await readFile(path.join(project.projectRoot, "manuscript/chapter-02.md"));
      const input2Hash = createHash("sha256").update(input2).digest("hex");
      const stagingDir = path.join(project.projectRoot, ".author-toolkit/creation/staging/shared-cf");
      await mkdir(stagingDir, { recursive: true });
      const modRel = ".author-toolkit/creation/staging/shared-cf/chapter-01.md";
      const newRel = ".author-toolkit/creation/staging/shared-cf/new.md";
      const modBytes = Buffer.from("Modified via shared content_file batch.\n", "utf8");
      const newBytes = Buffer.from("Created via shared content_file batch.\n", "utf8");
      await writeFile(path.join(project.projectRoot, modRel), modBytes);
      await writeFile(path.join(project.projectRoot, newRel), newBytes);
      const modHash = createHash("sha256").update(modBytes).digest("hex");
      const newHash = createHash("sha256").update(newBytes).digest("hex");

      const sharedBatchPath = path.join(project.projectRoot, "shared-cf-batch.json");
      await writeFile(sharedBatchPath, JSON.stringify({
        files: [
          { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash, content_file: modRel, ...(withOutputHash ? { output_sha256: modHash } : {}) },
          { path: "manuscript/new.md", action: "create", input_sha256: null, content_file: newRel, ...(withOutputHash ? { output_sha256: newHash } : {}) },
          { path: "manuscript/chapter-02.md", action: "delete", input_sha256: input2Hash, output_sha256: null, content: null },
        ],
      }, null, 2));

      const backed = backup(project, sharedBatchPath);
      assert.equal(backed.status, 0, backed.stderr);
      const backupOut = JSON.parse(backed.stdout);
      assert.deepEqual(backupOut.files, [
        { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash },
        { path: "manuscript/new.md", action: "create", input_sha256: null },
        { path: "manuscript/chapter-02.md", action: "delete", input_sha256: input2Hash },
      ]);

      const completed = run([
        "complete-write", "--manifest", project.manifestPath,
        "--operation", "chapter-revision", "--scope-id", scopeId,
        "--approval-id", "EDIT-001", "--batch", sharedBatchPath,
        "--recorded-at", timestamp,
      ]);
      assert.equal(completed.status, 0, completed.stderr);
      assert.equal(JSON.parse(completed.stdout).unverified_count, 0);
      assert.deepEqual(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md")), modBytes);
      assert.deepEqual(await readFile(path.join(project.projectRoot, "manuscript/new.md")), newBytes);
      assert.equal(await lstat(path.join(project.projectRoot, "manuscript/chapter-02.md")).then(() => true).catch(() => false), false);
    });
  }
});

test("record-backup rejects unknown fields and invalid path, action, or input_sha256 with exit 2", async (t) => {
  const cases = [
    ["unknown field on minimal batch", (p) => [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: p.inputHash, extra: true }]],
    ["unknown field alongside publication fields", (p) => [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: p.inputHash, content: p.output, output_sha256: p.outputHash, unexpected: 1 }]],
    ["missing input_sha256 even with content", (p) => [{ path: "manuscript/chapter-01.md", action: "modify", content: p.output, output_sha256: p.outputHash }]],
    ["invalid action", (p) => [{ path: "manuscript/chapter-01.md", action: "rename", input_sha256: p.inputHash, content: p.output }]],
    ["non-portable path", (p) => [{ path: "../escape.md", action: "modify", input_sha256: p.inputHash, content: p.output }]],
    ["duplicate path", (p) => [
      { path: "manuscript/chapter-01.md", action: "modify", input_sha256: p.inputHash, content: p.output },
      { path: "manuscript/chapter-01.md", action: "modify", input_sha256: p.inputHash, content: p.output },
    ]],
    ["create with non-null input_sha256", (p) => [{ path: "manuscript/chapter-01.md", action: "create", input_sha256: p.inputHash, content: p.output }]],
    ["modify with null input_sha256", (p) => [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: null, content: p.output }]],
    ["invalid input_sha256 format", (p) => [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: "not-a-sha256", content: p.output }]],
  ];

  for (const [name, buildFiles] of cases) {
    await t.test(name, async (t) => {
      const project = await fixture(t, { approvals: false });
      const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
      const tracker = await readFile(trackerPath, "utf8");
      await writeFile(
        trackerPath,
        tracker.replace(
          approvalTable,
          `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Validation batch. | ${timestamp} |`,
        ),
      );
      const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
      const indexBefore = await readFile(indexPath, "utf8");
      const batchPath = path.join(project.projectRoot, "invalid-backup-batch.json");
      await writeFile(batchPath, JSON.stringify({ files: buildFiles(project) }));

      const result = backup(project, batchPath);
      assert.equal(result.status, 2, `${name}: status=${result.status} stderr=${result.stderr}`);
      assert.equal(await readFile(indexPath, "utf8"), indexBefore);
    });
  }
});

test("writes CLI rejects --cleanup-inputs on every subcommand except complete-write with exit 2", async (t) => {
  const help = run(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /complete-write[\s\S]*\[--cleanup-inputs\]/);

  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Cleanup rejection check. | ${timestamp} |`,
    ),
  );
  const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });
  const tmpBatch = path.join(tmpDir, "backup-batch.json");
  await writeFile(tmpBatch, JSON.stringify({
    files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash }],
  }));
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const indexBefore = await readFile(indexPath, "utf8");

  const rejectedCommands = [
    ["next-approval-id", "EDIT", "--manifest", project.manifestPath, "--cleanup-inputs"],
    [
      "record-approval", "--manifest", project.manifestPath, "--approval-id", "EDIT-009",
      "--type", "edit", "--operation", "chapter-revision", "--scope-id", scopeId,
      "--path", "manuscript/chapter-01.md", "--reason", "Test.", "--cleanup-inputs",
    ],
    [
      "publish-baseline", "--manifest", project.manifestPath,
      "--proposal", "reports/proposal.md", "--cleanup-inputs",
    ],
    [
      "record-backup", "--manifest", project.manifestPath, "--operation", "chapter-revision",
      "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", tmpBatch,
      "--recorded-at", timestamp, "--cleanup-inputs",
    ],
    ["record-execution", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--cleanup-inputs"],
    ["check-index", "--manifest", project.manifestPath, "--explain", "--cleanup-inputs"],
    ["reconcile-executions", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--cleanup-inputs"],
  ];

  for (const args of rejectedCommands) {
    const result = run(args);
    assert.equal(result.status, 2, `${args[0]}: status=${result.status} stderr=${result.stderr}`);
    assert.match(result.stderr, /does not accept --cleanup-inputs/);
  }
  assert.ok(await readFile(tmpBatch, "utf8"));
  assert.equal(await readFile(indexPath, "utf8"), indexBefore);
});

test("complete-write --cleanup-inputs removes only regular files inside .author-toolkit/.tmp on success", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\`, \`manuscript/new.md\` | approved | Tmp cleanup publication batch. | ${timestamp} |`,
    ),
  );
  const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
  const nestedTmpDir = path.join(tmpDir, "batch-1");
  const stagingDir = path.join(project.projectRoot, ".author-toolkit", "creation", "staging", "keep");
  await Promise.all([
    mkdir(nestedTmpDir, { recursive: true }),
    mkdir(stagingDir, { recursive: true }),
  ]);

  const tmpContentRel = ".author-toolkit/.tmp/batch-1/chapter-01.md";
  const outsideContentRel = ".author-toolkit/creation/staging/keep/new.md";
  const modText = "Revised from tmp content_file.\n";
  const newText = "Created from outside-tmp content_file.\n";
  await Promise.all([
    writeFile(path.join(project.projectRoot, tmpContentRel), modText, "utf8"),
    writeFile(path.join(project.projectRoot, outsideContentRel), newText, "utf8"),
  ]);

  const tmpBatchRel = ".author-toolkit/.tmp/pub-batch.json";
  const tmpBatchAbs = path.join(project.projectRoot, tmpBatchRel);
  await writeFile(tmpBatchAbs, JSON.stringify({
    files: [
      { path: "manuscript/chapter-01.md", action: "modify", input_sha256: project.inputHash, content_file: tmpContentRel },
      { path: "manuscript/new.md", action: "create", input_sha256: null, content_file: outsideContentRel },
    ],
  }, null, 2));

  const backed = backup(project, tmpBatchRel);
  assert.equal(backed.status, 0, backed.stderr);
  assert.ok(await readFile(tmpBatchAbs, "utf8"));

  const completed = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "chapter-revision", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", tmpBatchRel,
    "--recorded-at", timestamp, "--cleanup-inputs",
  ]);
  assert.equal(completed.status, 0, completed.stderr);
  const out = JSON.parse(completed.stdout);
  assert.equal(out.unverified_count, 0);
  assert.deepEqual(out.cleaned_inputs, [tmpBatchRel, tmpContentRel]);
  await assert.rejects(readFile(tmpBatchAbs, "utf8"), { code: "ENOENT" });
  await assert.rejects(readFile(path.join(project.projectRoot, tmpContentRel), "utf8"), { code: "ENOENT" });
  assert.equal(await readFile(path.join(project.projectRoot, outsideContentRel), "utf8"), newText);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), modText);
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/new.md"), "utf8"), newText);
});

test("complete-write --cleanup-inputs preserves tmp inputs on failure and guards against symlinks", async (t) => {
  await t.test("preserves tmp inputs on preflight failure and interrupted write", async (t) => {
    const project = await fixture(t, { approvals: false });
    const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
    const tracker = await readFile(trackerPath, "utf8");
    await writeFile(
      trackerPath,
      tracker.replace(
        approvalTable,
        `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Failure cleanup check. | ${timestamp} |`,
      ),
    );
    const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
    await mkdir(tmpDir, { recursive: true });
    const tmpContentRel = ".author-toolkit/.tmp/ch1.md";
    const tmpBatchRel = ".author-toolkit/.tmp/batch.json";
    await writeFile(path.join(project.projectRoot, tmpContentRel), project.output, "utf8");
    await writeFile(path.join(project.projectRoot, tmpBatchRel), JSON.stringify({
      files: [{
        path: "manuscript/chapter-01.md",
        action: "modify",
        input_sha256: project.inputHash,
        content_file: tmpContentRel,
        output_sha256: "0".repeat(64),
      }],
    }));

    const backed = backup(project, tmpBatchRel);
    assert.equal(backed.status, 0, backed.stderr);

    const preflightFail = run([
      "complete-write", "--manifest", project.manifestPath,
      "--operation", "chapter-revision", "--scope-id", scopeId,
      "--approval-id", "EDIT-001", "--batch", tmpBatchRel,
      "--recorded-at", timestamp, "--cleanup-inputs",
    ]);
    assert.equal(preflightFail.status, 1, preflightFail.stdout);
    assert.match(preflightFail.stderr, /output content does not match its hash/);
    assert.ok(await readFile(path.join(project.projectRoot, tmpBatchRel), "utf8"));
    assert.ok(await readFile(path.join(project.projectRoot, tmpContentRel), "utf8"));

    await writeFile(path.join(project.projectRoot, tmpBatchRel), JSON.stringify({
      files: [{
        path: "manuscript/chapter-01.md",
        action: "modify",
        input_sha256: project.inputHash,
        content_file: tmpContentRel,
      }],
    }));
    const interrupted = spawnSync(process.execPath, [
      path.join(root, "scripts", "writes.mjs"), "complete-write",
      "--manifest", project.manifestPath, "--operation", "chapter-revision",
      "--scope-id", scopeId, "--approval-id", "EDIT-001",
      "--batch", tmpBatchRel, "--recorded-at", timestamp, "--cleanup-inputs",
    ], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: "complete-write-index" },
    });
    assert.equal(interrupted.status, 1, interrupted.stdout);
    assert.ok(await readFile(path.join(project.projectRoot, tmpBatchRel), "utf8"));
    assert.ok(await readFile(path.join(project.projectRoot, tmpContentRel), "utf8"));

    const resumed = run([
      "complete-write", "--manifest", project.manifestPath,
      "--operation", "chapter-revision", "--scope-id", scopeId,
      "--approval-id", "EDIT-001", "--batch", tmpBatchRel,
      "--recorded-at", timestamp, "--cleanup-inputs",
    ]);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.deepEqual(JSON.parse(resumed.stdout).cleaned_inputs, [tmpBatchRel, tmpContentRel]);
    await assert.rejects(readFile(path.join(project.projectRoot, tmpBatchRel), "utf8"), { code: "ENOENT" });
    await assert.rejects(readFile(path.join(project.projectRoot, tmpContentRel), "utf8"), { code: "ENOENT" });
  });

  await t.test("guards against symlinked batch, escaped directory, and symlinked .tmp root", async (t) => {
    for (const mode of ["symlink-batch", "escaped-dir", "symlink-tmp-root"]) {
      await t.test(mode, async (t) => {
        const project = await fixture(t, { approvals: false });
        const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
        const tracker = await readFile(trackerPath, "utf8");
        await writeFile(
          trackerPath,
          tracker.replace(
            approvalTable,
            `${approvalTable}\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Symlink cleanup check. | ${timestamp} |`,
          ),
        );
        const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
        const outsideDir = path.join(project.projectRoot, "..", `outside-${mode}`);
        await mkdir(outsideDir, { recursive: true });
        const outsideBatch = path.join(outsideDir, "outside-batch.json");
        await writeFile(outsideBatch, JSON.stringify({
          files: [{
            path: "manuscript/chapter-01.md",
            action: "modify",
            input_sha256: project.inputHash,
            output_sha256: project.outputHash,
            content: project.output,
          }],
        }));

        let batchArg;
        if (mode === "symlink-batch") {
          await mkdir(tmpDir, { recursive: true });
          const linkBatch = path.join(tmpDir, "linked-batch.json");
          await symlink(outsideBatch, linkBatch);
          batchArg = linkBatch;
        } else if (mode === "escaped-dir") {
          await mkdir(tmpDir, { recursive: true });
          const escapedDir = path.join(tmpDir, "escaped");
          await symlink(outsideDir, escapedDir);
          batchArg = path.join(escapedDir, "outside-batch.json");
        } else {
          await symlink(outsideDir, tmpDir);
          batchArg = path.join(tmpDir, "outside-batch.json");
        }

        const backed = backup(project, batchArg);
        assert.equal(backed.status, 0, backed.stderr);

        const completed = run([
          "complete-write", "--manifest", project.manifestPath,
          "--operation", "chapter-revision", "--scope-id", scopeId,
          "--approval-id", "EDIT-001", "--batch", batchArg,
          "--recorded-at", timestamp, "--cleanup-inputs",
        ]);
        assert.equal(completed.status, 0, completed.stderr);
        assert.deepEqual(JSON.parse(completed.stdout).cleaned_inputs, []);
        assert.ok(await readFile(outsideBatch, "utf8"));
      });
    }
  });

  await t.test("post-commit cleanup error does not mark commit journal interrupted", async (t) => {
    if (process.platform === "win32" || process.getuid?.() === 0) {
      t.skip("requires non-root POSIX directory permissions");
      return;
    }
    const project = await fixture(t, { approvals: false });
    const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
    const tracker = await readFile(trackerPath, "utf8");
    await writeFile(
      trackerPath,
      tracker.replace(
        approvalTable,
        `${approvalTable}\n| CREATE-001 | edit | creation-commit | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Cleanup error check. | ${timestamp} |`,
      ),
    );
    const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
    await mkdir(tmpDir, { recursive: true });
    t.after(() => chmod(tmpDir, 0o755).catch(() => {}));
    const tmpBatchRel = ".author-toolkit/.tmp/readonly-batch.json";
    await writeFile(path.join(project.projectRoot, tmpBatchRel), JSON.stringify({
      files: [{
        path: "manuscript/chapter-01.md",
        action: "modify",
        input_sha256: project.inputHash,
        output_sha256: project.outputHash,
        content: project.output,
      }],
    }));
    const backupRes = run([
      "record-backup", "--manifest", project.manifestPath, "--operation", "creation-commit",
      "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", tmpBatchRel,
      "--recorded-at", timestamp,
    ]);
    assert.equal(backupRes.status, 0, backupRes.stderr);
    const backupId = JSON.parse(backupRes.stdout).backup_id;

    const commitPath = path.join(project.projectRoot, ".author-toolkit/creation/batches/commit-ro.json");
    await mkdir(path.dirname(commitPath), { recursive: true });
    await writeFile(commitPath, JSON.stringify({
      schema_version: "1.0.0",
      batch_id: "batch-ro",
      commit_id: "commit-ro",
      status: "in_progress",
      scope_before_id: scopeId,
      scope_after_id: "scope-after",
      files: [{
        path: "manuscript/chapter-01.md",
        action: "modify",
        input_sha256: project.inputHash,
        output_sha256: project.outputHash,
        backup_id: backupId,
        status: "pending",
      }],
      created_at: timestamp,
      updated_at: timestamp,
    }));

    await chmod(tmpDir, 0o555);
    const result = run([
      "complete-write", "--manifest", project.manifestPath, "--operation", "creation-commit",
      "--scope-id", scopeId, "--approval-id", "CREATE-001", "--batch", tmpBatchRel,
      "--commit", commitPath, "--recorded-at", timestamp, "--cleanup-inputs",
    ]);
    await chmod(tmpDir, 0o755);

    assert.equal(result.status, 1, result.stdout);
    assert.doesNotMatch(result.stderr, /interrupted/);
    const journal = JSON.parse(await readFile(commitPath, "utf8"));
    assert.equal(journal.status, "in_progress");
    assert.equal(journal.files[0].status, "verified");
    assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), project.output);
    const index = JSON.parse(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"), "utf8"));
    assert.equal(index.executions.length, 1);
  });
});

test("writes CLI rejects --verify on every subcommand except complete-write with exit 2", async (t) => {
  const help = run(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /complete-write[\s\S]*\[--cleanup-inputs\]\s+\[--verify \[--propose-scope \[--auto-confirm-scope\]\]\]/);
  assert.match(help.stdout, /--verify is accepted only by complete-write/);

  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Verify rejection check. | ${timestamp} |`,
    ),
  );
  const batchPath = path.join(project.projectRoot, "verify-reject-batch.json");
  await writeFile(batchPath, JSON.stringify({
    files: [{ path: "draft-baseline.md", action: "create", input_sha256: null }],
  }));
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const indexBefore = await readFile(indexPath, "utf8");

  const rejectedCommands = [
    ["next-approval-id", "EDIT", "--manifest", project.manifestPath, "--verify"],
    [
      "record-approval", "--manifest", project.manifestPath, "--approval-id", "EDIT-009",
      "--type", "edit", "--operation", "draft-baseline", "--scope-id", scopeId,
      "--path", "draft-baseline.md", "--reason", "Test.", "--verify",
    ],
    [
      "publish-baseline", "--manifest", project.manifestPath,
      "--proposal", "reports/proposal.md", "--verify",
    ],
    [
      "record-backup", "--manifest", project.manifestPath, "--operation", "draft-baseline",
      "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", batchPath,
      "--recorded-at", timestamp, "--verify",
    ],
    ["record-execution", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--verify"],
    ["check-index", "--manifest", project.manifestPath, "--explain", "--verify"],
    ["reconcile-executions", "--manifest", project.manifestPath, "--evidence", project.evidencePath, "--verify"],
  ];

  for (const args of rejectedCommands) {
    const result = run(args);
    assert.equal(result.status, 2, `${args[0]}: status=${result.status} stderr=${result.stderr}`);
    assert.match(result.stderr, /does not accept --verify/);
  }
  assert.equal(await readFile(indexPath, "utf8"), indexBefore);
});

test("complete-write --verify passes on valid post-write state and preserves default output without --verify", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Publish confirmed baseline. | ${timestamp} |`,
    ),
  );
  const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });
  const contentRel = ".author-toolkit/.tmp/draft-baseline.md";
  const batchRel = ".author-toolkit/.tmp/baseline-batch.json";
  const baselineText = "# Draft Baseline\n";
  await writeFile(path.join(project.projectRoot, contentRel), baselineText, "utf8");
  const { createHash } = await import("node:crypto");
  const baselineHash = createHash("sha256").update(baselineText).digest("hex");
  await writeFile(path.join(project.projectRoot, batchRel), JSON.stringify({
    files: [{
      path: "draft-baseline.md",
      action: "create",
      input_sha256: null,
      content_file: contentRel,
      output_sha256: baselineHash,
    }],
  }, null, 2));

  const backed = run([
    "record-backup", "--manifest", project.manifestPath,
    "--operation", "draft-baseline", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", batchRel,
    "--recorded-at", timestamp,
  ]);
  assert.equal(backed.status, 0, backed.stderr);

  const completed = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "draft-baseline", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", batchRel,
    "--recorded-at", timestamp, "--cleanup-inputs", "--verify",
  ]);
  assert.equal(completed.status, 0, completed.stderr);
  const out = JSON.parse(completed.stdout);
  assert.equal(out.already_recorded, false);
  assert.equal(out.unverified_count, 0);
  assert.deepEqual(out.cleaned_inputs, [batchRel, contentRel]);
  assert.equal(out.verification.valid, true);
  assert.equal(out.verification.validation.valid, true);
  assert.ok(out.verification.validation.checks.length >= 5);
  assert.ok(out.verification.validation.checks.every((check) => check.valid));
  assert.deepEqual(out.verification.execution_gate, {
    valid: true,
    scope_id: scopeId,
    required: 1,
    executed: 1,
    unverified_count: 0,
    unverified: [],
  });
  assert.equal(await readFile(path.join(project.projectRoot, "draft-baseline.md"), "utf8"), baselineText);

  const retryBatchPath = path.join(project.projectRoot, "retry-baseline-batch.json");
  await writeFile(retryBatchPath, JSON.stringify({
    files: [{
      path: "draft-baseline.md",
      action: "create",
      input_sha256: null,
      output_sha256: baselineHash,
      content: baselineText,
    }],
  }, null, 2));

  const defaultRetry = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "draft-baseline", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", retryBatchPath,
    "--recorded-at", timestamp,
  ]);
  assert.equal(defaultRetry.status, 0, defaultRetry.stderr);
  const defaultOut = JSON.parse(defaultRetry.stdout);
  assert.equal(defaultOut.already_recorded, true);
  assert.equal(Object.hasOwn(defaultOut, "verification"), false);

  const direct = await completeWrite(project.manifestPath, {
    operation: "draft-baseline",
    scopeId,
    approvalId: "EDIT-001",
    recordedAt: timestamp,
    files: [{
      path: "draft-baseline.md",
      action: "create",
      input_sha256: null,
      output_sha256: baselineHash,
      content: baselineText,
    }],
    verify: true,
  });
  assert.equal(direct.already_recorded, true);
  assert.equal(direct.verification.valid, true);
  assert.equal(direct.verification.execution_gate.valid, true);
});

const proposeScope = ["--verify", "--propose-scope"];
const autoConfirmScope = [...proposeScope, "--auto-confirm-scope"];

async function revisionFixture(t, operation = "chapter-revision") {
  const project = await fixture(t, { approvals: false });
  const { projectRoot, manifest, manifestPath } = project;
  const [first, , last] = manifest.current_scope.files;
  manifest.current_scope.files.reverse();
  manifest.current_scope.excluded_files.push("manuscript/cover.png");
  await writeFile(path.join(projectRoot, "manuscript/cover.png"), "cover");
  await writeFile(manifestPath, JSON.stringify(manifest));
  const approvalId = "EDIT-001";
  const identity = ["--manifest", manifestPath, "--operation", operation, "--scope-id", scopeId, "--approval-id", approvalId];
  const approved = run(["record-approval", ...identity, "--type", "edit", "--path", first.path, "--path", last.path,
    "--reason", "Approved text-only revisions.", "--updated-at", timestamp]);
  assert.equal(approved.status, 0, approved.stderr);
  const batchPath = path.join(projectRoot, ".author-toolkit/.tmp/batch.json");
  const contentFile = ".author-toolkit/.tmp/text.md";
  await mkdir(path.dirname(batchPath), { recursive: true });
  await writeFile(path.join(projectRoot, contentFile), project.output);
  const files = [
    { path: first.path, action: "modify", input_sha256: first.sha256, content_file: contentFile },
    { path: last.path, action: "modify", input_sha256: last.sha256, content: project.output, output_sha256: project.outputHash },
  ];
  await writeFile(batchPath, JSON.stringify({ files }));
  const backed = run(["record-backup", ...identity, "--batch", batchPath, "--recorded-at", timestamp]);
  assert.equal(backed.status, 0, backed.stderr);
  return { ...project, operation, approvalId, batchPath, files, contentFile, indexPath: path.join(projectRoot, manifest.paths.backups, "index.json") };
}

function scopeCommand(project, args) {
  return spawnSync(process.execPath, [path.join(root, "scripts/record-scope.mjs"), "--manifest", project.manifestPath,
    "--scope-id", scopeId, ...args], { encoding: "utf8" });
}

test("complete-write --propose-scope preserves reading order and exclusions; confirmation is separate and retries are read-only", async (t) => {
  const project = await revisionFixture(t);
  const { manifest, manifestPath, indexPath } = project;
  const result = complete(project, proposeScope);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const out = JSON.parse(result.stdout);
  assert.equal(out.verification.valid, true);
  assert.equal(out.verification.execution_gate.executed, 1);
  assert.equal(out.scope_proposal.valid, true);
  const expected = structuredClone(manifest);
  expected.updated_at = timestamp;
  expected.current_scope.created_at = timestamp;
  expected.current_scope.status = "proposed";
  for (const file of out.receipt.files) {
    assert.equal(file.output_sha256, project.outputHash);
    expected.current_scope.files.find((entry) => entry.path === file.path).sha256 = file.output_sha256;
  }
  assert.deepEqual(out.scope_proposal.current_scope, expected.current_scope);
  assert.deepEqual(JSON.parse(await readFile(manifestPath, "utf8")), expected);
  const index = await readFile(indexPath, "utf8");
  for (const status of ["proposed", "confirmed"]) {
    if (status === "confirmed") {
      const confirmed = scopeCommand(project, ["--confirm"]);
      assert.equal(confirmed.status, 0, confirmed.stderr);
    }
    const before = await readFile(manifestPath, "utf8");
    const retry = complete(project, proposeScope);
    assert.equal(retry.status, 0, retry.stderr + retry.stdout);
    const repeated = JSON.parse(retry.stdout);
    assert.equal(repeated.already_recorded, true);
    assert.equal(repeated.scope_proposal.current_scope.status, status);
    assert.equal(await readFile(manifestPath, "utf8"), before);
    assert.equal(await readFile(indexPath, "utf8"), index);
  }
  const later = JSON.parse(await readFile(manifestPath, "utf8"));
  later.current_scope.scope_id = "scope-later";
  await writeFile(manifestPath, JSON.stringify(later));
  const rejected = complete(project, [...proposeScope, "--cleanup-inputs"]);
  assert.equal(rejected.status, 1);
  const failure = JSON.parse(rejected.stdout);
  assert.equal(failure.verification.validation.valid, true);
  assert.equal(failure.verification.valid, false);
  assert.equal(failure.scope_proposal.valid, false);
  assert.deepEqual(failure.cleaned_inputs, []);
  assert.equal(await readFile(manifestPath, "utf8"), JSON.stringify(later));

  later.current_scope.scope_id = scopeId;
  const edited = later.current_scope.files[0];
  const newer = "Later revision in the same scope\n";
  const { createHash } = await import("node:crypto");
  edited.sha256 = createHash("sha256").update(newer).digest("hex");
  await writeFile(path.join(project.projectRoot, edited.path), newer);
  await writeFile(manifestPath, JSON.stringify(later));
  const oldBatch = complete(project, [...proposeScope, "--cleanup-inputs"]);
  assert.equal(oldBatch.status, 1);
  const old = JSON.parse(oldBatch.stdout);
  assert.equal(old.verification.validation.valid, true);
  assert.match(old.scope_proposal.error, /receipt output does not match/);
  assert.equal(await readFile(manifestPath, "utf8"), JSON.stringify(later));
  assert.equal(await readFile(path.join(project.projectRoot, edited.path), "utf8"), newer);
  assert.equal(await readFile(indexPath, "utf8"), index);
});

test("complete-write --auto-confirm-scope carries only verified revision hashes into the confirmed scope", async (t) => {
  for (const operation of ["chapter-revision", "prose", "ai-cleanup"]) {
    const project = await revisionFixture(t, operation);
    const { manifest, manifestPath, indexPath, projectRoot } = project;
    const result = complete(project, autoConfirmScope);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const out = JSON.parse(result.stdout);
    assert.equal(out.verification.valid, true);
    assert.equal(out.verification.validation.valid, true);
    assert.equal(out.verification.execution_gate.executed, 1);
    assert.equal(out.receipt.operation, operation);
    assert.equal(out.receipt.files.length, project.files.length);
    const evidence = JSON.parse(await readFile(path.join(projectRoot, out.evidence_path), "utf8"));
    assert.deepEqual(evidence.files, out.receipt.files);
    const index = await readFile(indexPath, "utf8");
    assert.deepEqual(JSON.parse(index).executions, [out.receipt]);
    const expected = structuredClone(manifest);
    expected.updated_at = timestamp;
    expected.current_scope.created_at = timestamp;
    for (const file of project.files) {
      assert.equal(await readFile(path.join(projectRoot, file.path), "utf8"), project.output);
      expected.current_scope.files.find((entry) => entry.path === file.path).sha256 = project.outputHash;
    }
    assert.deepEqual(out.scope_proposal, { valid: true, current_scope: expected.current_scope });
    assert.equal(out.scope_proposal.current_scope.status, "confirmed");
    const confirmed = await readFile(manifestPath, "utf8");
    assert.deepEqual(JSON.parse(confirmed), expected);
    const retry = complete(project, [...autoConfirmScope, "--cleanup-inputs"]);
    assert.equal(retry.status, 0, retry.stderr + retry.stdout);
    const repeated = JSON.parse(retry.stdout);
    assert.equal(repeated.already_recorded, true);
    assert.deepEqual(repeated.scope_proposal, out.scope_proposal);
    assert.deepEqual(repeated.cleaned_inputs, [".author-toolkit/.tmp/batch.json", project.contentFile]);
    assert.equal(await readFile(manifestPath, "utf8"), confirmed);
    assert.equal(await readFile(indexPath, "utf8"), index);
  }
});

test("--auto-confirm-scope cannot promote an existing proposal or clean up its inputs on retry", async (t) => {
  const project = await revisionFixture(t);
  const first = complete(project, proposeScope);
  assert.equal(first.status, 0, first.stderr + first.stdout);
  const proposed = await readFile(project.manifestPath, "utf8");
  const index = await readFile(project.indexPath, "utf8");
  const retry = complete(project, [...autoConfirmScope, "--cleanup-inputs"]);
  assert.equal(retry.status, 1, retry.stdout);
  const out = JSON.parse(retry.stdout);
  assert.equal(out.already_recorded, true);
  assert.equal(out.scope_proposal.valid, false);
  assert.match(out.scope_proposal.error, /still proposed.*explicit author confirmation/);
  assert.equal(out.verification.valid, false);
  assert.deepEqual(out.cleaned_inputs, []);
  assert.ok(await readFile(project.batchPath));
  assert.equal(await readFile(project.manifestPath, "utf8"), proposed);
  assert.equal(await readFile(project.indexPath, "utf8"), index);
});

test("complete-write --propose-scope also supports prose and ai-cleanup with post-verification cleanup", async (t) => {
  for (const operation of ["prose", "ai-cleanup"]) {
    const project = await revisionFixture(t, operation);
    const result = complete(project, [...proposeScope, "--cleanup-inputs"]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const out = JSON.parse(result.stdout);
    assert.equal(out.scope_proposal.current_scope.status, "proposed");
    assert.deepEqual(out.cleaned_inputs, [".author-toolkit/.tmp/batch.json", project.contentFile]);
    await assert.rejects(readFile(project.batchPath), { code: "ENOENT" });
  }
});

test("complete-write --propose-scope rejects incompatible commands, operations and mixed actions before publication", async (t) => {
  const project = await publicationFixture(t);
  const before = await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"), "utf8");
  for (const result of [
    run(["record-backup", "--manifest", project.manifestPath, "--propose-scope"]),
    complete(project, ["--propose-scope"]),
    complete(project, [...proposeScope, "--commit", "journal.json"]),
    complete({ ...project, operation: "creation-commit" }, proposeScope),
    complete({ ...project, operation: "draft-baseline" }, proposeScope),
    run(["record-backup", "--manifest", project.manifestPath, "--auto-confirm-scope"]),
    complete(project, ["--auto-confirm-scope"]),
    complete(project, ["--verify", "--auto-confirm-scope"]),
    complete(project, ["--propose-scope", "--auto-confirm-scope"]),
    complete(project, [...autoConfirmScope, "--commit", "journal.json"]),
    complete({ ...project, operation: "creation-commit" }, autoConfirmScope),
    complete({ ...project, operation: "story-bible" }, autoConfirmScope),
  ]) {
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /--propose-scope/);
  }
  for (const flags of [proposeScope, autoConfirmScope]) {
    const mixed = complete(project, flags);
    assert.equal(mixed.status, 1);
    assert.match(mixed.stderr, /modify-only/);
  }
  assert.equal(await readFile(path.join(project.projectRoot, project.manifest.paths.backups, "index.json"), "utf8"), before);
  await assert.rejects(readFile(path.join(project.projectRoot, "manuscript/new.md")), { code: "ENOENT" });
});

test("complete-write --propose-scope refuses scope, input, inventory and external drift before touching any targets", async (t) => {
  const project = await revisionFixture(t);
  const { projectRoot, manifest, manifestPath, indexPath } = project;
  const index = await readFile(indexPath, "utf8");
  const inputs = await Promise.all(project.files.map((file) => readFile(path.join(projectRoot, file.path))));
  async function reject(candidate, reason) {
    const before = JSON.stringify(candidate);
    await writeFile(manifestPath, before);
    const result = complete(project, [...proposeScope, "--cleanup-inputs"]);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, reason);
    assert.equal(await readFile(manifestPath, "utf8"), before);
    assert.equal(await readFile(indexPath, "utf8"), index);
    for (const [i, file] of project.files.entries()) assert.deepEqual(await readFile(path.join(projectRoot, file.path)), inputs[i]);
    assert.ok(await readFile(project.batchPath));
  }
  const scope = manifest.current_scope;
  for (const current of [undefined, { ...scope, status: "proposed" }, { ...scope, scope_id: "other" }]) {
    await reject({ ...manifest, current_scope: current }, /matching confirmed current scope/);
  }
  for (const changes of [
    { files: scope.files.slice(1) },
    { files: [{ ...scope.files[0], sha256: "0".repeat(64) }, ...scope.files.slice(1)] },
  ]) await reject({ ...manifest, current_scope: { ...scope, ...changes } }, /input does not match/);
  await reject({ ...manifest, current_scope: { ...scope, files: [...scope.files, { ...scope.files[0], path: "story-bible.md" }] } }, /outside manuscript inventory/);
  await reject({ ...manifest, paths: { ...manifest.paths, story_bible: `./${project.files[0].path}` } }, /outside manuscript inventory/);
  await reject({ ...manifest, paths: { ...manifest.paths, creation: "./manuscript//" } }, /outside manuscript inventory/);
  const target = project.files[0].path;
  await symlink(target, path.join(projectRoot, "linked-bible.md"));
  await link(path.join(projectRoot, target), path.join(projectRoot, "same-bible.md"));
  await symlink("manuscript", path.join(projectRoot, "linked-creation"), "dir");
  for (const alias of [
    { story_bible: "linked-bible.md" }, { story_bible: "same-bible.md" }, { creation: "linked-creation" },
  ]) {
    await reject({ ...manifest, paths: { ...manifest.paths, ...alias } }, /outside manuscript inventory/);
  }
  await reject({ ...manifest, current_scope: { ...scope, excluded_files: ["missing.png"] } }, /non-manuscript inventory exclusion/);
  await writeFile(path.join(projectRoot, "manuscript/new.md"), "External addition");
  await reject(manifest, /not registered in the current scope/);
  await rm(path.join(projectRoot, "manuscript/new.md"));
  await writeFile(path.join(projectRoot, scope.files[1].path), "External edit");
  await reject(manifest, /changed since the scope was recorded/);
});

test("--auto-confirm-scope refuses drift after proposal publication and retains recovery inputs", async (t) => {
  for (const drift of ["execution", "approval", "receipt", "order", "exclusions", "unmodified file"]) {
    await t.test(drift, async (t) => {
      const project = await revisionFixture(t);
      const { projectRoot, manifestPath, indexPath, manifest } = project;
      const tracker = path.join(projectRoot, manifest.paths.audit_tracker);
      const approval = `| EDIT-002 | edit | story-bible | ${scopeId} | \`story-bible.md\` | approved | Pending. | ${timestamp} |`;
      const preload = `
        import fs from "node:fs/promises";
        import { syncBuiltinESMExports } from "node:module";
        const read = fs.readFile;
        let proposed = false;
        fs.readFile = async (file, ...args) => {
          const data = await read(file, ...args);
          if (file !== ${JSON.stringify(manifestPath)} || proposed) return data;
          const manifest = JSON.parse(data);
          if (manifest.current_scope.status !== "proposed") return data;
          proposed = true;
          const drift = ${JSON.stringify(drift)};
          if (drift === "execution" || drift === "approval") {
            const tracker = ${JSON.stringify(tracker)};
            const table = ${JSON.stringify(approvalTable)};
            const text = await read(tracker, "utf8");
            await fs.writeFile(tracker, drift === "approval"
              ? text.replace("| approved | Approved text-only revisions.", "| cancelled | Approved text-only revisions.")
              : text.replace(table, table + "\\n" + ${JSON.stringify(approval)}));
          } else if (drift === "receipt") {
            const file = ${JSON.stringify(indexPath)};
            const index = JSON.parse(await read(file, "utf8"));
            delete index.executions[0].evidence;
            await fs.writeFile(file, JSON.stringify(index));
          } else if (drift === "unmodified file") {
            await fs.writeFile(${JSON.stringify(path.join(projectRoot, manifest.current_scope.files[1].path))}, "External save");
          } else {
            if (drift === "order") manifest.current_scope.files.reverse();
            else manifest.current_scope.excluded_files = [];
            await fs.writeFile(file, JSON.stringify(manifest));
          }
          return data;
        };
        syncBuiltinESMExports();`;
      const result = complete(project, [...autoConfirmScope, "--cleanup-inputs"], ["--import", `data:text/javascript,${encodeURIComponent(preload)}`]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      const out = JSON.parse(result.stdout);
      assert.equal(out.receipt.approval_id, project.approvalId);
      assert.equal(out.verification.valid, false);
      assert.equal(out.scope_proposal.valid, false);
      assert.match(out.scope_proposal.error, /record-scope/);
      if (drift === "execution") assert.equal(out.verification.execution_gate.valid, false);
      if (drift === "approval") assert.match(out.scope_proposal.error, /no longer approved/);
      if (drift === "receipt") assert.match(out.scope_proposal.error, /execution receipt changed/);
      if (drift === "unmodified file") assert.equal(out.verification.validation.valid, false);
      const scope = JSON.parse(await readFile(manifestPath, "utf8")).current_scope;
      assert.equal(scope.status, "proposed");
      if (drift === "order") assert.equal(scope.files[0].path, manifest.current_scope.files.at(-1).path);
      if (drift === "exclusions") assert.deepEqual(scope.excluded_files, []);
      assert.deepEqual(out.cleaned_inputs, []);
      assert.ok(await readFile(project.batchPath));
      assert.ok(await readFile(path.join(projectRoot, project.contentFile)));
    });
  }
});

test("--auto-confirm-scope checks the proposal and execution evidence across the final rename", async (t) => {
  for (const [phase, drift] of [["staged", "receipt"], ["staged", "proposal"], ["published", "receipt"], ["published", "exclusion"]]) {
    await t.test(`${drift} changed while ${phase}`, async (t) => {
      const project = await revisionFixture(t);
      const { manifestPath, indexPath, projectRoot } = project;
      const preload = `
        import fs from "node:fs/promises";
        import { syncBuiltinESMExports } from "node:module";
        const { writeFile, rename } = fs;
        const manifest = ${JSON.stringify(manifestPath)};
        const index = ${JSON.stringify(indexPath)};
        const drift = ${JSON.stringify(drift)};
        const staged = ${phase === "staged"};
        fs.rename = async (source, target) => {
          if (target !== manifest || JSON.parse(await fs.readFile(source)).current_scope.status !== "confirmed") {
            return rename(source, target);
          }
          await rename(source, target);
          if (!staged) await intervene();
        };
        fs.writeFile = async (file, data, ...args) => {
          await writeFile(file, data, ...args);
          if (staged && file.includes("/.project.json.") && JSON.parse(data).current_scope.status === "confirmed") await intervene();
        };
        async function intervene() {
          if (drift === "exclusion") return fs.rm(${JSON.stringify(path.join(projectRoot, "manuscript/cover.png"))});
          const file = drift === "receipt" ? index : manifest;
          const value = JSON.parse(await fs.readFile(file));
          if (drift === "receipt") value.executions = [];
          else value.current_scope.description = "External change";
          await writeFile(file, JSON.stringify(value));
        }
        syncBuiltinESMExports();`;
      const result = complete(project, [...autoConfirmScope, "--cleanup-inputs"], ["--import", `data:text/javascript,${encodeURIComponent(preload)}`]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      const out = JSON.parse(result.stdout);
      assert.equal(out.receipt.approval_id, project.approvalId);
      assert.equal(out.verification.valid, false);
      assert.equal(out.scope_proposal.valid, false);
      assert.deepEqual(out.cleaned_inputs, []);
      assert.ok(await readFile(project.batchPath));
      assert.ok(await readFile(path.join(projectRoot, project.contentFile)));
      const scope = JSON.parse(await readFile(manifestPath, "utf8")).current_scope;
      assert.equal(scope.status, phase === "staged" ? "proposed" : "confirmed");
      if (drift === "receipt") {
        assert.match(out.scope_proposal.error, /execution receipt changed/);
        assert.equal(out.verification.execution_gate.unverified_count, 1);
      } else if (drift === "proposal") {
        assert.equal(scope.description, "External change");
        assert.match(out.scope_proposal.error, /project manifest changed/);
      } else assert.match(out.scope_proposal.error, /non-manuscript inventory exclusion/);
    });
  }
});

test("complete-write rechecks each target after staging and preserves external saves on interruption", async (t) => {
  for (const [action, duringFirst] of [["modify", true], ["modify", false], ["create", false], ["delete", true]]) {
    await t.test(`${action} during ${duringFirst ? "first" : "target"} file staging`, async (t) => {
      const project = action === "modify" ? await revisionFixture(t) : await publicationFixture(t, { creation: true });
      const { files, projectRoot, manifest, manifestPath } = project;
      const affected = files.findLast((file) => file.action === action);
      const target = path.join(projectRoot, affected.path);
      const index = path.join(projectRoot, manifest.paths.backups, "index.json");
      const before = await readFile(index, "utf8");
      const staged = duringFirst ? files[0] : affected;
      const preload = `
        import fs from "node:fs/promises";
        import { syncBuiltinESMExports } from "node:module";
        const read = fs.readFile;
        fs.readFile = async (file, ...args) => {
          const data = await read(file, ...args);
          if (file.includes("/.${path.basename(staged.path)}.") && file.endsWith(".tmp")) {
            await fs.writeFile(${JSON.stringify(target)}, "External save");
          }
          return data;
        };
        syncBuiltinESMExports();`;
      const flags = action === "modify" ? [...proposeScope, "--cleanup-inputs"] : [];
      const result = complete(project, flags, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`]);
      assert.equal(result.status, 1, `overwrote external ${action} target`);
      assert.match(result.stderr, action === "create" ? /create target is not absent/ : /input hash mismatch/);
      assert.match(result.stderr, /interrupted/);
      assert.equal(await readFile(target, "utf8"), "External save");
      assert.equal(await readFile(path.join(projectRoot, files[0].path), "utf8"), project.output);
      assert.equal(await readFile(index, "utf8"), before);
      assert.deepEqual(JSON.parse(await readFile(manifestPath, "utf8")), manifest);
      assert.ok(await readFile(project.batchPath));
      if (project.commitPath) {
        const journal = JSON.parse(await readFile(project.commitPath, "utf8"));
        assert.equal(journal.status, "interrupted");
        assert.equal(journal.files[0].status, "verified");
        assert.equal(journal.files.find((entry) => entry.path === affected.path).status, "pending");
        if (action === "create") await rm(target);
        else await cp(path.join(projectRoot, manifest.paths.backups, project.backupId, affected.path), target);
        const retry = complete(project);
        assert.equal(retry.status, 0, retry.stderr);
      } else assert.ok(await readFile(path.join(projectRoot, project.contentFile)));
    });
  }
});

test("complete-write refuses mismatched recovery evidence before changing pending backups or the index", async (t) => {
  for (const mismatch of [{ approval_id: "EDIT-999" }, { backup_ids: ["other-backup"] }]) {
    await t.test(Object.keys(mismatch)[0], async (t) => {
      const project = await revisionFixture(t);
      const { projectRoot, indexPath, manifest, manifestPath, approvalId } = project;
      const interrupted = completeWithFailure(project, "complete-write-index", proposeScope);
      assert.equal(interrupted.status, 1);
      assert.match(interrupted.stderr, /injected failure.*preserved evidence/);
      const evidencePath = path.join(projectRoot, manifest.paths.backups, "executions", `${approvalId}.json`);
      const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
      const before = await readFile(indexPath, "utf8");
      assert.equal(JSON.parse(before).pending_backups[0].approval_id, approvalId);
      await writeFile(evidencePath, JSON.stringify({ ...evidence, ...mismatch }));
      const retry = complete(project, [...proposeScope, "--cleanup-inputs"]);
      assert.equal(retry.status, 1);
      assert.equal(await readFile(indexPath, "utf8"), before, "recovery must preserve pending backups and the entire index");
      assert.match(retry.stderr, /approval|backup|batch identity/);
      assert.deepEqual(JSON.parse(await readFile(manifestPath, "utf8")), manifest);
      assert.ok(await readFile(project.batchPath));
    });
  }
});

test("complete-write cleanup preserves temporary scope exclusions through explicit confirmation", async (t) => {
  for (const input of ["batch", "content_file", "alias"]) {
    await t.test(input, async (t) => {
      const project = await revisionFixture(t);
      const { manifest, manifestPath, projectRoot, contentFile } = project;
      const batch = ".author-toolkit/.tmp/batch.json";
      const retained = input === "content_file" ? contentFile : batch;
      manifest.manuscript_root = ".";
      manifest.current_scope.excluded_files.push(retained);
      await writeFile(manifestPath, JSON.stringify(manifest));
      if (input === "alias") {
        await symlink(".author-toolkit/.tmp", path.join(projectRoot, "staging"));
        project.batchPath = path.join(projectRoot, "staging/batch.json");
      }
      const result = complete(project, [...proposeScope, "--cleanup-inputs"]);
      assert.equal(result.status, 0, result.stderr + result.stdout);
      const confirmed = scopeCommand(project, ["--confirm"]);
      assert.equal(confirmed.status, 0, confirmed.stderr);
      assert.deepEqual(JSON.parse(result.stdout).cleaned_inputs, [retained === batch ? contentFile : batch]);
      assert.ok(await readFile(path.join(projectRoot, retained)));
      assert.deepEqual(JSON.parse(confirmed.stdout).current_scope.excluded_files, manifest.current_scope.excluded_files);
    });
  }
});

test("complete-write --propose-scope keeps evidence and inputs after interruption; recovery requires explicit record-scope", async (t) => {
  for (const failure of ["complete-write-scope", "complete-write-index"]) {
    const project = await revisionFixture(t);
    const { manifestPath, projectRoot, manifest, indexPath } = project;
    const before = await readFile(manifestPath, "utf8");
    const args = [...proposeScope, "--cleanup-inputs"];
    const interrupted = completeWithFailure(project, failure, args);
    assert.equal(interrupted.status, 1);
    if (failure === "complete-write-scope") {
      const out = JSON.parse(interrupted.stdout);
      assert.equal(out.verification.valid, false);
      assert.equal(out.verification.execution_gate.valid, true);
      assert.equal(out.receipt.approval_id, project.approvalId);
      assert.match(out.scope_proposal.error, /injected failure.*record-scope/);
      assert.deepEqual(out.cleaned_inputs, []);
    } else assert.match(interrupted.stderr, /injected failure.*preserved evidence/);
    const autoRetry = complete(project, [...autoConfirmScope, "--cleanup-inputs"]);
    assert.equal(autoRetry.status, 1, autoRetry.stderr + autoRetry.stdout);
    const auto = JSON.parse(autoRetry.stdout);
    assert.equal(auto.scope_proposal.valid, false);
    assert.match(auto.scope_proposal.error, /receipt output.*record-scope/);
    assert.deepEqual(auto.cleaned_inputs, []);
    assert.equal(await readFile(manifestPath, "utf8"), before);
    const retry = complete(project, args);
    assert.equal(retry.status, 1, retry.stdout);
    const out = JSON.parse(retry.stdout);
    assert.match(out.scope_proposal.error, /receipt output.*record-scope/);
    assert.deepEqual(out.cleaned_inputs, []);
    assert.equal(await readFile(manifestPath, "utf8"), before);
    assert.equal(await readFile(path.join(projectRoot, project.contentFile), "utf8"), project.output);
    assert.equal(await readFile(path.join(projectRoot, project.files[0].path), "utf8"), project.output);
    const scope = manifest.current_scope;
    const recovery = scopeCommand(project, ["--status", "proposed", "--description", scope.description,
      ...scope.files.flatMap((file) => ["--file", file.path]), "--exclude", scope.excluded_files[0]]);
    assert.equal(recovery.status, 0, recovery.stderr);
    const recovered = complete(project, args);
    assert.equal(recovered.status, 0, recovered.stderr + recovered.stdout);
    assert.equal(JSON.parse(recovered.stdout).already_recorded, true);
    assert.deepEqual(JSON.parse(await readFile(indexPath, "utf8")).executions, [out.receipt]);
  }
});

test("complete-write --verify alone reports stale hashes even on an eligible revision; retry cannot retrofit a proposal", async (t) => {
  const project = await revisionFixture(t);
  const before = await readFile(project.manifestPath, "utf8");
  const first = complete(project, ["--verify"]);
  assert.equal(first.status, 1, first.stdout);
  const out = JSON.parse(first.stdout);
  assert.equal(out.verification.validation.valid, false);
  assert.equal(out.verification.execution_gate.valid, true);
  assert.equal(Object.hasOwn(out, "scope_proposal"), false);
  const retry = complete(project, proposeScope);
  assert.equal(retry.status, 1, retry.stdout);
  const repeated = JSON.parse(retry.stdout);
  assert.equal(repeated.scope_proposal.valid, false);
  assert.deepEqual(repeated.receipt, out.receipt);
  assert.equal(await readFile(project.manifestPath, "utf8"), before);
});

test("complete-write retains temporary inputs when --verify fails without a scope proposal", async (t) => {
  const project = await revisionFixture(t);
  const batch = await readFile(project.batchPath);
  const result = complete(project, ["--verify", "--cleanup-inputs", "--json"]);
  assert.equal(result.status, 1, result.stdout);
  const out = JSON.parse(result.stdout);
  assert.equal(out.receipt.approval_id, "EDIT-001");
  assert.equal(out.verification.valid, false);
  assert.deepEqual(out.cleaned_inputs, []);
  assert.deepEqual(await readFile(project.batchPath), batch);
  assert.equal(await readFile(path.join(project.projectRoot, project.contentFile), "utf8"), project.output);
});

test("complete-write --verify exits 1 while printing complete JSON on post-write validation failure", async (t) => {
  const project = await publicationFixture(t);
  const result = complete(project, ["--verify"]);
  assert.equal(result.status, 1, result.stdout);
  const out = JSON.parse(result.stdout);
  assert.equal(out.already_recorded, false);
  assert.equal(out.unverified_count, 0);
  assert.equal(out.receipt.approval_id, "EDIT-001");
  assert.equal(out.verification.valid, false);
  assert.equal(out.verification.validation.valid, false);
  const scopeCheck = out.verification.validation.checks.find((check) => check.path === "scope");
  assert.ok(scopeCheck);
  assert.equal(scopeCheck.valid, false);
  assert.ok(
    scopeCheck.errors.some((error) => /manuscript content changed since the scope was recorded/.test(error.message)),
    JSON.stringify(scopeCheck.errors),
  );
  assert.deepEqual(out.verification.execution_gate, {
    valid: true,
    scope_id: scopeId,
    required: 1,
    executed: 1,
    unverified_count: 0,
    unverified: [],
  });
  assert.equal(await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8"), project.output);
});

test("complete-write --verify exits 1 while printing complete JSON on strict execution-gate failure", async (t) => {
  const project = await fixture(t, { approvals: false });
  const trackerPath = path.join(project.projectRoot, project.manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      approvalTable,
      `${approvalTable}\n| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Publish baseline. | ${timestamp} |`,
    ),
  );
  const baselineText = "# Draft Baseline\n";
  const { createHash } = await import("node:crypto");
  const baselineHash = createHash("sha256").update(baselineText).digest("hex");
  const batchPath = path.join(project.projectRoot, "baseline-batch.json");
  await writeFile(batchPath, JSON.stringify({
    files: [{
      path: "draft-baseline.md",
      action: "create",
      input_sha256: null,
      output_sha256: baselineHash,
      content: baselineText,
    }],
  }, null, 2));

  const backed = run([
    "record-backup", "--manifest", project.manifestPath,
    "--operation", "draft-baseline", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", batchPath,
    "--recorded-at", timestamp,
  ]);
  assert.equal(backed.status, 0, backed.stderr);

  const first = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "draft-baseline", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", batchPath,
    "--recorded-at", timestamp,
  ]);
  assert.equal(first.status, 0, first.stderr);

  const updatedTracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    updatedTracker.replace(
      `| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Publish baseline. | ${timestamp} |`,
      [
        `| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Publish baseline. | ${timestamp} |`,
        `| EDIT-002 | edit | story-bible | ${scopeId} | \`story-bible.md\` | approved | Pending unverified edit. | ${timestamp} |`,
      ].join("\n"),
    ),
  );

  const verified = run([
    "complete-write", "--manifest", project.manifestPath,
    "--operation", "draft-baseline", "--scope-id", scopeId,
    "--approval-id", "EDIT-001", "--batch", batchPath,
    "--recorded-at", timestamp, "--verify",
  ]);
  assert.equal(verified.status, 1, verified.stdout);
  const out = JSON.parse(verified.stdout);
  assert.equal(out.already_recorded, true);
  assert.equal(out.verification.valid, false);
  assert.equal(out.verification.validation.valid, true);
  assert.equal(out.verification.execution_gate.valid, false);
  assert.equal(out.verification.execution_gate.scope_id, scopeId);
  assert.equal(out.verification.execution_gate.required, 2);
  assert.equal(out.verification.execution_gate.executed, 1);
  assert.equal(out.verification.execution_gate.unverified_count, 1);
  assert.deepEqual(
    out.verification.execution_gate.unverified.map((entry) => entry.approval_id),
    ["EDIT-002"],
  );
});

test("a legacy staged baseline batch can finish with an exact approval, backup and verified receipt", async (t) => {
  const project = await fixture(t, { approvals: false });
  const proposalRel = "reports/draft-baseline/proposal.md";
  const proposalPath = path.join(project.projectRoot, proposalRel);
  await mkdir(path.dirname(proposalPath), { recursive: true });
  const inputVersions = project.manifest.current_scope.files
    .map((file) => `${file.path} sha256:${file.sha256}`)
    .join("; ");
  const proposalMarkdown = [
    "# Draft Baseline",
    "",
    "- Status: proposed",
    `- Scope ID: ${scopeId}`,
    `- Input versions: ${inputVersions}`,
    "- Updated at: 2026-12-12T16:00:00Z",
    "",
    "## Observed in the text",
    "",
    "### Premise and current conflict",
    "",
    "- [O-001] The log records 23:10. (`manuscript/chapter-01.md:3`，「At 23:10」)",
    "",
    "### Principal characters and current choices",
    "",
    "### Current arc trends",
    "",
    "### World facts and timeline constraints",
    "",
    "### Chapter order and manuscript events",
    "",
    "## Inferred from the text",
    "",
    "| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |",
    "|---|---|---|---|---|",
    "",
    "## Unknown or unwritten",
    "",
    "| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |",
    "|---|---|---|---|",
    "",
    "## Source-fidelity review",
    "",
    "| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |",
    "|---|---|---|---|---|",
    "| O-001 | — | — | keep | — |",
    "",
    "## Open questions and scope notes",
    "",
    "- Single baseline for the confirmed example scope.",
    "",
    "## Author confirmation and revision history",
    "",
  ].join("\n");
  await writeFile(proposalPath, proposalMarkdown, "utf8");

  const staged = {
    approval_id: "EDIT-001",
    target: "draft-baseline.md",
    content_file: ".author-toolkit/.tmp/legacy-baseline.md",
    batch_file: ".author-toolkit/.tmp/legacy-batch.json",
  };
  await mkdir(path.join(project.projectRoot, ".author-toolkit", ".tmp"), { recursive: true });
  const confirmed = proposalMarkdown.replace("Status: proposed", "Status: confirmed")
    .replace("16:00:00Z", "17:00:00Z") + "\n- 2026-12-12T17:00:00Z (EDIT-001): Author confirmed draft baseline end-to-end.\n";
  await writeFile(path.join(project.projectRoot, staged.content_file), confirmed);
  await writeFile(path.join(project.projectRoot, staged.batch_file), JSON.stringify({
    files: [{ path: staged.target, action: "create", input_sha256: null, content_file: staged.content_file }],
  }));

  const tmpSessionNoteRel = ".author-toolkit/.tmp/draft-baseline-session.md";
  await writeFile(
    path.join(project.projectRoot, tmpSessionNoteRel),
    "# Draft Baseline Session\n\n- Next action: Approve and publish the confirmed baseline.\n",
    "utf8",
  );

  const pendingRes = spawnSync(
    process.execPath,
    [
      path.join(root, "scripts", "set-pending.mjs"),
      "--project-root", project.projectRoot,
      "--operation", "draft-baseline",
      "--status", "awaiting_author",
      "--scope-id", scopeId,
      "--reason", `Staged confirmed baseline at ${staged.content_file} and batch at ${staged.batch_file}; awaiting approval ${staged.approval_id}.`,
      "--artifact", proposalRel,
      "--session-note-file", tmpSessionNoteRel,
      "--cleanup-inputs",
      "--updated-at", "2026-12-12T17:01:00Z",
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(pendingRes.status, 0, pendingRes.stderr);
  const pendingOut = JSON.parse(pendingRes.stdout);
  assert.equal(pendingOut.valid, true);
  assert.deepEqual(pendingOut.pending_action.artifacts, [
    proposalRel,
    "sessions/2026-12-12T170100Z_draft-baseline.md",
  ]);
  assert.deepEqual(pendingOut.cleaned_inputs, [tmpSessionNoteRel]);
  await assert.rejects(readFile(path.join(project.projectRoot, tmpSessionNoteRel), "utf8"), { code: "ENOENT" });

  const approvalRes = run([
    "record-approval",
    "--manifest", project.manifestPath,
    "--approval-id", staged.approval_id,
    "--type", "edit",
    "--operation", "draft-baseline",
    "--scope-id", scopeId,
    "--path", staged.target,
    "--reason", "Author confirmed draft baseline end-to-end.",
    "--updated-at", "2026-12-12T17:02:00Z",
  ]);
  assert.equal(approvalRes.status, 0, approvalRes.stderr);

  const backupRes = run([
    "record-backup",
    "--manifest", project.manifestPath,
    "--operation", "draft-baseline",
    "--scope-id", scopeId,
    "--approval-id", staged.approval_id,
    "--batch", staged.batch_file,
    "--recorded-at", "2026-12-12T17:03:00Z",
  ]);
  assert.equal(backupRes.status, 0, backupRes.stderr);

  const completeRes = run([
    "complete-write",
    "--manifest", project.manifestPath,
    "--operation", "draft-baseline",
    "--scope-id", scopeId,
    "--approval-id", staged.approval_id,
    "--batch", staged.batch_file,
    "--recorded-at", "2026-12-12T17:04:00Z",
    "--cleanup-inputs",
    "--verify",
  ]);
  assert.equal(completeRes.status, 0, `${completeRes.stderr}\n${completeRes.stdout}`);
  const completeOut = JSON.parse(completeRes.stdout);
  assert.equal(completeOut.already_recorded, false);
  assert.equal(completeOut.unverified_count, 0);
  assert.deepEqual(completeOut.cleaned_inputs, [staged.batch_file, staged.content_file]);
  await assert.rejects(readFile(path.join(project.projectRoot, staged.batch_file), "utf8"), { code: "ENOENT" });
  await assert.rejects(readFile(path.join(project.projectRoot, staged.content_file), "utf8"), { code: "ENOENT" });
  assert.equal(completeOut.verification.valid, true);
  assert.equal(completeOut.verification.validation.valid, true);
  assert.ok(completeOut.verification.validation.checks.every((check) => check.valid));
  assert.equal(completeOut.verification.execution_gate.valid, true);
  assert.equal(completeOut.verification.execution_gate.unverified_count, 0);

  const publishedBaseline = await readFile(path.join(project.projectRoot, staged.target), "utf8");
  assert.match(publishedBaseline, /^- Status: confirmed$/m);
  assert.match(publishedBaseline, new RegExp(`2026-12-12T17:00:00Z \\(${staged.approval_id}\\): Author confirmed draft baseline end-to-end\\.`));
});
