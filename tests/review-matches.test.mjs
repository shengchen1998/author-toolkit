import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { extractReportEnvelope, reviewMatches, stageReviewDraft, upsertTrackerAuditRuns, upsertTrackerFindings } from "../scripts/lib/index.mjs";
import { scaffoldReport } from "../scripts/lib/report-scaffold.mjs";
import { checkReviewDecisions } from "../scripts/lib/review-matches.mjs";
import { sha256 } from "../scripts/lib/state-files.mjs";
import { exampleRoot, readManifest, readReport, readTracker, root } from "./helpers.mjs";

const original = extractReportEnvelope(await readReport());
const { path: file } = (await readManifest()).current_scope.files[0];
const audit = "author-review-standards";
const notes = "scope_id=scope-example-revision; review_mode=current-scope; unit=part; subchecks=standards; reviewer=job; context_source=isolated; operation_coverage=full; coverage=full";
const text = "\uFEFFFirst line\r\n\r\nSecond paragraph\r\n\r\nNing tried the lock.\r\nThe key broke.\r\n";
const historyPath = "reports/history.md";

function currentObservation(number, line, technique, issue, quote) {
  return observation(number, line, technique, issue, quote ?? text.split("\r\n")[line - 1]);
}

function observation(number, line, technique, issue, quote) {
  return {
    id: `STANDARD-${String(number).padStart(3, "0")}`, audit, technique, issue,
    location: { file, scope: "line", line, ...(quote && { quote }) },
    severity: "suggestion", confidence: "judgment", recommendation: "Revisit this passage.",
  };
}

async function fixture(t, findings, prior = []) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "review-matches-"));
  t.after(() => rm(project, { force: true, recursive: true }));
  await cp(exampleRoot(), project, { recursive: true });
  const manifest = await readManifest();
  const manifestPath = path.join(project, ".author-toolkit/project.json");
  manifest.current_scope.files[0].sha256 = sha256(text);
  await writeFile(path.join(project, file), text);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const envelope = { ...original, stage: "current-scope-review", audit, engine: { ...original.engine, notes }, findings: prior };
  const markdown = `## Language coverage\n\nfull\n\n## Review coverage\n\nfull\n\n\`\`\`json\n${JSON.stringify(envelope)}\n\`\`\`\n`;
  await writeFile(path.join(project, historyPath), markdown);
  const tracker = upsertTrackerFindings(await readTracker(), [{ path: historyPath, envelope }]).markdown;
  const trackerFile = path.join(project, manifest.paths.audit_tracker);
  await writeFile(trackerFile, tracker.replace(/^(\| STANDARD-001 .*?) open (.*)No author decision recorded\./m, "$1 resolved $2Revised the timing."));
  const draft = { body: "Current observations", engine: { notes }, findings };
  const staged = await stageReviewDraft(project, Buffer.from(JSON.stringify(draft)));
  const options = {
    manifest: manifestPath, reviewDraftFile: staged.path, reviewDraftSha256: staged.sha256, reviewDraftCount: staged.finding_count,
  };
  const run = (...extra) => spawnSync(process.execPath, [
    path.join(root, "scripts/findings.mjs"), "review-matches", "--manifest", manifestPath,
    "--review-draft", staged.path, "--review-draft-sha256", staged.sha256,
    "--review-draft-count", String(staged.finding_count), "--json", ...extra,
  ], { cwd: root, encoding: "utf8" });
  return { run, project, trackerFile, manifest, options };
}

test("review-matches keeps same-line issues distinct, finds shifted quotations and preserves prior decisions", async (t) => {
  const shifted = currentObservation(21, 5, "Blocking", "No one gave Ning the key.");
  const partial = currentObservation(22, 6, "Physical   logic", "She still has no free hand.");
  const fresh = currentObservation(23, 3, "Diction", "Unrelated wording concern.");
  const other = observation(4, 5, "Blocking", "No one gave Ning the key.");
  const { run, trackerFile } = await fixture(t, [shifted, partial, fresh], [
    observation(1, 5, "Timing", "The clock was off."),
    observation(2, 5, "Pacing", "The scene stalls."),
    observation(3, 3, "Setup", "The lock was not introduced.", "Ning…lock."),
    { ...other, audit: "author-review-intent" },
    { ...other, id: "STANDARD-005", location: { ...other.location, file: "manuscript/chapter-02.md" } },
    observation(6, 1, "Physical logic", "Ning needs two hands for both actions."),
  ]);
  const before = await readFile(trackerFile);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const { stage, observations } = JSON.parse(result.stdout);
  assert.equal(stage, "current-scope-review");
  assert.deepEqual(observations.map((item) => item.source), [shifted, partial, fresh]);
  const [first, second, last] = observations;
  assert.equal(first.excerpt, "Ning tried the lock.");
  assert.deepEqual(first.candidates.map((item) => [item.id, item.signals]), [
    ["STANDARD-003", ["quote"]], ["STANDARD-001", ["lines"]], ["STANDARD-002", ["lines"]],
  ]);
  assert.equal(first.candidates[1].status, "resolved");
  assert.equal(first.candidates[1].compare_if_new, true);
  assert.equal(first.candidates[2].compare_if_new, undefined);
  assert.equal(first.candidates[1].reason, "Revised the timing.");
  assert.equal(first.candidates[1].report, historyPath);
  assert.equal(first.candidates[0].location.line, 3);
  assert.equal(first.candidates[0].issue, "The lock was not introduced.");
  assert.deepEqual(second.candidates.map((item) => [item.id, item.signals]), [["STANDARD-006", ["technique"]]]);
  assert.deepEqual(last.candidates.map((item) => item.id), ["STANDARD-003"]);
  assert.equal("finding_id" in first, false);
  assert.deepEqual(await readFile(trackerFile), before);
});

test("review-matches keeps empty results and bounds history after ranking corroborating signals", async (t) => {
  const issue = observation(30, 1, "Rhythm", "Abrupt opening.", "First line");
  const other = currentObservation(31, 3, "Setting", "The room is unclear.");
  const prior = Array.from({ length: 14 }, (_, i) => observation(i + 1, 1, "Sound", `Noise ${i}`));
  prior.push({ ...issue, id: "STANDARD-015" });
  prior.push(observation(16, 6, "Diction", issue.issue));
  const { options, manifest } = await fixture(t, [issue, other], prior);
  const { observations: [first, second] } = await reviewMatches(options, manifest);
  assert.equal(first.candidates.length, 12);
  assert.equal(first.excerpt, "First line");
  assert.equal(first.omitted_count, 4);
  assert.equal(first.candidates[0].id, "STANDARD-015");
  assert.equal(first.candidates[1].id, "STANDARD-016");
  assert.deepEqual(second.candidates, []);
  assert.equal(second.omitted_count, 0);
  const summary = await reviewMatches({ ...options, summary: true }, manifest);
  assert.equal(summary.observations[0].candidates.length, 3);
  assert.equal(summary.observations[0].omitted_count, 13);
  assert.equal(summary.observations[0].candidates[0].observed_issues, null);
  const detail = await reviewMatches({ ...options, sourceId: issue.id }, manifest);
  assert.equal(detail.observations.length, 1);
  assert.equal(detail.observations[0].candidates.length, 16);
  assert.equal(detail.observations[0].omitted_count, 0);
  assert.deepEqual(detail.observations[0].source, issue);
});

test("one detail query recovers a possible recurrence outside the first three matches on a crowded line", async (t) => {
  const source = currentObservation(40, 5, "Intent", "It is unclear what Ning needs behind the door.");
  const other = currentObservation(41, 6, "Timing", "When did the key break?");
  const prior = [
    observation(1, 5, "Timing", "The clock was off."),
    observation(2, 5, "Distance", "The lock is too far away."),
    observation(3, 5, "Pacing", "The action stalls."),
    observation(4, 5, "Motivation", "Why does Ning want to get inside?"),
    observation(5, 6, "Setup", "The broken key appears too early."),
  ];
  const { run, trackerFile } = await fixture(t, [
    source, currentObservation(42, 3, "Voice", "Abrupt shift."), other,
  ], prior);
  const tracker = (await readFile(trackerFile, "utf8")).replace(
    /^(\| STANDARD-004 .*?) open (.*)No author decision recorded\./m, "$1 stale $2The scene changed.",
  );
  await writeFile(trackerFile, tracker);
  const summary = run("--summary");
  assert.equal(summary.status, 0, summary.stderr);
  const [lead] = JSON.parse(summary.stdout).observations;
  assert.equal(lead.omitted_count, 1);
  assert.deepEqual(lead.candidates.map(({ id }) => id), prior.slice(0, 3).map(({ id }) => id));

  const detail = run("--source-id", other.id, "--source-id", source.id);
  assert.equal(detail.status, 0, detail.stderr);
  const observations = JSON.parse(detail.stdout).observations;
  assert.deepEqual(observations.map((item) => item.source), [source, other]);
  assert.deepEqual(observations.map((item) => item.omitted_count), [0, 0]);
  const match = observations[0].candidates[3];
  assert.equal(match.id, prior[3].id);
  assert.equal(match.issue, prior[3].issue);
  assert.equal(match.status, "stale");
  assert.equal(match.reason, "The scene changed.");
  assert.equal(observations[1].candidates[0].id, prior[4].id);
  assert.equal(run("--source-id", other.id, "--source-id", other.id).status, 2);
  assert.equal(run("--source-id", other.id, "--source-id", "STANDARD-999").status, 1);
  assert.equal(await readFile(trackerFile, "utf8"), tracker);
});

test("summary distinguishes stable identity from recent same-line observations and preserves decision evidence", async (t) => {
  const first = observation(1, 5, "Timing", "Timing problem.", "Ning");
  const second = observation(2, 5, "Blocking", "Missing setup.");
  const source = observation(7, 5, "Distance", "Can she reach the lock?", "lock");
  const older = observation(3, 5, "Viewpoint", "What can she see?");
  const { project, trackerFile, run } = await fixture(t, [source], [first, older, second]);
  const envelope = extractReportEnvelope(await readFile(path.join(project, historyPath), "utf8"));
  const recent = { ...envelope, report_id: "recent", created_at: "2026-03-01T00:00:00Z", findings: [second] };
  const findings = [
    observation(11, 5, "Access", "How far is the lock?"),
    observation(12, 5, "Access", "Is the key within reach?"),
    observation(13, 5, "Sound", "Excluded observation."),
  ];
  const { markdown } = scaffoldReport({
    body: "## Language coverage\n\nfull\n\n## Review coverage\n\nfull",
    envelope: recent, reviewDraft: { findings }, draftEvidence: { sha256: "a".repeat(64), finding_count: 3 },
    reviewDispositions: [
      { source_id: findings[0].id, finding_id: second.id },
      { source_id: findings[1].id, finding_id: second.id },
      { source_id: findings[2].id, exclude_reason: "Out of scope." },
    ],
  });
  const report = "reports/recent.md";
  await writeFile(path.join(project, report), markdown);
  const tracker = upsertTrackerFindings(await readFile(trackerFile, "utf8"),
    [{ path: report, envelope: recent }], [{ path: historyPath, envelope }]).markdown;
  await writeFile(trackerFile, tracker);
  const summary = run("--summary");
  assert.equal(summary.status, 0, summary.stderr);
  const [result] = JSON.parse(summary.stdout).observations;
  assert.equal(result.source.issue, source.issue);
  assert.equal(result.excerpt, "Ning tried the lock.");
  const [decided, candidate] = result.candidates;
  assert.deepEqual(result.candidates.map((item) => item.id), [first.id, second.id, older.id]);
  assert.equal(decided.status, "resolved");
  assert.equal(decided.reason, "Revised the timing.");
  assert.equal(decided.location.quote, "Ning");
  assert.equal(candidate.id, second.id);
  assert.equal(candidate.issue, second.issue);
  assert.deepEqual(candidate.observed_issues, findings.slice(0, 2).map((item) => item.issue));
  assert.equal(candidate.report, report);
  assert.ok(summary.stdout.length < run().stdout.length);
  const detail = JSON.parse(run("--source-id", source.id).stdout).observations[0];
  assert.equal(detail.candidates[1].reason, "No author decision recorded.");
  assert.deepEqual(detail.candidates[1].observed_issues, candidate.observed_issues);
  assert.equal(run("--source-id", source.id, "--summary").status, 2);
  assert.equal(run("--source-id", "STANDARD-090").status, 1);
  assert.equal(await readFile(trackerFile, "utf8"), tracker);
});

test("source selection still validates other observations", async (t) => {
  const good = currentObservation(8, 5, "Timing", "Too early.");
  const bad = currentObservation(9, 6, "Timing", "Too late.");
  const { options, manifest, project } = await fixture(t, [good, bad]);
  const file = path.join(project, options.reviewDraftFile);
  const draft = JSON.parse(await readFile(file, "utf8"));
  draft.findings[1].location.quote = "Wrong quote";
  await writeFile(file, JSON.stringify(draft));
  options.reviewDraftSha256 = sha256(JSON.stringify(draft));
  await assert.rejects(reviewMatches({ ...options, sourceId: good.id }, manifest), /quotation/);
});

test("a clean verification link preserves the decision and only registered reports supply the older observation", async (t) => {
  const old = observation(1, 5, "Timing", "The clock was off.");
  const next = currentObservation(2, 5, "Blocking", "The door is too far away.");
  const { project, trackerFile, options, manifest } = await fixture(t, [next], [old]);
  const report = await readFile(path.join(project, historyPath), "utf8");
  const envelope = extractReportEnvelope(report);
  const clean = { ...envelope, stage: "characters", report_id: "clean", findings: [],
    engine: { ...envelope.engine, notes: "coverage=full" } };
  const verification = "reports/verified.md";
  await writeFile(path.join(project, verification), report.replace(JSON.stringify(envelope), JSON.stringify(clean)));
  const tracker = (await readFile(trackerFile, "utf8")).replace(historyPath, verification);
  await writeFile(trackerFile, tracker);
  const missing = await reviewMatches(options, manifest);
  assert.deepEqual(missing.unavailable, [{ id: old.id, status: "resolved", current_report: verification }]);
  assert.deepEqual(missing.observations[0].candidates, []);
  const registered = upsertTrackerAuditRuns(tracker, [{ path: historyPath, envelope }]);
  await writeFile(trackerFile, registered.markdown);
  const result = await reviewMatches(options, manifest);
  assert.deepEqual(result.unavailable, []);
  const [candidate] = result.observations[0].candidates;
  assert.equal(candidate.current_report, verification);
  assert.equal(candidate.report, historyPath);
  assert.equal(candidate.status, "resolved");
  assert.equal(candidate.issue, old.issue);
  assert.deepEqual(candidate.signals, ["lines"]);
  assert.equal(candidate.compare_if_new, true);
  const reports = [{ path: historyPath, envelope }, { path: verification, envelope: clean }];
  const check = (row) => checkReviewDecisions(result.stage, [next], [{ source_id: next.id, ...row }], registered.markdown, reports);
  assert.throws(() => check({ finding_id: next.id }), /STANDARD-002: STANDARD-001/);
  assert.doesNotThrow(() => check({ finding_id: old.id }));
  assert.doesNotThrow(() => check({ exclude_reason: "Outside the selected passage." }));
  await rename(path.join(project, historyPath), path.join(project, "retired.md"));
  await assert.rejects(reviewMatches(options, manifest), { code: "ENOENT" });
  const bounded = { ...manifest, evidence_retention: { mode: "bounded" } };
  assert.deepEqual((await reviewMatches(options, bounded)).unavailable, missing.unavailable);
  await rename(path.join(project, verification), path.join(project, "missing.md"));
  await assert.rejects(reviewMatches(options, bounded), /current report does not exist/);
});

test("new IDs require comparisons beyond the ranked summary, including moved issues and exact quotes", async (t) => {
  const source = currentObservation(471, 5, "Direction", "Which way did Ning move?");
  const prior = [
    ...[2, 3, 4, 5].map((id) => currentObservation(id, 5, "Direction", "Same line, open.")),
    observation(396, 5, "Distance", "Was the lock in reach?"),
    observation(397, 3, "Timing", "Look again.", source.location.quote),
    observation(398, 1, "Voice", "Which way  did Ning move?"),
    observation(399, 3, "Direction", "Only the technique matches."),
  ];
  const { options, manifest, trackerFile } = await fixture(t, [source], prior);
  const tracker = (await readFile(trackerFile, "utf8"))
    .replace(/^(\| STANDARD-39[6-9] .*?) open /gm, "$1 deferred ");
  await writeFile(trackerFile, tracker);
  const { stage, observations: [all] } = await reviewMatches({ ...options, sourceId: source.id }, manifest);
  assert.deepEqual(all.candidates.filter((c) => c.compare_if_new).map((c) => c.id).sort(),
    ["STANDARD-396", "STANDARD-397", "STANDARD-398"]);
  const { observations: [summary] } = await reviewMatches({ ...options, summary: true }, manifest);
  assert.ok(!summary.candidates.some((item) => item.id === "STANDARD-396"));
  const reports = [{ path: historyPath, envelope: extractReportEnvelope(await readFile(path.join(path.dirname(trackerFile), historyPath), "utf8")) }];
  const check = (comparisons) => checkReviewDecisions(stage, [source],
    [{ source_id: source.id, finding_id: source.id, comparisons }], tracker, reports);
  const partial = { "STANDARD-397": "Timing is settled.", "STANDARD-398": "The purpose changed." };
  assert.throws(() => check(partial), /STANDARD-471: STANDARD-396/);
  assert.doesNotThrow(() => check({ ...partial, "STANDARD-396": "Reach is settled. Direction is still unclear." }));
});

test("review-matches rejects drift, mixed operations and unsafe report links", async (t) => {
  const item = currentObservation(1, 5, "Causality", "Where is the key?");
  const { run, project, manifest, options } = await fixture(t, [item], [item]);
  assert.equal(run("--report", historyPath).status, 2);
  assert.equal(run("--review-draft-count", "2").status, 2);
  await assert.rejects(reviewMatches({ ...options, reviewDraftSha256: "a".repeat(64) }, manifest), /original bytes/);
  await assert.rejects(reviewMatches({ ...options, reviewDraftCount: 0 }, manifest), /explicit findings/);
  await assert.rejects(reviewMatches(options, { ...manifest, current_scope: { ...manifest.current_scope, scope_id: "other" } }), /confirmed current scope/);
  await writeFile(path.join(project, file), "drift");
  await assert.rejects(reviewMatches(options, manifest), /manuscript changed/);
  await writeFile(path.join(project, file), text);
  const report = path.join(project, historyPath);
  await rename(report, `${report}.old`);
  await symlink(`${report}.old`, report);
  await assert.rejects(reviewMatches(options, manifest), /regular file/);
});

test("request review searches current-scope-review while final review has separate history", async (t) => {
  const old = observation(1, 5, "Physical logic", "The key turned without a hand.");
  const { project, options, manifest } = await fixture(t, [], [old]);
  assert.deepEqual((await reviewMatches(options, manifest)).observations, []);
  async function preview(mode, finding, inputs) {
    const draft = {
      body: "Review", engine: { notes: notes.replace("current-scope", mode) },
      findings: [finding], inputs,
    };
    const staged = await stageReviewDraft(project, Buffer.from(JSON.stringify(draft)));
    return reviewMatches({
      ...options, reviewDraftFile: staged.path, reviewDraftSha256: staged.sha256, reviewDraftCount: 1,
    }, manifest);
  }
  const current = { ...old, id: "STANDARD-033", location: { ...old.location, quote: "Ning" } };
  const request = await preview("request", current);
  assert.equal(request.stage, "current-scope-review");
  assert.equal(request.observations[0].candidates[0].id, old.id);
  const final = await preview("final", current);
  assert.equal(final.stage, "final-review");
  assert.deepEqual(final.observations[0].candidates, []);
  await assert.rejects(preview("final", current, [{ path: file, version_type: "sha256", version: "0".repeat(64) }]), /input conflicts/);
  await assert.rejects(preview("request", { ...current, location: { ...current.location, line: 7 } }), /invalid location/);
  await assert.rejects(preview("request", { ...current, location: { ...current.location, quote: "First line" } }), /quotation/);
});

test("a quoted passage spanning two paragraphs surfaces historical issues at either end without merging them", async (t) => {
  const first = observation(1, 3, "Timing", "The earlier clue arrives late.");
  const last = observation(2, 5, "Blocking", "Ning has no key.");
  const source = observation(12, 3, "Setup", "The earlier scene does not explain the attempt.", "Second paragraph…tried the lock");
  Object.assign(source.location, { scope: "passage", end_line: 5 });
  const { options, manifest } = await fixture(t, [source], [first, last]);
  const [entry] = (await reviewMatches({ ...options, summary: true }, manifest)).observations;
  assert.deepEqual(entry.candidates.map(({ id, signals }) => [id, signals]), [[first.id, ["lines"]], [last.id, ["lines"]]]);
  assert.equal(entry.candidates[0].reason, "Revised the timing.");
  assert.equal(entry.omitted_count, 0);
});

test("matching findings without quotations still verifies the manuscript hash", async (t) => {
  for (const location of [{ file, scope: "file" }, { file, scope: "chapter", chapter: 1 }]) {
    const item = { ...observation(1, 5, "Timing", "The ending comes early."), location };
    const { project, options, manifest } = await fixture(t, [item]);
    await writeFile(path.join(project, file), "different manuscript");
    await assert.rejects(reviewMatches(options, manifest), /manuscript changed/);
  }
});
