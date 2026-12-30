import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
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
import { exampleRoot, readReport, readTracker, root } from "./helpers.mjs";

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

async function evidenceFixture(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "finding-evidence-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(exampleRoot(), directory, { recursive: true });
  const manifestPath = path.join(directory, ".author-toolkit/project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerFile = path.join(directory, manifest.paths.audit_tracker);
  const scope = manifest.current_scope;
  const report = extractReportEnvelope(await readReport());
  report.engine.notes = `scope_id=${scope.scope_id}; operation_coverage=full; coverage=full`;
  report.engine.degraded = false;
  const publish = async (name) => {
    report.report_id = name;
    report.inputs = scope.files.map((file) => ({ path: file.path, version: file.sha256, version_type: "sha256" }));
    const source = `reports/${name}.md`;
    await writeFile(path.join(directory, source), reportMarkdown(report));
    const result = run(["record-findings", "--manifest", manifestPath, "--report", source]);
    assert.equal(result.status, 0, result.stderr);
    return source;
  };
  const revise = async (index) => {
    const file = scope.files[index];
    const target = path.join(directory, file.path);
    const contents = await readFile(target, "utf8") + "New text.\n";
    await writeFile(target, contents);
    file.sha256 = createHash("sha256").update(contents).digest("hex");
    await writeFile(manifestPath, JSON.stringify(manifest));
  };
  const batch = (items, file = "-") => spawnSync(process.execPath, [
    tool, "decide-batch", "--manifest", manifestPath, "--batch", file, "--json",
  ], { cwd: root, encoding: "utf8", input: JSON.stringify(items) });
  const initial = await publish("first");
  return { directory, trackerFile, manifestPath, batch, publish, revise, initial, report, scope };
}

function reportMarkdown(report) {
  return "# Test\n\n## Language coverage\n\nfull\n\n```json\n" + JSON.stringify(report) + "\n```\n";
}

function stale(finding_id, report, reason = "EDIT-019") {
  return { finding_id, report, status: "stale", reason, expected_updated: "2026-01-17T18:00:00Z" };
}

function reopen(finding_id, report) {
  return { finding_id, report, status: "open" };
}

test("stale preview snapshots each open row's own report and timestamp without changing the tracker", async (t) => {
  const { directory, batch, report, publish, initial, manifestPath, trackerFile } = await evidenceFixture(t);
  report.findings = report.findings.slice(0, 1);
  const second = await publish("second");
  const decide = (findingId, status, reason) => run(decideArgs(manifestPath, { findingId, status, reason }));
  assert.equal(decide("STRUCT-002", "open", "Accepted | for later.").status, 0);
  assert.equal(decide("STRUCT-004", "dismissed", "Deliberate.").status, 0);
  // Tracker validation accepts whitespace between rows. Preview and submission
  // must still see every finding, even when several reports cover this file.
  const spaced = (await readFile(trackerFile, "utf8")).replace("| STRUCT-002 |", "  \n| STRUCT-002 |");
  await writeFile(trackerFile, spaced);
  const before = await readFile(trackerFile, "utf8");
  const preview = (...args) => run(["decide-batch", "--preview-stale", "--manifest", manifestPath, ...args]);
  const all = preview();
  assert.equal(all.status, 0, all.stderr);
  const { batch: items, previous_reasons } = JSON.parse(all.stdout);
  assert.deepEqual(items.map((row) => row.report), [second, initial, initial]);
  assert.deepEqual(items.map((row) => row.expected_updated), trackerFindingRows(before).slice(0, 3).map((row) => row.updated));
  assert.equal(previous_reasons["STRUCT-002"], "Accepted | for later.");
  assert.equal(batch(items).status, 2, "the snapshot alone cannot invalidate any row");
  const selected = preview("--finding-id", "STRUCT-003", "--finding-id", "STRUCT-001");
  assert.equal(selected.status, 0, selected.stderr);
  assert.deepEqual(JSON.parse(selected.stdout).batch, [items[2], items[0]]);
  for (const id of ["STRUCT-004", "STRUCT-999"]) assert.equal(preview("--finding-id", id).status, 1);
  for (const extra of [["--batch", "-"], ["--reason", "x"], ["--finding-id", "STRUCT-001", "--finding-id", "STRUCT-001"]]) {
    assert.equal(preview(...extra).status, 2);
  }
  assert.equal(await readFile(trackerFile, "utf8"), before);
  await assert.rejects(access(path.join(directory, "PROJECT_STATE.md")), { code: "ENOENT" });
  const submitted = JSON.parse(selected.stdout).batch.map((row) => ({ ...row, reason: "EDIT-019" }));
  assert.equal(decide("STRUCT-001", "open", "Accepted later.").status, 0);
  assert.match(batch(submitted).stderr, /Updated changed/);
  assert.equal(trackerFindingRows(await readFile(trackerFile, "utf8"))[2].status, "open");
  const applied = batch([submitted[0]]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(await readFile(path.join(directory, "PROJECT_STATE.md"), "utf8"), /open=2.*dismissed=1.*stale=1/);
  report.findings = extractReportEnvelope(await readReport()).findings;
  const latest = await publish("after-blank");
  const rows = trackerFindingRows(await readFile(trackerFile, "utf8"));
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => row.report === latest));
  assert.equal(rows[2].status, "stale");
});

test("a batch binds each recurrence to its own invalidation across edits and refreshes derived files once", async (t) => {
  const { batch, publish, revise, trackerFile, directory, initial, scope, report } = await evidenceFixture(t);
  const firstHash = scope.files[1].sha256;
  await revise(1);
  const first = batch([stale("STRUCT-001", initial, "EDIT-018 | `早期`")]);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).results[0].previous_reason, "No author decision recorded.");
  const secondReport = await publish("second");
  const secondHash = scope.files[1].sha256;
  await revise(1);
  const second = batch([stale("STRUCT-003", secondReport), stale("STRUCT-002", secondReport)]);
  assert.equal(second.status, 0, second.stderr);
  const latest = await publish("third");
  const prior = await readFile(trackerFile, "utf8");
  const items = ["STRUCT-003", "STRUCT-001", "STRUCT-002"].map((id) => reopen(id, latest));
  await writeFile(path.join(directory, "decisions.json"), JSON.stringify(items));
  const result = batch([], "decisions.json");
  assert.equal(result.status, 0, result.stderr);
  const { valid, results, review_brief, digest } = JSON.parse(result.stdout);
  assert.equal(valid, true);
  assert.equal(review_brief.reused, true);
  assert.equal(digest.refreshed, true);
  assert.deepEqual(results.map((item) => item.finding_id), items.map((item) => item.finding_id));
  assert.equal(new Set(results.map((item) => item.updated)).size, 1);
  const after = await readFile(trackerFile, "utf8");
  assert.equal(changedLines(prior, after).length, 3);
  const rows = trackerFindingRows(after);
  for (const row of rows.slice(0, 3)) {
    assert.equal(row.status, "open");
    assert.equal(row.report, latest);
    const old = trackerFindingRows(prior).find((entry) => entry.id === row.id);
    assert.ok(row.reason.includes(old.reason) && row.reason.includes(old.updated));
    const file = report.findings.find((entry) => entry.id === row.id).location.file;
    assert.ok(row.reason.includes(scope.files.find((entry) => entry.path === file).sha256));
  }
  assert.ok(rows[0].reason.includes(firstHash) && rows[0].reason.includes(initial));
  assert.ok(rows[2].reason.includes(secondHash) && rows[2].reason.includes(secondReport));
  assert.match(rows[0].reason, /EDIT-018 \| `早期`/);
  assert.match(rows[2].reason, /EDIT-019/);
  assert.doesNotMatch(rows[2].reason, /EDIT-018/);
  assert.match(await readFile(path.join(directory, "PROJECT_STATE.md"), "utf8"), /open=4.*stale=0/);
});

test("rejects overrides, single-row bypasses, decided IDs and any partial evidence batch", async (t) => {
  const { batch, initial, trackerFile, manifestPath, directory } = await evidenceFixture(t);
  assert.equal(run(decideArgs(manifestPath, { findingId: "STRUCT-004", status: "deferred" })).status, 0);
  const result = batch([stale("STRUCT-001", initial)]);
  assert.equal(result.status, 0, result.stderr);
  const paths = [trackerFile, path.join(directory, "PROJECT_STATE.md"), path.join(directory, "reports/review_brief.md")];
  const snapshot = () => Promise.all(paths.map((file) => readFile(file, "utf8")));
  const before = await snapshot();
  const valid = stale("STRUCT-002", initial);
  const item = reopen("STRUCT-001", initial);
  for (const invalid of [
    [{ finding_id: "STRUCT-002", report: initial, status: "stale", reason: "No expected version" }],
    [], [valid, valid], [valid, { ...item, reason: "EDIT-018" }], [valid, { ...item, status: "resolved" }],
    [valid, { ...item, previous_status: "open" }], [valid, { ...item, report: "../elsewhere.md" }],
  ]) {
    const failure = batch(invalid);
    assert.equal(failure.status, 2, failure.stderr);
  }
  for (const invalid of [
    stale("STRUCT-001", initial), stale("STRUCT-004", initial), stale("STRUCT-098", initial),
    reopen("STRUCT-003", initial), reopen("STRUCT-001", "reports/other.md"), { ...item, unit_id: "missing" },
  ]) {
    const failure = batch([valid, invalid]);
    assert.equal(failure.status, 1, failure.stderr);
  }
  for (const status of ["open", "stale"]) {
    const bypass = run(decideArgs(manifestPath, { status, report: initial, reason: "EDIT-018" }));
    assert.equal(bypass.status, 1);
    assert.match(bypass.stderr, /decide-batch/);
  }
  assert.deepEqual(await snapshot(), before);
});

test("batch CLI refuses conflicting flags and never publishes under a competing lock", async (t) => {
  const { manifestPath, trackerFile, initial, batch, directory } = await evidenceFixture(t);
  const before = await readFile(trackerFile, "utf8");
  for (const args of [
    ["decide-batch"], ["decide-batch", "--batch", "-", "--reason", "override"],
    ["decide-batch", "--batch", "--preview-stale"], ["decide-batch", "--batch", "-", "--finding-id", "STRUCT-001"],
    ["decide-batch", "--batch", "-", "--batch", "-"], ["decide", "--batch", "-"],
    ["record-findings", "--batch", "-"], ["next-finding-id", "STRUCT", "--batch", "-"],
  ]) {
    assert.equal(run([...args, "--manifest", manifestPath]).status, 2);
  }
  await writeFile(path.join(directory, "backups/.writes.lock"), "busy");
  const failure = batch([stale("STRUCT-001", initial)]);
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /another project write is active/);
  assert.equal(await readFile(trackerFile, "utf8"), before);
  await assert.rejects(access(path.join(directory, "PROJECT_STATE.md")), { code: "ENOENT" });
});

test("revalidation fails closed on mismatched report, dependency or scope and preserves all rows", async (t) => {
  const { directory, batch, revise, initial, trackerFile, report, publish } = await evidenceFixture(t);
  const invalidated = batch([stale("STRUCT-001", initial), stale("STRUCT-002", initial)]);
  assert.equal(invalidated.status, 0, invalidated.stderr);
  await revise(1);
  assert.match(batch([reopen("STRUCT-001", initial)]).stderr, /current in-scope/);
  const latest = await publish("new");
  const target = path.join(directory, latest);
  const before = await readFile(trackerFile, "utf8");
  const items = [reopen("STRUCT-002", latest), reopen("STRUCT-001", latest)];
  for (const change of [
    (r) => { r.findings.shift(); },
    (r) => { r.findings[0].audit = "other"; },
    (r) => { r.engine.notes = "scope_id=other; operation_coverage=full; coverage=full"; },
    (r) => { r.inputs.push({ path: "story-bible.md", version: "0".repeat(64), version_type: "sha256" }); },
    (r) => { r.inputs.push(r.inputs[0]); },
    (r) => { r.inputs.shift(); r.inputs.shift(); },
    (r) => { r.engine.notes += "; scope_id=other"; },
    (r) => { r.findings[0].location.file = "story-bible.md"; },
    (r) => { r.inputs[0].version = "1".repeat(64); },
  ]) {
    const changed = structuredClone(report);
    change(changed);
    await writeFile(target, reportMarkdown(changed));
    const failure = batch(items);
    assert.equal(failure.status, 1, failure.stderr);
    assert.equal(await readFile(trackerFile, "utf8"), before);
  }
  await writeFile(target, reportMarkdown(report));
  await writeFile(path.join(directory, report.inputs[1].path), "external edit");
  assert.match(batch(items).stderr, /manuscript content changed/);
  assert.equal(await readFile(trackerFile, "utf8"), before);
});

test("derived output failure identifies the committed batch and prevents replay", async (t) => {
  const { directory, initial, trackerFile, batch } = await evidenceFixture(t);
  await mkdir(path.join(directory, "PROJECT_STATE.md"));
  const items = [stale("STRUCT-001", initial), stale("STRUCT-002", initial)];
  const failure = batch(items);
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /tracker committed.*without replaying/);
  const rows = trackerFindingRows(await readFile(trackerFile, "utf8"));
  assert.deepEqual(rows.map((row) => row.status), ["stale", "stale", "open", "open"]);
  assert.match(batch(items).stderr, /expected an existing open/);
});

test("a later explicit decision still marked open blocks a queued invalidation", async (t) => {
  const { manifestPath, batch, initial, trackerFile } = await evidenceFixture(t);
  const items = [stale("STRUCT-001", initial), stale("STRUCT-002", initial)];
  const accepted = run(decideArgs(manifestPath, {
    findingId: "STRUCT-002", status: "open", reason: "Accepted for later work.",
  }));
  assert.equal(accepted.status, 0, accepted.stderr);
  const before = await readFile(trackerFile, "utf8");
  assert.match(batch(items).stderr, /Updated changed/);
  assert.equal(await readFile(trackerFile, "utf8"), before);
});

test("batch refresh cannot replace the Story Bible through a directory alias", async (t) => {
  const { manifestPath, directory, batch, initial, trackerFile } = await evidenceFixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await symlink("reports", path.join(directory, "alias"));
  manifest.paths.story_bible = "alias/review_brief.md";
  await writeFile(manifestPath, JSON.stringify(manifest));
  const target = path.join(directory, manifest.paths.story_bible);
  await writeFile(target, "Author intent.");
  const before = await readFile(trackerFile, "utf8");
  const result = batch([stale("STRUCT-001", initial)]);
  assert.match(result.stderr, /unsafe review brief/);
  assert.equal(await readFile(target, "utf8"), "Author intent.");
  assert.equal(await readFile(trackerFile, "utf8"), before);
});

test("revalidation accepts only the finding's verified local unit with matching dependencies", async (t) => {
  const { batch, publish, directory, initial, report, scope, revise } = await evidenceFixture(t);
  const items = [stale("STRUCT-001", initial), stale("STRUCT-002", initial), stale("STRUCT-003", initial)];
  const invalidated = batch(items);
  assert.equal(invalidated.status, 0, invalidated.stderr);
  const source = await publish("local");
  const dependency = { path: "story-bible.md" };
  dependency.sha256 = createHash("sha256").update(await readFile(path.join(directory, dependency.path))).digest("hex");
  report.inputs.push({ path: dependency.path, version: dependency.sha256, version_type: "sha256" });
  await writeFile(path.join(directory, source), reportMarkdown(report));
  const unit = {
    schema_version: "1.0.0", unit_id: "second-chapter", operation: "structure", scope_id: scope.scope_id,
    kind: "local", source_report: source, coverage: "full", paths: [scope.files[1]],
    dependencies: [dependency], subchecks: ["midpoint"], created_at: report.created_at,
  };
  const reference = { unit_id: unit.unit_id, path: "reports/local.json" };
  await writeFile(path.join(directory, reference.path), JSON.stringify(unit));
  scope.scope_id = "new-scope";
  await revise(0);
  await writeFile(path.join(directory, "reports/coverage-index.json"), JSON.stringify({
    schema_version: "1.0.0", scope_id: scope.scope_id, updated_at: report.created_at,
    entries: [{ operation: "structure", units: [reference], synthesis_report: null, synthesis_coverage: null }],
  }));
  const local = (id) => ({ ...reopen(id, source), unit_id: unit.unit_id });
  assert.match(batch([reopen("STRUCT-001", source)]).stderr, /report scope_id/);
  assert.match(batch([local("STRUCT-002")]).stderr, /no matching reusable coverage unit/);
  const result = batch([local("STRUCT-001")]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(JSON.parse(result.stdout).results[0].reason, /unit=second-chapter target=new-scope/);
  await writeFile(path.join(directory, dependency.path), "Changed intent.");
  assert.match(batch([local("STRUCT-003")]).stderr, /no matching reusable coverage unit/);
});
