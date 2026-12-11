import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  TRACKER_STATUSES,
  decideFinding,
  extractReportEnvelope,
  prepareFindingDecision,
  recordFindingDecision,
  trackerFindingRows,
  validateTrackerV3Markdown,
} from "../scripts/lib/index.mjs";
import { readReport, readTracker, root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "findings.mjs");

const HISTORY_SECTION = `## Finding history

| Finding ID | Stage | Audit | Technique | Issue | Last report | Retention |
|---|---|---|---|---|---|---|
| RETIRED-001 | structure | story-structure-audit | midpoint | Retired midpoint observation. | \`evidence/structure/old.md\` | retired |
| STRUCT-004 | structure | story-structure-audit | climax | Retired climax observation. | \`evidence/structure/old.md\` | current |

`;

async function fixture(t, { bounded = false } = {}) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "finding-decisions-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectRoot = path.join(directory, "project");
  await mkdir(path.join(projectRoot, ".author-toolkit"), { recursive: true });
  await mkdir(path.join(projectRoot, "evidence"), { recursive: true });
  const report = path.join(projectRoot, "evidence", "report.md");
  const original = extractReportEnvelope(await readReport());
  original.engine.notes += " scope_id=scope-fixture operation_coverage=full";
  const source = `# Structure\n\n## Language coverage\n\nfull\n\n\`\`\`json\n${JSON.stringify(original, null, 2)}\n\`\`\`\n`;
  await writeFile(report, source, "utf8");
  await mkdir(path.join(projectRoot, "evidence", "structure"), { recursive: true });
  await writeFile(path.join(projectRoot, "evidence", "structure", "old.md"), source, "utf8");
  const manifest = JSON.parse(await readFile(path.join(root, "skills", "author-project", "assets", "project-template.json"), "utf8"));
  manifest.created_at = "2026-11-09T00:00:00Z";
  manifest.updated_at = manifest.created_at;
  manifest.language = "en";
  manifest.paths.audit_tracker = "state/custom-tracker.md";
  manifest.paths.reports = "evidence";
  if (bounded) manifest.evidence_retention = { mode: "bounded" };
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  await mkdir(path.join(projectRoot, "state"), { recursive: true });
  const trackerFile = path.join(projectRoot, "state", "custom-tracker.md");
  let tracker = (await readTracker()).replaceAll("`reports/structure/2026-01-17_structure.md`", "`evidence/structure/old.md`");
  if (bounded) tracker = tracker.replace("## Approvals", `${HISTORY_SECTION}## Approvals`);
  await writeFile(trackerFile, tracker, "utf8");
  return { directory: projectRoot, manifest, manifestPath, report, trackerFile };
}

function run(args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: "utf8" });
}

function decideArgs(manifestPath, overrides = {}) {
  const args = ["decide", "--manifest", manifestPath];
  if (overrides.findingId !== null) args.push("--finding-id", overrides.findingId ?? "STRUCT-001");
  if (overrides.status !== null) args.push("--status", overrides.status ?? "resolved");
  if (overrides.reason !== null) args.push("--reason", overrides.reason ?? "Author accepted the structural rewrite.");
  if (overrides.updatedAt !== undefined) args.push("--updated-at", overrides.updatedAt);
  if (overrides.report !== undefined) args.push("--report", overrides.report);
  if (overrides.extra) args.push(...overrides.extra);
  return args;
}

function changedLines(before, after) {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  assert.equal(beforeLines.length, afterLines.length);
  return afterLines
    .map((line, index) => (line === beforeLines[index] ? -1 : index))
    .filter((index) => index >= 0)
    .map((index) => ({ index, before: beforeLines[index], after: afterLines[index] }));
}

test("decide records one author decision and leaves every other tracker byte identical", async (t) => {
  const { directory, manifestPath, trackerFile } = await fixture(t);
  const before = await readFile(trackerFile, "utf8");
  const result = run(decideArgs(manifestPath, { updatedAt: "2026-12-11T00:00:00Z" }));
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output), [
    "finding_id",
    "previous_status",
    "status",
    "updated",
    "report",
    "reason",
  ]);
  assert.deepEqual(output, {
    finding_id: "STRUCT-001",
    previous_status: "open",
    status: "resolved",
    updated: "2026-12-11T00:00:00Z",
    report: "evidence/structure/old.md",
    reason: "Author accepted the structural rewrite.",
  });

  const after = await readFile(trackerFile, "utf8");
  const changed = changedLines(before, after);
  assert.equal(changed.length, 1, after);
  assert.match(changed[0].before, /^\| STRUCT-001 \| structure \| story-structure-audit \|/);
  assert.equal(
    changed[0].after,
    "| STRUCT-001 | structure | story-structure-audit | `manuscript/chapter-02.md`, chapter 2 | resolved | `evidence/structure/old.md` | 2026-12-11T00:00:00Z | Author accepted the structural rewrite. |",
  );
  const validation = await validateTrackerV3Markdown(after, directory);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.deepEqual(await readdir(path.dirname(trackerFile)), ["custom-tracker.md"]);
});

test("decide leaves the manifest, reports, review brief, and navigation cache alone", async (t) => {
  const { directory, manifestPath } = await fixture(t);
  const manifestBefore = await readFile(manifestPath, "utf8");
  const reportsBefore = (await readdir(path.join(directory, "evidence"))).sort();

  const result = run(decideArgs(manifestPath));
  assert.equal(result.status, 0, result.stderr);

  assert.equal(await readFile(manifestPath, "utf8"), manifestBefore);
  assert.deepEqual((await readdir(path.join(directory, "evidence"))).sort(), reportsBefore);
  for (const artifact of ["PROJECT_STATE.md", "evidence/review_brief.md"]) {
    await assert.rejects(access(path.join(directory, artifact)), `${artifact} must not be created`);
  }
});

test("decide accepts every tracker status and defaults the timestamp", async (t) => {
  for (const status of TRACKER_STATUSES) {
    const { manifestPath, trackerFile } = await fixture(t);
    const result = run(decideArgs(manifestPath, { status, reason: `Author recorded ${status}.` }));
    assert.equal(result.status, 0, `${status}: ${result.stderr}`);
    const output = JSON.parse(result.stdout);
    assert.equal(output.status, status);
    assert.equal(output.previous_status, "open");
    assert.match(output.updated, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const row = trackerFindingRows(await readFile(trackerFile, "utf8"))
      .find((candidate) => candidate.id === "STRUCT-001");
    assert.equal(row.status, status);
    assert.equal(row.reason, `Author recorded ${status}.`);
    assert.equal(row.updated, output.updated);
  }
});

test("decide rejects malformed arguments without reading the tracker", async (t) => {
  const { manifestPath, trackerFile } = await fixture(t);
  const before = await readFile(trackerFile, "utf8");
  const attempts = [
    decideArgs(manifestPath, { reason: null }),
    decideArgs(manifestPath, { reason: "   " }),
    decideArgs(manifestPath, { status: "approved" }),
    decideArgs(manifestPath, { status: null }),
    decideArgs(manifestPath, { findingId: "struct-001" }),
    decideArgs(manifestPath, { findingId: "STRUCT-1" }),
    decideArgs(manifestPath, { findingId: null }),
    decideArgs(manifestPath, { updatedAt: "not-a-time" }),
    decideArgs(manifestPath, { extra: ["--report", "evidence/report.md", "--report", "evidence/structure/old.md"] }),
    decideArgs(manifestPath, { extra: ["--count", "2"] }),
    decideArgs(manifestPath, { extra: ["--unknown", "value"] }),
    decideArgs(manifestPath, { reason: "First line.\nSecond line." }),
    decideArgs(manifestPath, { reason: "Unclosed `code span\\" }),
    ["decide", "--manifest", manifestPath, "--finding-id", "STRUCT-001", "--status", "resolved"],
    ["decide", "--finding-id", "STRUCT-001", "--status", "resolved", "--reason", "No manifest."],
    ["decide", "STRUCT-001", "--manifest", manifestPath],
  ];
  for (const args of attempts) {
    const result = run(args);
    assert.equal(result.status, 2, `${args.join(" ")}: ${result.stderr}`);
  }
  assert.equal(await readFile(trackerFile, "utf8"), before);
});

test("decide reports state failures and leaves the tracker byte-identical", async (t) => {
  const { directory, manifestPath, trackerFile } = await fixture(t);
  const before = await readFile(trackerFile, "utf8");

  const unknown = run(decideArgs(manifestPath, { findingId: "STRUCT-900" }));
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /finding STRUCT-900 is not in the Findings table/);

  for (const reason of ["pending author review", "待决定"]) {
    const placeholder = run(decideArgs(manifestPath, { reason }));
    assert.equal(placeholder.status, 1, placeholder.stderr);
    assert.match(placeholder.stderr, /record an actual decision or stale reason, not a pending placeholder/);
  }

  const outside = run(decideArgs(manifestPath, { report: "state/custom-tracker.md" }));
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /report must be beneath registered reports path/);

  const missing = run(decideArgs(manifestPath, { report: "evidence/missing.md" }));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /report does not exist or is not a file: evidence\/missing\.md/);

  const invalidTracker = before.replace("| full | 2026-01-17T18:00:00Z | Handwritten fixture;", "| full | not-a-time | Handwritten fixture;");
  await writeFile(trackerFile, invalidTracker, "utf8");
  const invalid = run(decideArgs(manifestPath));
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /run at must be a valid timestamp/);
  assert.equal(await readFile(trackerFile, "utf8"), invalidTracker);

  await writeFile(trackerFile, before.replace("| STRUCT-004 |", "| STRUCT-001 |"), "utf8");
  const duplicate = run(decideArgs(manifestPath, { findingId: "STRUCT-004" }));
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /duplicate finding ID: STRUCT-001/);

  await writeFile(trackerFile, before, "utf8");
  const invalidManifest = path.join(directory, ".author-toolkit", "invalid.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await writeFile(invalidManifest, JSON.stringify({ ...manifest, schema_version: "3.0.0" }), "utf8");
  const manifestFailure = run(decideArgs(invalidManifest));
  assert.equal(manifestFailure.status, 1);
  assert.match(manifestFailure.stderr, /findings tools require a valid v3\.1 project manifest/);

  await rm(trackerFile);
  const missingTracker = run(decideArgs(manifestPath));
  assert.equal(missingTracker.status, 1);
  assert.deepEqual(await readdir(path.dirname(trackerFile)), []);
  await writeFile(trackerFile, before, "utf8");

  await assert.rejects(
    decideFinding({
      manifest: manifestPath,
      findingId: "STRUCT-001",
      status: "resolved",
      reason: "Author accepted the structural rewrite.",
      updated: "2026-12-11T00:00:00Z",
    }, { ...manifest, updated_at: "2026-12-12T00:00:00Z" }),
    /project manifest changed before the finding decision/,
  );

  assert.equal(await readFile(trackerFile, "utf8"), before);
  assert.deepEqual(await readdir(path.dirname(trackerFile)), ["custom-tracker.md"]);
});

test("decide updates the current report only when one is given", async (t) => {
  const { manifestPath, trackerFile, report } = await fixture(t);
  const omitted = run(decideArgs(manifestPath, { findingId: "STRUCT-002" }));
  assert.equal(omitted.status, 0, omitted.stderr);
  assert.equal(JSON.parse(omitted.stdout).report, "evidence/structure/old.md");
  assert.match(await readFile(trackerFile, "utf8"), /\| STRUCT-002 \|[^\n]*\| `evidence\/structure\/old\.md` \|/);

  const relative = run(decideArgs(manifestPath, { findingId: "STRUCT-003", report: "evidence/report.md" }));
  assert.equal(relative.status, 0, relative.stderr);
  assert.equal(JSON.parse(relative.stdout).report, "evidence/report.md");

  const absolute = run(decideArgs(manifestPath, { findingId: "STRUCT-004", report }));
  assert.equal(absolute.status, 0, absolute.stderr);
  assert.equal(JSON.parse(absolute.stdout).report, "evidence/report.md");

  const tracker = await readFile(trackerFile, "utf8");
  const rows = trackerFindingRows(tracker);
  assert.equal(rows.find((row) => row.id === "STRUCT-002").report, "evidence/structure/old.md");
  assert.equal(rows.find((row) => row.id === "STRUCT-003").report, "evidence/report.md");
  assert.equal(rows.find((row) => row.id === "STRUCT-004").report, "evidence/report.md");
  assert.match(tracker, /\| STRUCT-003 \|[^\n]*\| `evidence\/report\.md` \|/);
});

test("decide preserves the recorded author decision through a later finding batch upsert", async (t) => {
  const { directory, manifestPath, report, trackerFile } = await fixture(t);
  const decision = run(decideArgs(manifestPath, {
    status: "dismissed",
    reason: "Author kept the scene as written.",
    updatedAt: "2026-12-11T00:00:00Z",
  }));
  assert.equal(decision.status, 0, decision.stderr);

  const recorded = run([
    "record-findings",
    "--manifest",
    path.join(directory, ".author-toolkit", "project.json"),
    "--report",
    report,
  ]);
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.deepEqual(JSON.parse(recorded.stdout).updated, ["STRUCT-001", "STRUCT-002", "STRUCT-003", "STRUCT-004"]);

  const row = trackerFindingRows(await readFile(trackerFile, "utf8"))
    .find((candidate) => candidate.id === "STRUCT-001");
  assert.equal(row.status, "dismissed");
  assert.equal(row.reason, "Author kept the scene as written.");
  assert.equal(row.updated, "2026-12-11T00:00:00Z");
  assert.equal(row.report, "evidence/report.md");
});

test("decide refuses a bounded-retention history finding and keeps the history table intact", async (t) => {
  const { manifestPath, trackerFile } = await fixture(t, { bounded: true });
  const before = await readFile(trackerFile, "utf8");

  const retired = run(decideArgs(manifestPath, { findingId: "RETIRED-001" }));
  assert.equal(retired.status, 1);
  assert.match(retired.stderr, /exists only in the bounded-retention finding history/);
  assert.equal(await readFile(trackerFile, "utf8"), before);

  const active = run(decideArgs(manifestPath, { findingId: "STRUCT-004", status: "deferred", reason: "Author deferred the climax question." }));
  assert.equal(active.status, 0, active.stderr);
  const after = await readFile(trackerFile, "utf8");
  const changed = changedLines(before, after);
  assert.equal(changed.length, 1, after);
  assert.match(changed[0].before, /^\| STRUCT-004 \|/);
  assert.ok(after.includes(HISTORY_SECTION), after);
  assert.equal(after.split("## Finding history").length, 2);
});

test("decide honors the shared write lock without changing the tracker", async (t) => {
  const { directory, manifest, manifestPath, trackerFile } = await fixture(t);
  const backups = path.join(directory, manifest.paths.backups);
  await mkdir(backups, { recursive: true });
  await writeFile(path.join(backups, ".writes.lock"), "other-process\n", "utf8");
  const before = await readFile(trackerFile, "utf8");

  const result = run(decideArgs(manifestPath));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /another project write is active/);
  assert.equal(await readFile(trackerFile, "utf8"), before);
});

test("decide documents its own contract in the help text", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /node scripts\/findings\.mjs decide --manifest FILE --finding-id ID --status STATUS --reason TEXT \[--report PATH\] \[--updated-at TIMESTAMP\]/,
  );
  assert.match(result.stdout, /author decision/);
});

test("the row edit resolves columns by header and round-trips pipe and backtick reasons", () => {
  const tracker = `## Findings

| Finding ID | Stage | Audit | Location | Updated | Status | Current report | Decision reason |
|---|---|---|---|---|---|---|---|
| STRUCT-001 | structure | story-structure-audit | \`manuscript/chapter-02.md\`, chapter 2 | 2026-01-17T18:00:00Z | open | \`reports/old.md\` | No author decision recorded. |

## Audit runs

## Approvals
`;
  const result = recordFindingDecision(tracker, {
    findingId: "STRUCT-001",
    status: "stale",
    reason: "保留 | 管道与 `代码`。",
    updated: "2026-12-11T00:00:00Z",
  });
  assert.equal(result.previous_status, "open");
  assert.equal(result.report, "reports/old.md");
  assert.equal(
    result.markdown,
    `## Findings

| Finding ID | Stage | Audit | Location | Updated | Status | Current report | Decision reason |
|---|---|---|---|---|---|---|---|
| STRUCT-001 | structure | story-structure-audit | \`manuscript/chapter-02.md\`, chapter 2 | 2026-12-11T00:00:00Z | stale | \`reports/old.md\` | \`\`保留 | 管道与 \`代码\`。\`\` |

## Audit runs

## Approvals
`,
  );
  const row = trackerFindingRows(result.markdown)[0];
  assert.equal(row.reason, "保留 | 管道与 `代码`。");
  assert.equal(row.status, "stale");
  assert.equal(row.updated, "2026-12-11T00:00:00Z");

  const withReport = recordFindingDecision(result.markdown, {
    findingId: "STRUCT-001",
    status: "resolved",
    reason: "Author accepted the rewrite.",
    updated: "2026-12-12T00:00:00Z",
    report: "reports/new.md",
  });
  assert.equal(withReport.report, "reports/new.md");
  assert.equal(trackerFindingRows(withReport.markdown)[0].report, "reports/new.md");

  assert.throws(
    () => recordFindingDecision(tracker, {
      findingId: "STRUCT-404",
      status: "resolved",
      reason: "Missing row.",
      updated: "2026-12-11T00:00:00Z",
    }),
    /finding STRUCT-404 is not in the Findings table/,
  );
});

test("decision arguments are validated before any shared state is read", () => {
  assert.deepEqual(
    prepareFindingDecision({
      findingId: "STRUCT-001",
      status: "resolved",
      reason: "  Author accepted the rewrite.  ",
      updatedAt: "2026-12-11T00:00:00Z",
      report: "evidence/report.md",
    }),
    {
      findingId: "STRUCT-001",
      status: "resolved",
      reason: "Author accepted the rewrite.",
      updated: "2026-12-11T00:00:00Z",
      report: "evidence/report.md",
    },
  );
  assert.match(prepareFindingDecision({ findingId: "STRUCT-001", status: "resolved", reason: "Recorded." }).updated, /^\d{4}-\d{2}-\d{2}T/);
  for (const selection of [
    { findingId: "struct-001", status: "resolved", reason: "Recorded." },
    { findingId: "STRUCT-001", status: "closed", reason: "Recorded." },
    { findingId: "STRUCT-001", status: "resolved", reason: "  " },
    { findingId: "STRUCT-001", status: "resolved", reason: "Recorded.", updatedAt: "yesterday-ish" },
    { findingId: "STRUCT-001", status: "resolved", reason: "Line one.\nLine two." },
  ]) {
    assert.throws(() => prepareFindingDecision(selection), (error) => error.code === "ERR_ARGUMENT");
  }
});
