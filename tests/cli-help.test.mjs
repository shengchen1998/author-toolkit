import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { hasHelpFlag } from "../scripts/lib/cli-help.mjs";
import { root } from "./helpers.mjs";

const UPDATED_CLIS = [
  "coverage-index.mjs",
  "doctor.mjs",
  "evidence-retention.mjs",
  "findings.mjs",
  "initialize.mjs",
  "inspect-root.mjs",
  "install-entry-files.mjs",
  "intake-inventory.mjs",
  "markdown-sections.mjs",
  "preflight.mjs",
  "prepare-edit-batch.mjs",
  "project-digest.mjs",
  "range.mjs",
  "read.mjs",
  "record-scope.mjs",
  "review-brief.mjs",
  "review-job.mjs",
  "revision-plan.mjs",
  "scaffold-project.mjs",
  "scaffold-report.mjs",
  "set-pending.mjs",
  "setup-report.mjs",
  "stage-review.mjs",
  "status.mjs",
  "terminology.mjs",
  "writes.mjs",
];

const ALL_RUNTIME_CLIS = [...UPDATED_CLIS, "check.mjs", "validate.mjs"].sort();

function runCli(scriptName, args = []) {
  return spawnSync(process.execPath, [path.join(root, "scripts", scriptName), ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

function assertHelpResult(scriptName, args) {
  const result = runCli(scriptName, args);
  assert.equal(result.status, 0, `${scriptName} ${args.join(" ")} stderr: ${result.stderr}`);
  assert.match(result.stdout, /^Usage:/m, `${scriptName} ${args.join(" ")} stdout: ${result.stdout}`);
  assert.equal(result.stderr, "", `${scriptName} ${args.join(" ")} stderr: ${result.stderr}`);
  return result;
}

test("hasHelpFlag matches --help and -h only before --", () => {
  assert.equal(hasHelpFlag(["--help"]), true);
  assert.equal(hasHelpFlag(["-h"]), true);
  assert.equal(hasHelpFlag(["publish-baseline", "--help"]), true);
  assert.equal(hasHelpFlag(["--manifest", "project.json", "-h"]), true);
  assert.equal(hasHelpFlag(["capture", "--help", "--", "--json"]), true);

  assert.equal(hasHelpFlag([]), false);
  assert.equal(hasHelpFlag(["--json"]), false);
  assert.equal(hasHelpFlag(["--helper"]), false);
  assert.equal(hasHelpFlag(["-help"]), false);
  assert.equal(hasHelpFlag(["--", "--help"]), false);
  assert.equal(hasHelpFlag(["--", "-h"]), false);
  assert.equal(
    hasHelpFlag(["capture", "--report-store", "store.json", "--kind", "doctor", "--", "--help"]),
    false,
  );
  assert.equal(
    hasHelpFlag(["capture", "--report-store", "store.json", "--kind", "doctor", "--", "-h"]),
    false,
  );
  assert.equal(hasHelpFlag(null), false);
  assert.equal(hasHelpFlag(undefined), false);
  assert.equal(hasHelpFlag("--help"), false);
});

test("runtime CLI list matches every script under scripts/ except sync-setup-runtime.mjs", async () => {
  const entries = await readdir(path.join(root, "scripts"), { withFileTypes: true });
  const discovered = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs") && entry.name !== "sync-setup-runtime.mjs")
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(discovered, ALL_RUNTIME_CLIS);
});

test("all runtime CLIs print usage and exit 0 for --help, -h, and help with extra flags", () => {
  for (const scriptName of ALL_RUNTIME_CLIS) {
    assertHelpResult(scriptName, ["--help"]);
    assertHelpResult(scriptName, ["-h"]);

    if (scriptName === "validate.mjs") {
      assertHelpResult(scriptName, ["--project-root", "example", "--help"]);
      assertHelpResult(scriptName, ["--project-root", "example", "-h"]);
    } else {
      assertHelpResult(scriptName, ["--extra-flag", "--help"]);
      assertHelpResult(scriptName, ["--extra-flag", "-h"]);
    }
  }
});

test("multi-subcommand CLIs print usage and exit 0 for <subcommand> --help and -h", () => {
  const subcommandsByCli = {
    "writes.mjs": [
      "next-approval-id",
      "record-approval",
      "publish-baseline",
      "record-backup",
      "complete-write",
      "record-execution",
      "check-index",
      "reconcile-executions",
    ],
    "findings.mjs": ["next-finding-id", "record-findings", "decide"],
    "revision-plan.mjs": ["verify", "patch"],
    "review-job.mjs": ["prepare", "advance"],
    "setup-report.mjs": ["begin", "capture", "render", "cleanup"],
  };

  for (const [scriptName, subcommands] of Object.entries(subcommandsByCli)) {
    for (const subcommand of subcommands) {
      for (const flag of ["--help", "-h"]) {
        const result = assertHelpResult(scriptName, [subcommand, flag]);
        assert.match(result.stdout, new RegExp(`node scripts/${scriptName.replace(".", "\\.")}`));
      }
    }
  }

  const beforeSeparator = assertHelpResult("setup-report.mjs", [
    "capture",
    "--report-store",
    "store.json",
    "--kind",
    "doctor",
    "--help",
  ]);
  assert.match(beforeSeparator.stdout, /node scripts\/setup-report\.mjs/);
});

test("setup-report.mjs capture does not intercept --help or -h after --", async (t) => {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const temporary = await mkdtemp(path.join(output, "cli-help-setup-report-"));
  const reportStores = [];
  t.after(async () => {
    await Promise.all(
      reportStores.map((reportStore) => rm(path.dirname(reportStore), { recursive: true, force: true })),
    );
    await rm(temporary, { recursive: true, force: true });
  });

  const projectRoot = path.join(temporary, "project");
  await mkdir(projectRoot, { recursive: true });

  for (const flag of ["--help", "-h"]) {
    const beginResult = runCli("setup-report.mjs", ["begin", "--project-root", projectRoot, "--json"]);
    assert.equal(beginResult.status, 0, beginResult.stderr);
    const { report_store: reportStore } = JSON.parse(beginResult.stdout);
    reportStores.push(reportStore);

    const captureResult = runCli("setup-report.mjs", [
      "capture",
      "--report-store",
      reportStore,
      "--kind",
      "doctor",
      "--",
      flag,
    ]);
    assert.equal(captureResult.status, 1, `expected capture to forward ${flag} to child doctor.mjs`);
    assert.match(captureResult.stdout, /node scripts\/doctor\.mjs/);
    assert.doesNotMatch(captureResult.stdout, /node scripts\/setup-report\.mjs/);
    assert.match(captureResult.stderr, /setup report could not capture doctor/);
  }
});

test("complete-write help separates scope proposals from author confirmation", () => {
  const result = assertHelpResult("writes.mjs", ["complete-write", "--help"]);
  assert.match(result.stdout, /--propose-scope requires complete-write --verify without --commit/);
  assert.match(result.stdout, /modify-only\s+chapter-revision, prose or ai-cleanup/);
  assert.match(result.stdout, /record-scope\.mjs --confirm only after explicit author confirmation/);
  assert.match(result.stdout, /--auto-confirm-scope requires --verify --propose-scope/);
  assert.match(result.stdout, /Only after verification\s+passes.*same scope with new versions only/);
  assert.match(result.stdout, /Retries only check the scope/);
});

test("set-pending.mjs distinguishes authorized transitions, decisions, blockers and terminal pauses", () => {
  const { stdout } = assertHelpResult("set-pending.mjs", ["--help"]);
  assert.match(stdout, /next authorized --operation with --status in_progress/);
  assert.match(stdout, /awaiting_author for a required author decision and blocked for a blocker/);
  assert.match(stdout, /no completed status: at an explicit pause or the end of\s+requested work, keep the current --operation with --status awaiting_author\s+and explain .* in --reason/);
  assert.match(stdout, /Match its Operation to --operation/);
  assert.match(stdout, /reuse an existing note via --artifact/);
});
