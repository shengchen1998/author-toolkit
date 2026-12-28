import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";

import { TERMINOLOGY_PRESETS, readTerminology } from "../scripts/lib/terminology.mjs";
import { root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "terminology.mjs");
const terminologyPath = path.join(root, "references", "terminology.md");

function run(args) {
  return spawnSync(process.execPath, [tool, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

test("prints only the selected terminology section", () => {
  const result = run(["--section", "Core terms"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^## Core terms\n/);
  assert.match(result.stdout, /`strategy`/);
  assert.doesNotMatch(result.stdout, /## Writing rules|## Operation identifiers|## Contract values/);
});

test("prints multiple sections once in document order", () => {
  const result = run([
    "--section", "Contract values",
    "--section", "Core terms",
    "--section", "Contract values",
  ]);
  assert.equal(result.status, 0, result.stderr);
  const core = result.stdout.indexOf("## Core terms");
  const contracts = result.stdout.indexOf("## Contract values");
  assert.ok(core === 0);
  assert.ok(contracts > core);
  assert.equal(result.stdout.indexOf("## Contract values", contracts + 1), -1);
  assert.doesNotMatch(result.stdout, /## Writing rules|## Operation identifiers/);
});

test("prints only setup-relevant rows with the setup preset", () => {
  const result = run(["--preset", "setup"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^## Core terms\n/);
  assert.match(result.stdout, /`user entry`/);
  assert.doesNotMatch(result.stdout, /host_visibility|host command visibility/);
  assert.match(result.stdout, /`current-draft revision convergence`/);
  assert.match(result.stdout, /Setup `setup\.installation`/);
  assert.match(result.stdout, /Pending action `status`/);
  assert.doesNotMatch(result.stdout, /`review coverage`|Coverage `coverage`|Evidence retention `mode`/);
  assert.doesNotMatch(result.stdout, /## Writing rules|## Operation identifiers/);

  const core = result.stdout.split("## Core terms\n")[1].split("\n## Contract values")[0];
  const contracts = result.stdout.split("## Contract values\n")[1];
  assert.equal(core.split("\n").filter((line) => line.startsWith("| `")).length, 27);
  assert.match(contracts, /Setup `start_here\.status`/);
  assert.equal(contracts.split("\n").filter((line) => line.startsWith("| ")).length - 2, 7);
});

test("prints only reporting and routing rows with the setup-report preset", () => {
  const result = run(["--preset", "setup-report"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^## Core terms\n/);
  assert.doesNotMatch(result.stdout, /host_visibility|host command visibility/);
  assert.match(result.stdout, /`previous scope`/);
  assert.match(result.stdout, /`base scope`/);
  assert.match(result.stdout, /`execution receipt`/);
  assert.match(result.stdout, /`unverified approval`/);
  assert.match(result.stdout, /`current-draft revision convergence`/);
  assert.match(result.stdout, /Setup `setup\.installation`/);
  assert.match(result.stdout, /Approval `Status`/);
  assert.doesNotMatch(result.stdout, /`manuscript inventory`|`execution recovery audit`|`backup index inspection`/);
  assert.doesNotMatch(result.stdout, /`pending artifact index`|`input version`/);
  assert.doesNotMatch(result.stdout, /## Writing rules|## Operation identifiers/);

  const core = result.stdout.split("## Core terms\n")[1].split("\n## Contract values")[0];
  const contracts = result.stdout.split("## Contract values\n")[1];
  assert.equal(core.split("\n").filter((line) => line.startsWith("| `")).length, 12);
  assert.match(contracts, /Setup `start_here\.status`.*`replaced`.*`preserved`/);
  assert.equal(contracts.split("\n").filter((line) => line.startsWith("| ")).length - 2, 7);
});

test("reporting preset keeps complete writing rules and only report rows in document order", () => {
  const result = run(["--preset", "reporting"]);
  assert.equal(result.status, 0, result.stderr);
  const writingRules = run(["--section", "Writing rules"]);
  assert.equal(writingRules.status, 0, writingRules.stderr);
  const coreStart = result.stdout.indexOf("## Core terms\n");
  const contractStart = result.stdout.indexOf("## Contract values\n");
  assert.ok(coreStart > 0);
  assert.ok(contractStart > coreStart);
  assert.equal(result.stdout.slice(0, coreStart).trimEnd(), writingRules.stdout.trimEnd());
  assert.doesNotMatch(result.stdout, /## Operation identifiers/);

  const core = result.stdout.slice(coreStart, contractStart);
  const contracts = result.stdout.slice(contractStart);
  const coreKeys = core.split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => line.split("|")[1].trim().replaceAll("`", ""));
  assert.deepEqual(coreKeys, [
    "operation",
    "shared project state",
    "manuscript",
    "current manuscript",
    "manuscript inventory",
    "scope",
    "current scope",
    "previous scope",
    "base scope",
    "target scope",
    "full-manuscript scope",
    "requested pass",
    "narrowed requested pass",
    "change set",
    "request set",
    "work set",
    "operation gate",
    "author gate",
    "stable operation gate",
    "current evidence",
    "reusable evidence",
    "stale evidence",
    "whole-report evidence",
    "coverage unit",
    "full local coverage unit",
    "coverage index",
    "synthesis",
    "full-target synthesis",
    "operation coverage",
    "language coverage",
    "review coverage",
    "subcheck",
    "current-scope review",
    "full-target current-scope review",
    "base-scope review",
    "final review",
    "review job",
    "request review",
    "review brief",
    "reader-state",
    "fresh reader",
    "finding",
    "finding ID allocation",
    "finding batch upsert",
    "audit run",
    "author decision",
    "author decision loop",
    "context-fit check",
    "confirmation",
    "approval",
    "complete write",
    "execution receipt",
    "preserved post-write evidence",
    "unverified approval",
    "recorded blocker",
    "request completion",
    "current-draft revision convergence",
    "operation completion",
    "Story Bible",
    "input version",
    "skill version",
    "immutable report",
    "report scaffold",
    "living artifact",
    "pending action",
    "report stage",
    "no-edit skip",
  ]);
  assert.equal(new Set(coreKeys).size, coreKeys.length);

  const contractKeys = contracts.split("\n")
    .filter((line) => line.startsWith("| "))
    .slice(2)
    .map((line) => line.split("|")[1].trim().replaceAll("`", ""));
  assert.deepEqual(contractKeys, [
    "Scope status",
    "Pending action status",
    "Finding tracker Status",
    "Approval Status",
    "Coverage coverage and synthesis_coverage",
    "Coverage unit kind",
    "Review job mode",
    "Review perspective",
    "Review job status",
    "Review unit status",
    "Creation context version_type and report input version_type",
    "Manuscript file action",
    "Finding severity",
    "Finding location.scope",
    "Finding confidence",
    "Report engine.name",
  ]);
  assert.equal(new Set(contractKeys).size, contractKeys.length);
  assert.doesNotMatch(result.stdout, /`installation status`|`creation batch`|`execution recovery audit`|`navigation cache`/);
});

test("report-findings preset keeps complete writing rules and lean reporting rows in document order", async () => {
  const result = run(["--preset", "report-findings"]);
  assert.equal(result.status, 0, result.stderr);
  const reporting = run(["--preset", "reporting"]);
  assert.equal(reporting.status, 0, reporting.stderr);
  const writingRules = run(["--section", "Writing rules"]);
  assert.equal(writingRules.status, 0, writingRules.stderr);

  const coreStart = result.stdout.indexOf("## Core terms\n");
  const contractStart = result.stdout.indexOf("## Contract values\n");
  assert.ok(coreStart > 0);
  assert.ok(contractStart > coreStart);
  assert.equal(result.stdout.slice(0, coreStart).trimEnd(), writingRules.stdout.trimEnd());
  assert.doesNotMatch(result.stdout, /## Operation identifiers/);

  const core = result.stdout.slice(coreStart, contractStart);
  const contracts = result.stdout.slice(contractStart);
  const coreKeys = core.split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => line.split("|")[1].trim().replaceAll("`", ""));
  assert.deepEqual(coreKeys, [
    "operation",
    "current scope",
    "target scope",
    "current evidence",
    "reusable evidence",
    "stale evidence",
    "coverage unit",
    "full local coverage unit",
    "coverage index",
    "synthesis",
    "operation coverage",
    "language coverage",
    "subcheck",
    "finding",
    "finding ID allocation",
    "finding batch upsert",
    "audit run",
    "author decision",
    "author decision loop",
    "input version",
    "skill version",
    "immutable report",
    "report scaffold",
    "report stage",
  ]);
  assert.equal(new Set(coreKeys).size, coreKeys.length);

  const contractKeys = contracts.split("\n")
    .filter((line) => line.startsWith("| "))
    .slice(2)
    .map((line) => line.split("|")[1].trim().replaceAll("`", ""));
  assert.deepEqual(contractKeys, [
    "Scope status",
    "Finding tracker Status",
    "Coverage coverage and synthesis_coverage",
    "Coverage unit kind",
    "Creation context version_type and report input version_type",
    "Finding severity",
    "Finding location.scope",
    "Finding confidence",
    "Report engine.name",
  ]);
  assert.equal(new Set(contractKeys).size, contractKeys.length);

  assert.doesNotMatch(
    result.stdout,
    /`review job`|`fresh reader`|`reader-state`|`review coverage`|`current-scope review`|`final review`|`review brief`/,
  );
  assert.doesNotMatch(
    result.stdout,
    /`complete write`|`execution receipt`|`preserved post-write evidence`|`unverified approval`|`approval`|`confirmation`/,
  );
  assert.doesNotMatch(
    result.stdout,
    /Review job `mode`|Review `perspective`|Review job `status`|Review unit `status`|Approval `Status`|Pending action `status`|Manuscript file `action`/,
  );
  assert.ok(
    result.stdout.length < reporting.stdout.length * 0.5,
    `expected report-findings (${result.stdout.length}) to be strictly smaller than half of reporting (${reporting.stdout.length})`,
  );
  assert.ok(
    result.stdout.length <= reporting.stdout.length * 0.45,
    `expected report-findings (${result.stdout.length}) to be at least 55% smaller than reporting (${reporting.stdout.length})`,
  );

  assert.deepEqual(TERMINOLOGY_PRESETS, ["setup", "setup-report", "reporting", "report-findings"]);
  const libraryOutput = await readTerminology({ terminologyPath, preset: "report-findings" });
  assert.equal(libraryOutput, result.stdout.trimEnd());
  await assert.rejects(
    readTerminology({ terminologyPath, preset: "missing" }),
    /unknown terminology preset: missing/,
  );
});

test("rejects unknown sections and invalid arguments", () => {
  const unknown = run(["--section", "Core terms", "--section", "Missing"]);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown terminology section: Missing/);
  assert.equal(unknown.stdout, "");

  for (const args of [
    [],
    ["--section"],
    ["Core terms"],
    ["--json"],
    ["--preset"],
    ["--preset", "missing"],
    ["--preset", "setup", "--preset", "setup"],
    ["--preset", "setup", "--section", "Core terms"],
    ["--section", "Core terms", "--preset", "setup"],
    ["--preset", "reporting", "--section", "Core terms"],
    ["--preset", "report-findings", "--section", "Core terms"],
  ]) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stdout, /Usage:/);
  }
});

test("exposes help without reading terminology", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--section NAME/);
  assert.match(result.stdout, /--preset setup/);
  assert.match(result.stdout, /--preset setup-report/);
  assert.match(result.stdout, /--preset reporting/);
  assert.match(result.stdout, /--preset report-findings/);
  assert.match(result.stdout, /setup report interpretation/);
  assert.match(result.stdout, /complete Writing rules/);
  assert.match(result.stdout, /writes nothing/);
});
