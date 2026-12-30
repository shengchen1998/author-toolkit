import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { recordFindings } from "../scripts/lib/finding-recording.mjs";
import { extractReportEnvelope } from "../scripts/lib/markdown.mjs";
import { proseAudits, proseUnitIdentity } from "../scripts/lib/prose-coverage.mjs";
import { applyReportPreset, scaffoldReport } from "../scripts/lib/report-scaffold.mjs";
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
  const report = async (id, audit, subchecks, {
    inputs = paths, requested, dependency, skill = "prose-mechanics", installed = false,
    language, tag = language ?? manifest.language, declarations, preset = "prose", status = 0,
    historical = false, selection = [], accumulate = false, extra = [], findings = [],
  } = {}) => {
    const name = `reports/${id}.md`;
    const notes = ["execution=interactive", "fallback=none", "context=current-scope", "mode=shared", "operation_coverage=full",
      tag ? `coverage=full (${tag})` : "coverage=full", "segmentation=conversational", "count_unit=mixed"];
    if (subchecks) notes.push(`subchecks=${subchecks.join(",")}`);
    if (requested) notes.push(`requested_audits=${requested.join(",")}`);
    const body = `# Unrelated heading\n\n## Language coverage\n\nfull (${language ?? manifest.language})\n`;
    const envelope = {
      audit, ...(language && { language }), report_id: id, skill: { name: skill }, findings,
      engine: { name: "conversational", version: "unknown", degraded: false, notes: declarations ?? notes.join("; ") },
    };
    if (historical) {
      // Exercise downstream checks on pre-existing reports that cannot be published today.
      const current = await read(manifestFile);
      const resolved = applyReportPreset({ manifest: current, envelope, preset, scopeId: evidenceScopeId, inputPaths: inputs });
      resolved.skill.version = "3.1.0";
      await writeFile(file(name), scaffoldReport({ body, envelope: resolved }).markdown);
      await recordFindings({ manifest: file(manifestFile), reports: [file(name)] }, current);
      return name;
    }
    await writeFile(file(".author-toolkit/body.md"), body);
    await write(".author-toolkit/envelope.json", envelope);
    const output = run("scaffold-report", ["--manifest", manifestFile, "--preset", preset, "--scope-id", evidenceScopeId,
      "--output", name, "--record-findings", "--body", ".author-toolkit/body.md", "--envelope", ".author-toolkit/envelope.json",
      ...inputs.flatMap((item) => ["--input", item]), ...(dependency ? ["--dependency", dependency] : []),
      ...(accumulate ? ["--accumulate", "prose"] : []), ...selection.flatMap((name) => ["--audit", name]), ...extra], status, installed);
    return status || accumulate ? output : output.path;
  };
  const add = (id, source, audit, extra = [], status = 0) => coverage(["--scaffold-unit", "--source-report", source,
    "--unit-id", id, "--unit-out", `reports/coverage/${id}.json`, ...checks(audit).flatMap((check) => ["--subcheck", check]),
    "--accumulate", "prose", ...extra], status);
  return { paths, read, write, file, coverage, check, report, add, manifest, manifestFile, run };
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
  const unit = { coverage: "full", kind: "local", paths: [], dependencies: [], scope_id: "s" };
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
  const valid = await report("r1", "prose", checks(first), { historical: true });
  const bad = await report("r2", "prose", contamination, { historical: true });
  const synthesis = await report("r3", "prose", [...checks(first), ...contamination], { historical: true });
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
  const full = await report("both", "prose", checks(first, second), { inputs: [a, b], requested: [second, first], historical: true });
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
  const narrow = await report("narrow", "prose", checks(first), { inputs: [b], requested: [first], selection: [first] });
  assert.equal(coverage(finish(narrow)).unit_count, 4);
  assert.ok(check().valid);
  assert.match(coverage([...inspect, ...selected]).synthesis_errors[0], /selection differs/);
  assert.deepEqual(coverage(["--inspect", "prose", "--audit", first, "--path", b]).synthesis_errors, []);
  for (const [id, requested, subchecks] of [
    ["duplicate", [first, first], checks(first)], ["omitted", [first, second], checks(first)],
    ["wrong", [second], checks(first)], ["foreign", [first], [...checks(first), ...contamination]],
  ]) {
    const wrong = await report(id, "prose", subchecks, { inputs: [a], requested, historical: true });
    assert.match(coverage(finish(wrong), 1), /prose audit|prose subchecks/);
  }
});

test("stale manuscript and dependency hashes block reuse while consistent history stays inspectable", async (t) => {
  const { paths, manifest, manifestFile, file, write, read, report, add, check, coverage } = await fixture(t);
  const [a, b] = paths;
  const dependency = "draft-baseline.md";
  await writeFile(file(dependency), "baseline");
  const one = await report("split", "prose", checks(first), { historical: true });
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

test("standard checks cannot override a conflicting audit or skill in a source or synthesis", async (t) => {
  const { report, coverage, read, write, check, paths, add } = await fixture(t);
  const audit = "dialogue-tags";
  const inputs = [paths[0]];
  const options = { inputs, historical: true };
  const query = ["--inspect", "prose", "--audit", audit, "--path", paths[0]];
  const wrongSource = await report("foreign", "characters", checks(audit), options);
  const legacy = await report("local", "prose", checks(audit), options);
  assert.match(add("refused", wrongSource, audit, [], 1), /conflicting standard prose audit: characters/);
  const unit = add("good", legacy, audit);
  const index = await read(indexPath);
  const entry = index.entries.find((item) => item.operation === "prose");
  for (const [id, name, skill, reason] of [
    ["wrong-name", "characters", "prose-mechanics", /conflicting standard prose audit/],
    ["wrong-skill", "prose", "character-archetypes", /requires prose-mechanics/],
  ]) {
    const synthesis = await report(id, name, checks(audit), { ...options, requested: [audit], skill });
    assert.match(coverage(finish(synthesis), 1, true), reason);
  }
  entry.synthesis_report = await report("both-wrong", "characters", checks(audit), {
    ...options, requested: [audit], skill: "character-archetypes",
  });
  entry.synthesis_coverage = "full";
  await write(indexPath, index);
  await write(unit.path, { ...await read(unit.path), source_report: wrongSource });
  const state = coverage(query, 0, true);
  assert.deepEqual(state.usable, []);
  assert.match(state.invalid[0].reason, /conflicting standard prose audit/);
  assert.deepEqual(state.first_needed, { audit, path: paths[0] });
  assert.match(state.synthesis_errors.join(" "), /characters.*character-archetypes/);
  const diagnosis = check(1, true).evidence.checks.find((item) => item.path === `${indexPath}#prose`);
  assert.match(diagnosis.errors.map((item) => item.message).join(" "), /unit good.*synthesis both-wrong/);
});

test("standard coverage keeps dependencies distinct from manuscript paths even without synthesis", async (t) => {
  const { report, paths, file, add, write, read, coverage, check } = await fixture(t);
  const dependency = "base.md";
  await writeFile(file(dependency), "context");
  const source = await report("with-context", first, checks(first), { inputs: [paths[0]], dependency });
  const output = add("with-context", source, first);
  const unit = await read(output.path);
  const entry = (await read(indexPath)).entries.find((item) => item.operation === "prose");
  await write(".author-toolkit/entry.json", entry);
  for (const fields of [
    { paths: unit.dependencies },
    { paths: unit.dependencies, dependencies: [] },
    { dependencies: [...unit.dependencies, ...unit.paths] },
  ]) {
    await write(output.path, { ...unit, ...fields });
    assert.match(coverage(["--entry", ".author-toolkit/entry.json"], 1, true), /target-scope manuscript path distinct from dependencies/);
    assert.match(coverage(inspect).invalid[0].reason, /target-scope manuscript path/);
    assert.ok(check(1, true).evidence.checks.some((item) => item.errors.some((error) => /target-scope manuscript path/.test(error.message))));
  }
});

test("conflicting operation or language coverage blocks both orders on sources and full syntheses", async (t) => {
  const { report, paths, file, add, read, write, coverage, check } = await fixture(t);
  const options = { inputs: [paths[0]], installed: true };
  const source = await report("source", first, checks(first), options);
  const synthesis = await report("summary", "prose", checks(first), { ...options, requested: [first], historical: true });
  add("local", source, first);
  coverage(finish(synthesis), 0, true);
  const entry = (await read(indexPath)).entries.find((item) => item.operation === "prose");
  await write(".author-toolkit/entry.json", entry);
  const originals = await Promise.all([source, synthesis].map((name) => readFile(file(name), "utf8")));
  const scope = `scope_id=${evidenceScopeId}`;
  for (const [full, conflict, reason] of [
    ["operation_coverage=full", "operation_coverage=partial", /full operation and language coverage/],
    ["coverage=full (zh-Hans)", "coverage=partial (zh-Hans)", /full operation and language coverage/],
    ["coverage=full (zh-Hans)", "partial language coverage (zh-Hans)", /full operation and language coverage/],
    [scope, "scope_id=other", /scope_id/],
  ]) {
    const variants = [[full, conflict], [conflict, full]];
    if (conflict === "partial language coverage (zh-Hans)") variants.push([conflict]);
    for (const values of variants) {
      for (const [i, name] of [source, synthesis].entries()) {
        await writeFile(file(name), originals[i].replace(full, values.join("; ")));
      }
      const error = coverage(["--entry", ".author-toolkit/entry.json"], 1, true);
      assert.match(error, reason);
      const state = coverage(inspect, 0, true);
      assert.match(state.invalid[0].reason, reason);
      assert.match(state.synthesis_errors[0], reason);
      const diagnosis = check(1, true).evidence.checks.find((item) => item.path === `${indexPath}#prose`);
      assert.equal(diagnosis.errors.filter((item) => reason.test(item.message)).length, 2);
    }
  }
});

test("installed CLI accepts reversed full coverage and rejects foreign tags on both source and synthesis", async (t) => {
  const { report, paths, file, coverage, check } = await fixture(t);
  const options = { inputs: [paths[0]], installed: true };
  const source = await report("local", first, checks(first), options);
  const summary = await report("summary", "prose", checks(first), { ...options, requested: [first], historical: true });
  const originals = await Promise.all([source, summary].map((name) => readFile(file(name), "utf8")));
  const replace = async (declaration) => {
    for (const [i, name] of [source, summary].entries()) {
      await writeFile(file(name), originals[i].replace("coverage=full (zh-Hans)", declaration));
    }
  };
  const create = ["--scaffold-unit", "--source-report", source, "--unit-id", "local", "--unit-out", "reports/coverage/local.json",
    ...checks(first).flatMap((name) => ["--subcheck", name]), "--register", "--synthesis-report", summary];
  const query = ["--inspect", "prose", "--audit", first, "--path", paths[0]];
  await replace("full language coverage (zh-Hans)");
  coverage(create, 0, true);
  assert.ok(check(0, true).valid);
  const valid = coverage(query, 0, true);
  assert.equal(valid.usable.length, 1);
  assert.deepEqual(valid.synthesis_errors, []);
  for (const field of ["coverage=full (fr)", "full language coverage (fr)"]) {
    await replace(field);
    assert.match(coverage(create, 1, true), /conflicting prose language/);
    const invalid = coverage(query, 0, true);
    assert.match(invalid.invalid[0].reason, /coverage=fr/);
    assert.match(invalid.synthesis_errors[0], /coverage=fr/);
    const failure = check(1, true).evidence.checks.find((item) => item.path === `${indexPath}#prose`);
    assert.equal(failure.errors.filter((item) => /coverage=fr/.test(item.message)).length, 2);
  }
});

test("standard declarations isolate language coverage from adjacent fields", () => {
  const unit = { coverage: "full", kind: "local", paths: [], dependencies: [], scope_id: "s", subchecks: checks(first) };
  const report = { stage: "prose", audit: first, skill: { name: "prose-mechanics" }, language: "zh-CN", inputs: [] };
  const errors = (declaration, language = "zh-Hans") => proseUnitIdentity(unit, {
    ...report, engine: { notes: `scope_id=s; ${declaration}; subchecks=${unit.subchecks.join(",")}` },
  }, "unit", { language }).errors;
  for (const summary of ["Language coverage: full (zh-CN).", "coverage=full", "coverage=full (zh-Hans)",
    "full language coverage (zh-Hans)", "Full language coverage."]) {
    assert.deepEqual(errors(`operation_coverage=full; ${summary}`), []);
    assert.deepEqual(errors(`${summary}; operation_coverage=full`, "und"), []);
    assert.match(errors(`${summary}; operation_coverage=full`, "en-US")[0].message, /conflicting prose language/);
  }
  for (const summary of ["partial language coverage (zh-Hans)", "skipped language coverage", "coverage=full (en)",
    "coverage=full (fr)", "full language coverage (fr-CA)", "full; language coverage (zh-Hans)",
    "full language\ncoverage (zh-Hans)", "coverage=full; full language coverage (zh-Hans)",
    "coverage=full; coverage=full", "coverage=full; scope_id=other", "coverage=full scope_id=other"]) {
    assert.ok(errors(`operation_coverage=full; ${summary}`).length);
    assert.ok(errors(`${summary}; operation_coverage=full`).length);
  }
});

test("a standard English source and synthesis require an English or mixed project", async (t) => {
  const { manifest, manifestFile, paths, report, coverage, check, write } = await fixture(t);
  const audit = "dialogue-tags";
  await write(manifestFile, { ...manifest, language: "und" });
  const source = await report("tags", audit, [audit], { inputs: [paths[0]], language: "en-US", installed: true });
  await write(manifestFile, manifest);
  const create = ["--scaffold-unit", "--unit-id", "tags", "--unit-out", "reports/coverage/tags.json",
    "--source-report", source, "--subcheck", audit];
  const query = ["--inspect", "prose", "--audit", audit, "--path", paths[0]];
  for (const mode of [["--register"], ["--accumulate", "prose"]]) {
    assert.match(coverage([...create, ...mode], 1, true), /conflicting prose language/);
  }
  await write(manifestFile, { ...manifest, language: "und" });
  coverage([...create, "--register"], 0, true);
  for (const language of ["und", "en-GB"]) {
    await write(manifestFile, { ...manifest, language });
    const state = coverage(query, 0, true);
    assert.equal(state.usable.length, 1);
    assert.deepEqual(state.synthesis_errors, []);
  }
  await write(manifestFile, manifest);
  const state = coverage(query, 0, true);
  assert.equal(state.usable.length, 0);
  assert.match(state.invalid[0].reason, /conflicting prose language/);
  assert.match(state.synthesis_errors[0], /conflicting prose language/);
  const diagnosis = check(1, true).evidence.checks.find((item) => item.path === `${indexPath}#prose`);
  assert.equal(diagnosis.errors.filter((item) => /conflicting prose language/.test(item.message)).length, 2);
});

test("split coverage survives narrowing and accumulation without skipping explicit or unknown dependencies", async (t) => {
  const { manifest, manifestFile, paths, report, file, coverage, add, write, read } = await fixture(t);
  const [a, b] = paths;
  const source = await report("split-old", "prose", checks(first), { inputs: [a, b], historical: true });
  add("a", source, first, ["--path", a]);
  const stable = add("b", source, first, ["--path", b]);
  const unit = await read(stable.path);
  const query = ["--inspect", "prose", "--audit", first, "--path", b];
  await writeFile(file(a), "changed chapter\n");
  manifest.current_scope.files[0].sha256 = sha256("changed chapter\n");
  await write(manifestFile, manifest);
  assert.equal(coverage(query).usable[0].unit_id, "b");
  const summary = await report("narrow-summary", "prose", checks(first), { inputs: [b], requested: [first], selection: [first] });
  await writeFile(file(summary), (await readFile(file(summary), "utf8")).replace(evidenceScopeId, "narrow"));
  manifest.current_scope.scope_id = "narrow";
  manifest.current_scope.files = [manifest.current_scope.files[1]];
  await write(manifestFile, manifest);
  assert.equal(coverage(query, 0, true).usable[0].unit_id, "b");
  const registered = coverage(finish(summary), 0, true);
  assert.deepEqual(registered.excluded.map((item) => item.unit_id), ["a"]);
  assert.equal(registered.unit_count, 1);
  const again = coverage(query, 0, true);
  assert.equal(again.usable[0].unit_id, "b");
  assert.equal(again.first_needed, null);
  assert.deepEqual(again.synthesis_errors, []);
  const oldA = (await read("reports/coverage/a.json")).paths[0];
  await write(stable.path, { ...unit, dependencies: [oldA] });
  assert.match(coverage(query).invalid[0].reason, /stale or unverifiable dependency/);
  await write(stable.path, unit);
  await writeFile(file("context.md"), "untracked dependency");
  await writeFile(file(source), (await readFile(file(source), "utf8")).replace(a, "context.md"));
  assert.match(coverage(query).invalid[0].reason, /stale or unverifiable dependency: context.md/);
});

test("installed CLI composes mixed und checks only from selected path and audit pairs", async (t) => {
  const { manifest, manifestFile, paths, report, read, write, coverage, check } = await fixture(t);
  const [a, b, c] = paths;
  const audit = "dialogue-tags";
  const union = [audit, ...checks(audit)];
  const query = ["--inspect", "prose", "--audit", audit];
  const conflict = /envelope.language conflicts with --preset/;
  const refused = { language: "en", status: 1, installed: true };
  assert.match(await report("fixed", audit, [audit], refused), conflict);
  manifest.language = "und";
  await write(manifestFile, manifest);
  assert.match(await report("foreign", audit, [audit], { ...refused, language: "fr" }), conflict);
  assert.match(await report("other", audit, [audit], { ...refused, preset: "structure" }), conflict);
  const publish = (id, language, inputs, subchecks, requested, historical = false) => report(id, requested ? "prose" : audit, subchecks,
    { inputs, requested, selection: requested, historical, installed: true, language: language === "und" ? undefined : language });
  for (const [language, inputs, subchecks] of [["en", [a, c], [audit]], ["zh-Hans", [b], checks(audit)]]) {
    const source = await publish(language, language, inputs, subchecks);
    coverage(["--scaffold-unit", "--unit-id", language, "--unit-out", `reports/coverage/${language}.json`,
      "--source-report", source, ...subchecks.flatMap((name) => ["--subcheck", name]), "--accumulate", "prose"], 0, true);
  }
  const synthesis = await publish("both", "und", paths, union, [audit]);
  assert.equal(coverage(finish(synthesis), 0, true).unit_count, 2);
  const entry = (await read(indexPath)).entries.find((item) => item.operation === "prose");
  await write(".author-toolkit/entry.json", entry);
  const register = ["--entry", ".author-toolkit/entry.json"];
  coverage(register, 0, true);
  assert.ok(check(0, true).valid);
  const result = coverage(query, 0, true);
  assert.equal(result.first_needed, null);
  assert.deepEqual(result.usable.map(({ unit_id, subchecks }) => [unit_id, subchecks]), [
    ["en", [audit]], ["zh-Hans", checks(audit)],
  ]);
  assert.deepEqual(result.synthesis_errors, []);
  const narrow = await publish("narrow", "und", [b], checks(audit), [audit]);
  assert.equal(coverage(finish(narrow), 0, true).unit_count, 2);
  assert.deepEqual(coverage([...query, "--path", b], 0, true).synthesis_errors, []);
  assert.ok(check(0, true).valid);
  for (const [id, language, inputs, subchecks, requested, reason] of [
    ["missing-zh", "und", paths, [audit], [audit], /missing=zh-dialogue/],
    ["missing-en", "und", paths, checks(audit), [audit], /missing=dialogue-tags/],
    ["extra", "und", [b], union, [audit], /extra=dialogue-tags/],
    ["gap", "und", paths, union, [audit, first], /missing or inconsistent prose coverage/],
    ["monolingual", "en", paths, [audit], [audit], /missing or inconsistent prose coverage/],
  ]) {
    const invalid = await publish(id, language, inputs, subchecks, requested, true);
    assert.match(coverage(finish(invalid), 1, true), reason);
  }
  for (const tag of [null, "fr", "en"]) {
    const name = await report(`summary-${tag}`, "prose", union, { tag, requested: [audit], selection: [audit], installed: true, historical: !!tag });
    if (tag) assert.match(coverage(finish(name), 1, true), /conflicting prose language/);
    else assert.equal(coverage(finish(name), 0, true).unit_count, 2);
  }
  const stale = structuredClone(manifest);
  stale.current_scope.files[2].sha256 = "0".repeat(64);
  await write(manifestFile, stale);
  const outdated = await publish("outdated", "und", paths, union, [audit], true);
  await write(manifestFile, manifest);
  await write(".author-toolkit/entry.json", { ...entry, synthesis_report: outdated });
  assert.match(coverage(register, 1, true), /missing or inconsistent prose coverage for manuscript\/chapter-03/);
});

test("installed CLI reads legacy space-delimited prose declarations and rejects repeated keys", async (t) => {
  const { paths, report, coverage, check } = await fixture(t);
  const audit = "dialogue-tags";
  const names = checks(audit);
  const fields = `scope_id=${evidenceScopeId} operation_coverage=full subchecks=${names.join(",")}`;
  const publish = (id, declarations) => report(id, "prose", names, { declarations, historical: true, inputs: [paths[0]] });
  const source = await publish("legacy", `coverage=full (zh-Hans); ${fields}`);
  const synthesis = await publish("combined", `Coverage: full. ${fields} requested_audits=${audit}`);
  const create = (name) => ["--scaffold-unit", "--source-report", name, "--unit-id", "unit", "--unit-out",
    "reports/coverage/unit.json", ...names.flatMap((item) => ["--subcheck", item]), "--register", "--synthesis-report", synthesis];
  coverage(create(source), 0, true);
  const state = coverage(["--inspect", "prose", "--audit", audit, "--path", paths[0]], 0, true);
  assert.equal(state.first_needed, null);
  assert.deepEqual(state.synthesis_errors, []);
  assert.ok(check(0, true).valid);
  for (const [i, duplicate] of ["scope_id=other", "operation_coverage=partial", "coverage=skipped", `subchecks=${names.join(",")}`].entries()) {
    const invalid = await publish(`duplicate-${i}`, `coverage=full ${fields} ${duplicate}`);
    assert.match(coverage(create(invalid), 1, true), /standard prose coverage/);
    assert.match(coverage(finish(invalid), 1, true), /standard prose coverage/);
  }
});

test("publication rejects misplaced prose and mismatched audit selections before writing or recording", async (t) => {
  const { report, manifest, file, paths } = await fixture(t);
  const tracker = file(manifest.paths.audit_tracker);
  const original = await readFile(tracker);
  const originalIndex = await readFile(file(indexPath));
  const missing = [...proseAudits.keys()].filter((name) => name !== "show-vs-tell");
  for (const accumulate of [false, true]) {
    const options = { inputs: [paths[0]], status: 1, installed: true, accumulate };
    assert.match(await report("swapped", first, ["## Narrative judgment\n\nLong body text."], options), /prose subchecks/);
    assert.match(await report("short", "prose", checks(...missing), { ...options, requested: missing }), /selection differs.*missing=show-vs-tell/);
    assert.match(await report("wrong", second, checks(second), { ...options, selection: [first] }), /outside the requested/);
    assert.match(await report("uncovered", "prose", checks(first), {
      ...options, requested: [first], selection: [first],
    }), /missing or inconsistent prose coverage/);
    for (const id of ["swapped", "short", "wrong", "uncovered"]) {
      await assert.rejects(readFile(file(`reports/${id}.md`)), { code: "ENOENT" });
      await assert.rejects(readFile(file(`reports/coverage/${id}.json`)), { code: "ENOENT" });
    }
    assert.deepEqual(await readFile(tracker), original);
    assert.deepEqual(await readFile(file(indexPath)), originalIndex);
  }
  for (const declarations of [
    "operation_coverage=full; coverage=partial; coverage=full; subchecks=bad",
    "operation_coverage=full;coverage=full; subchecks=bad",
  ]) {
    assert.match(await report("bypass", first, [], { declarations, status: 1 }), /prose subchecks/);
    await assert.rejects(readFile(file("reports/bypass.md")), { code: "ENOENT" });
  }
  const partial = { declarations: "operation_coverage=partial; coverage=partial; subchecks=zh-agency" };
  assert.match(await report("partial", first, [], partial), /partial.md/);
  assert.match(await report("partial-selection", first, [], { ...partial, selection: [first] }), /partial-selection.md/);
  assert.match(await report("partial-unit", first, [], { ...partial, accumulate: true, status: 1 }), /prose subchecks/);
  await report("args", first, checks(first), { selection: [first, first], status: 2 });
  await report("args", first, checks(first), { extra: ["--accumulate", "characters"], status: 2 });
});

test("installed prose publication records findings, accumulates verified units and derives the selected synthesis", async (t) => {
  const { report, file, read, check, paths, coverage, manifest } = await fixture(t);
  const options = { inputs: [paths[0]], selection: [first, second], accumulate: true, installed: true };
  const finding = {
    id: "VOICE-045", audit: first, technique: "agency", severity: "note",
    location: { file: paths[0], scope: "file" }, issue: "The agent is unclear.",
    recommendation: "Name the agent.", confidence: "judgment",
  };
  const one = await report("one", first, checks(first), { ...options, findings: [finding] });
  assert.deepEqual(one.record_findings.inserted, [finding.id]);
  assert.deepEqual(one.coverage.registration.first_needed, { audit: second, path: paths[0] });
  const unit = await read(one.coverage.path);
  assert.equal(unit.source_report, one.path);
  assert.deepEqual(unit.subchecks, checks(first));
  assert.deepEqual(unit.paths, [manifest.current_scope.files[0]]);
  const before = await readFile(file(manifest.paths.audit_tracker));
  const index = await read(indexPath);
  assert.match(await report("repeat", first, checks(first), { ...options, status: 1 }), /duplicate prose coverage/);
  assert.match(await report("bad-ingest", second, checks(second), {
    ...options, findings: [{ ...finding, issue: "Different issue." }], status: 1,
  }), /identity|conflict|different/i);
  for (const id of ["repeat", "bad-ingest"]) {
    await assert.rejects(readFile(file(`reports/${id}.md`)), { code: "ENOENT" });
    await assert.rejects(readFile(file(`reports/coverage/${id}.json`)), { code: "ENOENT" });
  }
  assert.deepEqual(await readFile(file(manifest.paths.audit_tracker)), before);
  assert.deepEqual(await read(indexPath), index);
  await writeFile(file("context.md"), "Evidence");
  const two = await report("two", second, checks(second), { ...options, dependency: "context.md" });
  assert.equal(two.coverage.registration.first_needed, null);
  assert.equal((await read(two.coverage.path)).dependencies[0].path, "context.md");
  const full = await report("summary", "prose", null, options);
  assert.equal(full.coverage.registration.synthesis_report, full.path);
  assert.equal(full.coverage.registration.unit_count, 2);
  const markdown = await readFile(file(full.path), "utf8");
  assert.match(markdown, /## Source reports\n\n- \[active-passive\]\(<one.md>\)\n- \[parallel-structure\]\(<two.md>\)/);
  const notes = extractReportEnvelope(markdown).engine.notes;
  assert.ok(notes.includes(`requested_audits=${first},${second}`));
  assert.ok(notes.includes(`subchecks=${checks(first, second).join(",")}`));
  assert.deepEqual(coverage([...inspect, "--path", paths[0]]).synthesis_errors, []);
  assert.ok(check(0, true).valid);
  assert.match(await report("implicit", "prose", checks(first), {
    inputs: options.inputs, selection: [first], status: 1,
  }), /omits .*parallel-structure/);
  await assert.rejects(readFile(file("reports/implicit.md")), { code: "ENOENT" });
  await writeFile(file("context.md"), "Changed evidence");
  assert.match(await report("stale", "prose", null, { ...options, status: 1 }), /missing or inconsistent|missing=/);
  await assert.rejects(readFile(file("reports/stale.md")), { code: "ENOENT" });
  const replaced = await report("fresh", second, checks(second), { ...options, dependency: "context.md" });
  assert.equal(replaced.coverage.registration.excluded[0].unit_id, "two");
  assert.equal(replaced.coverage.registration.synthesis_report, null);
});

test("the default publication covers all 18 audits, rejecting an internally consistent 17-audit synthesis", async (t) => {
  const { report, paths, file, check } = await fixture(t);
  const options = { inputs: [paths[0]], accumulate: true, installed: true };
  const audits = [...proseAudits.keys()];
  for (const [index, audit] of audits.entries()) {
    const output = await report(audit, audit, checks(audit), options);
    const next = audits[index + 1];
    assert.deepEqual(output.coverage.registration.first_needed, next ? { audit: next, path: paths[0] } : null);
  }
  const requested = audits.filter((audit) => audit !== "show-vs-tell");
  assert.match(await report("omitted", "prose", checks(...requested), { ...options, requested, status: 1 }), /selection differs/);
  await assert.rejects(readFile(file("reports/omitted.md")), { code: "ENOENT" });
  const summary = await report("complete", "prose", null, options);
  const body = await readFile(file(summary.path), "utf8");
  assert.equal(summary.coverage.registration.unit_count, 18);
  assert.equal(summary.coverage.registration.synthesis_coverage, "full");
  assert.equal(body.match(/^- \[/gm).length, 18);
  assert.ok(extractReportEnvelope(body).engine.notes.includes(`subchecks=${checks(...audits).join(",")}`));
  assert.ok(check().valid);
});

test("combined publication preserves registered evidence and temporary inputs after a retention failure", async (t) => {
  const { run, read, file, write, coverage, check, manifest, manifestFile, paths } = await fixture(t);
  const retention = ["--project-root", file("."), "--apply"];
  assert.equal(run("evidence-retention", [...retention, "--enable"]).valid, true);
  const body = ".author-toolkit/.tmp/body.md";
  const envelope = ".author-toolkit/.tmp/envelope.json";
  await mkdir(path.dirname(file(body)), { recursive: true });
  const publish = async (audit, status = 0) => {
    await writeFile(file(body), "# Audit\n\n## Language coverage\n\nfull (zh-Hans)\n");
    await write(envelope, {
      audit, skill: { name: "prose-mechanics" },
      engine: { name: "conversational", version: "unknown", degraded: false,
        notes: `operation_coverage=full; coverage=full; subchecks=${checks(audit).join(",")}` },
    });
    return run("scaffold-report", ["--manifest", manifestFile, "--preset", "prose", "--scope-id", evidenceScopeId,
      "--input", paths[0], "--audit", first, "--audit", second, "--output-dir", "reports/prose",
      "--body", body, "--envelope", envelope, "--record-findings", "--accumulate", "prose", "--cleanup-inputs"], status, true);
  };
  const one = await publish(first);
  assert.deepEqual(one.cleaned_inputs.sort(), [body, envelope]);
  assert.equal(one.coverage.registration.evidence_retention.valid, true);
  assert.equal(one.coverage.unit_id, one.report_id);
  const blocker = file("reports/prose/unknown.md");
  await writeFile(blocker, "Unrecognized content");
  assert.match(await publish(second, 1), /report recorded at .*inspect coverage.*unknown.md/);
  const units = (await read(indexPath)).entries.find((entry) => entry.operation === "prose").units;
  assert.equal(units.length, 2);
  const saved = await read(units[1].path);
  assert.ok((await readFile(file(manifest.paths.audit_tracker), "utf8")).includes(saved.source_report));
  for (const name of [saved.source_report, body, envelope]) assert.ok((await readFile(file(name))).length);
  await rm(blocker);
  assert.equal(coverage([...inspect, "--path", paths[0]]).first_needed, null);
  assert.equal(run("evidence-retention", [...retention, "--operation", "prose"]).valid, true);
  assert.ok(check().valid);
});
