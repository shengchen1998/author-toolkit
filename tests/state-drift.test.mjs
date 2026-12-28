import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { generateProjectDigest } from "../scripts/lib/digest.mjs";
import { inspectNavigationCache } from "../scripts/lib/navigation-cache.mjs";
import { inspectProjectStateDrift, trackerAuditRunRows } from "../scripts/lib/state-drift.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const validator = path.join(root, "scripts", "validate.mjs");
const scopeId = "scope-example-revision";

function runValidator(args = []) {
  return spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

async function projectFixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "state-drift-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const projectRoot = path.join(temporary, "project");
  await cp(exampleRoot("en"), projectRoot, { recursive: true });
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  return { projectRoot, manifestPath, manifest, trackerPath };
}

async function appendAuditRun(trackerPath, row) {
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(trackerPath, tracker.replace("\n\n## Approvals", `\n${row}\n\n## Approvals`), "utf8");
}

async function appendFinding(trackerPath, row) {
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(trackerPath, tracker.replace("\n\n## Audit runs", `\n${row}\n\n## Audit runs`), "utf8");
}

test("healthy and shipped example projects produce zero state drift warnings", async () => {
  for (const language of ["en", "zh"]) {
    const dir = exampleRoot(language);
    const manifestPath = path.join(dir, ".author-toolkit", "project.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const drift = await inspectProjectStateDrift(manifest, manifestPath);
    assert.deepEqual(drift, { warnings: [] });

    const validated = runValidator(["--project-root", dir]);
    assert.equal(validated.status, 0, validated.stderr);
    assert.match(validated.stdout, /5 checks, 0 failures/);
    assert.doesNotMatch(validated.stdout, /  warning:/);
  }

  const defaultRun = runValidator();
  assert.equal(defaultRun.status, 0, defaultRun.stderr);
  assert.match(defaultRun.stdout, /13 checks, 0 failures/);
  assert.doesNotMatch(defaultRun.stdout, /  warning:/);

  const templatePath = path.join(root, "skills", "author-project", "assets", "project-template.json");
  const template = JSON.parse(await readFile(templatePath, "utf8"));
  assert.deepEqual(await inspectProjectStateDrift(template, templatePath), { warnings: [] });
});

test("inspectProjectStateDrift flags pending_action drift only when latest active-scope run is newer and for a different stage", async (t) => {
  const { projectRoot, manifestPath, manifest, trackerPath } = await projectFixture(t);
  await mkdir(path.join(projectRoot, "reports", "diagnostics"), { recursive: true });
  await writeFile(path.join(projectRoot, "reports", "diagnostics", "2026-01-19_diag.md"), "# Diagnostics\n");

  await appendAuditRun(
    trackerPath,
    `| diagnostics | ${scopeId} | \`reports/diagnostics/2026-01-19_diag.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T10:00:00Z | operation_coverage=partial; findings=0 |`,
  );

  const drifted = await inspectProjectStateDrift(manifest, manifestPath);
  assert.equal(drifted.warnings.length, 1);
  assert.equal(drifted.warnings[0].code, "pending_action_drift");
  assert.equal(drifted.warnings[0].instancePath, "/pending_action");
  assert.match(drifted.warnings[0].message, /"diagnostics".*newer than pending_action "structure"/);

  const validated = runValidator(["--project-root", projectRoot]);
  assert.equal(validated.status, 0, validated.stderr);
  assert.match(validated.stdout, /5 checks, 0 failures/);
  assert.match(validated.stdout, /  warning: \/pending_action latest active-scope audit run for "diagnostics"/);
  const json = runValidator(["--project-root", projectRoot, "--json"]);
  assert.equal(json.status, 0, json.stderr);
  const result = JSON.parse(json.stdout);
  assert.equal(result.valid, true);
  assert.deepEqual(result.checks.find((row) => row.path === manifestPath).warnings, drifted.warnings);

  const sameStage = structuredClone(manifest);
  sameStage.pending_action.operation = "diagnostics";
  assert.deepEqual(await inspectProjectStateDrift(sameStage, manifestPath), { warnings: [] });

  const equalTimestamp = structuredClone(manifest);
  equalTimestamp.pending_action.updated_at = "2026-01-19T10:00:00Z";
  assert.deepEqual(await inspectProjectStateDrift(equalTimestamp, manifestPath), { warnings: [] });

  const newerPendingWithOffset = structuredClone(manifest);
  newerPendingWithOffset.pending_action.updated_at = "2026-01-19T18:00:01+08:00";
  assert.deepEqual(await inspectProjectStateDrift(newerPendingWithOffset, manifestPath), { warnings: [] });

  const noPending = structuredClone(manifest);
  delete noPending.pending_action;
  assert.deepEqual(await inspectProjectStateDrift(noPending, manifestPath), { warnings: [] });

  await appendAuditRun(
    trackerPath,
    `| structure | ${scopeId} | \`reports/diagnostics/2026-01-20_structure.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-20T10:00:00Z | operation_coverage=partial; findings=0 |`,
  );
  assert.deepEqual(await inspectProjectStateDrift(manifest, manifestPath), { warnings: [] });
});

test("inspectProjectStateDrift ignores audit runs from other scopes", async (t) => {
  const { manifestPath, manifest, trackerPath } = await projectFixture(t);
  await appendAuditRun(
    trackerPath,
    "| diagnostics | scope-historical | `reports/diagnostics/2026-01-20_old.md` | `conversational`, version `unknown`, degraded: false | full | 2026-01-20T10:00:00Z | operation_coverage=full; findings=2 |",
  );
  assert.deepEqual(await inspectProjectStateDrift(manifest, manifestPath), { warnings: [] });
});

test("inspectProjectStateDrift flags missing, scope-mismatched, or entry-lacking coverage-index.json for full tracked operations", async (t) => {
  const { projectRoot, manifestPath, manifest, trackerPath } = await projectFixture(t);
  manifest.pending_action.operation = "diagnostics";
  manifest.pending_action.updated_at = "2026-01-21T00:00:00Z";
  manifest.updated_at = "2026-01-21T00:00:00Z";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  await appendAuditRun(
    trackerPath,
    `| intake | ${scopeId} | \`reports/intake/2026-01-19_intake.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T08:00:00Z | operation_coverage=full; findings=0 |`,
  );
  await appendAuditRun(
    trackerPath,
    `| characters | ${scopeId} | \`reports/characters/2026-01-19_chars.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T09:00:00Z | operation_coverage=partial; findings=0 |`,
  );
  assert.deepEqual(await inspectProjectStateDrift(manifest, manifestPath), { warnings: [] });

  await appendAuditRun(
    trackerPath,
    `| diagnostics | ${scopeId} | \`reports/diagnostics/2026-01-19_diag1.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T10:00:00Z | operation_coverage=full; findings=1 |`,
  );
  await appendAuditRun(
    trackerPath,
    `| diagnostics | ${scopeId} | \`reports/diagnostics/2026-01-19_diag2.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T11:00:00Z | operation_coverage=full; findings=2 |`,
  );
  await appendAuditRun(
    trackerPath,
    `| prose | ${scopeId} | \`reports/prose/2026-01-19_prose.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T12:00:00Z | operation_coverage=full; findings=0 |`,
  );
  await appendAuditRun(
    trackerPath,
    `| ai-cleanup | ${scopeId} | \`reports/ai-cleanup/2026-01-19_ai.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | 2026-01-19T13:00:00Z | operation_coverage=full; findings=0 |`,
  );

  const missingIndex = await inspectProjectStateDrift(manifest, manifestPath);
  assert.equal(missingIndex.warnings.length, 3);
  assert.deepEqual(missingIndex.warnings.map((w) => w.code), [
    "coverage_index_drift",
    "coverage_index_drift",
    "coverage_index_drift",
  ]);
  assert.match(missingIndex.warnings[0].message, /"diagnostics".*reports\/coverage-index\.json is missing/);
  assert.match(missingIndex.warnings[1].message, /"prose".*reports\/coverage-index\.json is missing/);
  assert.match(missingIndex.warnings[2].message, /"ai-cleanup".*reports\/coverage-index\.json is missing/);

  const validatedMissing = runValidator(["--project-root", projectRoot]);
  assert.equal(validatedMissing.status, 0, validatedMissing.stderr);
  assert.match(validatedMissing.stdout, /  warning: \/reports\/coverage-index\.json active-scope audit run for "diagnostics"/);
  assert.match(validatedMissing.stdout, /5 checks, 0 failures/);

  const coveragePath = path.join(projectRoot, "reports", "coverage-index.json");
  await writeFile(
    coveragePath,
    JSON.stringify({
      schema_version: "1.0.0",
      scope_id: "scope-other",
      entries: [{ operation: "diagnostics", units: [], synthesis_report: null, synthesis_coverage: null }],
      updated_at: "2026-01-20T00:00:00Z",
    }),
    "utf8",
  );
  const wrongScope = await inspectProjectStateDrift(manifest, manifestPath);
  assert.equal(wrongScope.warnings.length, 3);
  assert.match(wrongScope.warnings[0].message, /records scope_id "scope-other" instead of "scope-example-revision"/);

  await writeFile(
    coveragePath,
    JSON.stringify({
      schema_version: "1.0.0",
      scope_id: scopeId,
      entries: [
        { operation: "diagnostics", units: [], synthesis_report: null, synthesis_coverage: null },
        { operation: "prose", units: [], synthesis_report: null, synthesis_coverage: null },
      ],
      updated_at: "2026-01-20T00:00:00Z",
    }),
    "utf8",
  );
  const missingEntry = await inspectProjectStateDrift(manifest, manifestPath);
  assert.equal(missingEntry.warnings.length, 1);
  assert.match(missingEntry.warnings[0].message, /"ai-cleanup".*lacks an entry for "ai-cleanup"/);

  await writeFile(
    coveragePath,
    JSON.stringify({
      schema_version: "1.0.0",
      scope_id: scopeId,
      entries: [
        { operation: "diagnostics", units: [], synthesis_report: null, synthesis_coverage: null },
        { operation: "prose", units: [], synthesis_report: null, synthesis_coverage: null },
        { operation: "ai-cleanup", units: [], synthesis_report: null, synthesis_coverage: null },
      ],
      updated_at: "2026-01-20T00:00:00Z",
    }),
    "utf8",
  );
  assert.deepEqual(await inspectProjectStateDrift(manifest, manifestPath), { warnings: [] });
});

test("inspectNavigationCache detects tracker-stale PROJECT_STATE.md from newer findings, newer audit runs, and count changes", async (t) => {
  const { projectRoot, manifestPath, manifest, trackerPath } = await projectFixture(t);
  await generateProjectDigest(projectRoot);
  const digestPath = path.join(projectRoot, "PROJECT_STATE.md");
  const baseDigest = await readFile(digestPath, "utf8");
  const pastGeneratedAt = "2026-01-18T10:00:00.000Z";
  await writeFile(
    digestPath,
    baseDigest.replace(/^- Generated at: `[^`]+`$/m, `- Generated at: \`${pastGeneratedAt}\``),
    "utf8",
  );

  const fresh = await inspectNavigationCache(projectRoot, manifest);
  assert.equal(fresh.state, "usable_snapshot");
  assert.equal(fresh.reusable, true);
  assert.deepEqual(fresh.issues, []);

  const newerIso = "2026-01-19T10:00:00Z";
  const originalTracker = await readFile(trackerPath, "utf8");

  await writeFile(
    trackerPath,
    originalTracker.replace("2026-01-17T18:00:00Z | No author decision recorded.", `${newerIso} | No author decision recorded.`),
    "utf8",
  );
  const newerFinding = await inspectNavigationCache(projectRoot, manifest);
  assert.equal(newerFinding.state, "stale");
  assert.equal(newerFinding.reusable, false);
  assert.equal(newerFinding.next_action, "withheld");
  assert.deepEqual(newerFinding.issues, ["cache generated before latest tracker finding update"]);

  await writeFile(
    trackerPath,
    originalTracker.replace("| full | 2026-01-17T18:00:00Z | Handwritten fixture;", `| full | ${newerIso} | Handwritten fixture;`),
    "utf8",
  );
  const newerRun = await inspectNavigationCache(projectRoot, manifest);
  assert.equal(newerRun.state, "stale");
  assert.equal(newerRun.reusable, false);
  assert.equal(newerRun.next_action, "withheld");
  assert.deepEqual(newerRun.issues, ["cache generated before latest tracker audit run"]);

  await writeFile(
    trackerPath,
    originalTracker.replace("| STRUCT-004 | structure | story-structure-audit | `manuscript/chapter-01.md`, chapter 1 | open |", "| STRUCT-004 | structure | story-structure-audit | `manuscript/chapter-01.md`, chapter 1 | resolved |"),
    "utf8",
  );
  const changedCounts = await inspectNavigationCache(projectRoot, manifest);
  assert.equal(changedCounts.state, "stale");
  assert.equal(changedCounts.reusable, false);
  assert.equal(changedCounts.next_action, "withheld");
  assert.deepEqual(changedCounts.issues, ["cache findings counts differ from current tracker"]);

  await writeFile(trackerPath, originalTracker, "utf8");
  await appendFinding(
    trackerPath,
    `| DIAG-001 | diagnostics | diagnostics | \`manuscript/chapter-01.md\`, chapter 1 | open | \`reports/structure/2026-01-17_structure.md\` | ${newerIso} | No author decision recorded. |`,
  );
  await appendAuditRun(
    trackerPath,
    `| diagnostics | ${scopeId} | \`reports/diagnostics/2026-12-13_diag.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | ${newerIso} | operation_coverage=full; findings=1 |`,
  );

  const combinedCache = await inspectNavigationCache(projectRoot, manifest);
  assert.equal(combinedCache.state, "stale");
  assert.equal(combinedCache.reusable, false);
  assert.deepEqual(combinedCache.issues, [
    "cache generated before latest tracker finding update",
    "cache generated before latest tracker audit run",
    "cache findings counts differ from current tracker",
  ]);

  const combinedDrift = await inspectProjectStateDrift(manifest, manifestPath);
  assert.deepEqual(combinedDrift.warnings.map((w) => w.code), [
    "pending_action_drift",
    "coverage_index_drift",
  ]);

  await generateProjectDigest(projectRoot);
  const afterRefresh = await inspectNavigationCache(projectRoot, manifest);
  assert.equal(afterRefresh.state, "usable_snapshot");
  assert.equal(afterRefresh.reusable, true);
  assert.deepEqual(afterRefresh.issues, []);

  assert.equal(trackerAuditRunRows(await readFile(trackerPath, "utf8")).length, 2);
});
