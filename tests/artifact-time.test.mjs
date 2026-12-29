import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { timestampWarnings } from "../scripts/lib/artifact-time.mjs";
import { refreshPendingForEvidence } from "../scripts/lib/pending-artifacts.mjs";
import { syncTrackerFindingHistory, trackerFindingHistory } from "../scripts/lib/tracker-history.mjs";
import { createEvidenceFixture } from "./evidence-fixture.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const now = "2026-12-19T01:02:03.456Z";
const stamp = "2026-12-19T010203Z";
const setup = path.join(root, "skills/setup-author-toolkit");
const clock = `import { mock } from 'node:test'; mock.timers.enable({ apis: ['Date'], now: ${Date.parse(now)} });`;

function cli(name, args, input, status = 0, preload = "") {
  const result = spawnSync(process.execPath, [
    "--import", `data:text/javascript,${encodeURIComponent(clock + preload)}`,
    path.join(setup, "scripts", `${name}.mjs`), ...args,
  ], { encoding: "utf8", input });
  assert.equal(result.status, status, result.stderr || result.stdout);
  return status === 0 ? JSON.parse(result.stdout) : result.stderr;
}

async function project(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const dir = await mkdtemp(path.join(output, "artifact-time-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { projectRoot, manifest } = await createEvidenceFixture(exampleRoot("en"), path.join(setup, "assets"), path.join(dir, "project"));
  const body = path.join(dir, "body.md");
  const envelope = path.join(dir, "envelope.json");
  await writeFile(body, "# Report\n\n## Language coverage\n\nfull (en)\n");
  await writeFile(envelope, JSON.stringify({
    audit: "timeline",
    skill: { name: "revise-draft" },
    engine: { name: "conversational", version: "unknown", degraded: false, notes: "operation_coverage=full; subchecks=structure; coverage=full (en); unit=chapter-01; parent=none." },
  }));
  const report = [
    "--manifest", path.join(projectRoot, ".author-toolkit/project.json"),
    "--body", body, "--envelope", envelope, "--preset", "diagnostics", "--scope-id", manifest.current_scope.scope_id,
    "--record-findings", "--json",
  ];
  const pending = ["--project-root", projectRoot, "--operation", "diagnostics", "--status", "awaiting_author", "--reason", "Review", "--session-note-stdin", "--digest"];
  return { projectRoot, report, pending, envelope };
}

function limitHistoryReads(limit, suffix = "/reports/current-scope-review/intent-r1.md") {
  return `
    import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const read = fs.readFile;
    let count = 0;
    fs.readFile = async (file, ...args) => {
      if (String(file).endsWith(${JSON.stringify(suffix)}) && ++count > ${limit}) {
        throw new Error('excessive history reads');
      }
      return read(file, ...args);
    };
    syncBuiltinESMExports();
  `;
}

test("retention protects inline and indexed pending notes even with a later historical session", async (t) => {
  const { projectRoot, pending } = await project(t);
  const roots = ["--project-root", projectRoot];
  const args = [...roots, "--operation", "diagnostics"];
  const note = "- Operation: diagnostics\n";
  cli("set-pending", [...pending, "--updated-at", "2026-12-19T01:15:03Z"], note);
  const inline = cli("set-pending", pending, note).session_note.path;
  const other = ["story-bible.md", "audit-tracker.md", "reports/coverage-index.json", "reports/review_brief.md",
    "manuscript/chapter-01.md", "manuscript/chapter-02.md", "manuscript/chapter-03.md"];
  const indexed = cli("set-pending", [...pending, "--inherit-artifacts", ...other.flatMap((file) => ["--artifact", file])], note);
  assert.equal(indexed.artifact_count, 9);
  assert.ok(!indexed.pending_action.artifacts.includes(indexed.session_note.path));
  const plan = cli("evidence-retention", args);
  for (const file of [inline, indexed.session_note.path]) {
    assert.ok(!plan.candidates.includes(file), file);
    assert.ok(plan.protected_paths.includes(file), file);
  }
  cli("evidence-retention", [...args, "--enable", "--apply"]);
  await refreshPendingForEvidence({
    projectRoot,
    manifestPath: path.join(projectRoot, ".author-toolkit/project.json"),
    operation: "diagnostics",
    artifacts: ["reports/coverage-index.json", "reports/current-scope-review/intent-r2.md"],
    updatedAt: now,
  });
  const index = JSON.parse(await readFile(path.join(projectRoot, indexed.pending_action.artifact_index), "utf8"));
  assert.deepEqual(index.artifacts.slice(8), [indexed.session_note.path, "reports/current-scope-review/intent-r2.md"]);
  for (const file of [inline, indexed.session_note.path]) assert.equal(await readFile(path.join(projectRoot, file), "utf8"), note);
  assert.equal(cli("check", [...roots, "--full", "--json"]).valid, true);
});

test("digest breaks explicit timestamp ties across directories by auto ID, reading only tied reports", async (t) => {
  const { projectRoot, report, pending } = await project(t);
  const write = (dir) => cli("scaffold-report", [...report, "--output-dir", dir, "--created-at", now]);
  const older = write("reports/z");
  const latest = write("reports/a");
  assert.equal(path.basename(older.path), path.basename(latest.path));
  assert.equal(latest.report_id, `${older.report_id}-002`);
  cli("set-pending", pending, "Note\n");
  const digest = await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8");
  assert.ok(digest.includes(`Latest report: \`${latest.path}\``));
  const roots = ["--project-root", projectRoot];
  assert.equal(cli("check", [...roots, "--full", "--json"]).evidence.selection.latest_report, latest.path);
  assert.deepEqual(cli("evidence-retention", [...roots, "--operation", "diagnostics"]).candidates, [older.path]);
  cli("set-pending", pending, "Another note\n", 0, limitHistoryReads(0));
});

test("auto allocation and locked ingestion read retained history only once", async (t) => {
  const { report } = await project(t);
  const published = cli("scaffold-report", [...report, "--output-dir", "reports/diagnostics"], undefined, 0, limitHistoryReads(1));
  assert.deepEqual(published.record_findings.audit_runs.inserted, [published.path]);
});

test("same-second installed reports and sessions preserve UTC, latest pointers and bounded retention", async (t) => {
  const { projectRoot, report, pending } = await project(t);
  const roots = ["--project-root", projectRoot];
  const output = ["--output-dir", "reports/diagnostics"];
  const first = cli("scaffold-report", [...report, ...output]);
  const second = cli("scaffold-report", [...report, ...output]);
  const third = cli("scaffold-report", [...report, "--output-dir", "reports/another"]);
  for (const [index, result] of [first, second, third].entries()) {
    const suffix = ["", "-002", "-003"][index];
    assert.equal(result.created_at, now);
    assert.equal(result.report_id, `DIAGNOSTICS-20261219T010203Z${suffix}`);
    assert.equal(path.basename(result.path), `${stamp}${suffix}_diagnostics.md`);
    assert.deepEqual(result.record_findings.audit_runs.inserted, [result.path]);
  }
  assert.match(cli("scaffold-report", [...report, "--output", first.path], undefined, 1), /already exists/);
  assert.match(cli("scaffold-report", [...report, ...output, "--created-at", now], undefined, 1), /already exists/);
  const note = "- Operation: diagnostics\n- Next action: ";
  const old = cli("set-pending", pending, `${note}First\n`);
  await utimes(path.join(projectRoot, old.session_note.path), new Date(), new Date("2030-01-01"));
  const latest = cli("set-pending", pending, `${note}Second\n`, 0, limitHistoryReads(0, third.path));
  assert.equal(latest.session_note.path, `sessions/${stamp}-002_diagnostics.md`);
  assert.deepEqual(latest.pending_action.artifacts, [latest.session_note.path]);
  assert.equal(latest.pending_action.updated_at, now);
  assert.match(cli("set-pending", [...pending, "--updated-at", now], "Another\n", 1), /already exists/);
  assert.equal(await readFile(path.join(projectRoot, old.session_note.path), "utf8"), `${note}First\n`);
  const digest = await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8");
  assert.ok(digest.includes(`Latest session: \`${latest.session_note.path}\``));
  assert.ok(digest.includes(`Latest report: \`${third.path}\``));
  assert.ok(digest.includes("Next action: Second"));
  const full = () => cli("check", [...roots, "--full", "--json"]).evidence.selection.latest_report;
  assert.equal(full(), third.path);
  const retired = cli("evidence-retention", [...roots, "--operation", "diagnostics", "--enable", "--apply"]);
  assert.deepEqual(retired.deleted.sort(), [first.path, second.path, old.session_note.path].sort());
  assert.equal(full(), third.path);
  const next = cli("set-pending", pending, `${note}Third\n`);
  assert.equal(next.session_note.path, `sessions/${stamp}-003_diagnostics.md`);
  const fourth = cli("scaffold-report", [...report, ...output]);
  assert.equal(fourth.path, `reports/diagnostics/${stamp}-004_diagnostics.md`);
  assert.equal(full(), fourth.path);
});

test("an explicit report path still receives a unique ID and failed ingestion rolls back its own suffix", async (t) => {
  const { projectRoot, report, envelope } = await project(t);
  const first = cli("scaffold-report", [...report, "--output", "reports/manual.md"]);
  const output = ["--output-dir", "reports/diagnostics"];
  const second = cli("scaffold-report", [...report.filter((arg) => arg !== "--record-findings"), ...output]);
  assert.equal(first.path, "reports/manual.md");
  assert.equal(second.report_id, `${first.report_id}-002`);
  const source = await readFile(envelope, "utf8");
  await writeFile(envelope, JSON.stringify({ ...JSON.parse(source), report_id: first.report_id }));
  assert.match(cli("scaffold-report", [...report, ...output], undefined, 1), /duplicate report ID/);
  await writeFile(envelope, source);
  await writeFile(path.join(projectRoot, "audit-tracker.md"), "# Broken tracker\n");
  cli("scaffold-report", [...report, ...output], undefined, 1);
  await assert.rejects(readFile(path.join(projectRoot, `reports/diagnostics/${stamp}-003_diagnostics.md`)), { code: "ENOENT" });
  assert.ok((await readFile(second.absolute_path, "utf8")).includes(second.report_id));
});

test("offsets and fractional seconds order evidence and finding history by instant; future warnings are advisory", async (t) => {
  const { projectRoot, report, pending } = await project(t);
  const write = (date, name) => cli("scaffold-report", [...report, "--output", `reports/${name}.md`, "--created-at", date]);
  const offset = write("2026-12-19T09:02:02+08:00", "z");
  const whole = write("2026-12-19T01:02:03Z", "y");
  const latest = write(now, "a");
  const roots = ["--project-root", projectRoot];
  assert.equal(cli("check", [...roots, "--full", "--json"]).evidence.selection.latest_report, latest.path);
  const plan = cli("evidence-retention", [...roots, "--operation", "diagnostics"]);
  assert.deepEqual(plan.candidates.sort(), [offset.path, whole.path].sort());
  const records = [latest, whole, offset].map((record) => ({ path: record.path, envelope: {
    ...record, findings: [{ id: "DIAG-001", audit: "timeline", technique: "timing", issue: "order" }],
  } }));
  const history = syncTrackerFindingHistory("## Approvals\n", records);
  assert.equal(trackerFindingHistory(history)[0].report, latest.path);
  const future = "2026-12-19T01:15:03Z";
  assert.equal(write(future, "future").warnings[0].field, "created_at");
  assert.equal(cli("set-pending", [...pending, "--updated-at", future], "Future\n").warnings[0].field, "updated_at");
  assert.equal(cli("check", [...roots, "--full", "--json"]).valid, true);
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  assert.deepEqual(timestampWarnings("2026-12-19T01:07:03.456Z", "created_at"), []);
});
