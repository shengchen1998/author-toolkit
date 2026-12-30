import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  extractReportEnvelope, inspectFindings, readReportFindings, upsertTrackerAuditRuns, upsertTrackerFindings,
} from "../scripts/lib/index.mjs";
import { scaffoldReport } from "../scripts/lib/report-scaffold.mjs";
import { exampleRoot, manifestPath, readManifest, readReport, readTracker, root } from "./helpers.mjs";

const original = extractReportEnvelope(await readReport());
const review = "reports/observations.md";
const clean = "reports/clean.md";
const stage = "current-scope-review";
const file = original.findings[0].location.file;

function run(manifest, ...args) {
  return spawnSync(process.execPath, [
    path.join(root, "scripts/findings.mjs"), "inspect", "--manifest", manifest, ...args,
  ], { encoding: "utf8" });
}

async function fixture(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "finding-inspection-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  const manifest = path.join(project, ".author-toolkit/project.json");
  const tracker = path.join(project, "audit-tracker.md");
  const audit = "author-review-standards";
  const notes = "scope_id=scope-example-revision; review_mode=current-scope; subchecks=standards; operation_coverage=full; coverage=full";
  const findings = Array.from({ length: 15 }, (_, index) => ({
    id: `STANDARD-${101 + index}`, audit, technique: "Blocking", severity: "suggestion", confidence: "judgment",
    location: { scope: "line", file: index === 1 ? "manuscript/other.md" : file, line: 41, quote: "Ning | Mei" },
    issue: `Stable issue ${index}`, recommendation: "Check the movement.",
  }));
  const draft = findings.map((item, index) => ({ ...item, id: `NEW-${101 + index}`, issue: `Recent issue ${index}` }));
  const { markdown, envelope } = scaffoldReport({
    body: "## Language coverage\n\nfull",
    envelope: { ...original, stage, audit, engine: { ...original.engine, notes }, findings, report_id: "observations" },
    reviewDraft: { findings: draft }, draftEvidence: { sha256: "b".repeat(64), finding_count: draft.length },
    reviewDispositions: draft.map((item, index) => ({ source_id: item.id, finding_id: findings[index].id })),
  });
  await writeFile(path.join(project, review), markdown);
  const verified = scaffoldReport({
    body: "## Language coverage\n\nfull", envelope: { ...original, findings: [], report_id: "clean" },
  });
  await writeFile(path.join(project, clean), verified.markdown);
  const rows = upsertTrackerFindings(await readTracker(), [{ path: review, envelope }]).markdown
    .replace(`open | \`${review}\``, `resolved | \`${clean}\``)
    .replace(/^(\| STANDARD-101 .*?)No author decision recorded\./m, "$1`Keep A | B.`")
    .replace(/^(\| STANDARD-103 .*?) open /m, "$1 stale ");
  await writeFile(tracker, rows);
  return { project, manifest, tracker, rows, envelope };
}

test("inspect follows IDs in request order and distinguishes a clean decision link from a registered observation", async (t) => {
  const { manifest, tracker, rows, envelope } = await fixture(t);
  const query = { manifest, findingIds: ["STANDARD-101"] };
  const { findings: [missing] } = await inspectFindings(query, await readManifest());
  assert.equal(missing.current_report, clean);
  assert.equal(missing.report, null);
  assert.equal(missing.issue, null);
  assert.equal(missing.reason, "Keep A | B.");
  const registered = upsertTrackerAuditRuns(rows, [{ path: review, envelope }]).markdown;
  await writeFile(tracker, registered);
  const result = run(manifest, "--finding-id", "STANDARD-103", "--finding-id", "STANDARD-101", "--json");
  assert.equal(result.status, 0, result.stderr);
  const { findings: [recent, resolved], omitted_count, next_offset } = JSON.parse(result.stdout);
  assert.equal(recent.id, "STANDARD-103");
  assert.equal(recent.status, "stale");
  assert.equal(recent.current_report, review);
  assert.equal(recent.issue, "Stable issue 2");
  assert.deepEqual(recent.observed_issues, ["Recent issue 2"]);
  assert.equal(resolved.id, "STANDARD-101");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.reason, "Keep A | B.");
  assert.equal(resolved.current_report, clean);
  assert.equal(resolved.report, review);
  assert.equal(resolved.location.quote, "Ning | Mei");
  assert.equal(omitted_count, 0);
  assert.equal(next_offset, null);
  assert.equal(await readFile(tracker, "utf8"), registered);
});

test("inspect filters by status and stage, then exact observed path before paging in tracker order", async (t) => {
  const { manifest } = await fixture(t);
  const args = ["--status", "open", "--status", "resolved", "--status", "stale", "--stage", stage, "--path", file];
  const result = run(manifest, ...args);
  assert.equal(result.status, 0, result.stderr);
  const first = JSON.parse(result.stdout);
  assert.equal(first.unlocated_count, 1);
  assert.equal(first.findings.length, 12);
  assert.equal(first.findings[0].id, "STANDARD-103");
  assert.equal(first.findings.at(-1).id, "STANDARD-114");
  assert.equal(first.omitted_count, 1);
  assert.equal(first.next_offset, 12);
  const last = JSON.parse(run(manifest, ...args, "--offset", String(first.next_offset)).stdout);
  assert.deepEqual(last.findings.map(({ id }) => id), ["STANDARD-115"]);
  assert.equal(last.omitted_count, 0);
  assert.equal(last.next_offset, null);
});

test("inspect reads older structure reports without changing the evidence requirements for ingestion", async () => {
  const result = run(manifestPath(), "--finding-id", "STRUCT-001");
  assert.equal(result.status, 0, result.stderr);
  const [row] = JSON.parse(result.stdout).findings;
  assert.equal(row.issue, original.findings[0].issue);
  assert.equal(row.observed_issues, null);
  await assert.rejects(readReportFindings(path.join(exampleRoot(), row.report), exampleRoot()), /scope_id/);
});

test("inspect rejects invalid selections, unknown IDs, malformed reviews and symlinks", async (t) => {
  const { manifest, project } = await fixture(t);
  for (const args of [
    [], ["--finding-id", "STANDARD-101", "--finding-id", "STANDARD-101"],
    ["--finding-id", "standard-101"], ["--status", "pending"], ["--status", "open", "--offset", "-1"],
    ["--status", "open", "--path", "../other.md"], ["--status", "open", "--finding-id", "STANDARD-101"],
    ["--finding-id", "STANDARD-101", "--offset", "0"], ["--status", "open", "--stage", "typo"],
  ]) assert.equal(run(manifest, ...args).status, 2, args.join(" "));
  const unknown = run(manifest, "--finding-id", "STANDARD-101", "--finding-id", "STANDARD-999");
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown tracker finding ID: STANDARD-999/);
  const report = path.join(project, review);
  const query = { manifest, findingIds: ["STANDARD-103"] };
  const projectManifest = await readManifest();
  const before = await readFile(report, "utf8");
  await writeFile(report, before.replace("scope_id=", "prior_scope="));
  await assert.rejects(inspectFindings(query, projectManifest), /scope_id/);
  await rename(report, `${report}.old`);
  await symlink(`${report}.old`, report);
  await assert.rejects(inspectFindings(query, projectManifest), /regular file/);
});
