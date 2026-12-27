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
