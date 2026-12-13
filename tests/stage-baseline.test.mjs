import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  prepareStageBaseline,
  stageBaseline,
  validateDraftBaselineWithProject,
} from "../scripts/lib/index.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const writesCli = path.join(root, "scripts", "writes.mjs");
const validateCli = path.join(root, "scripts", "validate.mjs");
const scopeId = "scope-example-revision";
const timestamp = "2026-12-12T17:13:14Z";
const proposalRel = "reports/draft-baseline/proposal.md";

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function runWrites(args) {
  return spawnSync(process.execPath, [writesCli, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, AUTHOR_TOOLKIT_TEST_FAILURE: undefined },
  });
}

function runValidate(args) {
  return spawnSync(process.execPath, [validateCli, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

function buildProposal(manifest, overrides = {}) {
  const files = manifest.current_scope.files;
  const inputVersions = overrides.inputVersions ?? files.map((file) => `${file.path} sha256:${file.sha256}`).join("; ");
  const headerLines = overrides.headerLines ?? [
    `- Status: ${overrides.status ?? "proposed"}`,
    `- Scope ID: ${overrides.scopeId ?? manifest.current_scope.scope_id}`,
    `- Input versions: ${inputVersions}`,
    `- Updated at: ${overrides.updatedAt ?? "2026-12-12T16:00:00Z"}`,
  ];
  const observed = overrides.observed ?? [
    "- [O-001] The log records 23:10. (`manuscript/chapter-01.md:3`，「At 23:10」)",
    "- [O-002] Ning Lin did not hear the footsteps. (`manuscript/chapter-01.md:5`，「Ning Lin did not hear」)",
  ];
  const review = overrides.review ?? [
    "| O-001 | — | — | keep | — |",
    "| O-002 | — | — | keep | — |",
  ];
  const historyBody = overrides.historyBody ?? "";
  const trailingSection = overrides.trailingSection ?? "";
  const includeHistory = overrides.includeHistory ?? true;
  const eol = overrides.eol ?? "\n";
  const parts = [
    "# Draft Baseline",
    "",
    ...headerLines,
    "",
    "## Observed in the text",
    "",
    "### Premise and current conflict",
    "",
    ...observed,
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
    ...review,
    "",
    "## Open questions and scope notes",
    "",
    "- Single baseline for the confirmed example scope.",
  ];
  if (includeHistory) {
    parts.push("", "## Author confirmation and revision history");
    if (historyBody) parts.push("", historyBody);
  }
  if (trailingSection) {
    parts.push("", trailingSection);
  }
  return `${parts.join(eol)}${overrides.noTrailingNewline ? "" : eol}`;
}

async function fixture(t, proposalOverrides = {}) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const tempDir = await mkdtemp(path.join(root, ".test-output", "stage-baseline-"));
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  const projectRoot = path.join(tempDir, "project");
  await cp(exampleRoot("en"), projectRoot, { recursive: true });
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const proposalPath = path.join(projectRoot, proposalRel);
  await mkdir(path.dirname(proposalPath), { recursive: true });
  const proposalMarkdown = buildProposal(manifest, proposalOverrides);
  await writeFile(proposalPath, proposalMarkdown, "utf8");
  return {
    tempDir,
    projectRoot,
    manifestPath,
    manifest,
    trackerPath,
    proposalPath,
    proposalMarkdown,
  };
}

test("writes --help documents stage-baseline and prepareStageBaseline validates without disk access", () => {
  const help = runWrites(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /writes\.mjs stage-baseline --manifest FILE --proposal PATH/);
  assert.match(help.stdout, /--confirmation TEXT \[--target PATH\] \[--approval-id ID\] \[--updated-at TIMESTAMP\]/);
  assert.match(help.stdout, /\[--content-out PATH\] \[--batch-out PATH\]/);
  assert.match(help.stdout, /Omitting --approval-id allocates the next unused EDIT-NNN ID/);
  assert.match(help.stdout, /omitting\s+--updated-at uses the current UTC timestamp/);
  assert.match(help.stdout, /"- <updated_at> \(<approval_id>\): <confirmation>"/);
  assert.match(help.stdout, /do not repeat the\s+timestamp or approval ID in --confirmation/);

  const prepared = prepareStageBaseline({
    proposal: "./reports/draft-baseline/proposal.md",
    confirmation: "  Author confirmed baseline with no edits.  ",
    updatedAt: timestamp,
  });
  assert.deepEqual(prepared, {
    proposal: "reports/draft-baseline/proposal.md",
    confirmation: "Author confirmed baseline with no edits.",
    target: "draft-baseline.md",
    approvalId: undefined,
    updatedAt: timestamp,
    contentOut: undefined,
    batchOut: undefined,
  });

  const defaulted = prepareStageBaseline({
    proposal: proposalRel,
    confirmation: "Confirmed.",
  });
  assert.match(defaulted.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test("stage-baseline stages create mode read-only, allocates EDIT-001, and ignores active write lock", async (t) => {
  const project = await fixture(t);
  const manifestBefore = await readFile(project.manifestPath, "utf8");
  const trackerBefore = await readFile(project.trackerPath, "utf8");
  const indexPath = path.join(project.projectRoot, project.manifest.paths.backups, "index.json");
  const indexBefore = await readFile(indexPath, "utf8");
  const lockPath = path.join(project.projectRoot, project.manifest.paths.backups, ".writes.lock");
  await writeFile(lockPath, "external-lock\n", "utf8");

  const result = runWrites([
    "stage-baseline",
    "--manifest", project.manifestPath,
    "--proposal", proposalRel,
    "--confirmation", "Author confirmed baseline for scope-example-revision.",
    "--updated-at", timestamp,
  ]);
  assert.equal(result.status, 0, result.stderr);

  const output = JSON.parse(result.stdout);
  const expectedContentRel = `.author-toolkit/.tmp/${scopeId}-draft-baseline-publish.md`;
  const expectedBatchRel = `.author-toolkit/.tmp/${scopeId}-draft-baseline-batch.json`;
  assert.deepEqual(Object.keys(output), [
    "approval_id",
    "operation",
    "scope_id",
    "proposal",
    "target",
    "action",
    "input_sha256",
    "output_sha256",
    "updated_at",
    "content_file",
    "batch_file",
  ]);
  assert.equal(output.approval_id, "EDIT-001");
  assert.equal(output.operation, "draft-baseline");
  assert.equal(output.scope_id, scopeId);
  assert.equal(output.proposal, proposalRel);
  assert.equal(output.target, "draft-baseline.md");
  assert.equal(output.action, "create");
  assert.equal(output.input_sha256, null);
  assert.equal(output.updated_at, timestamp);
  assert.equal(output.content_file, expectedContentRel);
  assert.equal(output.batch_file, expectedBatchRel);

  const stagedContent = await readFile(path.join(project.projectRoot, expectedContentRel), "utf8");
  assert.equal(sha256(stagedContent), output.output_sha256);
  assert.match(stagedContent, /^- Status: confirmed$/m);
  assert.match(stagedContent, new RegExp(`^- Updated at: ${timestamp}$`, "m"));
  assert.match(
    stagedContent,
    new RegExp(`## Author confirmation and revision history\\n\\n- ${timestamp} \\(EDIT-001\\): Author confirmed baseline for scope-example-revision\\.\\n$`),
  );
  const confirmedCheck = await validateDraftBaselineWithProject(stagedContent, project.projectRoot);
  assert.equal(confirmedCheck.valid, true, JSON.stringify(confirmedCheck.errors));

  const batch = JSON.parse(await readFile(path.join(project.projectRoot, expectedBatchRel), "utf8"));
  assert.deepEqual(batch, {
    files: [
      {
        path: "draft-baseline.md",
        action: "create",
        input_sha256: null,
        content_file: expectedContentRel,
        output_sha256: output.output_sha256,
      },
    ],
  });

  assert.equal(await readFile(project.manifestPath, "utf8"), manifestBefore);
  assert.equal(await readFile(project.trackerPath, "utf8"), trackerBefore);
  assert.equal(await readFile(indexPath, "utf8"), indexBefore);
  assert.equal(await readFile(project.proposalPath, "utf8"), project.proposalMarkdown);
  assert.equal(await readFile(lockPath, "utf8"), "external-lock\n");
  await assert.rejects(access(path.join(project.projectRoot, "draft-baseline.md")), { code: "ENOENT" });
});

test("stage-baseline handles multiline Input versions, backticked headers, CRLF, existing history, and following sections", async (t) => {
  const project = await fixture(t);
  const multilineProposal = buildProposal(project.manifest, {
    headerLines: [
      "- Status: `proposed`",
      `- Scope ID: \`${scopeId}\``,
      "- Input versions:",
      ...project.manifest.current_scope.files.map((file) => `  - \`${file.path}\`: \`sha256:${file.sha256}\``),
      "- Updated at:",
    ],
    historyBody: "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.",
    trailingSection: "## Notes\n\nKeep trailing section intact.",
    eol: "\r\n",
    noTrailingNewline: true,
  });
  await writeFile(project.proposalPath, multilineProposal, "utf8");

  const result = await stageBaseline({
    manifest: project.manifestPath,
    proposal: proposalRel,
    confirmation: "Confirmed updated baseline.",
    updatedAt: timestamp,
  });
  assert.equal(result.approval_id, "EDIT-001");
  const staged = await readFile(path.join(project.projectRoot, result.content_file), "utf8");
  assert.ok(staged.includes("\r\n"), "preserves CRLF line endings");
  assert.ok(staged.endsWith("\r\n"), "terminates with CRLF");
  assert.ok(staged.includes("- Status: confirmed\r\n"));
  assert.ok(staged.includes(`- Updated at: ${timestamp}\r\n`));
  assert.ok(
    staged.includes(
      [
        "## Author confirmation and revision history",
        "",
        "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.",
        `- ${timestamp} (EDIT-001): Confirmed updated baseline.`,
        "",
        "## Notes",
      ].join("\r\n"),
    ),
    staged,
  );
  const checked = await validateDraftBaselineWithProject(staged, project.projectRoot);
  assert.equal(checked.valid, true, JSON.stringify(checked.errors));
});

test("stage-baseline stages modify mode with existing target hash and next sequential approval ID", async (t) => {
  const project = await fixture(t);
  const existingTarget = "# Existing Draft Baseline\nOld content.\n";
  const targetPath = path.join(project.projectRoot, "draft-baseline.md");
  await writeFile(targetPath, existingTarget, "utf8");
  const expectedInputHash = sha256(existingTarget);

  const approvalHeader = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";
  const tracker = await readFile(project.trackerPath, "utf8");
  await writeFile(
    project.trackerPath,
    tracker.replace(
      approvalHeader,
      `${approvalHeader}\n| EDIT-003 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | cancelled | Superseded draft. | 2026-12-10T00:00:00Z |`,
    ),
    "utf8",
  );

  const result = runWrites([
    "stage-baseline",
    "--manifest", project.manifestPath,
    "--proposal", proposalRel,
    "--confirmation", "Confirmed revision of existing baseline.",
    "--updated-at", timestamp,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.approval_id, "EDIT-004");
  assert.equal(output.action, "modify");
  assert.equal(output.input_sha256, expectedInputHash);

  const batch = JSON.parse(await readFile(path.join(project.projectRoot, output.batch_file), "utf8"));
  assert.equal(batch.files[0].action, "modify");
  assert.equal(batch.files[0].input_sha256, expectedInputHash);
  assert.equal(await readFile(targetPath, "utf8"), existingTarget);
});

test("stage-baseline supports custom --target, --approval-id, --content-out, and --batch-out", async (t) => {
  const project = await fixture(t);
  const customTarget = "baselines/custom-baseline.md";
  const customContent = ".author-toolkit/.tmp/custom/nested-publish.md";
  const customBatch = ".author-toolkit/.tmp/custom/nested-batch.json";

  const result = runWrites([
    "stage-baseline",
    "--manifest", project.manifestPath,
    "--proposal", proposalRel,
    "--confirmation", "Confirmed custom baseline target.",
    "--target", customTarget,
    "--approval-id", "BASELINE-010",
    "--content-out", customContent,
    "--batch-out", customBatch,
    "--updated-at", timestamp,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.approval_id, "BASELINE-010");
  assert.equal(output.target, customTarget);
  assert.equal(output.action, "create");
  assert.equal(output.input_sha256, null);
  assert.equal(output.content_file, customContent);
  assert.equal(output.batch_file, customBatch);

  const staged = await readFile(path.join(project.projectRoot, customContent), "utf8");
  assert.match(staged, new RegExp(`- ${timestamp} \\(BASELINE-010\\): Confirmed custom baseline target\\.`));
  const batch = JSON.parse(await readFile(path.join(project.projectRoot, customBatch), "utf8"));
  assert.deepEqual(batch, {
    files: [
      {
        path: customTarget,
        action: "create",
        input_sha256: null,
        content_file: customContent,
        output_sha256: output.output_sha256,
      },
    ],
  });
});

test("end-to-end flow: stage-baseline -> record-approval -> record-backup -> complete-write --verify --cleanup-inputs", async (t) => {
  for (const mode of ["create", "modify"]) {
    await t.test(mode, async (t) => {
      const project = await fixture(t);
      const targetPath = path.join(project.projectRoot, "draft-baseline.md");
      if (mode === "modify") {
        await writeFile(targetPath, "# Old Draft Baseline\nSuperseded content.\n", "utf8");
      }

      const stagedRes = runWrites([
        "stage-baseline",
        "--manifest", project.manifestPath,
        "--proposal", proposalRel,
        "--confirmation", `Author confirmed ${mode} baseline.`,
        "--updated-at", timestamp,
      ]);
      assert.equal(stagedRes.status, 0, stagedRes.stderr);
      const staged = JSON.parse(stagedRes.stdout);
      assert.equal(staged.action, mode);
      assert.equal(staged.approval_id, "EDIT-001");
      const expectedText = await readFile(path.join(project.projectRoot, staged.content_file), "utf8");

      const approvalRes = runWrites([
        "record-approval",
        "--manifest", project.manifestPath,
        "--approval-id", staged.approval_id,
        "--type", "edit",
        "--operation", staged.operation,
        "--scope-id", staged.scope_id,
        "--path", staged.target,
        "--reason", `Author approved exact ${mode} baseline publication.`,
        "--updated-at", timestamp,
      ]);
      assert.equal(approvalRes.status, 0, approvalRes.stderr);

      const backupRes = runWrites([
        "record-backup",
        "--manifest", project.manifestPath,
        "--operation", staged.operation,
        "--scope-id", staged.scope_id,
        "--approval-id", staged.approval_id,
        "--batch", staged.batch_file,
        "--recorded-at", timestamp,
      ]);
      assert.equal(backupRes.status, 0, backupRes.stderr);
      const backupOut = JSON.parse(backupRes.stdout);
      if (mode === "modify") {
        const backedUp = await readFile(
          path.join(project.projectRoot, project.manifest.paths.backups, backupOut.backup_id, "draft-baseline.md"),
          "utf8",
        );
        assert.equal(backedUp, "# Old Draft Baseline\nSuperseded content.\n");
      }

      const completeRes = runWrites([
        "complete-write",
        "--manifest", project.manifestPath,
        "--operation", staged.operation,
        "--scope-id", staged.scope_id,
        "--approval-id", staged.approval_id,
        "--batch", staged.batch_file,
        "--recorded-at", timestamp,
        "--cleanup-inputs",
        "--verify",
      ]);
      assert.equal(completeRes.status, 0, completeRes.stderr);
      const completed = JSON.parse(completeRes.stdout);
      assert.equal(completed.already_recorded, false);
      assert.equal(completed.unverified_count, 0);
      assert.deepEqual(completed.cleaned_inputs, [staged.batch_file, staged.content_file]);
      assert.equal(completed.verification.valid, true);
      assert.equal(completed.verification.validation.valid, true);
      assert.equal(completed.verification.execution_gate.valid, true);

      await assert.rejects(access(path.join(project.projectRoot, staged.batch_file)), { code: "ENOENT" });
      await assert.rejects(access(path.join(project.projectRoot, staged.content_file)), { code: "ENOENT" });
      assert.equal(await readFile(targetPath, "utf8"), expectedText);
      assert.equal(await readFile(project.proposalPath, "utf8"), project.proposalMarkdown);

      const validated = runValidate([
        "--project-root", project.projectRoot,
        "--draft-baseline", "draft-baseline.md",
      ]);
      assert.equal(validated.status, 0, validated.stderr);
      assert.match(validated.stdout, /ok - .*draft-baseline\.md/);
    });
  }
});

test("stage-baseline rejects invalid manifest, unconfirmed or missing scope, and stale scope with exit 1", async (t) => {
  await t.test("invalid manifest schema version", async (t) => {
    const project = await fixture(t);
    await writeFile(project.manifestPath, JSON.stringify({ ...project.manifest, schema_version: "3.0.0" }), "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /valid v3\.1 project manifest/);
    await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });
  });

  await t.test("missing current_scope", async (t) => {
    const project = await fixture(t);
    const { current_scope: _removed, ...withoutScope } = project.manifest;
    await writeFile(project.manifestPath, JSON.stringify(withoutScope, null, 2), "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /confirmed current_scope/);
  });

  await t.test("unconfirmed current_scope", async (t) => {
    const project = await fixture(t);
    const proposedScope = {
      ...project.manifest,
      current_scope: { ...project.manifest.current_scope, status: "proposed" },
    };
    await writeFile(project.manifestPath, JSON.stringify(proposedScope, null, 2), "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /confirmed current_scope/);
  });

  await t.test("stale scope hash", async (t) => {
    const project = await fixture(t);
    await writeFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "Changed manuscript text.\n", "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /current scope is stale/);
    assert.match(result.stderr, /manuscript content changed/);
    await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });
  });

  await t.test("unregistered manuscript file makes scope stale", async (t) => {
    const project = await fixture(t);
    await writeFile(path.join(project.projectRoot, "manuscript/chapter-04.md"), "Extra chapter.\n", "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /current scope is stale/);
    assert.match(result.stderr, /not registered in the current scope/);
  });
});

test("stage-baseline rejects invalid, confirmed, wrong-scope, stale-input, or unsafe proposals with exit 1", async (t) => {
  const cases = [
    [
      "missing proposal file",
      async () => {},
      "reports/draft-baseline/does-not-exist.md",
      /proposal does not exist/,
    ],
    [
      "already confirmed proposal",
      async (project) => {
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, {
            status: "confirmed",
            historyBody: `- ${timestamp} (EDIT-001): Already confirmed.`,
          }),
          "utf8",
        );
      },
      proposalRel,
      /already confirmed; expected proposed/,
    ],
    [
      "missing Status header",
      async (project) => {
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, {
            headerLines: [
              `- Scope ID: ${scopeId}`,
              `- Input versions: ${project.manifest.current_scope.files.map((f) => `${f.path} sha256:${f.sha256}`).join("; ")}`,
              `- Updated at: ${timestamp}`,
            ],
          }),
          "utf8",
        );
      },
      proposalRel,
      /exactly one - Status: header/,
    ],
    [
      "wrong Scope ID",
      async (project) => {
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, { scopeId: "scope-wrong" }),
          "utf8",
        );
      },
      proposalRel,
      /proposal Scope ID scope-wrong does not match current_scope\.scope_id scope-example-revision/,
    ],
    [
      "stale Input versions hash",
      async (project) => {
        const files = project.manifest.current_scope.files;
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, {
            inputVersions: `${files[0].path} sha256:${"0".repeat(64)}; ${files[1].path} sha256:${files[1].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
          }),
          "utf8",
        );
      },
      proposalRel,
      /Input versions does not include current path and sha256 pair for manuscript\/chapter-01\.md/,
    ],
    [
      "missing Updated at header",
      async (project) => {
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, {
            headerLines: [
              "- Status: proposed",
              `- Scope ID: ${scopeId}`,
              `- Input versions: ${project.manifest.current_scope.files.map((f) => `${f.path} sha256:${f.sha256}`).join("; ")}`,
            ],
          }),
          "utf8",
        );
      },
      proposalRel,
      /exactly one - Updated at: header/,
    ],
    [
      "missing confirmation history heading",
      async (project) => {
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, { includeHistory: false }),
          "utf8",
        );
      },
      proposalRel,
      /exactly one ## Author confirmation and revision history heading/,
    ],
    [
      "proposal failing citation validation",
      async (project) => {
        await writeFile(
          project.proposalPath,
          buildProposal(project.manifest, {
            observed: [
              "- [O-001] Mismatched quotation. (`manuscript/chapter-01.md:3`，「not in chapter one」)",
              "- [O-002] Ning Lin did not hear the footsteps. (`manuscript/chapter-01.md:5`，「Ning Lin did not hear」)",
            ],
          }),
          "utf8",
        );
      },
      proposalRel,
      /proposal failed draft-baseline validation[\s\S]*direct quotation 1 does not match/,
    ],
    [
      "proposal is a directory",
      async () => {},
      "reports/draft-baseline",
      /proposal must be a regular non-symlink file/,
    ],
    [
      "proposal is a symlink",
      async (project) => {
        await symlink(project.proposalPath, path.join(project.projectRoot, "reports/draft-baseline/linked.md"));
      },
      "reports/draft-baseline/linked.md",
      /proposal must be a regular non-symlink file/,
    ],
    [
      "proposal parent is a symlink escaping root",
      async (project) => {
        const outsideDir = path.join(project.tempDir, "outside-prop");
        await mkdir(outsideDir, { recursive: true });
        await writeFile(path.join(outsideDir, "p.md"), project.proposalMarkdown, "utf8");
        await symlink(outsideDir, path.join(project.projectRoot, "reports/escaped-prop"));
      },
      "reports/escaped-prop/p.md",
      /proposal parent path must be a real non-symlink directory/,
    ],
    [
      "proposal is invalid UTF-8",
      async (project) => {
        await writeFile(project.proposalPath, Buffer.from([0xff, 0xfe, 0x80, 0x0a]));
      },
      proposalRel,
      /proposal is not valid UTF-8/,
    ],
  ];

  for (const [name, setup, propArg, expected] of cases) {
    await t.test(name, async (t) => {
      const project = await fixture(t);
      await setup(project);
      const result = runWrites([
        "stage-baseline",
        "--manifest", project.manifestPath,
        "--proposal", propArg,
        "--confirmation", "Confirmed.",
        "--updated-at", timestamp,
      ]);
      assert.equal(result.status, 1, `${name}: status=${result.status} stdout=${result.stdout} stderr=${result.stderr}`);
      assert.match(result.stderr, expected);
      await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });
    });
  }
});

test("stage-baseline rejects target symlinks, directories, .tmp targets, and duplicate approval IDs with exit 1", async (t) => {
  await t.test("target is a symlink", async (t) => {
    const project = await fixture(t);
    const other = path.join(project.projectRoot, "other.md");
    await writeFile(other, "other\n", "utf8");
    await symlink(other, path.join(project.projectRoot, "draft-baseline.md"));
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--target must be a regular non-symlink file/);
  });

  await t.test("target is a directory", async (t) => {
    const project = await fixture(t);
    await mkdir(path.join(project.projectRoot, "draft-baseline.md"));
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--target must be a regular non-symlink file/);
  });

  await t.test("target parent is a symlink", async (t) => {
    const project = await fixture(t);
    const outsideDir = path.join(project.tempDir, "outside-target");
    await mkdir(outsideDir, { recursive: true });
    await symlink(outsideDir, path.join(project.projectRoot, "linked-dir"));
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
      "--target", "linked-dir/draft-baseline.md",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--target parent path must be a real non-symlink directory/);
  });

  await t.test("target inside .author-toolkit/.tmp", async (t) => {
    const project = await fixture(t);
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
      "--target", ".author-toolkit/.tmp/draft-baseline.md",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--target must not be inside \.author-toolkit\/\.tmp\//);
  });

  await t.test("duplicate supplied --approval-id already in tracker", async (t) => {
    const project = await fixture(t);
    const approvalHeader = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";
    const tracker = await readFile(project.trackerPath, "utf8");
    await writeFile(
      project.trackerPath,
      tracker.replace(
        approvalHeader,
        `${approvalHeader}\n| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Existing row. | ${timestamp} |`,
      ),
      "utf8",
    );
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
      "--approval-id", "EDIT-001",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /approval ID already exists: EDIT-001/);
  });
});

test("stage-baseline enforces .author-toolkit/.tmp containment and rejects symlink escapes with exit 1", async (t) => {
  const cases = [
    [
      "content-out outside .tmp",
      async () => {},
      ["--content-out", "reports/publish.md"],
      /--content-out must resolve strictly inside \.author-toolkit\/\.tmp\//,
    ],
    [
      "batch-out outside .tmp",
      async () => {},
      ["--batch-out", ".author-toolkit/batch.json"],
      /--batch-out must resolve strictly inside \.author-toolkit\/\.tmp\//,
    ],
    [
      "content-out equal to .tmp directory",
      async () => {},
      ["--content-out", ".author-toolkit/.tmp"],
      /--content-out must resolve strictly inside \.author-toolkit\/\.tmp\//,
    ],
    [
      "content-out collides with default batch-out",
      async () => {},
      ["--content-out", `.author-toolkit/.tmp/${scopeId}-draft-baseline-batch.json`],
      /--content-out and --batch-out must be distinct non-overlapping paths/,
    ],
    [
      "content-out is child of default batch-out",
      async () => {},
      ["--content-out", `.author-toolkit/.tmp/${scopeId}-draft-baseline-batch.json/publish.md`],
      /--content-out and --batch-out must be distinct non-overlapping paths/,
    ],
    [
      "batch-out is child of default content-out",
      async () => {},
      ["--batch-out", `.author-toolkit/.tmp/${scopeId}-draft-baseline-publish.md/batch.json`],
      /--content-out and --batch-out must be distinct non-overlapping paths/,
    ],
    [
      "symlinked .author-toolkit/.tmp root",
      async (project) => {
        const outsideDir = path.join(project.tempDir, "outside-tmp");
        await mkdir(outsideDir, { recursive: true });
        await symlink(outsideDir, path.join(project.projectRoot, ".author-toolkit", ".tmp"));
      },
      [],
      /\.author-toolkit\/\.tmp must be a real non-symlink directory/,
    ],
    [
      "regular file at .author-toolkit/.tmp",
      async (project) => {
        await writeFile(path.join(project.projectRoot, ".author-toolkit", ".tmp"), "not a dir\n", "utf8");
      },
      [],
      /\.author-toolkit\/\.tmp must be a real non-symlink directory/,
    ],
    [
      "symlinked subdir inside .tmp escaping outside",
      async (project) => {
        const outsideDir = path.join(project.tempDir, "outside-sub");
        await mkdir(outsideDir, { recursive: true });
        const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
        await mkdir(tmpDir, { recursive: true });
        await symlink(outsideDir, path.join(tmpDir, "escape"));
      },
      ["--content-out", ".author-toolkit/.tmp/escape/out.md"],
      /--content-out parent path must be a real non-symlink directory inside \.author-toolkit\/\.tmp\//,
    ],
    [
      "existing symlink at content-out",
      async (project) => {
        const outsideFile = path.join(project.tempDir, "outside-file.md");
        await writeFile(outsideFile, "secret\n", "utf8");
        const tmpDir = path.join(project.projectRoot, ".author-toolkit", ".tmp");
        await mkdir(tmpDir, { recursive: true });
        await symlink(outsideFile, path.join(tmpDir, "linked-out.md"));
      },
      ["--content-out", ".author-toolkit/.tmp/linked-out.md"],
      /--content-out must not target a symlink or directory/,
    ],
    [
      "existing directory at batch-out",
      async (project) => {
        const dirPath = path.join(project.projectRoot, ".author-toolkit", ".tmp", "batch-dir");
        await mkdir(dirPath, { recursive: true });
      },
      ["--batch-out", ".author-toolkit/.tmp/batch-dir"],
      /--batch-out must not target a symlink or directory/,
    ],
  ];

  for (const [name, setup, extraArgs, expected] of cases) {
    await t.test(name, async (t) => {
      const project = await fixture(t);
      await setup(project);
      const result = runWrites([
        "stage-baseline",
        "--manifest", project.manifestPath,
        "--proposal", proposalRel,
        "--confirmation", "Confirmed.",
        "--updated-at", timestamp,
        ...extraArgs,
      ]);
      assert.equal(result.status, 1, `${name}: status=${result.status} stdout=${result.stdout} stderr=${result.stderr}`);
      assert.match(result.stderr, expected);
    });
  }
});

test("writes CLI rejects invalid stage-baseline arguments and cross-subcommand flags with exit 2 before reading disk", async (t) => {
  const missingManifest = path.join(root, ".test-output", "nonexistent-stage-baseline-manifest.json");
  const base = [
    "stage-baseline",
    "--manifest", missingManifest,
    "--proposal", proposalRel,
    "--confirmation", "Confirmed.",
  ];

  const invalidStageArgs = [
    ["stage-baseline", "--proposal", proposalRel, "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", "", "--proposal", proposalRel, "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", proposalRel],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", proposalRel, "--confirmation", ""],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", proposalRel, "--confirmation", "   \t  "],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", proposalRel, "--confirmation", "Line 1\nLine 2"],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", proposalRel, "--confirmation", "Line 1\rLine 2"],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "/abs/proposal.md", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "../proposal.md", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "~/proposal.md", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "reports\\proposal.md", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "file:///proposal.md", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", ".", "--confirmation", "Confirmed."],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", "reports/", "--confirmation", "Confirmed."],
    [...base, "--target", ""],
    [...base, "--target", "../escape.md"],
    [...base, "--target", "/abs/target.md"],
    [...base, "--target", proposalRel],
    [...base, "--target", `./${proposalRel}`],
    [...base, "--approval-id", ""],
    [...base, "--approval-id", "edit-001"],
    [...base, "--approval-id", "EDIT-01"],
    [...base, "--approval-id", "1EDIT-001"],
    [...base, "--updated-at", ""],
    [...base, "--updated-at", "not-a-timestamp"],
    [...base, "--content-out", ""],
    [...base, "--content-out", "../out.md"],
    [...base, "--batch-out", ""],
    [...base, "--batch-out", "/tmp/batch.json"],
    [...base, "--content-out", ".author-toolkit/.tmp/same.json", "--batch-out", ".author-toolkit/.tmp/same.json"],
    [...base, "--content-out", "./.author-toolkit/.tmp/same.json", "--batch-out", ".author-toolkit/.tmp/same.json"],
    [...base, "--content-out", ".author-toolkit/.tmp/out", "--batch-out", ".author-toolkit/.tmp/out/batch.json"],
    [...base, "--content-out", ".author-toolkit/.tmp/out/publish.md", "--batch-out", ".author-toolkit/.tmp/out"],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", ".author-toolkit/.tmp/prop.md", "--confirmation", "Confirmed.", "--content-out", ".author-toolkit/.tmp/prop.md"],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", ".author-toolkit/.tmp/prop.md", "--confirmation", "Confirmed.", "--batch-out", ".author-toolkit/.tmp/prop.md"],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", ".author-toolkit/.tmp/prop.md", "--confirmation", "Confirmed.", "--content-out", ".author-toolkit/.tmp/prop.md/out.md"],
    ["stage-baseline", "--manifest", missingManifest, "--proposal", ".author-toolkit/.tmp/dir/prop.md", "--confirmation", "Confirmed.", "--batch-out", ".author-toolkit/.tmp/dir"],
    [...base, "--proposal", "reports/other.md"],
    [...base, "--cleanup-inputs"],
    [...base, "--verify"],
    [...base, "--write"],
    [...base, "--explain"],
    [...base, "--count", "1"],
    [...base, "--evidence", "evidence.json"],
    [...base, "--type", "edit"],
    [...base, "--path", "draft-baseline.md"],
    [...base, "--reason", "Reason."],
    [...base, "--status", "approved"],
    [...base, "--supersede", "EDIT-001"],
    [...base, "--batch", "batch.json"],
    [...base, "--backup-id", "backup-1"],
    [...base, "--commit", "commit.json"],
    [...base, "--operation", "draft-baseline"],
    [...base, "--scope-id", scopeId],
    [...base, "--recorded-at", timestamp],
  ];

  for (const args of invalidStageArgs) {
    const result = runWrites(args);
    assert.equal(result.status, 2, `${args.join(" ")}: status=${result.status} stderr=${result.stderr}`);
  }

  const otherSubcommands = [
    ["next-approval-id", "EDIT", "--manifest", missingManifest],
    [
      "record-approval", "--manifest", missingManifest, "--approval-id", "EDIT-001",
      "--type", "edit", "--operation", "draft-baseline", "--scope-id", scopeId,
      "--path", "draft-baseline.md", "--reason", "Approved.",
    ],
    [
      "record-backup", "--manifest", missingManifest, "--operation", "draft-baseline",
      "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json",
    ],
    [
      "complete-write", "--manifest", missingManifest, "--operation", "draft-baseline",
      "--scope-id", scopeId, "--approval-id", "EDIT-001", "--batch", "batch.json",
    ],
    ["record-execution", "--manifest", missingManifest, "--evidence", "evidence.json"],
    ["check-index", "--manifest", missingManifest, "--explain"],
    ["reconcile-executions", "--manifest", missingManifest, "--evidence", "evidence.json"],
  ];

  const stageOnlyFlags = [
    ["--proposal", proposalRel],
    ["--confirmation", "Confirmed."],
    ["--target", "draft-baseline.md"],
    ["--content-out", ".author-toolkit/.tmp/out.md"],
    ["--batch-out", ".author-toolkit/.tmp/batch.json"],
  ];

  for (const command of otherSubcommands) {
    for (const flagPair of stageOnlyFlags) {
      const args = [...command, ...flagPair];
      const result = runWrites(args);
      assert.equal(result.status, 2, `${args.join(" ")}: status=${result.status} stderr=${result.stderr}`);
      assert.match(result.stderr, /does not accept --proposal, --confirmation, --target, --content-out, or --batch-out/);
    }
  }
});

test("stage-baseline enforces Input versions path+hash pairing, token boundaries, and inline Chinese numeric commas", async (t) => {
  await t.test("accepts real-world inline Chinese format with numeric commas and uppercase hex", async (t) => {
    const project = await fixture(t);
    const files = project.manifest.current_scope.files;
    const chineseInline = [
      `\`${files[0].path}\` — SHA-256 \`${files[0].sha256}\`（4,503 个 Unicode 码点）`,
      `\`${files[1].path}\` — SHA-256 \`${files[1].sha256.toUpperCase()}\`（1,280 个 Unicode 码点）`,
      `\`${files[2].path}\` — SHA-256 \`${files[2].sha256}\`（2,048 个 Unicode 码点）`,
    ].join("；");
    await writeFile(project.proposalPath, buildProposal(project.manifest, { inputVersions: chineseInline }), "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed Chinese inline input versions.",
      "--updated-at", timestamp,
    ]);
    assert.equal(result.status, 0, result.stderr);
  });

  await t.test("accepts multiple comma-separated files on one line when each path pairs cleanly with its hash", async (t) => {
    const project = await fixture(t);
    const files = project.manifest.current_scope.files;
    const commaInline = files
      .map((file, idx) => `\`${file.path}\` (sha256:${file.sha256}, ${1000 + idx},503 chars)`)
      .join(", ");
    await writeFile(project.proposalPath, buildProposal(project.manifest, { inputVersions: commaInline }), "utf8");
    const result = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed comma inline input versions.",
      "--updated-at", timestamp,
    ]);
    assert.equal(result.status, 0, result.stderr);
  });

  await t.test("rejects omitted duplicate-hash file and accepts when both duplicate-hash files are paired", async (t) => {
    const project = await fixture(t);
    const ch1Text = await readFile(path.join(project.projectRoot, "manuscript/chapter-01.md"), "utf8");
    await writeFile(path.join(project.projectRoot, "manuscript/chapter-02.md"), ch1Text, "utf8");
    const ch1Hash = project.manifest.current_scope.files[0].sha256;
    project.manifest.current_scope.files[1].sha256 = ch1Hash;
    await writeFile(project.manifestPath, `${JSON.stringify(project.manifest, null, 2)}\n`, "utf8");

    const ch3 = project.manifest.current_scope.files[2];
    const omittedDuplicate = `manuscript/chapter-01.md sha256:${ch1Hash}; ${ch3.path} sha256:${ch3.sha256}`;
    await writeFile(project.proposalPath, buildProposal(project.manifest, { inputVersions: omittedDuplicate }), "utf8");
    const rejected = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed.",
      "--updated-at", timestamp,
    ]);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /does not include current path and sha256 pair for manuscript\/chapter-02\.md/);

    const bothListed = [
      `manuscript/chapter-01.md sha256:${ch1Hash}`,
      `manuscript/chapter-02.md sha256:${ch1Hash}`,
      `${ch3.path} sha256:${ch3.sha256}`,
    ].join("; ");
    await writeFile(project.proposalPath, buildProposal(project.manifest, { inputVersions: bothListed }), "utf8");
    const accepted = runWrites([
      "stage-baseline", "--manifest", project.manifestPath,
      "--proposal", proposalRel, "--confirmation", "Confirmed both duplicate-hash files.",
      "--updated-at", timestamp,
    ]);
    assert.equal(accepted.status, 0, accepted.stderr);
  });

  const rejectionCases = [
    [
      "swapped file-hash pairs separated by semicolons",
      (files) => `${files[0].path} sha256:${files[1].sha256}; ${files[1].path} sha256:${files[0].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
    [
      "swapped file-hash pairs on one line without semicolons",
      (files) => `${files[0].path} sha256:${files[1].sha256}, ${files[1].path} sha256:${files[0].sha256}, ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
    [
      "swapped file-hash pairs in multiline bullets",
      null,
      (files) => [
        "- Status: proposed",
        `- Scope ID: ${scopeId}`,
        "- Input versions:",
        `  - \`${files[0].path}\`: \`sha256:${files[1].sha256}\``,
        `  - \`${files[1].path}\`: \`sha256:${files[0].sha256}\``,
        `  - \`${files[2].path}\`: \`sha256:${files[2].sha256}\``,
        `- Updated at: ${timestamp}`,
      ],
      /chapter-01\.md/,
    ],
    [
      "path substring prefix false positive (other/manuscript/chapter-01.md)",
      (files) => `other/${files[0].path} sha256:${files[0].sha256}; ${files[1].path} sha256:${files[1].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
    [
      "path substring suffix false positive (manuscript/chapter-01.md.bak)",
      (files) => `${files[0].path}.bak sha256:${files[0].sha256}; ${files[1].path} sha256:${files[1].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
    [
      "65-char hex leading false positive",
      (files) => `${files[0].path} sha256:0${files[0].sha256}; ${files[1].path} sha256:${files[1].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
    [
      "65-char hex trailing false positive",
      (files) => `${files[0].path} sha256:${files[0].sha256}a; ${files[1].path} sha256:${files[1].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
    [
      "intervening scope path between path and hash",
      (files) => `${files[0].path}, ${files[1].path} sha256:${files[0].sha256}, ${files[1].path} sha256:${files[1].sha256}; ${files[2].path} sha256:${files[2].sha256}`,
      null,
      /chapter-01\.md/,
    ],
  ];

  for (const [name, buildInline, buildHeaders, expected] of rejectionCases) {
    await t.test(name, async (t) => {
      const project = await fixture(t);
      const files = project.manifest.current_scope.files;
      const overrides = buildHeaders
        ? { headerLines: buildHeaders(files) }
        : { inputVersions: buildInline(files) };
      await writeFile(project.proposalPath, buildProposal(project.manifest, overrides), "utf8");
      const result = runWrites([
        "stage-baseline", "--manifest", project.manifestPath,
        "--proposal", proposalRel, "--confirmation", "Confirmed.",
        "--updated-at", timestamp,
      ]);
      assert.equal(result.status, 1, `${name}: status=${result.status} stdout=${result.stdout} stderr=${result.stderr}`);
      assert.match(result.stderr, expected);
      await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });
    });
  }
});

test("stage-baseline refuses to overwrite --proposal when default staged outputs match it", async (t) => {
  for (const [label, defaultRel, siblingRel] of [
    [
      "default content-out matches proposal",
      `.author-toolkit/.tmp/${scopeId}-draft-baseline-publish.md`,
      `.author-toolkit/.tmp/${scopeId}-draft-baseline-batch.json`,
    ],
    [
      "default batch-out matches proposal",
      `.author-toolkit/.tmp/${scopeId}-draft-baseline-batch.json`,
      `.author-toolkit/.tmp/${scopeId}-draft-baseline-publish.md`,
    ],
  ]) {
    await t.test(label, async (t) => {
      const project = await fixture(t);
      const propPath = path.join(project.projectRoot, defaultRel);
      await mkdir(path.dirname(propPath), { recursive: true });
      await writeFile(propPath, project.proposalMarkdown, "utf8");

      const result = runWrites([
        "stage-baseline",
        "--manifest", project.manifestPath,
        "--proposal", defaultRel,
        "--confirmation", "Confirmed.",
        "--updated-at", timestamp,
      ]);
      assert.equal(result.status, 1, `${label}: status=${result.status} stdout=${result.stdout} stderr=${result.stderr}`);
      assert.match(result.stderr, /must not overwrite or overlap --proposal/);
      assert.equal(await readFile(propPath, "utf8"), project.proposalMarkdown);
      await assert.rejects(access(path.join(project.projectRoot, siblingRel)), { code: "ENOENT" });
    });
  }
});

test("stage-baseline strips Chinese and English placeholder history lines while preserving substantive prior history", async (t) => {
  await t.test("strips single Chinese placeholder bullet", async (t) => {
    const project = await fixture(t, {
      historyBody: "- 尚无作者确认或修订记录。",
    });
    const result = await stageBaseline({
      manifest: project.manifestPath,
      proposal: proposalRel,
      confirmation: "作者确认当前基线，无内容差异。",
      updatedAt: timestamp,
    });
    const staged = await readFile(path.join(project.projectRoot, result.content_file), "utf8");
    assert.doesNotMatch(staged, /尚无作者确认或修订记录/);
    assert.match(
      staged,
      new RegExp(`## Author confirmation and revision history\\n\\n- ${timestamp} \\(EDIT-001\\): 作者确认当前基线，无内容差异。\\n$`),
    );
    const checked = await validateDraftBaselineWithProject(staged, project.projectRoot);
    assert.equal(checked.valid, true, JSON.stringify(checked.errors));
    assert.deepEqual(checked.warnings, []);
  });

  await t.test("strips multiple English and Chinese placeholder lines with trailing section and CRLF", async (t) => {
    const project = await fixture(t, {
      historyBody: [
        "- 暂无作者确认或修订记录。",
        "",
        "- Pending author confirmation.",
        "- No author confirmation or revision history yet.",
      ].join("\r\n"),
      trailingSection: "## Notes\r\n\r\nKeep trailing section.",
      eol: "\r\n",
    });
    const result = await stageBaseline({
      manifest: project.manifestPath,
      proposal: proposalRel,
      confirmation: "Author confirmed baseline.",
      updatedAt: timestamp,
    });
    const staged = await readFile(path.join(project.projectRoot, result.content_file), "utf8");
    assert.doesNotMatch(staged, /暂无作者确认|Pending author confirmation|No author confirmation/);
    assert.ok(
      staged.includes(
        [
          "## Author confirmation and revision history",
          "",
          `- ${timestamp} (EDIT-001): Author confirmed baseline.`,
          "",
          "## Notes",
        ].join("\r\n"),
      ),
      staged,
    );
    const checked = await validateDraftBaselineWithProject(staged, project.projectRoot);
    assert.equal(checked.valid, true, JSON.stringify(checked.errors));
    assert.deepEqual(checked.warnings, []);
  });

  await t.test("strips interspersed placeholders while preserving substantive prior confirmation history", async (t) => {
    const project = await fixture(t, {
      historyBody: [
        "- 尚无作者确认或修订记录。",
        "",
        "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.",
        "- Pending author confirmation.",
        "- 2026-11-15T00:00:00Z (EDIT-002): 作者已确认修订后的基线，暂无需修订。",
        "",
        "- 待作者确认。",
      ].join("\n"),
      trailingSection: "## Notes\n\nRetain notes.",
    });
    const result = await stageBaseline({
      manifest: project.manifestPath,
      proposal: proposalRel,
      confirmation: "Confirmed updated baseline.",
      updatedAt: timestamp,
    });
    const staged = await readFile(path.join(project.projectRoot, result.content_file), "utf8");
    assert.doesNotMatch(staged, /尚无作者确认或修订记录|Pending author confirmation|待作者确认/);
    assert.ok(
      staged.includes(
        [
          "## Author confirmation and revision history",
          "",
          "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.",
          "- 2026-11-15T00:00:00Z (EDIT-002): 作者已确认修订后的基线，暂无需修订。",
          `- ${timestamp} (EDIT-001): Confirmed updated baseline.`,
          "",
          "## Notes",
        ].join("\n"),
      ),
      staged,
    );
    const checked = await validateDraftBaselineWithProject(staged, project.projectRoot);
    assert.equal(checked.valid, true, JSON.stringify(checked.errors));
    assert.deepEqual(checked.warnings, []);
  });
});

test("stage-baseline rejects --confirmation repeating the current approval ID while allowing prior approval IDs", async (t) => {
  await t.test("rejects auto-allocated EDIT-001 repeated in confirmation text", async (t) => {
    const project = await fixture(t);
    const result = runWrites([
      "stage-baseline",
      "--manifest", project.manifestPath,
      "--proposal", proposalRel,
      "--confirmation", "作者确认当前基线；写入批准：EDIT-001。",
      "--updated-at", timestamp,
    ]);
    assert.equal(result.status, 1, `stdout=${result.stdout} stderr=${result.stderr}`);
    assert.match(result.stderr, /--confirmation must not repeat the current approval ID \(EDIT-001\)/);
    assert.match(result.stderr, /- <updated_at> \(<approval_id>\): /);
    await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });
  });

  await t.test("auto-allocated EDIT-002 rejects current ID and accepts referencing prior EDIT-001", async (t) => {
    const project = await fixture(t);
    const approvalHeader = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";
    const tracker = await readFile(project.trackerPath, "utf8");
    await writeFile(
      project.trackerPath,
      tracker.replace(
        approvalHeader,
        `${approvalHeader}\n| EDIT-001 | edit | draft-baseline | ${scopeId} | \`draft-baseline.md\` | approved | Initial baseline. | 2026-12-10T00:00:00Z |`,
      ),
      "utf8",
    );

    for (const badConfirmation of ["Confirmed under EDIT-002.", "Confirmed under edit-002."]) {
      const rejected = runWrites([
        "stage-baseline",
        "--manifest", project.manifestPath,
        "--proposal", proposalRel,
        "--confirmation", badConfirmation,
        "--updated-at", timestamp,
      ]);
      assert.equal(rejected.status, 1, `${badConfirmation}: stdout=${rejected.stdout} stderr=${rejected.stderr}`);
      assert.match(rejected.stderr, /--confirmation must not repeat the current approval ID \(EDIT-002\)/);
      await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });
    }

    const accepted = runWrites([
      "stage-baseline",
      "--manifest", project.manifestPath,
      "--proposal", proposalRel,
      "--confirmation", "Supersedes EDIT-001; author confirmed updated baseline.",
      "--updated-at", timestamp,
    ]);
    assert.equal(accepted.status, 0, accepted.stderr);
    const output = JSON.parse(accepted.stdout);
    assert.equal(output.approval_id, "EDIT-002");
    const staged = await readFile(path.join(project.projectRoot, output.content_file), "utf8");
    assert.match(
      staged,
      new RegExp(`- ${timestamp} \\(EDIT-002\\): Supersedes EDIT-001; author confirmed updated baseline\\.`),
    );
    const checked = await validateDraftBaselineWithProject(staged, project.projectRoot);
    assert.equal(checked.valid, true, JSON.stringify(checked.errors));
  });

  await t.test("explicit --approval-id rejects redundant current ID and respects token boundaries", async (t) => {
    const project = await fixture(t);

    const rejected = runWrites([
      "stage-baseline",
      "--manifest", project.manifestPath,
      "--proposal", proposalRel,
      "--approval-id", "BASELINE-010",
      "--confirmation", "Approved (BASELINE-010) by author.",
      "--updated-at", timestamp,
    ]);
    assert.equal(rejected.status, 1, `stdout=${rejected.stdout} stderr=${rejected.stderr}`);
    assert.match(rejected.stderr, /--confirmation must not repeat the current approval ID \(BASELINE-010\)/);
    await assert.rejects(access(path.join(project.projectRoot, ".author-toolkit", ".tmp")), { code: "ENOENT" });

    const accepted = runWrites([
      "stage-baseline",
      "--manifest", project.manifestPath,
      "--proposal", proposalRel,
      "--approval-id", "BASELINE-010",
      "--confirmation", "Supersedes BASELINE-009; unrelated refs BASELINE-0100 and MY-BASELINE-010.",
      "--updated-at", timestamp,
    ]);
    assert.equal(accepted.status, 0, accepted.stderr);
    const output = JSON.parse(accepted.stdout);
    assert.equal(output.approval_id, "BASELINE-010");
    const staged = await readFile(path.join(project.projectRoot, output.content_file), "utf8");
    assert.match(
      staged,
      new RegExp(`- ${timestamp} \\(BASELINE-010\\): Supersedes BASELINE-009; unrelated refs BASELINE-0100 and MY-BASELINE-010\\.`),
    );
  });
});
