import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { readMarkdownRoute, readMarkdownSections } from "../scripts/lib/markdown-sections.mjs";
import { createEvidenceFixture } from "./evidence-fixture.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const setupRoot = path.join(root, "skills/setup-author-toolkit");
const gates = path.join(root, "skills/revise-draft/references/stage-gates.md");

test("revise-draft limits terminology presets to the reporting tasks that need them", async () => {
  const entry = await readMarkdownSections({ filePath: path.join(root, "skills/revise-draft/SKILL.md"), preamble: true });
  const reporting = await readFile(path.join(setupRoot, "assets/references/workflow-reporting.md"), "utf8");
  for (const text of [entry, reporting]) {
    assert.match(text, /For non-review diagnostic reports and finding status changes use `node <setup-skill-root>\/scripts\/terminology\.mjs --preset report-findings`/);
    assert.match(text, /For `author-review`, review jobs, reader-state or execution gates use .*--preset reporting`/);
  }
  assert.match(entry, /Skip terminology presets for `intake` reports/);
  for (const suffix of ["before", "after-cont", "after-new"]) {
    const route = `revise-draft:first-scope-${suffix}`;
    assert.doesNotMatch(await readMarkdownRoute({ route, setupRoot }), /terminology\.mjs --preset/, route);
  }
});

test("both diagnostics routes reuse only complete terminology and retain full check signals", async () => {
  for (const route of ["revise-draft:diagnostics-cont", "revise-draft:diagnostics-new"]) {
    const text = await readMarkdownRoute({ route, setupRoot });
    assert.match(text, /--preset report-findings` in parallel when both are needed/);
    assert.match(text, /exact preset.*complete, unchanged.*same activation, installation and toolkit version/);
    assert.match(text, /Reload missing, truncated or compacted.*change to the preset or its source/);
    assert.match(text, /recheck project state, input versions, dependencies and decisions/i);
    assert.match(text, /--full --json.*exit status.*`valid`.*`execution_gate`.*`status.recorded_blockers`.*`evidence.input_mismatches`.*`count`.*`operations`/);
  }
});

test("revision continuations reuse earlier selections and load the write procedures only on demand", async () => {
  const route = (name) => readMarkdownRoute({ route: `revise-draft:${name}`, setupRoot });
  const [characters, plan, chapter, resume] = await Promise.all([
    "characters-cont", "revision-plan-cont", "chapter-revision-cont", "chapter-revision-new",
  ].map(route));
  const prerequisites = await readMarkdownSections({ filePath: gates, sections: ["Continuation prerequisites"] });
  assert.match(prerequisites, /after restart or context loss, run startup first.*missing selections only/);
  assert.match(prerequisites, /Author decision loop.*Stale propagation.*Pending actions and session writes/);
  assert.match(prerequisites, /Editorial Personas.*Finding Format.*Diagnostic boundary/);
  assert.match(characters, /## 4\. Characters[\s\S]*## Motivation Testing[\s\S]*### Scene-by-Scene Arc Progress[\s\S]*## Categories of Continuity/);
  assert.match(characters, /register coverage, refresh the review brief and verify with `check\.mjs --full` in order/);
  assert.doesNotMatch(characters, /^## (?:Arc Tracking|Repair Strategies|Report envelope|Editorial Personas|Diagnostic boundary)$/m);
  assert.match(plan, /## 5\. Revision plan[\s\S]*## Revision plan transition[\s\S]*revision-plan\.mjs verify/);
  assert.match(plan, /every relevant current in-scope `open` finding/);
  assert.match(plan, /## Story Bible batches[\s\S]*## Plan changes/);
  assert.doesNotMatch(`${characters}\n${plan}`, /^## (?:6\. Chapter revision|Revision write gate|Author approvals)$/m);
  assert.doesNotMatch(`${characters}\n${plan}\n${chapter}`, /^## (?:Author decision loop|Set pending|Task-based reading)$/m);
  assert.match(resume, /## Author decision loop[\s\S]*### Concrete edit proposals[\s\S]*## Revision plan transition/);
  assert.match(resume, /## Pending actions and session writes/);
  assert.match(resume, /## Editorial Personas/);
  const context = (await readFile(path.join(setupRoot, "assets/references/context-fit.md"), "utf8")).trimEnd();
  for (const text of [chapter, resume]) {
    assert.ok(text.includes(context));
    assert.equal(text.match(/^<!-- source: .*\/context-fit\.md -->$/gm)?.length, 1);
    assert.match(text, /## 6\. Chapter revision[\s\S]*## Revision write gate[\s\S]*### Editing Workflow[\s\S]*### Role-Specific Guidance/);
    assert.match(text, /combined context-fit replacement read.*no outstanding pause or requested final check/);
    assert.match(text, /Accepted edits:.*#author-approvals.*#tracker-and-approvals.*#backup-and-creation-commit.*#complete-write.*#revision-scope-after-edits/);
    assert.match(text, /Interrupted or uncertain execution:.*#execution-recovery-and-reconciliation.*before any new approval or write/);
    assert.doesNotMatch(text, /^## (?:Session Continuity|Author approvals|Tracker and approvals|Backup and creation commit|Complete write|Execution recovery and reconciliation)$/m);
  }
});

test("post-write continuation locates stale inputs and verifies dependent evidence before advancing", async () => {
  const text = await readMarkdownRoute({ route: "revise-draft:post-write-cont", setupRoot });
  assert.match(text, /linked execution receipt.*input\/output hashes.*confirmed scope.*stop dependent work.*#execution-recovery-and-reconciliation/);
  assert.match(text, /check\.mjs --full --json.*same verified state.*Stop on failure.*evidence\.input_mismatches\.operations.*truncated.*dependencies.*zero mismatches/);
  assert.match(text, /changed text and affected context.*whole-file SHA-256.*fresh acceptance for changed versions/);
  assert.match(text, /## Revision loop[\s\S]*--inspect OPERATION --audit NAME --json.*`usable`.*`invalid`.*`missing`.*`synthesis_errors`.*Run only missing or invalidated checks/);
  assert.match(text, /### Revision evidence[\s\S]*omitting `--audit` leaves `missing` empty/);
  assert.doesNotMatch(text, /^## (?:1\. Intake|2\. Draft baseline|3\. Diagnostics|4\. Characters|Revision write gate|Complete write)$/m);
});

test("revision evidence distinguishes input differences from requested audit gaps", async (t) => {
  const loop = await readMarkdownSections({ filePath: gates, sections: ["Revision loop"] });
  const evidence = await readMarkdownSections({
    filePath: path.join(root, "skills/author-project/references/read-operations.md"),
    sections: ["Revision evidence"],
  });
  assert.match(loop, /intake-inventory.*scaffold-report.*coverage-index\.mjs --manifest FILE --inspect OPERATION --audit NAME --json.*#revision-evidence/s);
  assert.match(evidence, /Reassess each listed operation.*paths, versions, subchecks and dependencies/);
  assert.match(evidence, /omitting `--audit` leaves `missing` empty.*`usable`.*`invalid`.*`synthesis_errors`/);

  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "revision-reading-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  const { manifest } = await createEvidenceFixture(exampleRoot(), path.join(setupRoot, "assets"), project);
  const run = (script, ...args) => JSON.parse(execFileSync(process.execPath, [
    path.join(setupRoot, "scripts", script), ...args, "--json",
  ], { encoding: "utf8" }));
  const result = run("check.mjs", "--project-root", project, "--full");
  assert.ok(result.valid && result.execution_gate.valid && result.status.recorded_blockers);
  assert.ok(result.evidence.input_mismatches.count > 0);
  assert.deepEqual(result.evidence.input_mismatches.operations, ["current-scope-review"]);
  const inspect = (...args) => run("coverage-index.mjs", "--manifest", path.join(project, ".author-toolkit/project.json"),
    "--inspect", "diagnostics", ...args);
  assert.deepEqual(inspect().missing, []);
  assert.deepEqual(inspect("--audit", "diagnostics").missing,
    manifest.current_scope.files.map(({ path }) => ({ audit: "diagnostics", path })));
});

test("prose accumulation checks the remaining gaps after excluding old units", async () => {
  const text = await readMarkdownSections({
    filePath: path.join(root, "skills/prose-mechanics/SKILL.md"),
    sections: ["Shared audit continuation"],
  });
  assert.match(text, /--accumulate prose --json.*Successful registration.*prior units.*`registration.excluded`.*each reason.*`--inspect prose`.*remaining required gaps/);
});

test("the character check grounds new reactions in the scene and keeps findings open for the author", async () => {
  const text = await readFile(path.join(setupRoot, "assets/references/context-fit.md"), "utf8");
  const history = text.split("**Character and object history:**")[1]?.split("3. **Repetition:")[0];
  assert.match(history, /character knows or can infer at this moment.*hindsight/);
  assert.match(history, /doubt, motive or sense of risk.*cues available to that character/);
  assert.match(history, /already conveys.*keeping the original.*explain.*explicit author choices.*`open` finding.*author review/);
});
