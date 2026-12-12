import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  APPROVAL_STATUSES,
  parseApprovalsMarkdown,
  prepareApprovalRecord,
  recordApproval,
  recordApprovalInMarkdown,
  trackerApprovalsTable,
  validateTrackerV3Markdown,
} from "../scripts/lib/index.mjs";
import { exampleRoot, readTracker, root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "writes.mjs");
const timestamp = "2026-12-12T00:00:00Z";

function run(args) {
  return spawnSync(process.execPath, [tool, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: undefined },
  });
}

async function fixture(t, { customPaths = true } = {}) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "approval-records-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectRoot = path.join(directory, "project");
  if (!customPaths) {
    await cp(exampleRoot("en"), projectRoot, { recursive: true });
    const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const trackerFile = path.join(projectRoot, manifest.paths.audit_tracker);
    return { directory: projectRoot, manifest, manifestPath, trackerFile };
  }
  await mkdir(path.join(projectRoot, ".author-toolkit"), { recursive: true });
  await mkdir(path.join(projectRoot, "evidence", "structure"), { recursive: true });
  await mkdir(path.join(projectRoot, "state"), { recursive: true });
  const reportText = await readFile(
    path.join(exampleRoot("en"), "reports", "structure", "2026-01-17_structure.md"),
    "utf8",
  );
  await writeFile(path.join(projectRoot, "evidence", "structure", "old.md"), reportText, "utf8");
  const manifest = JSON.parse(
    await readFile(path.join(root, "skills", "author-project", "assets", "project-template.json"), "utf8"),
  );
  manifest.created_at = "2026-11-09T00:00:00Z";
  manifest.updated_at = manifest.created_at;
  manifest.language = "en";
  manifest.paths.audit_tracker = "state/custom-tracker.md";
  manifest.paths.reports = "evidence";
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  const trackerFile = path.join(projectRoot, "state", "custom-tracker.md");
  const tracker = (await readTracker()).replaceAll(
    "`reports/structure/2026-01-17_structure.md`",
    "`evidence/structure/old.md`",
  );
  await writeFile(trackerFile, tracker, "utf8");
  return { directory: projectRoot, manifest, manifestPath, trackerFile };
}

function approvalArgs(manifestPath, overrides = {}) {
  const args = ["record-approval", "--manifest", manifestPath];
  if (overrides.approvalId !== null) args.push("--approval-id", overrides.approvalId ?? "EDIT-001");
  if (overrides.type !== null) args.push("--type", overrides.type ?? "edit");
  if (overrides.operation !== null) args.push("--operation", overrides.operation ?? "chapter-revision");
  if (overrides.scopeId !== null) args.push("--scope-id", overrides.scopeId ?? "scope-example-revision");
  const paths = overrides.paths === null ? [] : (overrides.paths ?? ["manuscript/chapter-01.md"]);
  for (const file of paths) args.push("--path", file);
  if (overrides.reason !== null) {
    args.push("--reason", overrides.reason ?? "Author approved the exact chapter revision batch.");
  }
  if (overrides.status !== undefined) args.push("--status", overrides.status);
  for (const id of overrides.supersede ?? []) args.push("--supersede", id);
  if (overrides.updatedAt !== undefined) args.push("--updated-at", overrides.updatedAt);
  if (overrides.extra) args.push(...overrides.extra);
  return args;
}

test("record-approval appends one approval row and preserves every other line byte-identically", async (t) => {
  const { directory, manifestPath, trackerFile } = await fixture(t);
  const before = await readFile(trackerFile, "utf8");
  const manifestBefore = await readFile(manifestPath, "utf8");

  const result = run(approvalArgs(manifestPath, { updatedAt: timestamp }));
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output), [
    "approval_id",
    "type",
    "operation",
    "scope_id",
    "paths",
    "status",
    "reason",
    "updated",
    "superseded",
  ]);
  assert.deepEqual(output, {
    approval_id: "EDIT-001",
    type: "edit",
    operation: "chapter-revision",
    scope_id: "scope-example-revision",
    paths: ["manuscript/chapter-01.md"],
    status: "approved",
    reason: "Author approved the exact chapter revision batch.",
    updated: timestamp,
    superseded: [],
  });

  const after = await readFile(trackerFile, "utf8");
  const expectedRow = `| EDIT-001 | edit | chapter-revision | scope-example-revision | \`manuscript/chapter-01.md\` | approved | Author approved the exact chapter revision batch. | ${timestamp} |`;
  const separator = "|---|---|---|---|---|---|---|---|";
  const lastSeparator = before.lastIndexOf(separator, before.indexOf("## Open questions"));
  assert.ok(lastSeparator > 0);
  const expectedAfter = `${before.slice(0, lastSeparator + separator.length)}\n${expectedRow}${before.slice(lastSeparator + separator.length)}`;
  assert.equal(after, expectedAfter);

  const validation = await validateTrackerV3Markdown(after, directory);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.equal(await readFile(manifestPath, "utf8"), manifestBefore);
  assert.deepEqual(await readdir(path.dirname(trackerFile)), ["custom-tracker.md"]);
  for (const artifact of ["PROJECT_STATE.md", "evidence/review_brief.md"]) {
    await assert.rejects(access(path.join(directory, artifact)), `${artifact} must not be created`);
  }
});

test("record-approval accepts every approval status and defaults the timestamp", async (t) => {
  for (const status of APPROVAL_STATUSES) {
    const { manifestPath, trackerFile } = await fixture(t);
    const result = run(approvalArgs(manifestPath, {
      status,
      reason: `Author recorded ${status}.`,
    }));
    assert.equal(result.status, 0, `${status}: ${result.stderr}`);
    const output = JSON.parse(result.stdout);
    assert.equal(output.status, status);
    assert.match(output.updated, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const parsed = parseApprovalsMarkdown(await readFile(trackerFile, "utf8"));
    assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
    assert.equal(parsed.approvals.length, 1);
    assert.equal(parsed.approvals[0].status, status);
    assert.equal(parsed.approvals[0].updated, output.updated);
  }
});

test("record-approval round-trips multiple special-character paths through the tracker", async (t) => {
  const { directory, manifestPath, trackerFile } = await fixture(t);
  const paths = [
    "manuscript/a,b.md",
    "manuscript/a|b.md",
    "manuscript/a`b.md",
    "`edge.md`",
  ];
  const result = run(approvalArgs(manifestPath, { paths, updatedAt: timestamp }));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).paths, paths);

  const after = await readFile(trackerFile, "utf8");
  const parsed = parseApprovalsMarkdown(after);
  assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
  assert.deepEqual(parsed.approvals[0].paths, paths);
  const validation = await validateTrackerV3Markdown(after, directory);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
});

test("record-approval supersedes existing rows while changing only their Status and Updated cells", async (t) => {
  const { directory, manifestPath, trackerFile } = await fixture(t);
  const first = run(approvalArgs(manifestPath, {
    approvalId: "EDIT-001",
    paths: ["manuscript/a|b.md", "manuscript/a,b.md"],
    reason: "First batch | `details`.",
    updatedAt: "2026-12-10T00:00:00Z",
  }));
  assert.equal(first.status, 0, first.stderr);
  const second = run(approvalArgs(manifestPath, {
    approvalId: "EDIT-002",
    paths: ["manuscript/chapter-02.md"],
    status: "deferred",
    reason: "Second batch.",
    updatedAt: "2026-12-11T00:00:00Z",
  }));
  assert.equal(second.status, 0, second.stderr);

  const beforeSupersede = await readFile(trackerFile, "utf8");
  const third = run(approvalArgs(manifestPath, {
    approvalId: "EDIT-003",
    paths: ["manuscript/chapter-01.md", "manuscript/chapter-02.md"],
    reason: "Combined replacement batch.",
    supersede: ["EDIT-001", "EDIT-002"],
    updatedAt: timestamp,
  }));
  assert.equal(third.status, 0, third.stderr);
  const output = JSON.parse(third.stdout);
  assert.deepEqual(output.superseded, ["EDIT-001", "EDIT-002"]);

  const after = await readFile(trackerFile, "utf8");
  const beforeLines = beforeSupersede.split("\n");
  const afterLines = after.split("\n");
  assert.equal(afterLines.length, beforeLines.length + 1);

  const parsed = parseApprovalsMarkdown(after);
  assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
  assert.deepEqual(
    parsed.approvals.map((row) => ({ id: row.id, status: row.status, updated: row.updated, paths: row.paths, reason: row.reason })),
    [
      {
        id: "EDIT-001",
        status: "superseded",
        updated: timestamp,
        paths: ["manuscript/a|b.md", "manuscript/a,b.md"],
        reason: "First batch | `details`.",
      },
      {
        id: "EDIT-002",
        status: "superseded",
        updated: timestamp,
        paths: ["manuscript/chapter-02.md"],
        reason: "Second batch.",
      },
      {
        id: "EDIT-003",
        status: "approved",
        updated: timestamp,
        paths: ["manuscript/chapter-01.md", "manuscript/chapter-02.md"],
        reason: "Combined replacement batch.",
      },
    ],
  );
  const validation = await validateTrackerV3Markdown(after, directory);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
});

test("record-approval rejects malformed arguments with exit 2 before reading project state", async (t) => {
  const { manifestPath, trackerFile } = await fixture(t);
  const before = await readFile(trackerFile, "utf8");
  const missingManifest = path.join(path.dirname(manifestPath), "does-not-exist.json");

  const attempts = [
    ["record-approval", "--approval-id", "EDIT-001"],
    approvalArgs(missingManifest, { approvalId: null }),
    approvalArgs(missingManifest, { approvalId: "edit-001" }),
    approvalArgs(missingManifest, { approvalId: "EDIT-01" }),
    approvalArgs(missingManifest, { type: null }),
    approvalArgs(missingManifest, { type: "   " }),
    approvalArgs(missingManifest, { operation: null }),
    approvalArgs(missingManifest, { operation: "   " }),
    approvalArgs(missingManifest, { scopeId: null }),
    approvalArgs(missingManifest, { scopeId: "   " }),
    approvalArgs(missingManifest, { paths: null }),
    approvalArgs(missingManifest, { paths: ["/abs/chapter-01.md"] }),
    approvalArgs(missingManifest, { paths: ["../escape.md"] }),
    approvalArgs(missingManifest, { paths: ["manuscript\\chapter-01.md"] }),
    approvalArgs(missingManifest, { paths: ["manuscript/chapter-01.md", "manuscript/chapter-01.md"] }),
    approvalArgs(missingManifest, { reason: null }),
    approvalArgs(missingManifest, { reason: "   " }),
    approvalArgs(missingManifest, { reason: "Line one.\nLine two." }),
    approvalArgs(missingManifest, { reason: "Unclosed `code\\" }),
    approvalArgs(missingManifest, { type: "edit\nline" }),
    approvalArgs(missingManifest, { status: "APPROVED" }),
    approvalArgs(missingManifest, { status: "executed" }),
    approvalArgs(missingManifest, { supersede: ["edit-001"] }),
    approvalArgs(missingManifest, { supersede: ["EDIT-001"] }),
    approvalArgs(missingManifest, { supersede: ["EDIT-000", "EDIT-000"] }),
    approvalArgs(missingManifest, { updatedAt: "not-a-timestamp" }),
    approvalArgs(missingManifest, { extra: ["--recorded-at", timestamp] }),
    approvalArgs(missingManifest, { extra: ["--batch", "batch.json"] }),
    approvalArgs(missingManifest, { extra: ["--backup-id", "backup-1"] }),
    approvalArgs(missingManifest, { extra: ["--commit", "commit.json"] }),
    approvalArgs(missingManifest, { extra: ["--evidence", "evidence.json"] }),
    approvalArgs(missingManifest, { extra: ["--write"] }),
    approvalArgs(missingManifest, { extra: ["--explain"] }),
    approvalArgs(missingManifest, { extra: ["--status", "approved", "--status", "deferred"] }),
    approvalArgs(missingManifest, { extra: ["--unknown", "value"] }),
    ["record-backup", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", "s1", "--approval-id", "EDIT-001", "--batch", "b.json", "--type", "edit"],
    ["complete-write", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", "s1", "--approval-id", "EDIT-001", "--batch", "b.json", "--reason", "nope"],
    ["record-execution", "--manifest", missingManifest, "--evidence", "e.json", "--status", "approved"],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "e.json", "--supersede", "EDIT-001"],
    ["check-index", "--manifest", missingManifest, "--explain", "--updated-at", timestamp],
    ["record-backup", "--manifest", missingManifest, "--operation", "chapter-revision", "--scope-id", "s1", "--approval-id", "EDIT-001", "--batch", "b.json", "--path", "manuscript/1.md"],
  ];

  for (const args of attempts) {
    const result = run(args);
    assert.equal(result.status, 2, `${args.join(" ")}: status=${result.status} stderr=${result.stderr}`);
  }
  assert.equal(await readFile(trackerFile, "utf8"), before);
});

test("record-approval reports state, validation, lock, and concurrency failures with exit 1", async (t) => {
  const { directory, manifest, manifestPath, trackerFile } = await fixture(t);

  const first = run(approvalArgs(manifestPath, { approvalId: "EDIT-001", updatedAt: timestamp }));
  assert.equal(first.status, 0, first.stderr);
  const afterFirst = await readFile(trackerFile, "utf8");

  const duplicate = run(approvalArgs(manifestPath, { approvalId: "EDIT-001", updatedAt: timestamp }));
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /approval ID already exists: EDIT-001/);
  assert.equal(await readFile(trackerFile, "utf8"), afterFirst);

  const missingSupersede = run(approvalArgs(manifestPath, {
    approvalId: "EDIT-002",
    supersede: ["EDIT-999"],
    updatedAt: timestamp,
  }));
  assert.equal(missingSupersede.status, 1);
  assert.match(missingSupersede.stderr, /approval EDIT-999 to supersede is not in the Approvals table/);
  assert.equal(await readFile(trackerFile, "utf8"), afterFirst);

  const invalidTracker = afterFirst.replace(
    "| full | 2026-01-17T18:00:00Z | Handwritten fixture;",
    "| full | not-a-time | Handwritten fixture;",
  );
  await writeFile(trackerFile, invalidTracker, "utf8");
  const badTracker = run(approvalArgs(manifestPath, { approvalId: "EDIT-002", updatedAt: timestamp }));
  assert.equal(badTracker.status, 1);
  assert.match(badTracker.stderr, /run at must be a valid timestamp/);
  assert.equal(await readFile(trackerFile, "utf8"), invalidTracker);

  await writeFile(trackerFile, afterFirst, "utf8");
  const invalidManifest = path.join(directory, ".author-toolkit", "invalid.json");
  await writeFile(invalidManifest, JSON.stringify({ ...manifest, schema_version: "3.0.0" }), "utf8");
  const badManifest = run(approvalArgs(invalidManifest, { approvalId: "EDIT-002", updatedAt: timestamp }));
  assert.equal(badManifest.status, 1);
  assert.match(badManifest.stderr, /record-approval requires a valid v3\.1 project manifest/);

  await rm(trackerFile);
  const missingTracker = run(approvalArgs(manifestPath, { approvalId: "EDIT-002", updatedAt: timestamp }));
  assert.equal(missingTracker.status, 1);
  assert.deepEqual(await readdir(path.dirname(trackerFile)), []);
  await writeFile(trackerFile, afterFirst, "utf8");

  const backups = path.join(directory, manifest.paths.backups);
  await mkdir(backups, { recursive: true });
  await writeFile(path.join(backups, ".writes.lock"), "other-process\n", "utf8");
  const locked = run(approvalArgs(manifestPath, { approvalId: "EDIT-002", updatedAt: timestamp }));
  assert.equal(locked.status, 1);
  assert.match(locked.stderr, /another project write is active/);
  assert.equal(await readFile(trackerFile, "utf8"), afterFirst);
  await rm(path.join(backups, ".writes.lock"), { force: true });

  await assert.rejects(
    recordApproval({
      manifest: manifestPath,
      approvalId: "EDIT-002",
      type: "edit",
      operation: "chapter-revision",
      scopeId: "scope-example-revision",
      paths: ["manuscript/chapter-01.md"],
      reason: "Concurrent test.",
      updatedAt: timestamp,
    }, { ...manifest, updated_at: "2026-12-13T00:00:00Z" }),
    /project manifest changed before approval recording/,
  );
  assert.equal(await readFile(trackerFile, "utf8"), afterFirst);
  assert.deepEqual(await readdir(path.dirname(trackerFile)), ["custom-tracker.md"]);
});

test("recordApprovalInMarkdown resolves columns by header, handles CRLF and no trailing newline", () => {
  const tracker = [
    "## Approvals",
    "",
    "| Updated | Status | Reason | Paths | Scope ID | Operation | Type | Approval ID |",
    "|---|---|---|---|---|---|---|---|",
    "| 2026-11-01T00:00:00Z | approved | 保留 | `manuscript/a\\|b.md` | scope-1 | chapter-revision | edit | EDIT-001 |",
  ].join("\r\n");

  const table = trackerApprovalsTable(tracker);
  assert.equal(table.error, null);
  assert.equal(table.columns.id, 7);
  assert.equal(table.columns.status, 1);
  assert.equal(table.columns.updated, 0);
  assert.equal(table.rows.length, 1);

  const result = recordApprovalInMarkdown(tracker, {
    approvalId: "EDIT-002",
    type: "edit",
    operation: "chapter-revision",
    scopeId: "scope-1",
    paths: ["manuscript/chapter-01.md"],
    status: "approved",
    reason: "保留 | 管道与 `代码`。",
    supersede: ["EDIT-001"],
    updatedAt: timestamp,
  });

  assert.deepEqual(result.superseded, ["EDIT-001"]);
  assert.equal(
    result.markdown,
    [
      "## Approvals",
      "",
      "| Updated | Status | Reason | Paths | Scope ID | Operation | Type | Approval ID |",
      "|---|---|---|---|---|---|---|---|",
      `| ${timestamp} | superseded | 保留 | \`manuscript/a\\|b.md\` | scope-1 | chapter-revision | edit | EDIT-001 |`,
      `| ${timestamp} | approved | \`\`保留 | 管道与 \`代码\`。\`\` | \`manuscript/chapter-01.md\` | scope-1 | chapter-revision | edit | EDIT-002 |`,
    ].join("\r\n"),
  );
  const parsed = parseApprovalsMarkdown(result.markdown);
  assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.approvals[0].status, "superseded");
  assert.equal(parsed.approvals[0].reason, "保留");
  assert.deepEqual(parsed.approvals[0].paths, ["manuscript/a|b.md"]);
  assert.equal(parsed.approvals[1].id, "EDIT-002");
  assert.equal(parsed.approvals[1].reason, "保留 | 管道与 `代码`。");
});

test("record-approval integrates directly with record-backup and complete-write", async (t) => {
  const { directory, manifestPath } = await fixture(t, { customPaths: false });
  const original = await readFile(path.join(directory, "manuscript/chapter-01.md"));
  const inputHash = createHash("sha256").update(original).digest("hex");
  const revised = "Revised via recorded approval.\n";
  const outputHash = createHash("sha256").update(revised).digest("hex");

  const approved = run(approvalArgs(manifestPath, {
    approvalId: "EDIT-001",
    type: "edit",
    operation: "chapter-revision",
    scopeId: "scope-example-revision",
    paths: ["manuscript/chapter-01.md"],
    reason: `Author approved exact batch; action=modify; input_sha256=${inputHash}.`,
    updatedAt: timestamp,
  }));
  assert.equal(approved.status, 0, approved.stderr);

  const backupBatch = path.join(directory, "backup.json");
  await writeFile(backupBatch, JSON.stringify({
    files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: inputHash }],
  }));
  const backed = run([
    "record-backup", "--manifest", manifestPath,
    "--operation", "chapter-revision", "--scope-id", "scope-example-revision",
    "--approval-id", "EDIT-001", "--batch", backupBatch, "--recorded-at", timestamp,
  ]);
  assert.equal(backed.status, 0, backed.stderr);

  const pubBatch = path.join(directory, "pub.json");
  await writeFile(pubBatch, JSON.stringify({
    files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: inputHash, output_sha256: outputHash, content: revised }],
  }));
  const completed = run([
    "complete-write", "--manifest", manifestPath,
    "--operation", "chapter-revision", "--scope-id", "scope-example-revision",
    "--approval-id", "EDIT-001", "--batch", pubBatch, "--recorded-at", timestamp,
  ]);
  assert.equal(completed.status, 0, completed.stderr);
  assert.equal(JSON.parse(completed.stdout).unverified_count, 0);
  assert.equal(await readFile(path.join(directory, "manuscript/chapter-01.md"), "utf8"), revised);
});

test("prepareApprovalRecord validates argument shapes without touching disk", () => {
  const prepared = prepareApprovalRecord({
    approvalId: "EDIT-001",
    type: "  edit  ",
    operation: " chapter-revision ",
    scopeId: " scope-1 ",
    paths: ["manuscript/chapter-01.md"],
    reason: "  Approved.  ",
    updatedAt: timestamp,
  });
  assert.deepEqual(prepared, {
    approvalId: "EDIT-001",
    type: "edit",
    operation: "chapter-revision",
    scopeId: "scope-1",
    paths: ["manuscript/chapter-01.md"],
    status: "approved",
    reason: "Approved.",
    updated: timestamp,
    supersede: [],
  });
  assert.match(
    prepareApprovalRecord({
      approvalId: "EDIT-001",
      type: "edit",
      operation: "chapter-revision",
      scopeId: "scope-1",
      paths: ["manuscript/chapter-01.md"],
      reason: "Approved.",
    }).updated,
    /^\d{4}-\d{2}-\d{2}T/,
  );
  const help = run(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /writes\.mjs record-approval --manifest FILE --approval-id ID/);
  assert.match(help.stdout, /--supersede ID/);
});
