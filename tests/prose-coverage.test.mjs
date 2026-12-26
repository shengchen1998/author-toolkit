import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { proseAudits, proseUnitIdentity } from "../scripts/lib/prose-coverage.mjs";
import { sha256 } from "../scripts/lib/state-files.mjs";
import { createEvidenceFixture, evidenceScopeId } from "./evidence-fixture.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const setup = path.join(root, "skills/setup-author-toolkit");
const contamination = "motivation,voice,choices,arc-trends,timeline,physical-continuity,relationships,knowledge,world-facts".split(",");
const first = "active-passive";
const second = "parallel-structure";
const checks = (...audits) => [...new Set(audits.flatMap((audit) => proseAudits.get(audit)))];
const indexPath = "reports/coverage-index.json";
const inspect = ["--inspect", "prose", "--audit", first, "--audit", second];
const finish = (file) => ["--accumulate", "prose", "--synthesis-report", file, "--synthesis-coverage", "full"];

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "prose-coverage-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const { projectRoot, manifest } = await createEvidenceFixture(exampleRoot(), path.join(setup, "assets"), temporary);
  const paths = manifest.current_scope.files.map((file) => file.path);
  const file = (name) => path.join(projectRoot, name);
  const read = async (name) => JSON.parse(await readFile(file(name), "utf8"));
  const write = (name, data) => writeFile(file(name), JSON.stringify(data));
  const manifestFile = ".author-toolkit/project.json";
  manifest.language = "zh-Hans";
  await write(manifestFile, manifest);
  const run = (script, args, status = 0, installed = false) => {
    const output = spawnSync(process.execPath, [path.join(installed ? setup : root, "scripts", `${script}.mjs`), ...args, "--json"],
      { cwd: projectRoot, encoding: "utf8" });
    assert.equal(output.status, status, output.stderr || output.stdout);
    return output.stderr && status ? output.stderr : JSON.parse(output.stdout);
  };
  const coverage = (args, ...rest) => run("coverage-index", ["--manifest", manifestFile, ...args], ...rest);
  const check = (status = 0, installed = false) => run("check", ["--project-root", projectRoot, "--full"], status, installed);
  const report = async (id, audit, subchecks, { inputs = paths, requested, dependency } = {}) => {
    const name = `reports/${id}.md`;
    const notes = ["execution=interactive", "fallback=none", "context=current-scope", "mode=shared", "operation_coverage=full",
      "coverage=full (zh-Hans)", "segmentation=conversational", "count_unit=mixed", `subchecks=${subchecks.join(",")}`];
    if (requested) notes.push(`requested_audits=${requested.join(",")}`);
    await writeFile(file(".author-toolkit/body.md"), "# Unrelated heading\n\n## Language coverage\n\nfull (zh-Hans)\n");
    await write(".author-toolkit/envelope.json", {
      audit, report_id: id, skill: { name: "prose-mechanics" },
      engine: { name: "conversational", version: "unknown", degraded: false, notes: notes.join("; ") },
    });
    const output = run("scaffold-report", ["--manifest", manifestFile, "--preset", "prose", "--scope-id", evidenceScopeId,
      "--output", name, "--record-findings", "--body", ".author-toolkit/body.md", "--envelope", ".author-toolkit/envelope.json",
      ...inputs.flatMap((item) => ["--input", item]), ...(dependency ? ["--dependency", dependency] : [])]);
    return output.path;
  };
  const add = (id, source, audit, extra = [], status = 0) => coverage(["--scaffold-unit", "--source-report", source,
    "--unit-id", id, "--unit-out", `reports/coverage/${id}.json`, ...checks(audit).flatMap((check) => ["--subcheck", check]),
    "--accumulate", "prose", ...extra], status);
  return { paths, read, write, file, coverage, check, report, add, manifest, manifestFile };
}

test("standard prose names follow the skill's invocation table and Chinese checks follow the numbered procedures", async () => {
  const skill = await readFile(path.join(root, "skills/prose-mechanics/SKILL.md"), "utf8");
  const rules = await readFile(path.join(root, "skills/prose-mechanics/references/chinese-rules.md"), "utf8");
  const names = [...skill.matchAll(/^\| (\d+) \| .*?"Run ([\w/-]+) audit on/gm)].map(([, id, name]) => [id, name.replace("/", "-")]);
  const entries = [...rules.matchAll(/^## (\d+)\. [^\n]+\n\n`subchecks=([^`]+)`/gm)].filter(([, id]) => Number(id) <= 18);
  assert.deepEqual([...proseAudits], entries.map(([, id, list]) => [names.find(([key]) => key === id)[1], list.split(",")]));
  assert.equal(proseAudits.has("ai-isms"), false);
});

test("full prose identity distinguishes Chinese rule sets, shared segmentation and free English descriptions", () => {
  const source = { stage: "prose", skill: { name: "prose-mechanics" }, language: "zh-Hant", audit: "prose", inputs: [] };
  const unit = { coverage: "full", kind: "local", paths: [], scope_id: "s" };
  const errors = (names, subchecks = names, fields = {}, suffix = "") => proseUnitIdentity({ ...unit, subchecks }, {
    ...source, engine: { notes: `scope_id=s; operation_coverage=full; coverage=full; subchecks=${names.join(",")}${suffix}` }, ...fields,
  }, "unit").errors;
  for (const audit of proseAudits.keys()) {
    assert.deepEqual(errors(checks(audit), checks(audit).reverse()), []);
    assert.ok(errors(checks(audit).slice(1)).length);
    assert.ok(errors([...checks(audit), checks(audit)[0]]).length);
    assert.ok(errors(checks(audit), checks(audit), {}, "; subchecks=voice").length);
    assert.ok(errors(checks(audit), contamination).length);
    assert.ok(errors(checks(audit), checks(audit), { audit: audit === first ? second : first }).length);
  }
  assert.ok(errors(checks("sentence-variance"), checks("frequency")).length);
  assert.ok(errors(contamination).length);
  assert.deepEqual(errors(["rhythm and phrasing"], ["rhythm"], { language: "en" }), []);
  assert.deepEqual(errors([first], [first], { language: "en", audit: first }), []);
});

test("matching contamination in all three artifacts blocks registration and installed full checks, then recovers only sound units", async (t) => {
  const { report, add, file, read, write, check, coverage, paths } = await fixture(t);
  const valid = await report("r1", "prose", checks(first));
  const bad = await report("r2", "prose", contamination);
  const synthesis = await report("r3", "prose", [...checks(first), ...contamination]);
  const good = add("x", valid, first);
  assert.match(add("bad", bad, second, [], 1), /prose audit identity/);
  const unit = await read(good.path);
  const badPath = "reports/coverage/y.json";
  await write(badPath, { ...unit, unit_id: "y", source_report: bad, subchecks: contamination });
  const index = await read(indexPath);
  const entry = index.entries.find((item) => item.operation === "prose");
  entry.units.unshift({ unit_id: "y", path: badPath });
  entry.synthesis_report = synthesis;
  entry.synthesis_coverage = "full";
  await write(".author-toolkit/entry.json", entry);
  assert.match(coverage(["--entry", ".author-toolkit/entry.json"], 1), /prose subchecks|prose audit identity/);
  await write(indexPath, index);
  const failed = check(1, true);
  const diagnosis = failed.evidence.checks.find((item) => item.path === `${indexPath}#prose`);
  assert.equal(diagnosis.valid, false);
  assert.equal(diagnosis.errors.length, 2);
  assert.match(diagnosis.errors[0].message, /unit y: invalid standard prose audit identity.*motivation/);
  assert.match(diagnosis.errors[1].message, /synthesis r3: report prose subchecks: extra=motivation/);
  assert.doesNotMatch(diagnosis.errors[1].message, /zh-passive/);
  const snapshot = await readFile(file(indexPath));
  const state = coverage(inspect, 0, true);
  assert.deepEqual(state.usable.map((item) => item.unit_id), ["x"]);
  assert.equal(state.invalid[0].unit_id, "y");
  assert.deepEqual(state.first_needed, { audit: second, path: paths[0] });
  assert.ok(state.synthesis_errors.length);
  assert.deepEqual(await readFile(file(indexPath)), snapshot);
  const fresh = await report("r4", second, checks(second));
  const result = add("z", fresh, second);
  assert.equal(result.registration.synthesis_report, null);
  assert.equal(result.registration.excluded[0].unit_id, "y");
  assert.equal(result.registration.unit_count, 2);
  assert.deepEqual((await read(indexPath)).entries[0], index.entries[0]);
  assert.ok(await readFile(file(badPath)));
  assert.equal(coverage(inspect).first_needed, null);
  assert.ok(check().valid);
});

test("split units, requested paths and audits compose by identity across reordered entries", async (t) => {
  const { paths, report, add, file, read, write, check, coverage } = await fixture(t);
  const [a, b] = paths;
  const one = await report("source-a", first, checks(first));
  const two = await report("source-b", second, checks(second));
  const selected = ["--path", a, "--path", b];
  const full = await report("both", "prose", checks(first, second), { inputs: [a, b], requested: [second, first] });
  const partial = add("one-b", one, first, ["--path", b, "--synthesis-report", one, "--synthesis-coverage", "partial"]);
  assert.equal(partial.registration.synthesis_coverage, "partial");
  add("two-a", two, second, ["--path", a]);
  const index = await read(indexPath);
  index.entries.reverse();
  index.entries[0].units.reverse();
  await write(indexPath, index);
  const state = coverage([...inspect, ...selected]);
  assert.deepEqual(state.missing, [{ audit: first, path: a }, { audit: second, path: b }]);
  assert.equal(state.synthesis_report, null);
  assert.match(coverage(finish(full), 1), /missing or inconsistent prose coverage/);
  assert.match(add("repeat", one, first, ["--path", b], 1), /duplicate prose coverage/);
  assert.match(add("extra", one, first, ["--path", a, "--synthesis-report", full, "--synthesis-coverage", "full"], 1), /parallel-structure/);
  assert.deepEqual(await read(indexPath), index);
  for (const id of ["repeat", "extra"]) await assert.rejects(readFile(file(`reports/coverage/${id}.json`)), { code: "ENOENT" });
  index.entries[0].synthesis_report = full;
  index.entries[0].synthesis_coverage = "full";
  await write(indexPath, index);
  assert.ok(check(1).evidence.checks.some((item) => item.errors.some((error) => /missing or inconsistent prose/.test(error.message))));
  add("one-a", one, first, ["--path", a]);
  add("two-b", two, second, ["--path", b]);
  assert.equal(coverage(finish(full)).unit_count, 4);
  assert.deepEqual(coverage([...inspect, ...selected]).missing, []);
  assert.ok(check().valid);
  const narrow = await report("narrow", "prose", checks(first), { inputs: [b], requested: [first] });
  assert.equal(coverage(finish(narrow)).unit_count, 4);
  assert.ok(check().valid);
  assert.match(coverage([...inspect, ...selected]).synthesis_errors[0], /selection differs/);
  assert.deepEqual(coverage(["--inspect", "prose", "--audit", first, "--path", b]).synthesis_errors, []);
  for (const [id, requested, subchecks] of [
    ["duplicate", [first, first], checks(first)], ["omitted", [first, second], checks(first)],
    ["wrong", [second], checks(first)], ["foreign", [first], [...checks(first), ...contamination]],
  ]) {
    const wrong = await report(id, "prose", subchecks, { inputs: [a], requested });
    assert.match(coverage(finish(wrong), 1), /prose audit|prose subchecks/);
  }
});

test("stale manuscript and dependency hashes block reuse while consistent history stays inspectable", async (t) => {
  const { paths, manifest, manifestFile, file, write, read, report, add, check, coverage } = await fixture(t);
  const [a, b] = paths;
  const dependency = "draft-baseline.md";
  await writeFile(file(dependency), "baseline");
  const one = await report("split", "prose", checks(first));
  const two = await report("dependent", second, checks(second), { inputs: [b], dependency });
  add("before", one, first, ["--path", a]);
  add("stable", one, first, ["--path", b]);
  add("dependent", two, second, ["--path", b]);
  assert.equal(coverage(inspect).usable.length, 3);
  const revised = "new manuscript text\n";
  await writeFile(file(a), revised);
  assert.equal(coverage(inspect).invalid.length, 1);
  manifest.current_scope.files[0].sha256 = sha256(revised);
  await write(manifestFile, manifest);
  const history = check();
  assert.ok(history.evidence.input_mismatches.operations.includes("prose"));
  await writeFile(file(dependency), "new baseline");
  const state = coverage(inspect);
  assert.deepEqual(state.usable.map((item) => item.unit_id), ["stable"]);
  assert.match(state.invalid.find((item) => item.unit_id === "dependent").reason, /dependency/);
  assert.deepEqual(state.first_needed, { audit: first, path: a });
  assert.match(add("stale", one, first, ["--path", a], 1), /stale/);
  const newSource = await report("new-source", first, checks(first));
  const result = add("after", newSource, first, ["--path", a]);
  assert.equal(result.registration.excluded.length, 2);
  const origin = await read("reports/coverage/stable.json");
  manifest.current_scope.scope_id = "new-scope";
  await write(manifestFile, manifest);
  assert.equal(coverage([...inspect, "--path", b]).usable[0].unit_id, "stable");
  assert.equal(origin.scope_id, evidenceScopeId);
  await rm(file(one));
  assert.match(coverage(inspect).invalid[0].reason, /cannot read coverage source report/);
});

test("accumulation refuses unsafe overwrites, lock conflicts and malformed option combinations", async (t) => {
  const { paths, file, report, add, read, coverage, manifest } = await fixture(t);
  assert.equal(coverage(["--inspect", "prose"]).missing.length, 18 * paths.length);
  const other = "reports/coverage/unit-intent-r2.json";
  const original = await read(other);
  const one = await report("one", first, checks(first));
  assert.match(add("unit-intent-r2", one, first, [], 1), /already indexed/);
  assert.deepEqual(await read(other), original);
  const lock = file(path.join(manifest.paths.backups, ".writes.lock"));
  await writeFile(lock, "locked");
  assert.match(add("locked", one, first, [], 1), /another project write/);
  assert.equal(coverage(["--inspect", "current-scope-review"]).operation, "current-scope-review");
  await rm(lock);
  for (const args of [[...inspect, "--register"], [...inspect, "--entry", "entry.json"], ["--accumulate", "prose"],
    [...inspect, "--accumulate", "prose"], [...finish(one), "--audit", first]]) coverage(args, 2);
});
