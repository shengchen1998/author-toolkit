import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { readMarkdownRoute, readMarkdownSections } from "../scripts/lib/markdown-sections.mjs";
import { createEvidenceFixture } from "./evidence-fixture.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const setupRoot = path.join(root, "skills/setup-author-toolkit");
const gates = path.join(root, "skills/revise-draft/references/stage-gates.md");

test("one revise-draft activation stays within the cumulative reading budget through post-write checks", () => {
  const routes = [
    "first-scope-before", "first-scope-after-cont", "baseline-pub-cont", "diagnostics-cont",
    "characters-cont", "revision-plan-cont", "chapter-revision-cont", "post-write-cont",
  ];
  const budget = 132_000;
  const sizes = {};
  let total = 0;
  for (const name of routes) {
    const route = `revise-draft:${name}`;
    const output = execFileSync(process.execPath, [
      path.join(setupRoot, "scripts/markdown-sections.mjs"), "--route", route,
    ], { encoding: "utf8" });
    const normalized = output.replaceAll(path.dirname(setupRoot), "<skills-root>").replaceAll("\r\n", "\n");
    assert.ok(normalized.startsWith("<!-- source: <skills-root>"), route);
    sizes[route] = normalized.length;
    total += normalized.length;
  }
  assert.ok(total <= budget,
    `revise-draft read ${total} chars (budget ${budget}). Per route ${JSON.stringify(sizes, null, 2)}`);
});

test("creation identifiers and review job selection stay available on demand outside the draft routes", async () => {
  for (const [name, file, section, expected] of [
    ["first-scope-before", "operations.md", "Creation operations", /`creation-baseline`.*`milestone-review`/],
    ["post-write-cont", "read-operations.md", "Review evidence selection", /same scope, mode and perspective.*`reviewer_state_path`/],
  ]) {
    const route = await readMarkdownRoute({ route: `revise-draft:${name}`, setupRoot });
    assert.ok(route.includes(`[${section}](#${section.toLowerCase().replaceAll(" ", "-")})`), name);
    assert.doesNotMatch(route, expected, name);
    const detail = await readMarkdownSections({
      filePath: path.join(root, "skills/author-project/references", file), sections: [section],
    });
    assert.match(detail, expected, section);
  }
});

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

test("draft reporting routes allocate finding IDs by prefix across the planned batch", async () => {
  for (const name of ["first-scope-after-cont", "first-scope-after-new", "diagnostics-new"]) {
    const route = `revise-draft:${name}`;
    const text = await readMarkdownRoute({ route, setupRoot });
    const allocation = text.split(/^## Finding allocation and ingestion$/m)[1]?.split("\n## ")[0];
    assert.ok(allocation, route);
    assert.match(allocation, /consecutive ID block per uppercase `<PREFIX>`.*planned batch/, route);
    assert.match(allocation, /(?:e\.g\.|for example,|such as) `DIAG`/i, route);
    assert.match(allocation, /disjoint provisional ranges/, route);
  }
});

test("both diagnostics routes reuse only complete terminology and retain full check signals", async () => {
  for (const route of ["revise-draft:diagnostics-cont", "revise-draft:diagnostics-new"]) {
    const text = await readMarkdownRoute({ route, setupRoot });
    assert.match(text, /--preset report-findings` in parallel when both are needed/);
    assert.match(text, /exact preset.*complete, unchanged.*same activation, installation and toolkit version/);
    assert.match(text, /Reload missing, truncated or compacted.*change to the preset or its source/);
    assert.match(text, /recheck project state, input versions, dependencies and decisions/i);
    assert.match(text, /--full --json --summary.*exit status.*`valid`.*`execution_gate`.*`status.recorded_blockers`.*`evidence.input_mismatches`.*`count`.*`operations`/);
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
  assert.match(characters, /register coverage, refresh the review brief and verify with `check\.mjs --full` in order.*--full --json --summary/);
  assert.doesNotMatch(characters, /^## (?:Arc Tracking|Repair Strategies|Report envelope|Editorial Personas|Diagnostic boundary)$/m);
  assert.match(plan, /## 5\. Revision plan[\s\S]*## Revision plan transition[\s\S]*revision-plan\.mjs verify/);
  assert.match(plan, /every relevant current in-scope `open` finding/);
  assert.match(plan, /track unfinished work by finding ID or request.*`Plan changes`.*recurrences from new findings by ID.*comparing versions/);
  assert.match(plan, /ready items in order ahead of independent new suggestions.*author priorities, dependencies or material risks.*never defers a finding/);
  assert.match(plan, /## Story Bible batches[\s\S]*## Plan changes/);
  assert.doesNotMatch(`${characters}\n${plan}`, /^## (?:6\. Chapter revision|Revision write gate|Author approvals)$/m);
  assert.doesNotMatch(`${characters}\n${plan}\n${chapter}`, /^## (?:Author decision loop|Set pending|Task-based reading)$/m);
  assert.match(resume, /## Author decision loop[\s\S]*### Concrete edit proposals[\s\S]*## Revision plan transition/);
  assert.match(resume, /revisiting a passage.*related findings, recent edits and author decisions together.*actions, positions and repeated wording.*unrelated edits separate/);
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
  assert.match(text, /confirmed scope ID change.*#1-intake.*--inspect OPERATION --audit NAME --json.*register the target index.*`prose`.*Stop on corrupt.*`--entry`.*`units: \[\]`.*`null`.*same-ID edits.*\n3\. .*check\.mjs --full --json.*before advancing/);
  assert.match(text, /check\.mjs --full --json --summary.*same verified state.*Stop on failure.*evidence\.input_mismatches\.operations.*truncated.*dependencies.*zero mismatches/);
  assert.match(text, /changed text and affected context.*whole-file SHA-256.*fresh acceptance for changed versions/);
  assert.match(text, /## Revision loop[\s\S]*even after `check --full --json --summary`.*--inspect OPERATION --audit NAME --json.*`usable`.*`invalid`.*`missing`.*`synthesis_errors`.*Run only missing or invalidated checks/);
  assert.match(text, /### Revision evidence[\s\S]*stale_by_operation.*project-wide.*blocked_pending_action.*Omit `--summary`.*stale_findings/);
  assert.match(text, /indexed `source_report` and `synthesis_report`.*fresh body/);
  assert.match(text, /Before repeating a perspective.*next item.*evidence it lacks.*edit alone does not trigger review.*stale review finding.*once for these inputs.*revalidate all affected IDs together.*unobserved stale IDs unchanged/);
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

test("installed post-write checks recompose a prior index after confirmed reordering and preserve source evidence", async (t) => {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "revision-reorder-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  const run = (name, args, status = 0) => {
    const result = spawnSync(process.execPath, [path.join(setupRoot, `scripts/${name}.mjs`), ...args],
      { cwd: project, encoding: "utf8" });
    assert.equal(result.status, status, `${name}: ${result.stderr || result.stdout}`);
    return result.stdout;
  };
  const projectArgs = ["--project-root", project];
  const manifest = ["--manifest", ".author-toolkit/project.json"];
  const coverage = (...args) => JSON.parse(run("coverage-index", [...manifest, ...args, "--json"]));
  const check = (status) => JSON.parse(run("check", [...projectArgs, "--full", "--json"], status));
  const failures = () => check(1).evidence.checks.filter((item) => !item.valid).map((item) => item.path);
  const files = ["manuscript/1.md", "manuscript/2.md"];
  const save = (file, text) => writeFile(path.join(project, file), text);
  const read = (file) => readFile(path.join(project, file), "utf8");
  const confirm = (id, paths) => {
    const args = [...manifest, "--scope-id", id];
    run("record-scope", [...args, "--description", id, "--status", "proposed", ...paths.flatMap((file) => ["--file", file])]);
    return JSON.parse(run("record-scope", [...args, "--confirm"])).current_scope;
  };
  const publish = async (id, stage, skill, audit, body = `# ${stage}`) => {
    await save(".author-toolkit/body.md", `${body}\n\n## Language coverage\n\nfull (en)\n`);
    await save(".author-toolkit/envelope.json", JSON.stringify({ audit, skill: { name: skill }, engine: {
      name: "conversational", version: "unknown", degraded: false,
      notes: `operation_coverage=full; coverage=full (en); subchecks=${audit}`,
    } }));
    return JSON.parse(run("scaffold-report", [...manifest, "--preset", stage, "--scope-id", id,
      "--body", ".author-toolkit/body.md", "--envelope", ".author-toolkit/envelope.json",
      "--output-dir", `reports/${stage}`, "--record-findings", "--json"])).path;
  };
  run("scaffold-project", [...projectArgs, "--language", "en", "--manuscript-root", "manuscript"]);
  run("install-entry-files", projectArgs);
  for (const file of files) await save(file, "Text.\n");
  confirm("before", files);
  const source = await publish("before", "prose", "prose-mechanics", "active-passive");
  const unit = "reports/coverage/voice.json";
  coverage("--scaffold-unit", "--source-report", source, "--unit-id", "voice", "--unit-out", unit,
    "--subcheck", "active-passive", "--register");
  const original = await Promise.all([read(unit), read(source)]);
  assert.ok(check().valid);

  const current = confirm("after", files.toReversed());
  assert.equal(current.status, "confirmed");
  const template = await readFile(path.join(root, "skills/revise-draft/assets/intake-report-template.md"), "utf8");
  const rows = current.files.map((file, i) => `| ${i + 1} | ${file.path} | 6 | ${file.sha256} |`);
  const body = template.split("## Language coverage")[0].trimEnd().replace("- Scope ID:", "- Scope ID: after")
    .replace(/- Chapter identifiers:.*/, "- Chapter identifiers: 2, 1")
    .replace(/- Exclusions:.*/, "- Exclusions: None").replace("BCP 47 tag", "en");
  await publish("after", "intake", "revise-draft", "intake", [body, ...rows].join("\n"));
  assert.deepEqual(failures(), ["reports/coverage-index.json#scope"]);
  const inspect = () => coverage("--inspect", "prose", "--audit", "active-passive");
  const old = inspect();
  assert.equal(old.scope_id, "after");
  assert.deepEqual(old.usable.map((item) => item.path), [unit]);
  assert.deepEqual(old.missing, []);
  assert.match(old.synthesis_errors.join(" "), /scope_id/);

  const report = await publish("after", "diagnostics", "fiction-workshop", "transition");
  coverage("--scaffold-unit", "--source-report", report, "--unit-id", "new", "--unit-out", "reports/coverage/new.json",
    "--subcheck", "transition", "--register");
  assert.deepEqual(failures(), ["reports/coverage-index.json#prose"]);
  const recompose = async ({ usable }) => {
    const entry = ".author-toolkit/prose-entry.json";
    await save(entry, JSON.stringify({ operation: "prose", units: usable.map(({ unit_id, path }) => ({ unit_id, path })),
      synthesis_report: null, synthesis_coverage: null }));
    assert.equal(coverage("--entry", entry).scope_id, "after");
  };
  await recompose(old);
  run("review-brief", projectArgs);
  assert.ok(check().valid);
  assert.equal(inspect().synthesis_report, null);

  await save(files[0], "Revised text.\n");
  confirm("after", files.toReversed());
  assert.ok(check().evidence.input_mismatches.operations.includes("prose"));
  const stale = inspect();
  assert.equal(stale.usable.length, 0);
  assert.match(stale.invalid[0].reason, /stale or unverifiable input/);
  await recompose(stale);
  assert.equal(inspect().missing.length, files.length);
  assert.ok(check().valid);
  assert.deepEqual(await Promise.all([read(unit), read(source)]), original);
  await rm(path.join(project, report));
  assert.ok(failures().includes(report));
});

test("prose accumulation checks the remaining gaps after excluding old units", async () => {
  const text = await readMarkdownSections({
    filePath: path.join(root, "skills/prose-mechanics/SKILL.md"),
    sections: ["Shared audit continuation"],
  });
  assert.match(text, /--accumulate prose.*each reason.*`coverage.registration.excluded`.*split inputs, exclusions or recovery.*`--inspect prose`.*remaining required gaps/);
});

test("the character check grounds new reactions in the scene and keeps findings open for the author", async () => {
  const text = await readFile(path.join(setupRoot, "assets/references/context-fit.md"), "utf8");
  const history = text.split("**Character and object history:**")[1]?.split("3. **Repetition:")[0];
  assert.match(history, /character knows or can infer at this moment.*hindsight/);
  assert.match(history, /doubt, motive or sense of risk.*cues available to that character/);
  assert.match(history, /already conveys.*keeping the original.*explain.*explicit author choices.*`open` finding.*author review/);
});
