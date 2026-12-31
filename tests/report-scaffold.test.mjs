import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, cp, link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  extractReportEnvelope,
  readIntakeInventory,
  syncTrackerFindingHistory,
  trackerFindingHistory,
  validateEvidenceReport,
  validateTrackerFindingHistory,
  validateMarkdownReport,
} from "../scripts/lib/index.mjs";
import { scaffoldReport, writeScaffoldedReport } from "../scripts/lib/report-scaffold.mjs";
import { clone, readReport, root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "scaffold-report.mjs");

async function fixture(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "report-scaffold-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = path.join(directory, "project");
  const example = path.join(root, "examples", "fiction-revision-en");
  await mkdir(project, { recursive: true });
  await Promise.all([
    mkdir(path.join(project, ".author-toolkit"), { recursive: true }),
    mkdir(path.join(project, "reports"), { recursive: true }),
    cp(path.join(root, "skills/author-project/assets/audit-tracker-template.md"), path.join(project, "audit-tracker.md")),
    cp(path.join(example, "manuscript"), path.join(project, "manuscript"), { recursive: true }),
    writeFile(
      path.join(project, ".author-toolkit", "project.json"),
      await readFile(path.join(example, ".author-toolkit", "project.json"), "utf8"),
    ),
  ]);
  const manifest = JSON.parse(
    await readFile(path.join(project, ".author-toolkit", "project.json"), "utf8"),
  );
  const source = extractReportEnvelope(await readReport());
  source.skill.version = "3.2.0";
  source.stage = "current-scope-review";
  source.audit = "author-review-standards";
  source.report_id = "REVIEW-SCAFFOLD-001";
  source.created_at = "2026-11-15T00:00:00Z";
  source.findings = [];
  source.engine.notes = "scope_id=scope-example-revision; review_mode=current-scope; operation_coverage=full; subchecks=standards; Language coverage: full (en); unit=chapter-01; parent=none.";
  const body = "# Current-scope review\n\n## Language coverage\n\nfull\n\n## Review coverage\n\nfull: manuscript/chapter-01.md\n";
  const bodyPath = path.join(directory, "body.md");
  const envelopePath = path.join(directory, "envelope.json");
  await Promise.all([
    writeFile(bodyPath, body, "utf8"),
    writeFile(envelopePath, JSON.stringify(source, null, 2), "utf8"),
  ]);
  const reviewDraftFile = path.join(directory, "review-draft.json");
  const reviewDispositionsFile = path.join(directory, "dispositions.json");
  const reviewArgs = ["--review-draft", reviewDraftFile, "--review-dispositions", reviewDispositionsFile];
  async function stageReview(findings) {
    const dispositions = findings.map(({ id }) => ({ source_id: id, finding_id: id }));
    await writeFile(reviewDraftFile, JSON.stringify({ findings }));
    await writeFile(reviewDispositionsFile, JSON.stringify(dispositions));
  }
  await stageReview([]);
  return {
    directory, project, manifest, source, body, bodyPath, envelopePath,
    stageReview, reviewArgs, reviewFiles: { reviewDraftFile, reviewDispositionsFile },
  };
}

function draftDetails(file) {
  const bytes = readFileSync(file);
  return {
    reviewDraftSha256: createHash("sha256").update(bytes).digest("hex"),
    reviewDraftCount: JSON.parse(bytes).findings.length,
  };
}

function runCli(args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: "utf8" });
}

function run(args) {
  const index = args.indexOf("--review-draft");
  if (index === -1) return runCli(args);
  const { reviewDraftSha256, reviewDraftCount } = draftDetails(args[index + 1]);
  return runCli([...args, "--review-draft-sha256", reviewDraftSha256, "--review-draft-count", String(reviewDraftCount)]);
}

function argumentsFor(fixtureValues, output = "reports/current-scope-review/scaffold.md") {
  return [
    "--manifest",
    path.join(fixtureValues.project, ".author-toolkit", "project.json"),
    "--output",
    output,
    "--body",
    fixtureValues.bodyPath,
    "--envelope",
    fixtureValues.envelopePath,
    ...fixtureValues.reviewArgs,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--json",
  ];
}

async function intakeArguments(values, skillName = "revise-draft", language = "en") {
  const source = clone(values.source);
  for (const field of ["schema_version", "stage", "created_at", "language"]) delete source[field];
  Object.assign(source, {
    report_id: "INTAKE-SCAFFOLD-001",
    audit: "intake",
    skill: { name: skillName },
    inputs: [],
    findings: [],
  });
  source.engine.notes = `execution=interactive; operation_coverage=full; coverage=full (${language})`;
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");
  return [
    ...argumentsFor({ ...values, reviewArgs: [] }, "reports/intake/scaffold.md"),
    "--preset",
    "intake",
    "--scope-id",
    values.manifest.current_scope.scope_id,
  ];
}

async function intakeTableRows(values, formatPath = (file) => file, formatValue = (value) => value) {
  const inventory = await readIntakeInventory({
    projectRoot: values.project,
    manifest: values.manifest,
  });
  const currentFiles = new Map(inventory.files.map((file) => [file.path, file]));
  return values.manifest.current_scope.files.map((file, index) => {
    const current = currentFiles.get(file.path);
    return `| ${index + 1} | ${formatPath(file.path)} | ${formatValue(current.characters)} | ${formatValue(current.sha256)} |`;
  });
}

async function completeIntakeBody(values, language = "en", formatPath, formatValue) {
  const rows = await intakeTableRows(values, formatPath, formatValue);
  return `# Intake

- Scope ID: ${values.manifest.current_scope.scope_id}
- Reading order: the Order column below
- Chapter identifiers: each path has one unique identifier
- Exclusions: None
- Language: ${language}
- Current author goal: unknown

## Manuscript inventory

| Order | Path | Characters | SHA-256 |
|---|---|---:|---|
${rows.join("\n")}

## Language coverage

full (${language}): every manuscript file is readable.
`;
}

function standaloneTemplateGuidance(template) {
  return template.replaceAll("\r\n", "\n").split("\n\n")
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph && !/^(?:#|[-|])/.test(paragraph));
}

test("scaffold defaults omitted findings and preserves supplied finding v2 objects", async () => {
  const source = extractReportEnvelope(await readReport());
  delete source.created_at;
  delete source.findings;
  const clean = scaffoldReport({ body: "# Report\n\n## Language coverage\n\nfull", envelope: source, createdAt: "2026-11-15T00:00:00Z" });
  assert.deepEqual(clean.envelope.findings, []);
  assert.equal(clean.envelope.created_at, "2026-11-15T00:00:00Z");
  assert.equal(validateMarkdownReport(clean.markdown).valid, true);

  const finding = extractReportEnvelope(await readReport()).findings[0];
  const populated = scaffoldReport({
    body: "# Report\n\n## Language coverage\n\nfull",
    envelope: { ...source, findings: [finding] },
  });
  assert.deepEqual(populated.envelope.findings, [finding]);
  assert.equal(validateMarkdownReport(populated.markdown).valid, true);
  assert.throws(
    () => scaffoldReport({ body: "# Report\n\n## Language coverage\n\nfull", envelope: { ...source, findings: "none" } }),
    /findings must be an array/,
  );
});

test("scaffold CLI requires every revise-draft intake template label and level-two heading", async (t) => {
  const values = await fixture(t);
  const template = await readFile(
    path.join(root, "skills/revise-draft/assets/intake-report-template.md"),
    "utf8",
  );
  const markers = template.split("\n").flatMap((line) => {
    const label = line.match(/^- [^:]+:/)?.[0];
    return label ? [label] : /^## \S/.test(line) ? [line] : [];
  });
  assert.equal(markers.length, 8);
  assert.deepEqual(standaloneTemplateGuidance(template), []);
  const lines = (await completeIntakeBody(values)).split("\n");
  const args = await intakeArguments(values);
  const destination = path.join(values.project, "reports/intake/scaffold.md");

  for (const marker of markers) {
    await writeFile(values.bodyPath, lines.filter((line) =>
      marker.startsWith("- ") ? !line.startsWith(marker) : line !== marker).join("\n"), "utf8");
    const result = run(args);
    const expected = marker.match(/^- [^:]+:/)?.[0] ?? marker;
    assert.equal(result.status, 1, `intake body without ${expected} should fail`);
    assert.ok(result.stderr.includes(expected), result.stderr);
    await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
  }
});

test("scaffold reporting rejects synthetic sibling intake guidance and accepts a cleaned body", async (t) => {
  const values = await fixture(t);
  const template = await readFile(
    path.join(root, "skills/revise-draft/assets/intake-report-template.md"),
    "utf8",
  );
  const installation = path.join(values.directory, "installation");
  const setupRoot = path.join(installation, "setup-author-toolkit");
  const skillRoot = path.join(installation, "revise-draft");
  await Promise.all([
    mkdir(setupRoot, { recursive: true }),
    mkdir(path.join(skillRoot, "assets"), { recursive: true }),
  ]);
  await cp(
    path.join(root, "skills/revise-draft/SKILL.md"),
    path.join(skillRoot, "SKILL.md"),
  );
  const guidance = [
    "Synthetic inventory author guidance for the rejection path.",
    "Synthetic language author guidance for the rejection path.",
  ];
  const syntheticTemplate = template
    .replace("## Manuscript inventory\n", `## Manuscript inventory\n\n${guidance[0]}\n`)
    .replace("## Language coverage\n", `## Language coverage\n\n${guidance[1]}\n`);
  assert.deepEqual(standaloneTemplateGuidance(syntheticTemplate), guidance);
  await writeFile(
    path.join(skillRoot, "assets/intake-report-template.md"),
    syntheticTemplate,
    "utf8",
  );
  await intakeArguments(values);
  const body = await completeIntakeBody(values);
  const destination = path.join(values.project, "reports/intake/scaffold.md");
  const writeOptions = {
    projectRoot: values.project,
    manifestPath: path.join(values.project, ".author-toolkit", "project.json"),
    setupRoot,
    manifest: values.manifest,
    destination: "reports/intake/scaffold.md",
    bodyFile: values.bodyPath,
    envelopeFile: values.envelopePath,
    createdAt: "2026-11-15T00:00:00Z",
    preset: "intake",
    scopeId: values.manifest.current_scope.scope_id,
    inputPaths: [],
  };

  for (const [heading, paragraph] of [
    ["## Manuscript inventory", guidance[0]],
    ["## Language coverage", guidance[1]],
  ]) {
    await writeFile(
      values.bodyPath,
      body.replace(`${heading}\n`, `${heading}\n\n${paragraph}\n`),
      "utf8",
    );
    await assert.rejects(writeScaffoldedReport(writeOptions), (error) => {
      assert.equal(error.code, "ERR_REPORT_SCAFFOLD");
      assert.match(error.message, /revise-draft intake body retains template author guidance/);
      assert.ok(error.message.includes(paragraph), error.message);
      return true;
    });
    await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
  }

  await writeFile(values.bodyPath, body, "utf8");
  await writeScaffoldedReport(writeOptions);
  const markdown = await readFile(destination, "utf8");
  assert.equal(validateMarkdownReport(markdown).valid, true);
  for (const paragraph of guidance) assert.equal(markdown.includes(paragraph), false);
});

test("scaffold CLI accepts reordered revise-draft intake headings and Chinese content", async (t) => {
  const values = await fixture(t);
  const manifest = { ...values.manifest, language: "zh-CN" };
  await writeFile(
    path.join(values.project, ".author-toolkit", "project.json"),
    JSON.stringify(manifest),
    "utf8",
  );
  const args = await intakeArguments(values, "revise-draft", "zh-CN");
  const rows = await intakeTableRows(values);
  await writeFile(values.bodyPath, `# 草稿接收

## Language coverage

full (zh-CN)：已清点全部稿件。

- Current author goal: 尚未决定
- Language: zh-CN
- Exclusions: None
- Chapter identifiers: 每章标识均已记录
- Reading order: 见下表
- Scope ID: ${values.manifest.current_scope.scope_id}

## Manuscript inventory

| Order | Path | Characters | SHA-256 |
|---|---|---:|---|
${rows.join("\n")}
`);

  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const markdown = await readFile(path.join(values.project, "reports/intake/scaffold.md"), "utf8");
  assert.equal(extractReportEnvelope(markdown).language, "zh-CN");
  assert.match(markdown, /- Chapter identifiers: 每章标识均已记录/);
});

test("revise-draft fills only a blank inventory in confirmed reading order and checks the resulting table", async (t) => {
  const values = await fixture(t);
  const { project, manifest, bodyPath } = values;
  const scope = manifest.current_scope;
  const chapter = "manuscript/章|`末.md";
  const bytes = "中文😀\r\n";
  await writeFile(path.join(project, chapter), bytes);
  scope.files.reverse().unshift({ path: chapter, sha256: createHash("sha256").update(bytes).digest("hex") });
  const save = () => writeFile(path.join(project, ".author-toolkit/project.json"), JSON.stringify(manifest));
  await save();
  const args = [...await intakeArguments(values), "--fill-inventory"];
  const body = (await completeIntakeBody(values)).replace("unknown", "核对顺序");
  const blank = body.replace((await intakeTableRows(values)).join("\n"), "").replaceAll("\n", "\r\n");
  const output = path.join(project, "reports/intake/scaffold.md");
  async function reject(text, message) {
    await writeFile(bodyPath, text);
    const result = run(args);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    await assert.rejects(readFile(output), { code: "ENOENT" });
  }
  await reject(body, /empty inventory table/);
  await reject(blank + "## Manuscript inventory\n", /one Manuscript inventory section/);
  scope.status = "proposed";
  await save();
  await reject(blank, /confirmed current scope/);
  scope.status = "confirmed";
  await save();
  await writeFile(path.join(project, chapter), bytes + "改");
  await reject(blank, /scope is stale/);
  await writeFile(path.join(project, chapter), bytes);
  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const report = await readFile(output, "utf8");
  assert.equal(await readFile(bodyPath, "utf8"), blank);
  assert.match(report, /Current author goal: 核对顺序/);
  assert.ok(report.includes(`| 1 | \`\`manuscript/章\\|\`末.md\`\` | 5 | ${scope.files[0].sha256} |\r\n`));
  const rows = await intakeTableRows(values, (file) => `\`${file}\``);
  assert.ok(report.includes(rows.slice(1).join("\r\n")));
  assert.deepEqual(extractReportEnvelope(report).inputs.map((input) => input.path), scope.files.map((file) => file.path));
});

test("revise-draft intake takes the latest goal separately and rejects copied decisions or continued fields", async (t) => {
  const values = await fixture(t);
  const { project, bodyPath } = values;
  const args = [...await intakeArguments(values), "--fill-inventory"];
  const target = path.join(project, "reports/intake/scaffold.md");
  const template = (await completeIntakeBody(values)).replace((await intakeTableRows(values)).join("\n"), "");
  const prior = "接受 C5，检查通过后写入。";
  const goal = "给我看下一处的原文和修改建议。";
  const publish = (text) => run([...args, "--author-goal", text]);
  for (const [value, message] of [
    [prior, /exactly one blank or unknown/],
    ["unknown\n- Current author goal: " + prior, /exactly one blank or unknown/],
    ["unknown\n  " + prior, /without continuation lines/],
    ["\n\n" + prior, /without continuation lines/],
  ]) {
    const body = template.replace("unknown", value);
    await writeFile(bodyPath, body);
    const result = publish(goal);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    assert.equal(await readFile(bodyPath, "utf8"), body);
    await assert.rejects(readFile(target), { code: "ENOENT" });
  }
  await writeFile(bodyPath, template);
  for (const text of ["  ", goal + "\n" + prior]) {
    assert.match(publish(text).stderr, /--author-goal requires one nonblank line/);
  }
  const result = publish(goal);
  assert.equal(result.status, 0, result.stderr);
  const report = await readFile(target, "utf8");
  assert.ok(report.includes(`- Current author goal: ${goal}\n`));
  assert.ok(!report.includes(prior));
  assert.equal(await readFile(bodyPath, "utf8"), template);
});

test("--author-goal fills just the blank line in a reordered intake body and respects preset boundaries", async (t) => {
  const values = await fixture(t);
  const option = ["--author-goal", "核对 $& 和 $1"];
  const other = run([...await intakeArguments(values, "revise-fiction"), ...option]);
  assert.equal(other.status, 1, other.stdout);
  assert.match(other.stderr, /--author-goal requires revise-draft with --preset intake/);
  const args = await intakeArguments(values);
  const duplicate = run([...args, ...option, ...option]);
  assert.equal(duplicate.status, 2);
  assert.match(duplicate.stderr, /duplicate --author-goal/);
  const body = (await completeIntakeBody(values))
    .replace("- Language: en\n- Current author goal: unknown", "- Current author goal:\n- Language: en")
    .replaceAll("\n", "\r\n");
  await writeFile(values.bodyPath, body);
  const result = run([...args, ...option]);
  assert.equal(result.status, 0, result.stderr);
  const report = await readFile(path.join(values.project, "reports/intake/scaffold.md"), "utf8");
  assert.ok(report.startsWith(body.trimEnd().replace("goal:", () => `goal: ${option[1]}`)));
});

test("scaffold CLI rejects incomplete, duplicate, extra, reordered, and inaccurate revise-draft intake rows", async (t) => {
  const values = await fixture(t);
  const args = await intakeArguments(values);
  const body = await completeIntakeBody(values);
  const rows = await intakeTableRows(values);
  const originalTable = rows.join("\n");
  const wrongCharacters = rows[0].replace(
    / \| \d+ \| [0-9a-f]{64} \|$/,
    ` | 0 | ${values.manifest.current_scope.files[0].sha256} |`,
  );
  const wrongHash = rows[0].replace(/[0-9a-f]{64} \|$/, `${"0".repeat(64)} |`);
  const wrongCharactersCodeSpan = wrongCharacters.replace(" | 0 | ", " | `0` | ");
  const wrongHashCodeSpan = wrongHash.replace(/[0-9a-f]{64} \|$/, `\`${"0".repeat(64)}\` |`);
  const extra = `| 4 | manuscript/extra.md | 0 | ${"0".repeat(64)} |`;
  const cases = [
    { rows: [], error: /row count does not match/ },
    { rows: rows.slice(1), error: /row count does not match/ },
    { rows: [rows[0], rows[0], rows[2]], error: /duplicate revise-draft intake manuscript row/ },
    { rows: [...rows, extra], error: /row count does not match/ },
    { rows: [rows[1], rows[0], rows[2]], error: /reading order and path/ },
    { rows: [wrongCharacters, rows[1], rows[2]], error: /intake table character count does not match/ },
    { rows: [wrongCharactersCodeSpan, rows[1], rows[2]], error: /intake table character count does not match/ },
    { rows: [wrongHash, rows[1], rows[2]], error: /intake table SHA-256 does not match/ },
    { rows: [wrongHashCodeSpan, rows[1], rows[2]], error: /intake table SHA-256 does not match/ },
  ];
  const destination = path.join(values.project, "reports/intake/scaffold.md");
  for (const item of cases) {
    await writeFile(values.bodyPath, body.replace(originalTable, item.rows.join("\n")), "utf8");
    const result = run(args);
    assert.equal(result.status, 1, item.error.source);
    assert.match(result.stderr, item.error);
    await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
  }
});

test("scaffold CLI rejects changed manuscript and explicit subsets for revise-draft intake", async (t) => {
  const values = await fixture(t);
  const args = await intakeArguments(values);
  await writeFile(values.bodyPath, await completeIntakeBody(values), "utf8");
  const destination = path.join(values.project, "reports/intake/scaffold.md");

  const subset = run([...args, "--input", values.manifest.current_scope.files[0].path]);
  assert.equal(subset.status, 1);
  assert.match(subset.stderr, /requires every current-scope file; omit --input/);
  await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });

  await writeFile(path.join(values.project, values.manifest.current_scope.files[0].path), "Changed after scope recording.\n");
  const changed = run(args);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /current scope is stale/);
  assert.match(changed.stderr, /changed since the scope was recorded/);
  await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
});

test("scaffold CLI accepts additional non-scope inputs for revise-draft intake", async (t) => {
  const values = await fixture(t);
  const args = await intakeArguments(values);
  const additionalInput = { path: "story-bible.md", version: "author-v1", version_type: "author" };
  const envelope = JSON.parse(await readFile(values.envelopePath, "utf8"));
  envelope.inputs = [additionalInput];
  await writeFile(values.envelopePath, JSON.stringify(envelope), "utf8");
  await writeFile(values.bodyPath, await completeIntakeBody(values), "utf8");

  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const report = await readFile(path.join(values.project, "reports/intake/scaffold.md"), "utf8");
  const inputs = extractReportEnvelope(report).inputs;
  assert.equal(inputs.length, values.manifest.current_scope.files.length + 1);
  assert.deepEqual(inputs.at(-1), additionalInput);
});

test("scaffold CLI verifies escaped pipes and code spans in revise-draft intake table cells", async (t) => {
  const values = await fixture(t);
  const specialPath = "manuscript/chap|`ter.md";
  for (const file of values.manifest.current_scope.files) {
    await rm(path.join(values.project, file.path));
  }
  await writeFile(path.join(values.project, specialPath), "A😀\n", "utf8");
  const inventory = await readIntakeInventory({ projectRoot: values.project, manifest: values.manifest });
  values.manifest.current_scope.files = [{
    path: specialPath,
    sha256: inventory.files.find((file) => file.path === specialPath).sha256,
  }];
  await writeFile(
    path.join(values.project, ".author-toolkit", "project.json"),
    JSON.stringify(values.manifest),
    "utf8",
  );
  const args = await intakeArguments(values);
  const formatPath = (file) => `\`\`${file.replaceAll("|", "\\|")}\`\``;
  const formatValue = (value) => `\`${value}\``;
  await writeFile(values.bodyPath, await completeIntakeBody(values, "en", formatPath, formatValue), "utf8");

  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const report = await readFile(path.join(values.project, "reports/intake/scaffold.md"), "utf8");
  assert.match(report, /chap\\\|`ter\.md/);
  assert.match(report, /\| `\d+` \| `[0-9a-f]{64}` \|/);
});

test("scaffold CLI does not apply the revise-draft intake template to revise-fiction", async (t) => {
  const values = await fixture(t);
  const args = await intakeArguments(values, "revise-fiction");
  await writeFile(values.bodyPath, "# Intake\n\n## Language coverage\n\nfull (en)\n");

  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const markdown = await readFile(path.join(values.project, "reports/intake/scaffold.md"), "utf8");
  assert.equal(extractReportEnvelope(markdown).skill.name, "revise-fiction");
});

test("scaffold CLI preserves valid nonempty findings", async (t) => {
  const values = await fixture(t);
  const finding = extractReportEnvelope(await readReport()).findings[0];
  await writeFile(values.envelopePath, JSON.stringify({ ...values.source, findings: [finding] }), "utf8");
  await values.stageReview([finding]);
  const result = run(argumentsFor(values).filter((argument) => argument !== "--json"));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /findings: 1/);
  const markdown = await readFile(path.join(values.project, "reports/current-scope-review/scaffold.md"), "utf8");
  assert.deepEqual(extractReportEnvelope(markdown).findings, [finding]);
});

test("scaffold CLI creates a validated clean report with every required field", async (t) => {
  const values = await fixture(t);
  const source = clone(values.source);
  delete source.created_at;
  delete source.findings;
  delete source.skill.version;
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");

  const result = run(argumentsFor(values));
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.valid, true);
  assert.equal(output.finding_count, 0);
  const reportPath = path.join(values.project, output.path);
  const markdown = await readFile(reportPath, "utf8");
  assert.equal(validateEvidenceReport(markdown).valid, true);
  const envelope = extractReportEnvelope(markdown);
  assert.deepEqual(envelope.findings, []);
  assert.equal(envelope.created_at, "2026-11-15T00:00:00Z");
  assert.equal(envelope.skill.version, "3.2.0");
  assert.ok(envelope.inputs.length > 0);
  assert.ok(envelope.engine.notes.includes("subchecks=standards"));
  assert.match(markdown, /## Review coverage/);
});

test("scaffold CLI preset fills deterministic fields from the current scope", async (t) => {
  const values = await fixture(t);
  const source = clone(values.source);
  const additionalInput = { path: "story-bible.md", version: "fixture-v1", version_type: "author" };
  for (const field of ["schema_version", "stage", "created_at", "language", "findings"]) {
    delete source[field];
  }
  delete source.skill.version;
  source.inputs = [additionalInput];
  source.engine.notes = source.engine.notes.replace(/^scope_id=[^;]+; /, "");
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");
  const selected = values.manifest.current_scope.files[0];

  const result = run([
    ...argumentsFor(values),
    "--preset",
    "current-scope-review",
    "--scope-id",
    values.manifest.current_scope.scope_id,
    "--input",
    selected.path,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const markdown = await readFile(
    path.join(values.project, "reports/current-scope-review/scaffold.md"),
    "utf8",
  );
  assert.equal(validateEvidenceReport(markdown).valid, true);
  const envelope = extractReportEnvelope(markdown);
  assert.equal(envelope.schema_version, "2.0.0");
  assert.equal(envelope.stage, "current-scope-review");
  assert.equal(envelope.language, values.manifest.language);
  assert.equal(envelope.skill.version, "3.2.0");
  assert.deepEqual(envelope.inputs, [
    { path: selected.path, version: selected.sha256, version_type: "sha256" },
    additionalInput,
  ]);
  assert.equal(envelope.engine.notes.match(/scope_id=/g).length, 1);
  assert.match(envelope.engine.notes, new RegExp(`^scope_id=${values.manifest.current_scope.scope_id};`));
  assert.deepEqual(envelope.findings, []);
});

test("scaffold CLI preserves the vendored skill version and rejects version conflicts", async (t) => {
  const values = await fixture(t);
  const source = clone(values.source);
  source.skill = { name: "avoid-ai-writing" };
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");

  const result = run(argumentsFor(values));
  assert.equal(result.status, 0, result.stderr);
  const reportPath = path.join(values.project, "reports/current-scope-review/scaffold.md");
  const envelope = extractReportEnvelope(await readFile(reportPath, "utf8"));
  assert.equal(envelope.skill.version, "3.3.1");

  await rm(reportPath);
  source.skill.version = "3.1.0";
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");
  const conflict = run(argumentsFor(values));
  assert.equal(conflict.status, 1, conflict.stdout);
  assert.match(conflict.stderr, /envelope\.skill\.version conflicts/);
  await assert.rejects(readFile(reportPath, "utf8"), { code: "ENOENT" });
});

test("scaffold CLI preset selects all scope files by default", async (t) => {
  const values = await fixture(t);
  const source = clone(values.source);
  for (const field of ["schema_version", "stage", "language", "inputs"]) delete source[field];
  source.engine.notes = source.engine.notes.replace(/^scope_id=[^;]+; /, "");
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");

  const result = run([
    ...argumentsFor(values),
    "--preset",
    "current-scope-review",
    "--scope-id",
    values.manifest.current_scope.scope_id,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const envelope = extractReportEnvelope(await readFile(
    path.join(values.project, "reports/current-scope-review/scaffold.md"),
    "utf8",
  ));
  assert.deepEqual(envelope.inputs, values.manifest.current_scope.files.map((file) => ({
    path: file.path,
    version: file.sha256,
    version_type: "sha256",
  })));
});

test("scaffold CLI preset rejects scope and generated-field conflicts", async (t) => {
  const values = await fixture(t);
  const base = [
    ...argumentsFor(values),
    "--preset",
    "current-scope-review",
    "--scope-id",
    values.manifest.current_scope.scope_id,
  ];
  const wrongScope = run(base.map((argument) =>
    argument === values.manifest.current_scope.scope_id ? "scope-other" : argument));
  assert.equal(wrongScope.status, 1, wrongScope.stdout);
  assert.match(wrongScope.stderr, /current scope/);

  const unknownInput = run([...base, "--input", "manuscript/not-in-scope.md"]);
  assert.equal(unknownInput.status, 1, unknownInput.stdout);
  assert.match(unknownInput.stderr, /not in the current scope/);

  await writeFile(values.envelopePath, JSON.stringify({ ...values.source, stage: "structure", inputs: [] }), "utf8");
  const conflictingStage = run(base);
  assert.equal(conflictingStage.status, 1, conflictingStage.stdout);
  assert.match(conflictingStage.stderr, /envelope\.stage conflicts/);
  await assert.rejects(readFile(path.join(values.project, "reports/current-scope-review/scaffold.md"), "utf8"), { code: "ENOENT" });
});

test("scaffold CLI fails before creating reports with missing evidence fields", async (t) => {
  const values = await fixture(t);
  const source = clone(values.source);
  delete source.findings;
  delete source.inputs;
  source.engine.notes = "identification full";
  await writeFile(values.envelopePath, JSON.stringify(source), "utf8");

  const result = run(argumentsFor(values));
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /required property 'inputs'/);
  assert.match(result.stderr, /scope_id/);
  assert.match(result.stderr, /"Language coverage: full"/);
  assert.match(result.stderr, /"coverage=full"/);
  await assert.rejects(readFile(path.join(values.project, "reports/current-scope-review/scaffold.md"), "utf8"), { code: "ENOENT" });
});

test("scaffold CLI rejects invalid supplied findings and preserves an existing destination", async (t) => {
  const values = await fixture(t);
  const destination = path.join(values.project, "reports/current-scope-review/scaffold.md");
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, "immutable historical report\n", "utf8");

  const result = run(argumentsFor(values));
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /already exists/);
  assert.equal(await readFile(destination, "utf8"), "immutable historical report\n");

  await rm(destination);
  const invalid = { id: "STANDARD-001", audit: values.source.audit };
  await writeFile(values.envelopePath, JSON.stringify({ ...values.source, findings: [invalid] }), "utf8");
  await values.stageReview([{ ...extractReportEnvelope(await readReport()).findings[0], ...invalid }]);
  const supplied = run(argumentsFor(values));
  assert.equal(supplied.status, 1, supplied.stdout);
  assert.match(supplied.stderr, /\/findings\/0/);
  await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
});

test("scaffold CLI rejects a conflicting explicit creation timestamp", async (t) => {
  const values = await fixture(t);
  const result = run([
    ...argumentsFor(values).flatMap((argument, index, arguments_) =>
      arguments_[index - 1] === "--created-at" ? ["2026-11-15T01:00:00Z"] : [argument],
    ),
  ]);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /conflicts with envelope\.created_at/);
  await assert.rejects(readFile(path.join(values.project, "reports/current-scope-review/scaffold.md"), "utf8"), { code: "ENOENT" });
});

test("scaffold CLI explains how to fix a compact creation timestamp without publishing a report", async (t) => {
  const values = await fixture(t);
  const result = run(argumentsFor(values).map((argument) =>
    argument === "2026-11-15T00:00:00Z" ? "2026-11-29T181056Z" : argument));

  assert.equal(result.status, 2, result.stdout);
  assert.match(result.stderr, /--created-at must be a valid timestamp/);
  assert.match(result.stderr, /RFC 3339 date-time/);
  assert.match(result.stderr, /2026-11-29T18:10:56Z/);
  await assert.rejects(
    readFile(path.join(values.project, "reports/current-scope-review/scaffold.md"), "utf8"),
    { code: "ENOENT" },
  );
});

test("scaffold CLI confines reports to the registered path and rejects special files", async (t) => {
  const values = await fixture(t);
  const outside = run(argumentsFor(values, "outside/report.md"));
  assert.equal(outside.status, 1, outside.stdout);
  assert.match(outside.stderr, /registered reports path/);

  const linkedBody = path.join(values.directory, "linked-body.md");
  await symlink(values.bodyPath, linkedBody);
  const result = run([
    ...argumentsFor(values).flatMap((argument) => argument === values.bodyPath ? [linkedBody] : [argument]),
  ]);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /regular file/);
});

test("scaffold CLI rejects fenced body input without publishing a report", async (t) => {
  const values = await fixture(t);
  await writeFile(values.bodyPath, `${values.body}\n\n\`\`\`json\n{}\n\`\`\`\n`);

  const result = run(argumentsFor(values));
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /report body must not contain fenced code blocks; the CLI adds the report envelope/);
  await assert.rejects(
    readFile(path.join(values.project, "reports/current-scope-review/scaffold.md"), "utf8"),
    { code: "ENOENT" },
  );
});

test("scaffold CLI help documents body input and the generated envelope", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /The body must not contain fenced code blocks/);
  assert.match(result.stdout, /CLI appends the single\s+fenced report v2 `json` block/);
  assert.match(result.stdout, /revise-draft with --preset intake/);
  assert.match(result.stdout, /--author-goal TEXT/);
  assert.match(result.stdout, /every bullet label\s+and level-two heading/);
  assert.match(result.stdout, /current-scope paths in\s+reading order/);
  assert.match(result.stdout, /checks scope currency and rejects --input/);
  assert.match(result.stdout, /when both --created-at\s+and envelope\.created_at are omitted, the CLI uses the current UTC time/);
  assert.match(result.stdout, /--created-at as an RFC 3339 date-time,\s+for example 2026-11-29T18:10:56Z/);
  assert.match(result.stdout, /--dependency PATH/);
  assert.match(result.stdout, /--no-baseline-dependency/);
  assert.match(result.stdout, /--preset diagnostics or --preset characters/);
  assert.match(result.stdout, /draft-baseline\.md/);
  assert.match(result.stdout, /--output-dir PATH/);
  assert.match(result.stdout, /--record-findings/);
  assert.match(result.stdout, /--reuse-finding-id ID/);
  assert.match(result.stdout, /record_findings/);
  assert.match(result.stdout, /--cleanup-inputs/);
  assert.match(result.stdout, /report_id to\s+<STAGE>-<YYYYMMDDTHHMMSSZ>/);
  assert.match(result.stdout, /location\.quote/);
});

test("scaffold CLI uses exit 2 for argument errors", async (t) => {
  const values = await fixture(t);
  const result = run([...argumentsFor(values), "--created-at"]);
  assert.equal(result.status, 2, result.stdout);
  assert.match(result.stderr, /unknown or incomplete argument/);

  const missingDependency = run([...argumentsFor(values), "--dependency"]);
  assert.equal(missingDependency.status, 2, missingDependency.stdout);
  assert.match(missingDependency.stderr, /unknown or incomplete argument/);

  const flagLikeDependency = run([...argumentsFor(values), "--dependency", "--json"]);
  assert.equal(flagLikeDependency.status, 2, flagLikeDependency.stdout);
  assert.match(flagLikeDependency.stderr, /unknown or incomplete argument/);

  const missingScope = run([...argumentsFor(values), "--preset", "intake"]);
  assert.equal(missingScope.status, 2, missingScope.stdout);
  assert.match(missingScope.stderr, /--scope-id is required/);

  const inputWithoutPreset = run([...argumentsFor(values), "--input", "manuscript/chapter-01.md"]);
  assert.equal(inputWithoutPreset.status, 2, inputWithoutPreset.stdout);
  assert.match(inputWithoutPreset.stderr, /require --preset/);

  const invalidPreset = run([
    ...argumentsFor(values),
    "--preset",
    "unknown",
    "--scope-id",
    values.manifest.current_scope.scope_id,
  ]);
  assert.equal(invalidPreset.status, 2, invalidPreset.stdout);
  assert.match(invalidPreset.stderr, /--preset must be one of/);

  const recordFindingsWithStrayArg = run([...argumentsFor(values), "--record-findings", "extra"]);
  assert.equal(recordFindingsWithStrayArg.status, 2, recordFindingsWithStrayArg.stdout);
  assert.match(recordFindingsWithStrayArg.stderr, /unknown or incomplete argument/);

  const noBaselineWithoutPreset = run([...argumentsFor(values), "--no-baseline-dependency"]);
  assert.equal(noBaselineWithoutPreset.status, 2, noBaselineWithoutPreset.stdout);
  assert.match(noBaselineWithoutPreset.stderr, /--no-baseline-dependency requires --preset diagnostics or --preset characters/);

  for (const disallowedPreset of ["intake", "structure", "current-scope-review"]) {
    const disallowed = run([
      ...argumentsFor(values),
      "--preset",
      disallowedPreset,
      "--scope-id",
      values.manifest.current_scope.scope_id,
      "--no-baseline-dependency",
    ]);
    assert.equal(disallowed.status, 2, `${disallowedPreset}: ${disallowed.stdout}`);
    assert.match(disallowed.stderr, /--no-baseline-dependency requires --preset diagnostics or --preset characters/);
  }
});

test("scaffold CLI --dependency hashes non-scope files with and without --preset", async (t) => {
  const values = await fixture(t);
  const storyBibleContent = Buffer.from("\uFEFF# Story Bible\r\nLine two\r\n", "utf8");
  const baselineContent = Buffer.from("# Draft Baseline\nObserved line.\n", "utf8");
  await Promise.all([
    writeFile(path.join(values.project, "story-bible.md"), storyBibleContent),
    writeFile(path.join(values.project, "draft-baseline.md"), baselineContent),
  ]);
  const storyBibleHash = createHash("sha256").update(storyBibleContent).digest("hex");
  const baselineHash = createHash("sha256").update(baselineContent).digest("hex");

  const withoutPresetSource = clone(values.source);
  withoutPresetSource.inputs = [
    { path: "manuscript/chapter-01.md", version: values.manifest.current_scope.files[0].sha256, version_type: "sha256" },
  ];
  await writeFile(values.envelopePath, JSON.stringify(withoutPresetSource), "utf8");

  const noPresetResult = run([
    ...argumentsFor(values, "reports/current-scope-review/dep-no-preset.md"),
    "--dependency",
    "story-bible.md",
    "--dependency",
    "draft-baseline.md",
  ]);
  assert.equal(noPresetResult.status, 0, noPresetResult.stderr);
  const noPresetEnvelope = extractReportEnvelope(
    await readFile(path.join(values.project, "reports/current-scope-review/dep-no-preset.md"), "utf8"),
  );
  assert.deepEqual(noPresetEnvelope.inputs, [
    { path: "manuscript/chapter-01.md", version: values.manifest.current_scope.files[0].sha256, version_type: "sha256" },
    { path: "story-bible.md", version: storyBibleHash, version_type: "sha256" },
    { path: "draft-baseline.md", version: baselineHash, version_type: "sha256" },
  ]);

  const presetSource = clone(values.source);
  for (const field of ["schema_version", "stage", "created_at", "language", "findings"]) {
    delete presetSource[field];
  }
  const authorInput = { path: "notes.md", version: "author-v1", version_type: "author" };
  presetSource.inputs = [authorInput];
  presetSource.engine.notes = presetSource.engine.notes.replace(/^scope_id=[^;]+; /, "");
  await writeFile(values.envelopePath, JSON.stringify(presetSource), "utf8");
  const selected = values.manifest.current_scope.files[0];

  const withPresetResult = run([
    ...argumentsFor(values, "reports/current-scope-review/dep-with-preset.md"),
    "--preset",
    "current-scope-review",
    "--scope-id",
    values.manifest.current_scope.scope_id,
    "--input",
    selected.path,
    "--dependency",
    "story-bible.md",
    "--dependency",
    "draft-baseline.md",
  ]);
  assert.equal(withPresetResult.status, 0, withPresetResult.stderr);
  const withPresetEnvelope = extractReportEnvelope(
    await readFile(path.join(values.project, "reports/current-scope-review/dep-with-preset.md"), "utf8"),
  );
  assert.deepEqual(withPresetEnvelope.inputs, [
    { path: selected.path, version: selected.sha256, version_type: "sha256" },
    authorInput,
    { path: "story-bible.md", version: storyBibleHash, version_type: "sha256" },
    { path: "draft-baseline.md", version: baselineHash, version_type: "sha256" },
  ]);
});

test("scaffold CLI --dependency rejects invalid paths, non-regular files, root escapes, and duplicates", async (t) => {
  const values = await fixture(t);
  const destination = path.join(values.project, "reports/current-scope-review/dep-bad.md");
  const outsideDir = path.join(values.directory, "outside");
  await mkdir(outsideDir, { recursive: true });
  await Promise.all([
    writeFile(path.join(values.project, "story-bible.md"), "Story Bible.\n", "utf8"),
    writeFile(path.join(outsideDir, "secret.md"), "Outside secret.\n", "utf8"),
  ]);
  await Promise.all([
    symlink(path.join(outsideDir, "secret.md"), path.join(values.project, "direct-link.md")),
    symlink(outsideDir, path.join(values.project, "linked-dir")),
  ]);

  const base = argumentsFor(values, "reports/current-scope-review/dep-bad.md");
  const cases = [
    { extra: ["--dependency", "../outside/secret.md"], error: /portable project-relative path/ },
    { extra: ["--dependency", path.join(outsideDir, "secret.md")], error: /portable project-relative path/ },
    { extra: ["--dependency", "missing.md"], error: /missing or unreadable/ },
    { extra: ["--dependency", "manuscript"], error: /regular file/ },
    { extra: ["--dependency", "direct-link.md"], error: /regular file/ },
    { extra: ["--dependency", "linked-dir/secret.md"], error: /escapes the project root/ },
    { extra: ["--dependency", "story-bible.md", "--dependency", "story-bible.md"], error: /duplicate report input: story-bible\.md/ },
    { extra: ["--dependency", "story-bible.md"], error: /duplicate report input: story-bible\.md/ },
  ];
  for (const item of cases) {
    const result = run([...base, ...item.extra]);
    assert.equal(result.status, 1, `${item.extra.join(" ")}: ${result.stdout}`);
    assert.match(result.stderr, item.error);
    await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
  }

  const presetSource = clone(values.source);
  for (const field of ["schema_version", "stage", "created_at", "language", "findings"]) {
    delete presetSource[field];
  }
  presetSource.inputs = [];
  presetSource.engine.notes = presetSource.engine.notes.replace(/^scope_id=[^;]+; /, "");
  await writeFile(values.envelopePath, JSON.stringify(presetSource), "utf8");
  const duplicateScope = run([
    ...base,
    "--preset",
    "current-scope-review",
    "--scope-id",
    values.manifest.current_scope.scope_id,
    "--dependency",
    values.manifest.current_scope.files[0].path,
  ]);
  assert.equal(duplicateScope.status, 1, duplicateScope.stdout);
  assert.match(duplicateScope.stderr, /duplicate report input: manuscript\/chapter-01\.md/);
  await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
});

test("scaffold CLI verifies findings[].location.quote against current-hash sha256 inputs", async (t) => {
  const values = await fixture(t);
  const bomCrlfBytes = Buffer.from("\uFEFFFirst line of chapter.\r\nSecond line with detail.\r\nThird line closes scene.\r\n", "utf8");
  const bomCrlfPath = "manuscript/bom-crlf.md";
  const bomCrlfHash = createHash("sha256").update(bomCrlfBytes).digest("hex");
  await writeFile(path.join(values.project, bomCrlfPath), bomCrlfBytes);
  await writeFile(path.join(values.project, "draft-baseline.md"), "# Baseline\nObserved fact alpha.\n", "utf8");

  const chapter1 = values.manifest.current_scope.files[0];
  const makeFinding = (id, location) => ({
    id,
    audit: "author-review-standards",
    technique: "quote-check",
    severity: "note",
    location,
    issue: "Test issue.",
    recommendation: "Test recommendation.",
    confidence: "judgment",
  });

  const validSource = clone(values.source);
  validSource.inputs = [
    { path: chapter1.path, version: chapter1.sha256, version_type: "sha256" },
    { path: bomCrlfPath, version: bomCrlfHash, version_type: "sha256" },
    { path: "manuscript/chapter-02.md", version: "0".repeat(64), version_type: "sha256" },
    { path: "manuscript/chapter-03.md", version: "author-v1", version_type: "author" },
    { path: "manuscript/deleted-historical.md", version: "f".repeat(64), version_type: "sha256" },
  ];
  validSource.findings = [
    makeFinding("STD-001", {
      file: chapter1.path,
      scope: "passage",
      quote: "At 23:10, the Tide Archive announced that it had lost twelve years of voices.",
    }),
    makeFinding("STD-002", {
      file: chapter1.path,
      scope: "line",
      line: 3,
      quote: "At 23:10…twelve years of voices.",
    }),
    makeFinding("STD-003", {
      file: bomCrlfPath,
      scope: "passage",
      line: 1,
      end_line: 3,
      quote: "First line of chapter.\nSecond line...closes scene.",
    }),
    makeFinding("STD-004", {
      file: bomCrlfPath,
      scope: "line",
      line: 1,
      quote: "First line of chapter.",
    }),
    makeFinding("STD-005", {
      file: "draft-baseline.md",
      scope: "passage",
      line: 2,
      quote: "Observed fact alpha.",
    }),
    makeFinding("STD-006", {
      file: "manuscript/chapter-02.md",
      scope: "passage",
      quote: "Non-matching historical sha256 input is not verified.",
    }),
    makeFinding("STD-007", {
      file: "manuscript/chapter-03.md",
      scope: "passage",
      quote: "Author-versioned input is not verified.",
    }),
    makeFinding("STD-008", {
      file: "manuscript/unlisted.md",
      scope: "passage",
      quote: "Input absent from report inputs is not verified.",
    }),
    makeFinding("STD-009", {
      file: "manuscript/deleted-historical.md",
      scope: "passage",
      quote: "Missing historical file on disk is not verified.",
    }),
  ];
  await writeFile(values.envelopePath, JSON.stringify(validSource), "utf8");

  await values.stageReview(validSource.findings);
  const okResult = run([
    ...argumentsFor(values, "reports/current-scope-review/quotes-ok.md"),
    "--dependency",
    "draft-baseline.md",
  ]);
  assert.equal(okResult.status, 0, okResult.stderr);

  const destination = path.join(values.project, "reports/current-scope-review/quotes-bad.md");
  const failureCases = [
    {
      label: "verbatim mismatch full file",
      finding: makeFinding("STD-101", { file: chapter1.path, scope: "passage", quote: "Fabricated quotation." }),
      pattern: /STD-101.*manuscript\/chapter-01\.md/,
    },
    {
      label: "wrong line range",
      finding: makeFinding("STD-102", {
        file: chapter1.path,
        scope: "line",
        line: 1,
        quote: "At 23:10, the Tide Archive announced",
      }),
      pattern: /STD-102.*manuscript\/chapter-01\.md:1/,
    },
    {
      label: "wrong fragment order",
      finding: makeFinding("STD-103", {
        file: bomCrlfPath,
        scope: "passage",
        line: 1,
        end_line: 3,
        quote: "Third line…First line",
      }),
      pattern: /STD-103.*manuscript\/bom-crlf\.md:1-3/,
    },
    {
      label: "ellipsis only quote",
      finding: makeFinding("STD-104", { file: bomCrlfPath, scope: "passage", quote: "..." }),
      pattern: /STD-104.*manuscript\/bom-crlf\.md/,
    },
    {
      label: "line out of bounds",
      finding: makeFinding("STD-105", { file: bomCrlfPath, scope: "line", line: 4, quote: "First" }),
      pattern: /STD-105.*manuscript\/bom-crlf\.md/,
    },
    {
      label: "end_line out of bounds",
      finding: makeFinding("STD-106", { file: bomCrlfPath, scope: "passage", line: 2, end_line: 9, quote: "Second" }),
      pattern: /STD-106.*manuscript\/bom-crlf\.md/,
    },
    {
      label: "end_line before line",
      finding: makeFinding("STD-107", { file: bomCrlfPath, scope: "passage", line: 3, end_line: 1, quote: "Second" }),
      pattern: /STD-107.*manuscript\/bom-crlf\.md/,
    },
    {
      label: "dependency quote mismatch",
      finding: makeFinding("STD-108", { file: "draft-baseline.md", scope: "passage", quote: "Wrong baseline quote." }),
      pattern: /STD-108.*draft-baseline\.md/,
    },
  ];
  for (const item of failureCases) {
    const badSource = clone(validSource);
    badSource.report_id = "REVIEW-SCAFFOLD-002";
    badSource.findings = [item.finding];
    await writeFile(values.envelopePath, JSON.stringify(badSource), "utf8");
    await values.stageReview([item.finding]);
    const result = run([
      ...argumentsFor(values, "reports/current-scope-review/quotes-bad.md"),
      "--dependency",
      "draft-baseline.md",
    ]);
    assert.equal(result.status, 1, `${item.label}: ${result.stdout}`);
    assert.match(result.stderr, item.pattern, item.label);
    await assert.rejects(readFile(destination, "utf8"), { code: "ENOENT" });
  }
});

test("scaffold CLI --output-dir auto-names reports from resolved UTC timestamp and stage", async (t) => {
  const values = await fixture(t);
  const offsetSource = clone(values.source);
  offsetSource.created_at = "2026-11-29T20:10:56.456+02:00";
  await writeFile(values.envelopePath, JSON.stringify(offsetSource), "utf8");

  const fromEnvelope = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output-dir",
    "reports/current-scope-review/",
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
    "--json",
  ]);
  assert.equal(fromEnvelope.status, 0, fromEnvelope.stderr);
  const envelopeOut = JSON.parse(fromEnvelope.stdout);
  assert.equal(envelopeOut.path, "reports/current-scope-review/2026-11-29T181056Z_current-scope-review.md");
  assert.deepEqual(envelopeOut.cleaned_inputs, []);
  const written = await readFile(path.join(values.project, envelopeOut.path), "utf8");
  assert.equal(validateEvidenceReport(written).valid, true);

  const duplicate = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output-dir",
    "reports/current-scope-review",
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
    "--json",
  ]);
  assert.equal(duplicate.status, 1, duplicate.stdout);
  assert.match(duplicate.stderr, /already exists/);

  const presetSource = clone(values.source);
  for (const field of ["schema_version", "stage", "created_at", "language", "inputs", "findings"]) {
    delete presetSource[field];
  }
  presetSource.audit = "diagnostics";
  presetSource.report_id = "DIAG-SCAFFOLD-001";
  presetSource.engine.notes = "operation_coverage=full; subchecks=structure; coverage=full (en); unit=chapter-01; parent=none.";
  await writeFile(values.envelopePath, JSON.stringify(presetSource), "utf8");
  await writeFile(values.bodyPath, "# Diagnostics\n\n## Language coverage\n\nfull (en)\n", "utf8");

  const fromPreset = run([
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output-dir",
    "reports",
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
    "--preset",
    "diagnostics",
    "--scope-id",
    values.manifest.current_scope.scope_id,
    "--json",
  ]);
  assert.equal(fromPreset.status, 0, fromPreset.stderr);
  const presetOut = JSON.parse(fromPreset.stdout);
  const expectedStamp = new Date(presetOut.created_at).toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "");
  assert.equal(presetOut.path, `reports/${expectedStamp}_diagnostics.md`);
  assert.equal(presetOut.stage, "diagnostics");
  const presetMarkdown = await readFile(path.join(values.project, presetOut.path), "utf8");
  assert.equal(validateEvidenceReport(presetMarkdown).valid, true);
});

test("scaffold CLI --output-dir enforces mutual exclusion and registered reports root", async (t) => {
  const values = await fixture(t);
  const both = run([
    ...argumentsFor(values),
    "--output-dir",
    "reports/current-scope-review",
  ]);
  assert.equal(both.status, 2, both.stdout);
  assert.match(both.stderr, /mutually exclusive/);

  const neither = run([
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
  ]);
  assert.equal(neither.status, 2, neither.stdout);
  assert.match(neither.stderr, /either --output or --output-dir is required/);

  const incomplete = run([
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output-dir",
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
  ]);
  assert.equal(incomplete.status, 2, incomplete.stdout);
  assert.match(incomplete.stderr, /unknown or incomplete argument/);

  for (const [badDir, pattern] of [
    ["outside/reports", /registered reports path/],
    ["reports-extra", /registered reports path/],
    ["../reports", /portable project-relative path/],
    [path.join(values.project, "reports"), /portable project-relative path/],
  ]) {
    const result = run([
      "--manifest",
      path.join(values.project, ".author-toolkit", "project.json"),
      "--output-dir",
      badDir,
      "--body",
      values.bodyPath,
      "--envelope",
      values.envelopePath,
    ]);
    assert.equal(result.status, 1, `${badDir}: ${result.stdout}`);
    assert.match(result.stderr, pattern);
  }
});

test("scaffold CLI --cleanup-inputs removes only regular files inside .author-toolkit/.tmp on success", async (t) => {
  const values = await fixture(t);
  const tmpDir = path.join(values.project, ".author-toolkit", ".tmp");
  const nestedTmpDir = path.join(tmpDir, "run-1");
  const siblingTmpDir = path.join(values.project, ".author-toolkit", ".tmp-other");
  await Promise.all([
    mkdir(nestedTmpDir, { recursive: true }),
    mkdir(siblingTmpDir, { recursive: true }),
  ]);

  const tmpBody = path.join(tmpDir, "body.md");
  const tmpEnvelope = path.join(nestedTmpDir, "envelope.json");
  await Promise.all([
    writeFile(tmpBody, values.body, "utf8"),
    writeFile(tmpEnvelope, JSON.stringify(values.source, null, 2), "utf8"),
  ]);

  const noCleanup = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/no-cleanup.md",
    "--body",
    tmpBody,
    "--envelope",
    tmpEnvelope,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--json",
  ]);
  assert.equal(noCleanup.status, 0, noCleanup.stderr);
  assert.deepEqual(JSON.parse(noCleanup.stdout).cleaned_inputs, []);
  assert.equal(await readFile(tmpBody, "utf8"), values.body);
  assert.ok(await readFile(tmpEnvelope, "utf8"));

  const withCleanup = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/with-cleanup.md",
    "--body",
    tmpBody,
    "--envelope",
    tmpEnvelope,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(withCleanup.status, 0, withCleanup.stderr);
  assert.deepEqual(JSON.parse(withCleanup.stdout).cleaned_inputs, [
    ".author-toolkit/.tmp/body.md",
    ".author-toolkit/.tmp/run-1/envelope.json",
  ]);
  await assert.rejects(readFile(tmpBody, "utf8"), { code: "ENOENT" });
  await assert.rejects(readFile(tmpEnvelope, "utf8"), { code: "ENOENT" });

  const mixedBody = path.join(tmpDir, "mixed-body.md");
  const siblingEnvelope = path.join(siblingTmpDir, "envelope.json");
  await Promise.all([
    writeFile(mixedBody, values.body, "utf8"),
    writeFile(siblingEnvelope, JSON.stringify(values.source, null, 2), "utf8"),
  ]);
  const mixedResult = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/mixed-cleanup.md",
    "--body",
    mixedBody,
    "--envelope",
    siblingEnvelope,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(mixedResult.status, 0, mixedResult.stderr);
  assert.deepEqual(JSON.parse(mixedResult.stdout).cleaned_inputs, [".author-toolkit/.tmp/mixed-body.md"]);
  await assert.rejects(readFile(mixedBody, "utf8"), { code: "ENOENT" });
  assert.ok(await readFile(siblingEnvelope, "utf8"));
  assert.ok(await readFile(values.bodyPath, "utf8"));
  assert.ok(await readFile(values.envelopePath, "utf8"));
});

test("scaffold CLI --cleanup-inputs preserves inputs on failure and guards against symlinks", async (t) => {
  const values = await fixture(t);
  const tmpDir = path.join(values.project, ".author-toolkit", ".tmp");
  const outsideDir = path.join(values.directory, "outside-cleanup");
  await Promise.all([
    mkdir(tmpDir, { recursive: true }),
    mkdir(outsideDir, { recursive: true }),
  ]);

  const failBody = path.join(tmpDir, "fenced-body.md");
  const failEnvelope = path.join(tmpDir, "fail-envelope.json");
  await Promise.all([
    writeFile(failBody, `${values.body}\n\`\`\`json\n{}\n\`\`\`\n`, "utf8"),
    writeFile(failEnvelope, JSON.stringify(values.source, null, 2), "utf8"),
  ]);
  const failed = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/failed-cleanup.md",
    "--body",
    failBody,
    "--envelope",
    failEnvelope,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(failed.status, 1, failed.stdout);
  assert.ok(await readFile(failBody, "utf8"));
  assert.ok(await readFile(failEnvelope, "utf8"));

  const linkedBody = path.join(tmpDir, "linked-body.md");
  await symlink(values.bodyPath, linkedBody);
  const symlinkFile = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/symlink-file.md",
    "--body",
    linkedBody,
    "--envelope",
    failEnvelope,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--cleanup-inputs",
  ]);
  assert.equal(symlinkFile.status, 1, symlinkFile.stdout);
  assert.match(symlinkFile.stderr, /regular file/);
  assert.ok(await readFile(values.bodyPath, "utf8"));
  assert.ok(await readFile(failEnvelope, "utf8"));

  const outsideBody = path.join(outsideDir, "outside-body.md");
  await writeFile(outsideBody, values.body, "utf8");
  const escapedDirLink = path.join(tmpDir, "escaped-dir");
  await symlink(outsideDir, escapedDirLink);
  const escapedDirResult = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/escaped-dir.md",
    "--body",
    path.join(escapedDirLink, "outside-body.md"),
    "--envelope",
    failEnvelope,
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(escapedDirResult.status, 0, escapedDirResult.stderr);
  assert.deepEqual(JSON.parse(escapedDirResult.stdout).cleaned_inputs, [".author-toolkit/.tmp/fail-envelope.json"]);
  assert.equal(await readFile(outsideBody, "utf8"), values.body);
  await assert.rejects(readFile(failEnvelope, "utf8"), { code: "ENOENT" });

  await rm(tmpDir, { recursive: true, force: true });
  await symlink(outsideDir, tmpDir);
  const outsideEnvelope = path.join(outsideDir, "outside-envelope.json");
  await writeFile(outsideEnvelope, JSON.stringify(values.source, null, 2), "utf8");
  const symlinkTmpRootResult = run([
    ...values.reviewArgs,
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/current-scope-review/symlink-tmp-root.md",
    "--body",
    path.join(tmpDir, "outside-body.md"),
    "--envelope",
    path.join(tmpDir, "outside-envelope.json"),
    "--created-at",
    "2026-11-15T00:00:00Z",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(symlinkTmpRootResult.status, 0, symlinkTmpRootResult.stderr);
  assert.deepEqual(JSON.parse(symlinkTmpRootResult.stdout).cleaned_inputs, []);
  assert.equal(await readFile(outsideBody, "utf8"), values.body);
  assert.ok(await readFile(outsideEnvelope, "utf8"));
});

test("scaffold auto-generates report_id when omitted and preserves explicit report_id validation", async (t) => {
  const source = extractReportEnvelope(await readReport());
  delete source.report_id;
  delete source.created_at;

  const intake = scaffoldReport({
    body: "# Intake\n\n## Language coverage\n\nfull",
    envelope: { ...source, stage: "intake" },
    createdAt: "2026-12-12T10:30:00Z",
  });
  assert.equal(intake.envelope.report_id, "INTAKE-20261212T103000Z");
  assert.equal(intake.envelope.created_at, "2026-12-12T10:30:00Z");

  const reviewDraft = { findings: source.findings };
  const offsetReview = scaffoldReport({
    reviewDraft, reviewDispositions: reviewDraft.findings.map(({ id }) => ({ source_id: id, finding_id: id })),
    body: "# Review\n\n## Language coverage\n\nfull\n\n## Review coverage\n\nfull",
    envelope: {
      ...source,
      stage: "current-scope-review",
      created_at: "2026-12-12T12:36:39.500+02:00",
      engine: {
        ...source.engine,
        notes: "scope_id=scope-example-revision; review_mode=current-scope; operation_coverage=full; subchecks=standards; Language coverage: full (en); unit=chapter-01; parent=none.",
      },
    },
  });
  assert.equal(offsetReview.envelope.report_id, "CURRENT-SCOPE-REVIEW-20261212T103639Z");

  const explicit = scaffoldReport({
    body: "# Intake\n\n## Language coverage\n\nfull",
    envelope: { ...source, stage: "intake", report_id: "CUSTOM-ID-001" },
    createdAt: "2026-12-12T10:30:00Z",
  });
  assert.equal(explicit.envelope.report_id, "CUSTOM-ID-001");

  for (const invalidId of ["", null, 123]) {
    assert.throws(
      () => scaffoldReport({
        body: "# Intake\n\n## Language coverage\n\nfull",
        envelope: { ...source, stage: "intake", report_id: invalidId },
        createdAt: "2026-12-12T10:30:00Z",
      }),
      /report validation failed.*\/report_id/,
    );
  }

  assert.throws(
    () => scaffoldReport({
      body: "# Intake\n\n## Language coverage\n\nfull",
      envelope: { ...source, stage: "intake", created_at: 1734000000000 },
    }),
    /report validation failed.*report_id.*\/created_at/,
  );

  const values = await fixture(t);
  const presetSource = clone(values.source);
  for (const field of ["schema_version", "stage", "created_at", "language", "inputs", "findings", "report_id"]) {
    delete presetSource[field];
  }
  presetSource.audit = "diagnostics";
  presetSource.engine.notes = "operation_coverage=full; subchecks=structure; coverage=full (en); unit=chapter-01; parent=none.";
  await writeFile(values.envelopePath, JSON.stringify(presetSource), "utf8");
  await writeFile(values.bodyPath, "# Diagnostics\n\n## Language coverage\n\nfull (en)\n", "utf8");

  const autoResult = run([
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output-dir",
    "reports/diagnostics",
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
    "--preset",
    "diagnostics",
    "--scope-id",
    values.manifest.current_scope.scope_id,
    "--json",
  ]);
  assert.equal(autoResult.status, 0, autoResult.stderr);
  const autoOut = JSON.parse(autoResult.stdout);
  const expectedFileStamp = new Date(autoOut.created_at).toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "");
  const expectedIdStamp = expectedFileStamp.replaceAll("-", "");
  assert.equal(autoOut.report_id, `DIAGNOSTICS-${expectedIdStamp}`);
  assert.equal(autoOut.path, `reports/diagnostics/${expectedFileStamp}_diagnostics.md`);
  const written = await readFile(path.join(values.project, autoOut.path), "utf8");
  assert.equal(validateEvidenceReport(written).valid, true);
  assert.equal(extractReportEnvelope(written).report_id, `DIAGNOSTICS-${expectedIdStamp}`);

  const emptyIdSource = { ...presetSource, report_id: "" };
  await writeFile(values.envelopePath, JSON.stringify(emptyIdSource), "utf8");
  const rejected = run([
    "--manifest",
    path.join(values.project, ".author-toolkit", "project.json"),
    "--output",
    "reports/diagnostics/empty-id.md",
    "--body",
    values.bodyPath,
    "--envelope",
    values.envelopePath,
    "--preset",
    "diagnostics",
    "--scope-id",
    values.manifest.current_scope.scope_id,
    "--created-at",
    "2026-12-12T10:36:39Z",
    "--json",
  ]);
  assert.equal(rejected.status, 1, rejected.stdout);
  assert.match(rejected.stderr, /\/report_id/);
  await assert.rejects(
    readFile(path.join(values.project, "reports/diagnostics/empty-id.md"), "utf8"),
    { code: "ENOENT" },
  );
});

test("report inputs reject malformed UTF-8 before publication or cleanup", async (t) => {
  const values = await fixture(t);
  const args = await intakeArguments(values);
  await writeFile(values.bodyPath, await completeIntakeBody(values));
  for (const file of [values.bodyPath, values.envelopePath]) {
    const original = await readFile(file);
    const corrupt = Buffer.from(original);
    corrupt[corrupt.indexOf("full")] = 0xff;
    await writeFile(file, corrupt);
    const result = run(args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must be valid UTF-8/);
    assert.deepEqual(await readFile(file), corrupt);
    await assert.rejects(readFile(path.join(values.project, "reports/intake/scaffold.md")), { code: "ENOENT" });
    await writeFile(file, original);
  }
});

test("successive rechecks reject appending to any earlier body on changed inputs before recording or cleanup", async (t) => {
  const { project, manifest, source } = await fixture(t);
  const example = path.join(root, "examples/fiction-revision-en");
  const tracker = path.join(project, manifest.paths.audit_tracker);
  await cp(path.join(example, "audit-tracker.md"), tracker);
  await cp(path.join(example, "reports"), path.join(project, "reports"), { recursive: true });
  const tmp = path.join(project, ".author-toolkit/.tmp");
  await mkdir(tmp);
  const body = path.join(tmp, "body.md");
  const envelope = path.join(tmp, "envelope.json");
  const manifestPath = path.join(project, ".author-toolkit/project.json");
  manifest.language = "zh-CN";
  const scope = manifest.current_scope;
  const chapter = scope.files[0];
  const template = "# 检查\n\n## Language coverage\n\nfull (zh-CN)";
  const previous = `${template}\n\n## 结论\n\n第 3 行的时间顺序待核对。`;
  const runReport = (stage, name) => spawnSync(process.execPath, [
    path.join(root, "skills/setup-author-toolkit/scripts/scaffold-report.mjs"),
    "--manifest", manifestPath, "--output", `reports/${stage}/${name}.md`, "--preset", stage,
    "--scope-id", scope.scope_id, "--body", body, "--envelope", envelope,
    "--record-findings", "--cleanup-inputs", "--json",
  ], { cwd: project, encoding: "utf8" });
  for (let round = 0; round <= 4; round++) {
    const text = `第 ${round} 版。\n`;
    await writeFile(path.join(project, chapter.path), text);
    chapter.sha256 = createHash("sha256").update(text).digest("hex");
    await writeFile(manifestPath, JSON.stringify(manifest));
    for (const stage of ["diagnostics", "characters"]) {
      const notes = "operation_coverage=full; subchecks=timeline; coverage=full (zh-CN)";
      await writeFile(envelope, JSON.stringify({ skill: { name: "revise-draft" }, audit: stage, engine: { ...source.engine, notes } }));
      if (round >= 2) {
        const before = await readFile(tracker);
        const stale = `${previous}\n\n本轮核对第 ${round} 行。`.replaceAll("\n", "\r\n");
        await writeFile(body, stale);
        const failed = runReport(stage, "bad");
        assert.equal(failed.status, 1, failed.stdout);
        assert.match(failed.stderr, /appends to an entire earlier report/);
        assert.ok(failed.stderr.includes(`reports/${stage}/0.md`), failed.stderr);
        assert.deepEqual(await readFile(tracker), before);
        assert.equal(await readFile(body, "utf8"), stale);
        await assert.rejects(readFile(path.join(project, `reports/${stage}/bad.md`)), { code: "ENOENT" });
      }
      const current = round ? `${template}\n\n## 结论\n\n第 ${round} 版的时间顺序明确。` : previous;
      await writeFile(body, current);
      const published = runReport(stage, round);
      assert.equal(published.status, 0, published.stderr);
      const report = await readFile(path.join(project, JSON.parse(published.stdout).path), "utf8");
      assert.ok(report.startsWith(current));
      assert.equal(extractReportEnvelope(report).inputs[0].version, chapter.sha256);
      if (round) assert.doesNotMatch(report, /待核对/);
    }
  }
});

test("rechecks allow a common template and distinguish scope, audit, stage and input versions", async (t) => {
  const { project, manifest, source, bodyPath, envelopePath } = await fixture(t);
  const template = "# Report\n\n## Language coverage\n\nfull (en)";
  const previous = `${template}\n\n## Assessment\n\nThe timeline is consistent.`;
  const chapter = manifest.current_scope.files[0];
  const original = { path: chapter.path, version_type: "sha256", version: "a".repeat(64) };
  const notes = `scope_id=${manifest.current_scope.scope_id}; operation_coverage=full; subchecks=timeline; coverage=full`;
  const envelope = {
    ...source, stage: "diagnostics", audit: "timeline", inputs: [original], engine: { ...source.engine, notes },
  };
  const cases = [
    { engine: { ...source.engine, notes: notes.replace(manifest.current_scope.scope_id, "other") } },
    { stage: "characters" },
    { audit: "pacing" },
    { inputs: [{ ...original, version: chapter.sha256.toUpperCase() }] },
    { inputs: [{ ...original, path: "draft-baseline.md" }] },
  ];
  for (const [index, patch] of [...cases, {}].entries()) {
    const { markdown } = scaffoldReport({
      body: index === cases.length ? template : previous,
      envelope: { ...envelope, ...patch, report_id: `PRIOR-00${index}` },
    });
    await writeFile(path.join(project, `reports/prior-${index}.md`), markdown);
  }
  await writeFile(bodyPath, `${previous}\n\nAnother scene was checked.`);
  await writeFile(envelopePath, JSON.stringify({
    ...envelope, inputs: [{ ...original, version: chapter.sha256 }],
  }));
  const result = run(["--manifest", path.join(project, ".author-toolkit/project.json"), "--body", bodyPath,
    "--envelope", envelopePath, "--output", "reports/next.md"]);
  assert.equal(result.status, 0, result.stderr);
});

test("scaffold CLI guards diagnostics and characters presets when draft-baseline.md exists", async (t) => {
  const values = await fixture(t);
  const tmpDir = path.join(values.project, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });
  const manifestPath = path.join(values.project, ".author-toolkit", "project.json");
  const scopeId = values.manifest.current_scope.scope_id;

  const prepareStageInputs = async (preset, extraEnvelope = {}, dir = tmpDir, prefix = preset) => {
    const source = clone(values.source);
    for (const field of ["schema_version", "stage", "created_at", "language", "inputs", "findings", "report_id"]) {
      delete source[field];
    }
    source.audit = preset;
    source.engine.notes = "operation_coverage=full; subchecks=structure; coverage=full (en); unit=chapter-01; parent=none.";
    Object.assign(source, extraEnvelope);
    const bodyFile = path.join(dir, `${prefix}-body.md`);
    const envelopeFile = path.join(dir, `${prefix}-envelope.json`);
    const bodyText = `# ${preset}\n\n## Language coverage\n\nfull (en)\n`;
    await Promise.all([
      writeFile(bodyFile, bodyText, "utf8"),
      writeFile(envelopeFile, JSON.stringify(source, null, 2), "utf8"),
    ]);
    return { bodyFile, envelopeFile, bodyText };
  };

  for (const preset of ["diagnostics", "characters"]) {
    const { bodyFile, envelopeFile } = await prepareStageInputs(preset, {}, values.directory, `no-file-${preset}`);
    const outPath = `reports/${preset}/without-baseline-file.md`;
    const result = run([
      "--manifest", manifestPath,
      "--output", outPath,
      "--body", bodyFile,
      "--envelope", envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--json",
    ]);
    assert.equal(result.status, 0, `${preset} without baseline file: ${result.stderr}`);
  }

  const baselineContent = Buffer.from("# Draft Baseline\nObserved fact.\n", "utf8");
  const baselineHash = createHash("sha256").update(baselineContent).digest("hex");
  await writeFile(path.join(values.project, "draft-baseline.md"), baselineContent);

  for (const preset of ["diagnostics", "characters"]) {
    const { bodyFile, envelopeFile } = await prepareStageInputs(preset, {}, tmpDir, `guard-${preset}`);
    const outPath = `reports/${preset}/blocked.md`;
    const result = run([
      "--manifest", manifestPath,
      "--output", outPath,
      "--body", bodyFile,
      "--envelope", envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--cleanup-inputs",
      "--json",
    ]);
    assert.equal(result.status, 1, `${preset} should fail fast: ${result.stdout}`);
    assert.match(result.stderr, /draft-baseline\.md/);
    assert.match(result.stderr, /--dependency draft-baseline\.md/);
    assert.match(result.stderr, /--no-baseline-dependency/);
    await assert.rejects(readFile(path.join(values.project, outPath), "utf8"), { code: "ENOENT" });
    assert.ok(await readFile(bodyFile, "utf8"), `${preset} .tmp body must be preserved`);
    assert.ok(await readFile(envelopeFile, "utf8"), `${preset} .tmp envelope must be preserved`);

    const badQuoteInputs = await prepareStageInputs(
      preset,
      {
        findings: [{
          id: "DIAG-BAD-001",
          audit: preset,
          technique: "quote-check",
          severity: "note",
          location: {
            file: values.manifest.current_scope.files[0].path,
            scope: "passage",
            quote: "Fabricated quote that would fail quote verification.",
          },
          issue: "Test issue.",
          recommendation: "Test recommendation.",
          confidence: "judgment",
        }],
      },
      tmpDir,
      `failfast-order-${preset}`,
    );
    const failFastOrder = run([
      "--manifest", manifestPath,
      "--output", `reports/${preset}/failfast-order.md`,
      "--body", badQuoteInputs.bodyFile,
      "--envelope", badQuoteInputs.envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--cleanup-inputs",
      "--json",
    ]);
    assert.equal(failFastOrder.status, 1, failFastOrder.stdout);
    assert.match(failFastOrder.stderr, /draft-baseline\.md exists at project root/);
    assert.doesNotMatch(failFastOrder.stderr, /location\.quote/);
    await assert.rejects(
      readFile(path.join(values.project, `reports/${preset}/failfast-order.md`), "utf8"),
      { code: "ENOENT" },
    );
    assert.ok(await readFile(badQuoteInputs.bodyFile, "utf8"));
    assert.ok(await readFile(badQuoteInputs.envelopeFile, "utf8"));

    const conflictWithDep = run([
      "--manifest", manifestPath,
      "--output", outPath,
      "--body", bodyFile,
      "--envelope", envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--dependency", "draft-baseline.md",
      "--no-baseline-dependency",
      "--cleanup-inputs",
      "--json",
    ]);
    assert.equal(conflictWithDep.status, 1, `${preset} conflict with --dependency: ${conflictWithDep.stdout}`);
    assert.match(conflictWithDep.stderr, /--no-baseline-dependency/);
    assert.match(conflictWithDep.stderr, /draft-baseline\.md/);
    await assert.rejects(readFile(path.join(values.project, outPath), "utf8"), { code: "ENOENT" });
    assert.ok(await readFile(bodyFile, "utf8"));
    assert.ok(await readFile(envelopeFile, "utf8"));

    const withDep = run([
      "--manifest", manifestPath,
      "--output", `reports/${preset}/with-dep.md`,
      "--body", bodyFile,
      "--envelope", envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--dependency", "draft-baseline.md",
      "--cleanup-inputs",
      "--json",
    ]);
    assert.equal(withDep.status, 0, `${preset} with --dependency: ${withDep.stderr}`);
    const depEnvelope = extractReportEnvelope(
      await readFile(path.join(values.project, `reports/${preset}/with-dep.md`), "utf8"),
    );
    assert.ok(depEnvelope.inputs.some((input) => input.path === "draft-baseline.md" && input.version === baselineHash));
    await assert.rejects(readFile(bodyFile, "utf8"), { code: "ENOENT" });
    await assert.rejects(readFile(envelopeFile, "utf8"), { code: "ENOENT" });

    const optOutInputs = await prepareStageInputs(preset, {}, tmpDir, `optout-${preset}`);
    const optOut = run([
      "--manifest", manifestPath,
      "--output", `reports/${preset}/opt-out.md`,
      "--body", optOutInputs.bodyFile,
      "--envelope", optOutInputs.envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--no-baseline-dependency",
      "--cleanup-inputs",
      "--json",
    ]);
    assert.equal(optOut.status, 0, `${preset} with --no-baseline-dependency: ${optOut.stderr}`);
    const optOutEnvelope = extractReportEnvelope(
      await readFile(path.join(values.project, `reports/${preset}/opt-out.md`), "utf8"),
    );
    assert.equal(optOutEnvelope.inputs.some((input) => input.path === "draft-baseline.md"), false);

    const envelopeBaselineInputs = await prepareStageInputs(
      preset,
      { inputs: [{ path: "draft-baseline.md", version: baselineHash, version_type: "sha256" }] },
      tmpDir,
      `env-baseline-${preset}`,
    );
    const conflictWithEnvelope = run([
      "--manifest", manifestPath,
      "--output", `reports/${preset}/env-conflict.md`,
      "--body", envelopeBaselineInputs.bodyFile,
      "--envelope", envelopeBaselineInputs.envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--no-baseline-dependency",
      "--cleanup-inputs",
      "--json",
    ]);
    assert.equal(conflictWithEnvelope.status, 1, `${preset} conflict with envelope.inputs: ${conflictWithEnvelope.stdout}`);
    assert.match(conflictWithEnvelope.stderr, /--no-baseline-dependency/);
    await assert.rejects(readFile(path.join(values.project, `reports/${preset}/env-conflict.md`), "utf8"), { code: "ENOENT" });
    assert.ok(await readFile(envelopeBaselineInputs.bodyFile, "utf8"));
    assert.ok(await readFile(envelopeBaselineInputs.envelopeFile, "utf8"));

    const viaEnvelope = run([
      "--manifest", manifestPath,
      "--output", `reports/${preset}/via-envelope.md`,
      "--body", envelopeBaselineInputs.bodyFile,
      "--envelope", envelopeBaselineInputs.envelopeFile,
      "--preset", preset,
      "--scope-id", scopeId,
      "--json",
    ]);
    assert.equal(viaEnvelope.status, 0, `${preset} with envelope.inputs draft-baseline.md: ${viaEnvelope.stderr}`);
  }

  const reviewInputs = await prepareStageInputs("current-scope-review", {}, values.directory, "other-stage");
  const reviewEnvelope = JSON.parse(await readFile(reviewInputs.envelopeFile, "utf8"));
  reviewEnvelope.audit = "author-review-standards";
  reviewEnvelope.engine.notes = "review_mode=current-scope; operation_coverage=full; subchecks=standards; Language coverage: full (en); unit=chapter-01; parent=none.";
  await writeFile(reviewInputs.envelopeFile, JSON.stringify(reviewEnvelope, null, 2), "utf8");
  await writeFile(reviewInputs.bodyFile, "# Review\n\n## Language coverage\n\nfull\n\n## Review coverage\n\nfull\n", "utf8");
  const otherStage = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output", "reports/current-scope-review/not-guarded.md",
    "--body", reviewInputs.bodyFile,
    "--envelope", reviewInputs.envelopeFile,
    "--preset", "current-scope-review",
    "--scope-id", scopeId,
    "--json",
  ]);
  assert.equal(otherStage.status, 0, `current-scope-review should not be guarded: ${otherStage.stderr}`);

  const linkedTarget = path.join(values.directory, "outside-baseline.md");
  await writeFile(linkedTarget, "# Linked\n", "utf8");
  await rm(path.join(values.project, "draft-baseline.md"));
  await symlink(linkedTarget, path.join(values.project, "draft-baseline.md"));
  const symlinkInputs = await prepareStageInputs("diagnostics", {}, values.directory, "symlink-baseline");
  const symlinkResult = run([
    "--manifest", manifestPath,
    "--output", "reports/diagnostics/symlink-not-regular.md",
    "--body", symlinkInputs.bodyFile,
    "--envelope", symlinkInputs.envelopeFile,
    "--preset", "diagnostics",
    "--scope-id", scopeId,
    "--json",
  ]);
  assert.equal(symlinkResult.status, 0, `non-regular draft-baseline.md should not block: ${symlinkResult.stderr}`);

  await assert.rejects(
    writeScaffoldedReport({
      projectRoot: values.project,
      manifestPath,
      setupRoot: path.join(root, "skills", "setup-author-toolkit"),
      manifest: values.manifest,
      destination: "reports/current-scope-review/direct-bad-flag.md",
      bodyFile: reviewInputs.bodyFile,
      envelopeFile: reviewInputs.envelopeFile,
      preset: "current-scope-review",
      scopeId,
      noBaselineDependency: true,
    }),
    (error) => {
      assert.equal(error.code, "ERR_REPORT_SCAFFOLD");
      assert.match(error.message, /--no-baseline-dependency requires --preset diagnostics or --preset characters/);
      return true;
    },
  );
});

async function reuseFixture(t, firstFinding = {}, secondFinding = {}) {
  const values = await fixture(t);
  const { project, manifest, source } = values;
  const example = path.join(root, "examples", "fiction-revision-en");
  const tracker = path.join(project, manifest.paths.audit_tracker);
  await cp(path.join(example, "audit-tracker.md"), tracker);
  await cp(path.join(example, "reports"), path.join(project, "reports"), { recursive: true });
  const tmp = path.join(project, ".author-toolkit/.tmp");
  await mkdir(tmp, { recursive: true });
  values.bodyPath = path.join(tmp, "body.md");
  values.envelopePath = path.join(tmp, "input.json");
  const [file] = manifest.current_scope.files;
  source.inputs = [{ path: file.path, version: file.sha256, version_type: "sha256" }];
  source.audit = "author-review-intent";
  source.engine.notes = source.engine.notes.replace("subchecks=standards", "subchecks=intent");
  const repeats = ["INTENT-001", "INTENT-003"].map((id) => ({
    id, audit: source.audit, severity: "note", confidence: "judgment",
    location: { file: file.path, scope: "line", line: 3, quote: "Tide Archive" }, recommendation: "Check the new context.",
  }));
  const originals = repeats.map((item, index) => ({
    ...item, technique: `timing-${index}`, issue: `Timeline  gap ${index}`,
    location: { file: file.path, scope: "file" }, recommendation: "Check timing.",
  }));
  Object.assign(originals[0], firstFinding);
  Object.assign(originals[1], secondFinding);
  const first = "reports/current-scope-review/first.md";
  await writeFile(values.bodyPath, values.body);
  await writeFile(values.envelopePath, JSON.stringify({ ...source, findings: originals }));
  await values.stageReview(originals);
  const initial = run([...argumentsFor(values, first), "--record-findings"]);
  assert.equal(initial.status, 0, initial.stderr);
  const prior = (await readFile(tracker, "utf8")).replace(`| open | \`${first}\``, `| dismissed | \`${first}\``)
    .replace(`\`${first}\` | ${source.created_at} | No author decision recorded.`, `\`${first}\` | ${source.created_at} | Intentional gap.`);
  await writeFile(tracker, prior);
  source.report_id = "RERUN-002";
  source.findings = repeats;
  const output = "reports/current-scope-review/repeat.md";
  const args = [...argumentsFor(values, output), "--record-findings", "--cleanup-inputs"];
  const flags = repeats.flatMap(({ id }) => ["--reuse-finding-id", id]);
  return { ...values, tracker, prior, first, originals, repeats, args, flags, output };
}

test("scaffold reuses only named identities and preserves new evidence, location and prior decisions", async (t) => {
  const v = await reuseFixture(t);
  await writeFile(v.tracker, v.prior.replace(`\`${v.first}\``, `[current report](${v.first})`));
  const body = `${v.body}\nINTENT-001 and INTENT-003 now recur on line 3.`;
  const fresh = { ...v.originals[0], id: "INTENT-004", issue: "New finding." };
  const envelope = { ...v.source, findings: [...v.repeats, fresh] };
  await writeFile(v.bodyPath, body);
  await writeFile(v.envelopePath, JSON.stringify(envelope));
  await v.stageReview([...v.originals, fresh]);
  const rerun = run([...v.args, ...v.flags]);
  assert.equal(rerun.status, 0, rerun.stderr);
  const result = JSON.parse(rerun.stdout);
  assert.deepEqual(result.record_findings.updated, ["INTENT-001", "INTENT-003"]);
  assert.deepEqual(result.record_findings.inserted, ["INTENT-004"]);
  assert.equal(result.cleaned_inputs.length, 2);
  const markdown = await readFile(path.join(v.project, v.output), "utf8");
  assert.ok(markdown.startsWith(body));
  const report = validateEvidenceReport(markdown);
  assert.equal(report.valid, true);
  assert.deepEqual(report.envelope.findings, [
    ...v.repeats.map((item, index) => ({ ...v.originals[index], ...item })), fresh,
  ]);
  const tracker = await readFile(v.tracker, "utf8");
  assert.match(tracker, /INTENT-001 .*line 3 Tide Archive \| dismissed .*repeat.md` \| 2026-11-15T00:00:00Z \| Intentional gap/);
});

test("reuse resolves legacy structure report links with or without bounded history", async (t) => {
  for (const bounded of [false, true]) {
    const v = await reuseFixture(t);
    const original = extractReportEnvelope(await readReport());
    const [finding] = original.findings;
    const file = "reports/structure/2026-01-17_structure.md";
    let linked = v.prior.replace(`\`${file}\``, `[report](${file})`);
    if (bounded) {
      v.manifest.evidence_retention = { mode: "bounded" };
      await writeFile(path.join(v.project, ".author-toolkit/project.json"), JSON.stringify(v.manifest));
      linked = syncTrackerFindingHistory(linked, [{ path: file, envelope: original }]);
    }
    await writeFile(v.tracker, linked);
    const source = { ...v.source, stage: original.stage, audit: original.audit };
    source.findings = [{ ...finding, technique: undefined, issue: undefined }];
    await writeFile(v.envelopePath, JSON.stringify(source));
    const args = argumentsFor({ ...v, reviewArgs: [] }, v.output);
    const result = run([...args, "--record-findings", "--cleanup-inputs", "--reuse-finding-id", finding.id]);
    assert.equal(result.status, 0, result.stderr);
    const report = extractReportEnvelope(await readFile(path.join(v.project, v.output), "utf8"));
    assert.deepEqual(report.findings, [finding]);
  }
});

test("reuse requires explicit IDs, unambiguous matching history and valid current findings", async (t) => {
  const v = await reuseFixture(t);
  const [one, two] = v.repeats;
  const args = [...v.args, ...v.flags];
  assert.equal(run([...argumentsFor(v), ...v.flags]).status, 2);
  assert.equal(run([...args, ...v.flags]).status, 2);
  async function reject(envelope, pattern, command = args) {
    const input = JSON.stringify(envelope);
    await writeFile(v.envelopePath, input);
    const result = run(command);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, pattern);
    assert.equal(await readFile(v.envelopePath, "utf8"), input);
    assert.equal(await readFile(v.bodyPath, "utf8"), v.body);
    assert.equal(await readFile(v.tracker, "utf8"), v.prior);
    await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });
  }
  const lock = path.join(v.project, v.manifest.paths.backups, ".writes.lock");
  await writeFile(lock, "busy");
  await reject(v.source, /another project write is active/);
  await rm(lock);
  await reject(v.source, /required property 'technique'/, v.args);
  await reject({ ...v.source, findings: [one] }, /missing from envelope.findings/);
  await reject({ ...v.source, stage: "final-review" }, /conflicting finding identity/);
  for (const [patch, pattern] of [
    [{ issue: "Changed" }, /omit both/],
    [{ technique: v.originals[0].technique }, /omit both/],
    [{ audit: "other" }, /conflicting finding identity/],
    [{ location: undefined }, /required property 'location'/],
    [{ location: { ...one.location, quote: "invented quotation" } }, /location.quote does not match/],
    [{ status: "resolved" }, /additional properties/],
  ]) await reject({ ...v.source, findings: [{ ...one, ...patch }, two] }, pattern);
  const retained = path.join(v.project, v.first);
  const original = await readFile(retained, "utf8");
  const extra = path.join(v.project, "reports/another.md");
  await writeFile(extra, original.replace('"issue": "Timeline  gap 0"', '"issue": "Another issue"'));
  await reject(v.source, /conflicting finding identity/);
  await writeFile(extra, original.replaceAll("INTENT-003", "INTENT-001"));
  await reject(v.source, /duplicate finding ID/);
  await rm(extra);
  const missingMode = original.replace("review_mode=current-scope; ", "");
  assert.equal(validateMarkdownReport(missingMode).valid, true);
  await writeFile(retained, missingMode);
  await reject(v.source, /current-scope review requires review_mode/);
  await rm(retained);
  await reject(v.source, /missing finding history/);
});

test("bounded history round-trips code spans and trailing backslashes across ingestion, sync and retired reuse", async (t) => {
  const v = await reuseFixture(t);
  v.manifest.evidence_retention = { mode: "bounded" };
  await writeFile(path.join(v.project, ".author-toolkit/project.json"), JSON.stringify(v.manifest));
  const identities = [
    { technique: "`name`", issue: "`Alex` is a new name." },
    { technique: "prefix | ``name``", issue: "`Alex`" },
    { technique: "prefix\\", issue: "Trailing backslash\\" },
  ];
  const findings = identities.map((identity, index) => ({
    ...v.repeats[0], id: `INTENT-01${index}`, ...identity,
  }));
  const envelope = { ...v.source, findings };
  delete envelope.report_id;
  const args = [...argumentsFor(v, v.output), "--record-findings"];
  const badInput = JSON.stringify({ ...envelope, findings: [{ ...findings[0], audit: "unsafe " }] });
  await writeFile(v.envelopePath, badInput);
  await v.stageReview([{ ...findings[0], audit: "unsafe " }]);
  const failure = run([...args, "--cleanup-inputs"]);
  assert.equal(failure.status, 1, failure.stdout);
  assert.match(failure.stderr, /finding history cannot round-trip/);
  assert.equal(await readFile(v.tracker, "utf8"), v.prior);
  assert.equal(await readFile(v.envelopePath, "utf8"), badInput);
  assert.equal(await readFile(v.bodyPath, "utf8"), v.body);
  await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });

  await writeFile(v.envelopePath, JSON.stringify(envelope));
  await v.stageReview(findings);
  const first = run(args);
  assert.equal(first.status, 0, first.stderr);
  const expected = findings.map(({ id, audit, technique, issue }) => ({
    id, stage: envelope.stage, audit, technique, issue, report: v.output, retention: "current",
  }));
  const tracker = await readFile(v.tracker, "utf8");
  assert.equal(validateTrackerFindingHistory(tracker, [{ envelope }]).valid, true);
  assert.deepEqual(trackerFindingHistory(tracker), expected);
  assert.equal(syncTrackerFindingHistory(tracker, []), tracker);

  const retired = findings.map((finding, index) => ({ ...finding, id: `INTENT-02${index}` }));
  const pathRetired = "reports/retired.md";
  const history = syncTrackerFindingHistory(tracker, [
    { path: pathRetired, envelope: { ...envelope, findings: retired } },
  ], [pathRetired]);
  await writeFile(v.tracker, history);
  envelope.findings = retired.map(({ id }) => ({ ...v.repeats[0], id }));
  await writeFile(v.envelopePath, JSON.stringify(envelope));
  const output = "reports/current-scope-review/reused.md";
  await v.stageReview(retired);
  const rerun = run([...argumentsFor(v, output), "--record-findings", ...retired.flatMap(({ id }) => ["--reuse-finding-id", id])]);
  assert.equal(rerun.status, 0, rerun.stderr);
  const report = extractReportEnvelope(await readFile(path.join(v.project, output), "utf8"));
  assert.deepEqual(report.findings, retired);
  assert.deepEqual(trackerFindingHistory(await readFile(v.tracker, "utf8")), [
    ...expected, ...expected.map((item, index) => ({ ...item, id: retired[index].id, report: output })),
  ]);
});

test("bounded reuse checks tracker identities and supports retired history", async (t) => {
  const v = await reuseFixture(t);
  v.manifest.evidence_retention = { mode: "bounded" };
  await writeFile(path.join(v.project, ".author-toolkit/project.json"), JSON.stringify(v.manifest));
  const retired = { ...v.originals[0], id: "INTENT-007", issue: "Retired issue" };
  const linked = v.prior.replace(`\`${v.first}\``, `[report](${v.first})`);
  const tracker = syncTrackerFindingHistory(linked, [
    { path: v.first, envelope: { ...v.source, findings: v.originals } },
    { path: "reports/old.md", envelope: { ...v.source, findings: [retired] } },
  ], ["reports/old.md"]);
  const args = [...v.args, ...v.flags, "--reuse-finding-id", retired.id];
  delete v.source.report_id;
  v.source.findings.push({ ...v.repeats[0], id: retired.id });
  await writeFile(v.envelopePath, JSON.stringify(v.source));
  await v.stageReview([...v.originals, retired]);
  const row = tracker.split("\n").find((line) => line.includes("Retired issue"));
  const live = tracker.split("\n").find((line) => line.includes("Timeline gap 0"));
  const missingRetention = live.replace("Timeline gap 0", "Conflicting issue").replace(" `current` |", "");
  const oldReport = await readFile(path.join(v.project, v.first), "utf8");
  const duplicate = tracker.replace(live, `${live}\n${missingRetention}`);
  assert.throws(() => syncTrackerFindingHistory(duplicate, []), /invalid finding history row/);
  for (const [broken, pattern] of [
    [duplicate, /invalid finding history row/],
    [tracker.replace(live, `${live}\n${missingRetention.replace("INTENT-001", "OTHER-001")}`), /invalid finding history row/],
    [tracker.replace(live, live.slice(0, -1)), /invalid finding history row/],
    [tracker.replace(live, live.replace("INTENT-001", "bad-id")), /invalid finding history row/],
    [tracker.replace(row, ""), /missing finding history/],
    [tracker.replace(row, `${row}\n${row}`), /duplicate finding history ID/],
    [tracker.replace("Timeline gap 0", "Conflicting issue"), /conflicting finding identity/],
  ]) {
    await writeFile(v.tracker, broken);
    const result = run(args);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, pattern);
    assert.equal(await readFile(v.tracker, "utf8"), broken);
    assert.equal(await readFile(path.join(v.project, v.first), "utf8"), oldReport);
    assert.equal(await readFile(v.envelopePath, "utf8"), JSON.stringify(v.source));
    assert.equal(await readFile(v.bodyPath, "utf8"), v.body);
    await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });
  }
  await writeFile(v.tracker, tracker);
  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const report = extractReportEnvelope(await readFile(path.join(v.project, v.output), "utf8"));
  assert.equal(report.findings.at(-1).issue, retired.issue);
  assert.deepEqual(JSON.parse(result.stdout).record_findings.inserted, [retired.id]);
});

test("scaffold CLI --record-findings ingests published reports under write lock and defers --cleanup-inputs until ingestion succeeds", async (t) => {
  const values = await fixture(t);
  const example = path.join(root, "examples", "fiction-revision-en");
  const trackerPath = path.join(values.project, values.manifest.paths.audit_tracker);
  await cp(path.join(example, "audit-tracker.md"), trackerPath);
  await cp(path.join(example, "reports"), path.join(values.project, "reports"), { recursive: true });
  const tmpDir = path.join(values.project, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });

  const manifestPath = path.join(values.project, ".author-toolkit", "project.json");
  const tmpBody = path.join(tmpDir, "record-body.md");
  const tmpEnvelope = path.join(tmpDir, "record-envelope.json");
  const chapter1 = values.manifest.current_scope.files[0];
  const newFinding = {
    id: "STD-101",
    audit: "author-review-standards",
    technique: "clarity-check",
    severity: "note",
    location: {
      file: chapter1.path,
      scope: "passage",
      quote: "At 23:10, the Tide Archive announced that it had lost twelve years of voices.",
    },
    issue: "Fresh review finding.",
    recommendation: "Tighten the opening beat.",
    confidence: "judgment",
  };
  const populatedEnvelope = clone(values.source);
  populatedEnvelope.inputs = [
    { path: chapter1.path, version: chapter1.sha256, version_type: "sha256" },
  ];
  populatedEnvelope.findings = [newFinding];
  await Promise.all([
    writeFile(tmpBody, values.body, "utf8"),
    writeFile(tmpEnvelope, JSON.stringify(populatedEnvelope, null, 2), "utf8"),
  ]);

  await values.stageReview([newFinding]);
  const recorded = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output-dir", "reports/current-scope-review",
    "--body", tmpBody,
    "--envelope", tmpEnvelope,
    "--created-at", "2026-11-15T00:00:00Z",
    "--record-findings",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(recorded.status, 0, recorded.stderr);
  const output = JSON.parse(recorded.stdout);
  assert.equal(output.valid, true);
  assert.equal(output.path, "reports/current-scope-review/2026-11-15T000000Z_current-scope-review.md");
  assert.equal(output.finding_count, 1);
  assert.deepEqual(output.record_findings, {
    inserted: ["STD-101"],
    updated: [],
    audit_runs: {
      inserted: ["reports/current-scope-review/2026-11-15T000000Z_current-scope-review.md"],
      updated: [],
    },
  });
  assert.deepEqual(output.cleaned_inputs, [
    ".author-toolkit/.tmp/record-body.md",
    ".author-toolkit/.tmp/record-envelope.json",
  ]);
  await assert.rejects(readFile(tmpBody, "utf8"), { code: "ENOENT" });
  await assert.rejects(readFile(tmpEnvelope, "utf8"), { code: "ENOENT" });
  const trackerAfter = await readFile(trackerPath, "utf8");
  assert.match(trackerAfter, /\| STD-101 \| current-scope-review \| author-review-standards \|/);
  assert.match(
    trackerAfter,
    /\| current-scope-review \| scope-example-revision \| `reports\/current-scope-review\/2026-11-15T000000Z_current-scope-review\.md` \|/,
  );

  const plainBody = path.join(values.directory, "plain-body.md");
  const plainEnvelope = path.join(values.directory, "plain-envelope.json");
  const cleanEnvelope = clone(values.source);
  cleanEnvelope.report_id = "REVIEW-CLEAN-002";
  cleanEnvelope.created_at = "2026-11-15T01:00:00Z";
  cleanEnvelope.findings = [];
  await Promise.all([
    writeFile(plainBody, values.body, "utf8"),
    writeFile(plainEnvelope, JSON.stringify(cleanEnvelope, null, 2), "utf8"),
  ]);
  await values.stageReview([]);
  const plainResult = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output", "reports/current-scope-review/plain-recorded.md",
    "--body", plainBody,
    "--envelope", plainEnvelope,
    "--record-findings",
  ]);
  assert.equal(plainResult.status, 0, plainResult.stderr);
  assert.match(plainResult.stdout, /ok - reports\/current-scope-review\/plain-recorded\.md/);
  assert.match(plainResult.stdout, /recorded: inserted=0, updated=0, audit_runs=1/);

  const withoutFlagResult = await writeScaffoldedReport({
    projectRoot: values.project,
    manifestPath,
    setupRoot: path.join(root, "skills", "setup-author-toolkit"),
    manifest: values.manifest,
    ...values.reviewFiles,
    ...draftDetails(values.reviewFiles.reviewDraftFile),
    destination: "reports/current-scope-review/not-recorded.md",
    bodyFile: plainBody,
    envelopeFile: plainEnvelope,
  });
  assert.equal(withoutFlagResult.record_findings, undefined);
});

test("scaffold CLI --record-findings rolls back only the newly created report on ingestion failure and preserves inputs and lock", async (t) => {
  const values = await fixture(t);
  const example = path.join(root, "examples", "fiction-revision-en");
  const trackerPath = path.join(values.project, values.manifest.paths.audit_tracker);
  await cp(path.join(example, "audit-tracker.md"), trackerPath);
  await cp(path.join(example, "reports"), path.join(values.project, "reports"), { recursive: true });
  const tmpDir = path.join(values.project, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });

  const manifestPath = path.join(values.project, ".author-toolkit", "project.json");
  const existingSibling = path.join(values.project, "reports", "current-scope-review", "existing-sibling.md");
  await mkdir(path.dirname(existingSibling), { recursive: true });
  await writeFile(existingSibling, "# Pre-existing sibling report\n", "utf8");

  const tmpBody = path.join(tmpDir, "conflict-body.md");
  const tmpEnvelope = path.join(tmpDir, "conflict-envelope.json");
  const conflictingEnvelope = clone(values.source);
  conflictingEnvelope.report_id = "CONFLICT-RECORD-001";
  conflictingEnvelope.findings = [{
    id: "STRUCT-001",
    audit: "author-review-standards",
    technique: "conflicting-technique",
    severity: "note",
    location: { file: "manuscript/chapter-01.md", scope: "chapter", chapter: 1 },
    issue: "Conflicting identity with existing STRUCT-001.",
    recommendation: "Should be rejected by finding identity checks.",
    confidence: "judgment",
  }];
  await Promise.all([
    writeFile(tmpBody, values.body, "utf8"),
    writeFile(tmpEnvelope, JSON.stringify(conflictingEnvelope, null, 2), "utf8"),
  ]);
  const trackerBefore = await readFile(trackerPath, "utf8");
  const rollbackTarget = "reports/current-scope-review/should-rollback.md";

  await values.stageReview(conflictingEnvelope.findings);
  const conflictResult = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output", rollbackTarget,
    "--body", tmpBody,
    "--envelope", tmpEnvelope,
    "--created-at", "2026-11-15T00:00:00Z",
    "--record-findings",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(conflictResult.status, 1, conflictResult.stdout);
  assert.match(conflictResult.stderr, /conflicting finding identity|conflicts with tracker/);
  await assert.rejects(readFile(path.join(values.project, rollbackTarget), "utf8"), { code: "ENOENT" });
  assert.equal(await readFile(existingSibling, "utf8"), "# Pre-existing sibling report\n");
  assert.equal(await readFile(trackerPath, "utf8"), trackerBefore);
  assert.equal(await readFile(tmpBody, "utf8"), values.body);
  assert.ok(await readFile(tmpEnvelope, "utf8"));
  await assert.rejects(
    readFile(path.join(values.project, values.manifest.paths.backups, ".writes.lock"), "utf8"),
    { code: "ENOENT" },
  );

  const existingDestResult = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output", "reports/current-scope-review/existing-sibling.md",
    "--body", tmpBody,
    "--envelope", tmpEnvelope,
    "--created-at", "2026-11-15T00:00:00Z",
    "--record-findings",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(existingDestResult.status, 1, existingDestResult.stdout);
  assert.match(existingDestResult.stderr, /already exists/);
  assert.equal(await readFile(existingSibling, "utf8"), "# Pre-existing sibling report\n");
  assert.equal(await readFile(trackerPath, "utf8"), trackerBefore);
  assert.ok(await readFile(tmpBody, "utf8"));
  assert.ok(await readFile(tmpEnvelope, "utf8"));

  const cleanTmpEnvelope = path.join(tmpDir, "locked-envelope.json");
  await writeFile(cleanTmpEnvelope, JSON.stringify(values.source, null, 2), "utf8");
  const lockDir = path.join(values.project, values.manifest.paths.backups);
  await mkdir(lockDir, { recursive: true });
  const lockPath = path.join(lockDir, ".writes.lock");
  await writeFile(lockPath, "other-process\n", "utf8");
  const lockedTarget = "reports/current-scope-review/locked-out.md";
  await values.stageReview([]);
  const lockedResult = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output", lockedTarget,
    "--body", tmpBody,
    "--envelope", cleanTmpEnvelope,
    "--created-at", "2026-11-15T00:00:00Z",
    "--record-findings",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(lockedResult.status, 1, lockedResult.stdout);
  assert.match(lockedResult.stderr, /another project write is active/);
  await assert.rejects(readFile(path.join(values.project, lockedTarget), "utf8"), { code: "ENOENT" });
  assert.equal(await readFile(lockPath, "utf8"), "other-process\n");
  assert.equal(await readFile(trackerPath, "utf8"), trackerBefore);
  assert.ok(await readFile(tmpBody, "utf8"));
  assert.ok(await readFile(cleanTmpEnvelope, "utf8"));
  await rm(lockPath, { force: true });

  const brokenTracker = trackerBefore.replace(
    "| Stage | Scope | Report | Engine and fallback | Language coverage | Run at | Result |\n|---|---|---|---|---|---|---|\n",
    "",
  );
  await writeFile(trackerPath, brokenTracker, "utf8");
  const legacyTarget = "reports/current-scope-review/legacy-tracker-rollback.md";
  const legacyResult = run([
    ...values.reviewArgs,
    "--manifest", manifestPath,
    "--output", legacyTarget,
    "--body", tmpBody,
    "--envelope", cleanTmpEnvelope,
    "--created-at", "2026-11-15T00:00:00Z",
    "--record-findings",
    "--cleanup-inputs",
    "--json",
  ]);
  assert.equal(legacyResult.status, 1, legacyResult.stdout);
  assert.match(legacyResult.stderr, /Audit runs table requires a Stage header/);
  await assert.rejects(readFile(path.join(values.project, legacyTarget), "utf8"), { code: "ENOENT" });
  assert.equal(await readFile(trackerPath, "utf8"), brokenTracker);
  assert.ok(await readFile(tmpBody, "utf8"));
  assert.ok(await readFile(cleanTmpEnvelope, "utf8"));
});

test("writeScaffoldedReport surfaces both original error and leftover path when rollback deletion fails", async (t) => {
  const values = await fixture(t);
  const example = path.join(root, "examples", "fiction-revision-en");
  const trackerPath = path.join(values.project, values.manifest.paths.audit_tracker);
  await cp(path.join(example, "audit-tracker.md"), trackerPath);
  await cp(path.join(example, "reports"), path.join(values.project, "reports"), { recursive: true });
  const tmpDir = path.join(values.project, ".author-toolkit", ".tmp");
  await mkdir(tmpDir, { recursive: true });

  const manifestPath = path.join(values.project, ".author-toolkit", "project.json");
  const tmpBody = path.join(tmpDir, "rollback-fail-body.md");
  const tmpEnvelope = path.join(tmpDir, "rollback-fail-envelope.json");
  // Identity conflicts now fail before the report exists. Break the Audit runs
  // table to exercise an actual post-publication ingestion failure instead.
  const trackerBefore = (await readFile(trackerPath, "utf8")).replace("| Stage | Scope | Report |", "| Broken | Scope | Report |");
  await Promise.all([
    writeFile(trackerPath, trackerBefore),
    writeFile(tmpBody, values.body, "utf8"),
    writeFile(tmpEnvelope, JSON.stringify(values.source), "utf8"),
  ]);
  const leftoverRelative = "reports/current-scope-review/leftover-on-rollback-fail.md";
  const reportDir = path.join(values.project, "reports", "current-scope-review");
  await mkdir(reportDir, { recursive: true });
  t.after(() => chmod(reportDir, 0o755).catch(() => {}));

  try {
    await assert.rejects(
      writeScaffoldedReport({
        projectRoot: values.project,
        manifestPath,
        setupRoot: path.join(root, "skills", "setup-author-toolkit"),
        manifest: values.manifest,
        ...values.reviewFiles,
        ...draftDetails(values.reviewFiles.reviewDraftFile),
        destination: leftoverRelative,
        bodyFile: tmpBody,
        envelopeFile: tmpEnvelope,
        createdAt: "2026-11-15T00:00:00Z",
        recordFindings: true,
        cleanupInputs: true,
        removeFile: async (filePath, options) => {
          if (typeof process.getuid === "function" && process.getuid() !== 0) {
            await chmod(path.dirname(filePath), 0o555);
            return rm(filePath, options);
          }
          throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        },
      }),
      (error) => {
        assert.equal(error.code, "ERR_REPORT_SCAFFOLD");
        assert.match(error.message, /Audit runs table requires a Stage header/);
        assert.match(error.message, /rollback failed to remove newly created report/);
        assert.ok(error.message.includes(leftoverRelative), error.message);
        assert.match(error.message, /EACCES|permission denied/i);
        return true;
      },
    );
  } finally {
    await chmod(reportDir, 0o755).catch(() => {});
  }

  assert.ok(await readFile(path.join(values.project, leftoverRelative), "utf8"));
  assert.equal(await readFile(trackerPath, "utf8"), trackerBefore);
  assert.equal(await readFile(tmpBody, "utf8"), values.body);
  assert.ok(await readFile(tmpEnvelope, "utf8"));
  await assert.rejects(
    readFile(path.join(values.project, values.manifest.paths.backups, ".writes.lock"), "utf8"),
    { code: "ENOENT" },
  );
});

test("review publication binds the returned observation to its bytes and count while retaining historical identity", async (t) => {
  const file = "manuscript/chapter-01.md";
  const v = await reuseFixture(t, {
    issue: "The speaker on line 71 is unclear.",
    location: { file, scope: "line", line: 71, quote: "I know how water works" },
  });
  const [historical] = v.originals;
  const location = { file, scope: "line", line: 73, quote: "concrete is a moral position" };
  const observation = {
    ...historical, id: "INTENT-010", location, issue: "The reply on line 73 still needs a speaker cue.",
    recommendation: "Connect the reply to the gesture at the door.",
  };
  const draft = {
    ...v.source, body: v.body, findings: [observation],
    engine: { ...v.source.engine, notes: `${v.source.engine.notes}; reviewer=job-1; context_source=isolated` },
  };
  const bytes = `${JSON.stringify(draft, null, 2)}\r\n`;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const substituted = bytes.replace(observation.issue, historical.issue);
  const dir = path.dirname(v.envelopePath);
  const raw = path.join(dir, "original.json");
  const rows = path.join(dir, "rows.json");
  const dispositions = JSON.stringify([{ source_id: observation.id, finding_id: historical.id }]);
  const current = { ...v.repeats[0], location, recommendation: observation.recommendation };
  const final = JSON.stringify({ ...v.source, engine: draft.engine, findings: [current] });
  await writeFile(rows, dispositions);
  await writeFile(v.envelopePath, final);
  const args = [
    ...argumentsFor({ ...v, reviewArgs: [] }, v.output),
    "--record-findings", "--reuse-finding-id", historical.id, "--cleanup-inputs",
    "--review-draft", raw, "--review-dispositions", rows,
  ];
  const hash = ["--review-draft-sha256", sha256];
  const count = ["--review-draft-count", "1"];
  for (const [content, flags, error] of [
    [bytes, count, /--review-draft-sha256/],
    [bytes, hash, /--review-draft-count/],
    [bytes, [...hash, "--review-draft-count", "0"], /--review-draft-count/],
    [substituted, [...hash, ...count], /--review-draft-sha256/],
    [bytes.trim(), [...hash, ...count], /--review-draft-sha256/],
  ]) {
    await writeFile(raw, content);
    const rejected = runCli([...args, ...flags]);
    assert.equal(rejected.status, 1, rejected.stderr);
    assert.match(rejected.stderr, error);
    assert.equal(await readFile(v.tracker, "utf8"), v.prior);
    await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });
    for (const [input, expected] of [[raw, content], [rows, dispositions], [v.bodyPath, v.body], [v.envelopePath, final]]) {
      assert.equal(await readFile(input, "utf8"), expected);
    }
  }

  await writeFile(raw, bytes);
  const result = runCli([...args, ...hash, ...count]);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(output.review_draft, { sha256, finding_count: 1 });
  assert.equal(output.cleaned_inputs.length, 4);
  const markdown = await readFile(path.join(v.project, v.output), "utf8");
  const row = markdown.split("\n").find((line) => line.startsWith("- `INTENT-010` → `INTENT-001`"));
  assert.ok(row?.includes(JSON.stringify(observation)), row);
  assert.ok(markdown.includes(JSON.stringify(output.review_draft)));
  assert.deepEqual(extractReportEnvelope(markdown).findings, [{ ...historical, ...current }]);
  assert.match(await readFile(v.tracker, "utf8"), /INTENT-001 .*line 73 concrete is a moral position \| dismissed .*Intentional gap/);
});

test("review publication accounts for every original ID before writing, even on a repeated issue", async (t) => {
  const v = await reuseFixture(t);
  const tmp = path.dirname(v.envelopePath);
  const raw = path.join(tmp, "original.json");
  const rows = path.join(tmp, "rows.json");
  const draft = {
    ...v.source,
    findings: ["Timing remains unclear.", "The second clue still arrives late.", "Unseen ending."].map((issue, index) =>
      ({ ...v.originals[0], id: `INTENT-01${index}`, issue })),
  };
  const dispositions = [
    { source_id: "INTENT-010", finding_id: "INTENT-001" },
    { source_id: "INTENT-011", finding_id: "INTENT-001" },
  ];
  const final = { ...v.source, findings: [v.repeats[0]] };
  await writeFile(raw, JSON.stringify(draft));
  await writeFile(rows, JSON.stringify(dispositions));
  await writeFile(v.envelopePath, JSON.stringify(final));
  const base = argumentsFor({ ...v, reviewArgs: [] }, v.output);
  const args = [...base, "--record-findings", "--reuse-finding-id", "INTENT-001", "--cleanup-inputs"];
  const review = ["--review-draft", raw, "--review-dispositions", rows];
  for (const [flags, message] of [
    [[], /--review-draft/],
    [["--review-draft", v.envelopePath, "--review-dispositions", rows], /separate files/],
    [review, /missing review disposition: INTENT-012/],
  ]) {
    const result = run([...args, ...flags]);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    assert.equal(await readFile(v.tracker, "utf8"), v.prior);
    await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });
    await assert.rejects(readFile(path.join(v.project, v.manifest.paths.backups, ".writes.lock")), { code: "ENOENT" });
    for (const [file, expected] of [[raw, draft], [rows, dispositions], [v.envelopePath, final]]) {
      assert.equal(await readFile(file, "utf8"), JSON.stringify(expected));
    }
    assert.equal(await readFile(v.bodyPath, "utf8"), v.body);
  }
  dispositions.push({ source_id: "INTENT-012", exclude_reason: "The ending is outside the assigned unit." });
  await writeFile(rows, JSON.stringify(dispositions));
  const unverified = run([...args, ...review]);
  assert.equal(unverified.status, 1);
  assert.match(unverified.stderr, /--preview-sha256/);
  assert.equal(await readFile(v.tracker, "utf8"), v.prior);
  const preview = run([...base, "--reuse-finding-id", "INTENT-001", "--preview", ...review]);
  assert.equal(preview.status, 0, preview.stderr);
  const { changes, preview_sha256 } = JSON.parse(preview.stdout);
  assert.ok(changes.slice(0, 2).every((row) => row.merged && row.reused));
  const result = run([...args, ...review, "--preview-sha256", preview_sha256]);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.cleaned_inputs.length, 4);
  assert.equal(output.review_draft.finding_count, 3);
  assert.deepEqual(output.changes, changes);
  assert.equal(output.preview_sha256, preview_sha256);
  assert.equal(output.finding_count, 1);
  const report = await readFile(path.join(v.project, v.output), "utf8");
  assert.match(report, /INTENT-010` → `INTENT-001`.*Timing remains unclear/);
  assert.match(report, /INTENT-011` → `INTENT-001`.*second clue still arrives late/);
  assert.match(report, /INTENT-012` excluded .*outside the assigned unit.*Unseen ending/);
  const validation = validateEvidenceReport(report);
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.envelope.findings, [{ ...v.originals[0], ...v.repeats[0] }]);
  assert.match(await readFile(v.tracker, "utf8"), /INTENT-001 .*dismissed .*repeat.md`.*Intentional gap/);
});

test("final and request reviews require explicit empty inputs even without ingestion", async (t) => {
  const values = await fixture(t);
  for (const [stage, mode] of [["final-review", "final"], ["current-scope-review", "request"]]) {
    const envelope = clone(values.source);
    envelope.stage = stage;
    delete envelope.report_id;
    envelope.engine.notes = envelope.engine.notes.replace("review_mode=current-scope", `review_mode=${mode}`);
    await writeFile(values.envelopePath, JSON.stringify(envelope));
    const args = argumentsFor({ ...values, reviewArgs: [] }, `reports/${stage}/clean.md`);
    const missing = run(args);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /--review-draft/);
    const result = run([...args, ...values.reviewArgs]);
    assert.equal(result.status, 0, result.stderr);
    const report = await readFile(path.join(values.project, JSON.parse(result.stdout).path), "utf8");
    assert.match(report, /## Review reconciliation\n\nNo reviewer observations\./);
  }
});

test("review presets carry draft identity and hash declared child reports once", async (t) => {
  const v = await fixture(t);
  const [chapter] = v.manifest.current_scope.files;
  const source = { path: chapter.path, version_type: "sha256", version: chapter.sha256 };
  const child = run(argumentsFor(v, "reports/review/chunk-1.md"));
  assert.equal(child.status, 0, child.stderr);
  const published = JSON.parse(child.stdout);
  const bytes = await readFile(path.join(v.project, published.path));
  assert.equal(published.sha256, createHash("sha256").update(bytes).digest("hex"));
  const report = { path: published.path, version_type: "sha256", version: published.sha256 };
  const envelope = {
    audit: v.source.audit, skill: { name: "author-review" },
    engine: { ...v.source.engine, notes: "operation_coverage=partial; coverage=full; actual execution" },
  };
  await writeFile(v.envelopePath, JSON.stringify(envelope));
  for (const [stage, mode, extra] of [
    ["current-scope-review", "request", []],
    ["final-review", "final", ["--dependency", published.path]],
  ]) {
    const identity = `review_mode=${mode}; subchecks=standards; unit=volume-1; reviewer=job-1; context_source=isolated`;
    const draft = {
      findings: [], inputs: [source, report],
      engine: { notes: `${identity}; operation_coverage=full; coverage=full; original commentary` },
    };
    await writeFile(v.reviewFiles.reviewDraftFile, JSON.stringify(draft));
    const result = run([
      ...argumentsFor(v, `reports/review/${mode}.md`), "--preset", stage,
      "--scope-id", v.manifest.current_scope.scope_id, "--input", chapter.path, ...extra,
    ]);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    const markdown = await readFile(path.join(v.project, output.path), "utf8");
    const actual = extractReportEnvelope(markdown);
    assert.deepEqual(actual.inputs, draft.inputs);
    assert.ok(actual.engine.notes.includes(identity));
    assert.ok(actual.engine.notes.includes(envelope.engine.notes));
    assert.doesNotMatch(actual.engine.notes, /original commentary|operation_coverage=full/);
    assert.equal(await readFile(v.reviewFiles.reviewDraftFile, "utf8"), JSON.stringify(draft));
  }
});

test("review presets reject stale or aliased children, out-of-scope sources and conflicting identity", async (t) => {
  const v = await fixture(t);
  const [chapter, other] = v.manifest.current_scope.files;
  const envelope = {
    audit: v.source.audit, skill: { name: "author-review" },
    engine: { ...v.source.engine, notes: "operation_coverage=full; coverage=full; reviewer=job-2" },
  };
  await writeFile(v.envelopePath, JSON.stringify(envelope));
  const reports = path.join(v.project, "reports");
  const manuscript = path.join(v.project, other.path);
  await symlink(path.dirname(manuscript), path.join(reports, "alias"));
  await link(manuscript, path.join(reports, "linked.md"));
  await writeFile(path.join(reports, "child.md"), "changed");
  const args = [
    ...argumentsFor(v), "--preset", "current-scope-review", "--scope-id", v.manifest.current_scope.scope_id,
    "--input", chapter.path,
  ];
  for (const [file, notes, message] of [
    ["reports/child.md", "", /review draft input conflicts/],
    [other.path, "", /review draft input conflicts/],
    [`reports/alias/${path.basename(other.path)}`, "", /original report directly/],
    ["reports/linked.md", "", /original report directly/],
    ["reports/..//manuscript/chapter-02.md", "", /review draft input conflicts/],
    [null, "reviewer=job-1", /reviewer conflicts/],
    [null, "operation_coverage=partial", /operation_coverage/],
    [null, "scope_id=old", /scope_id conflicts/],
  ]) {
    const draft = {
      findings: [], engine: { notes: `review_mode=current-scope; subchecks=standards; ${notes}` },
      inputs: file ? [{ path: file, version_type: "sha256", version: other.sha256 }] : [],
    };
    await writeFile(v.reviewFiles.reviewDraftFile, JSON.stringify(draft));
    const result = run(args);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    await assert.rejects(readFile(path.join(reports, "current-scope-review/scaffold.md")), { code: "ENOENT" });
  }
  await writeFile(v.reviewFiles.reviewDraftFile, JSON.stringify({
    findings: [], engine: { notes: "review_mode=request; subchecks=standards" },
  }));
  const mismatchedMode = run(args.map((value) => value === "current-scope-review" ? "final-review" : value));
  assert.equal(mismatchedMode.status, 1, mismatchedMode.stdout);
  assert.match(mismatchedMode.stderr, /review_mode conflicts with final-review/);
});

test("review publication checks declared versions, coverage and identity before ingestion or cleanup", async (t) => {
  const v = await fixture(t);
  const tracker = path.join(v.project, v.manifest.paths.audit_tracker);
  const example = path.join(root, "examples/fiction-revision-en");
  await cp(path.join(example, "audit-tracker.md"), tracker);
  await cp(path.join(example, "reports"), path.join(v.project, "reports"), { recursive: true });
  const prior = await readFile(tracker, "utf8");
  const tmp = path.join(v.project, ".author-toolkit/.tmp");
  await mkdir(tmp);
  const files = ["body.md", "final.json", "draft.json", "rows.json"].map((file) => path.join(tmp, file));
  const [body, final, draft, rows] = files;
  const [chapter, other] = v.manifest.current_scope.files;
  const input = { path: chapter.path, version_type: "sha256", version: chapter.sha256 };
  const notes = `${v.source.engine.notes} reviewer=standards-1; context_source=isolated`;
  const envelope = { audit: v.source.audit, skill: { name: "author-review" }, engine: { ...v.source.engine, notes } };
  const original = { ...envelope, inputs: [input], findings: [] };
  await writeFile(path.join(v.project, "dependency.md"), "Additional synthesis input.\n");
  const args = [
    "--manifest", path.join(v.project, ".author-toolkit/project.json"),
    "--output-dir", "reports/reviews", "--preset", "current-scope-review", "--scope-id", v.manifest.current_scope.scope_id,
    "--input", chapter.path, "--dependency", "dependency.md", "--record-findings", "--cleanup-inputs", "--json",
    "--body", body, "--envelope", final, "--review-draft", draft, "--review-dispositions", rows,
  ];
  for (const [patch, message, reportNotes = notes] of [
    [{ inputs: [{ ...input, version: "a".repeat(64) }] }, /review draft input/],
    [{ inputs: [{ ...input, version_type: "git" }] }, /review draft input/],
    [{ inputs: [{ ...input, path: other.path }] }, /review draft input/],
    [{ inputs: [input, input] }, /duplicate review draft input/],
    [{ engine: { notes: "operation_coverage=skipped" } }, /operation_coverage/],
    [{ engine: { notes: "unit=chapter-01;operation_coverage=partial" } }, /operation_coverage/],
    [{ engine: { notes: "Language coverage: partial (en)" } }, /language coverage/],
    [{ engine: { notes: `${notes};context_source=reader-state:prior:4` } }, /context_source/],
    [{}, /reviewer/, `${notes}\nreviewer=standards-2`],
    [{}, /operation_coverage/, `${notes} operation_coverage=partial`],
    [{}, /ambiguous review report language coverage/, notes.replace("Language coverage: full", "partial language coverage")],
  ]) {
    const contents = [v.body, JSON.stringify({ ...envelope, engine: { ...envelope.engine, notes: reportNotes } }),
      JSON.stringify({ ...original, ...patch }), "[]"];
    await Promise.all(files.map((file, index) => writeFile(file, contents[index])));
    const result = run(args);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    assert.equal(await readFile(tracker, "utf8"), prior);
    await assert.rejects(readFile(path.join(v.project, "reports/reviews")), { code: "ENOENT" });
    assert.deepEqual(await Promise.all(files.map((file) => readFile(file, "utf8"))), contents);
  }
  await writeFile(draft, JSON.stringify(original));
  await writeFile(final, JSON.stringify({ ...envelope, engine: { ...envelope.engine,
    notes: notes.replace("operation_coverage=full", "operation_coverage=partial") } }));
  const published = run(args);
  assert.equal(published.status, 0, published.stderr);
  const output = JSON.parse(published.stdout);
  assert.equal(output.cleaned_inputs.length, 4);
  const report = extractReportEnvelope(await readFile(path.join(v.project, output.path), "utf8"));
  assert.deepEqual(report.inputs[0], input);
  assert.equal(report.inputs[1].path, "dependency.md");
  assert.match(await readFile(tracker, "utf8"), /operation_coverage=partial; findings=0/);
});

test("review preview and publication keep current judgments in both directions on reused IDs", async (t) => {
  const v = await reuseFixture(t, { severity: "warning", confidence: "deterministic" }, { severity: "suggestion" });
  const observations = v.originals.map((original, index) => ({
    ...original, id: `INTENT-01${index}`, issue: `Current wording ${index}`, technique: "new description",
    severity: index ? "warning" : "suggestion", confidence: "judgment",
    location: { ...v.repeats[index].location, line: 73, quote: "concrete is a moral position" },
    recommendation: `Consider the current paragraph ${index}.`, exemplar: "This version only.",
  }));
  const fresh = { ...observations[0], id: "INTENT-012", issue: "A separate problem." };
  const dropped = { ...fresh, id: "INTENT-013" };
  const rows = [
    ...observations.map((source, index) => ({ source_id: source.id, finding_id: v.originals[index].id })),
    { source_id: fresh.id, finding_id: fresh.id },
    { source_id: dropped.id, exclude_reason: "Duplicate observation." },
  ];
  const { reviewDraftFile, reviewDispositionsFile } = v.reviewFiles;
  await writeFile(reviewDraftFile, JSON.stringify({ findings: [...observations, fresh, dropped] }));
  await writeFile(reviewDispositionsFile, JSON.stringify(rows));
  const { findings, ...summary } = v.source;
  await writeFile(v.envelopePath, JSON.stringify(summary));
  const preview = [...argumentsFor(v, v.output), ...v.flags, "--preview"];
  const expected = [...observations.map((observation, index) => {
    const { id, issue, technique } = v.originals[index];
    return { ...observation, id, issue, technique };
  }), fresh];
  const inspected = run(preview);
  assert.equal(inspected.status, 0, inspected.stderr);
  const result = JSON.parse(inspected.stdout);
  assert.equal(result.preview, true);
  assert.deepEqual(result.findings, expected);
  assert.deepEqual(result.changes[0].changed_fields.sort(), ["issue", "technique"]);
  assert.deepEqual(result.changes[2].changed_fields, []);
  assert.deepEqual(result.changes[3], rows[3]);
  assert.equal(run([...preview, "--cleanup-inputs"]).status, 2);
  assert.equal(await readFile(v.tracker, "utf8"), v.prior);
  await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });

  const publish = [...v.args, ...v.flags];
  for (const patch of [{ severity: "warning" }, { confidence: "deterministic" }]) {
    const overridden = [{ ...observations[0], ...patch, id: v.originals[0].id, issue: undefined, technique: undefined },
      { ...expected[1], issue: undefined, technique: undefined }, fresh];
    await writeFile(v.envelopePath, JSON.stringify({ ...summary, findings: overridden }));
    const rejected = run(publish);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /INTENT-010 requires adjustment_reason/);
    assert.equal(await readFile(v.tracker, "utf8"), v.prior);
    await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });
    assert.equal(await readFile(v.bodyPath, "utf8"), v.body);
  }
  await writeFile(v.envelopePath, JSON.stringify(summary));
  const published = run(publish);
  assert.equal(published.status, 0, published.stderr);
  const report = await readFile(path.join(v.project, v.output), "utf8");
  assert.deepEqual(extractReportEnvelope(report).findings, result.findings);
  assert.match(await readFile(v.tracker, "utf8"), /INTENT-001 .*line 73 .*dismissed .*Intentional gap/);
});

test("a decision citing a clean report reuses only a registered identity and preserves the decision", async (t) => {
  const v = await reuseFixture(t);
  const [old] = v.originals;
  const verification = "reports/current-scope-review/verified.md";
  await v.stageReview([]);
  await writeFile(v.envelopePath, JSON.stringify({ ...v.source, report_id: "CLEAN-001", findings: [] }));
  const clean = run([...argumentsFor(v, verification), "--record-findings"]);
  assert.equal(clean.status, 0, clean.stderr);
  const prior = (await readFile(v.tracker, "utf8")).replace(v.first, verification);
  const original = { ...old, id: "INTENT-010", issue: "New evidence after a partial fix." };
  const { findings, ...summary } = v.source;
  await writeFile(v.envelopePath, JSON.stringify(summary));
  await v.stageReview([original]);
  await writeFile(v.reviewFiles.reviewDispositionsFile, JSON.stringify([{ source_id: original.id, finding_id: old.id }]));
  const args = [...argumentsFor(v, v.output), "--record-findings", "--reuse-finding-id", old.id];
  const missing = prior.split("\n").filter((line) => !line.startsWith("| current-scope-review ") || !line.includes(v.first)).join("\n");
  await writeFile(v.tracker, missing);
  const rejected = run(args);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /missing finding history/);
  assert.equal(await readFile(v.tracker, "utf8"), missing);
  await writeFile(v.tracker, prior);
  const published = run(args);
  assert.equal(published.status, 0, published.stderr);
  assert.deepEqual(JSON.parse(published.stdout).record_findings.updated, [old.id]);
  assert.match(await readFile(v.tracker, "utf8"), /INTENT-001 .*dismissed .*repeat.md.*Intentional gap/);
});

test("a new review ID must account for same-line decisions on its own source before publication", async (t) => {
  const v = await reuseFixture(t, {
    location: { file: "manuscript/chapter-01.md", scope: "line", line: 3, quote: "Tide Archive" },
  });
  const prior = v.originals[0];
  const source = { ...prior, id: "INTENT-471", technique: "Direction", issue: "Which way did the boat turn?" };
  const mapping = { source_id: source.id, finding_id: "INTENT-472" };
  const { findings, ...envelope } = v.source;
  await writeFile(v.envelopePath, JSON.stringify(envelope));
  await v.stageReview([source]);
  const save = (row) => writeFile(v.reviewFiles.reviewDispositionsFile, JSON.stringify([row]));
  const args = argumentsFor(v, v.output);
  await save(mapping);
  for (const flags of [[], ["--preview"], ["--record-findings", "--cleanup-inputs"]]) {
    const failed = run([...args, ...flags]);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /comparisons.*INTENT-471: INTENT-001/);
    assert.equal(await readFile(v.tracker, "utf8"), v.prior);
    await assert.rejects(readFile(path.join(v.project, v.output)), { code: "ENOENT" });
  }
  await save({ ...mapping, comparisons: { "INTENT-999": "Not in the tracker." } });
  assert.match(run(args).stderr, /unknown comparison finding ID/);
  const comparisons = { [prior.id]: "The time gap was intentional. The turn still lacks a direction." };
  await save({ ...mapping, comparisons });
  const preview = run([...args, "--preview"]);
  assert.equal(preview.status, 0, preview.stderr);
  const digest = JSON.parse(preview.stdout).preview_sha256;
  const publish = [...args, "--record-findings", "--preview-sha256", digest];
  await save({ ...mapping, comparisons: { [prior.id]: "Changed reasoning." } });
  assert.match(run(publish).stderr, /matching --preview-sha256/);
  await save({ ...mapping, comparisons });
  const result = run(publish);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).changes[0].comparisons, comparisons);
  assert.match(await readFile(path.join(v.project, v.output), "utf8"), /compared .*INTENT-001.*time gap/);
  assert.match(await readFile(v.tracker, "utf8"), /INTENT-001 .*dismissed .*Intentional gap/);
});
