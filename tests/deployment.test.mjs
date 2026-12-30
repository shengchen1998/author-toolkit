import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { READING_ROUTES, readMarkdownSections } from "../scripts/lib/markdown-sections.mjs";
import { createEvidenceFixture } from "./evidence-fixture.mjs";

const root = path.resolve(import.meta.dirname, "..");
const canonicalReferences = path.join(root, "references");
const setupReferences = path.join(
  root,
  "skills",
  "setup-author-toolkit",
  "assets",
  "references",
);
const independentSkills = [
  "fiction-workshop",
  "character-archetypes",
  "story-structure",
  "narrative-nonfiction",
  "prose-mechanics",
];

async function filesUnder(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const relative = `${prefix}${entry.name}`;
      if (entry.isDirectory()) return filesUnder(path.join(directory, entry.name), `${relative}/`);
      return entry.isFile() ? [relative] : [];
    }),
  );
  return files.flat().sort();
}

async function markdownFiles(directory) {
  const files = await filesUnder(directory);
  return files.filter((file) => file.endsWith(".md"));
}

test("setup runtime check rejects a stale payload manifest without rewriting it", async (t) => {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporaryRoot = await mkdtemp(path.join(root, ".test-output", "setup-runtime-check-"));
  t.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  const sourceRoot = path.join(temporaryRoot, "source");
  await mkdir(path.join(sourceRoot, "skills"), { recursive: true });
  await Promise.all([
    cp(path.join(root, "scripts"), path.join(sourceRoot, "scripts"), { recursive: true }),
    cp(
      path.dirname(path.dirname(setupReferences)),
      path.join(sourceRoot, "skills", "setup-author-toolkit"),
      { recursive: true },
    ),
    cp(path.join(root, "package.json"), path.join(sourceRoot, "package.json")),
    symlink(path.join(root, "node_modules"), path.join(sourceRoot, "node_modules"), "dir"),
  ]);

  const synchronizer = path.join(sourceRoot, "scripts", "sync-setup-runtime.mjs");
  const initialized = spawnSync(process.execPath, [synchronizer], { encoding: "utf8" });
  assert.equal(initialized.status, 0, initialized.stderr);

  const manifestPath = path.join(sourceRoot, "skills", "setup-author-toolkit", "assets", "payload-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.files[0].sha256 = "0".repeat(64);
  const staleManifest = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(manifestPath, staleManifest);

  const checked = spawnSync(process.execPath, [synchronizer, "--check"], { encoding: "utf8" });
  assert.equal(checked.status, 1, checked.stderr);
  assert.match(checked.stderr, /changed assets\/payload-manifest\.json/);
  assert.equal(await readFile(manifestPath, "utf8"), staleManifest);
});

test("installed draft routes advance verified scope-1 diagnostics through characters to planning with open findings", async (t) => {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(path.join(output, "draft-transition-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  const skills = path.join(root, "skills");
  const run = (name, args, input) => {
    const script = path.join(skills, "setup-author-toolkit", "scripts", `${name}.mjs`);
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", input });
    assert.equal(result.status, 0, `${name}: ${result.stderr || result.stdout}`);
    return result.stdout;
  };
  const projectArgs = ["--project-root", project];
  const manifest = ["--manifest", path.join(project, ".author-toolkit/project.json")];
  const scope = ["--scope-id", "scope-1"];
  const file = "manuscript/1.md";
  const text = "Lee locked the door. Lee was suddenly outside.\n";
  run("scaffold-project", [...projectArgs, "--language", "en", "--manuscript-root", "manuscript"]);
  run("install-entry-files", projectArgs);
  await writeFile(path.join(project, file), text);
  run("record-scope", [...manifest, ...scope, "--description", "One chapter", "--status", "proposed", "--file", file]);
  const { current_scope: confirmed } = JSON.parse(run("record-scope", [...manifest, ...scope, "--confirm"]));
  assert.equal(confirmed.status, "confirmed");
  const template = await readFile(path.join(skills, "revise-draft/assets/draft-baseline-template.md"), "utf8");
  const proposal = ".author-toolkit/proposals/scope-1-draft-baseline.md";
  await mkdir(path.dirname(path.join(project, proposal)), { recursive: true });
  await writeFile(path.join(project, proposal), template
    .replace("- Scope ID:", "- Scope ID: scope-1")
    .replace("- Input versions:", `- Input versions: ${file} sha256:${confirmed.files[0].sha256}`)
    .replace("### Premise and current conflict", `### Premise and current conflict\n\n- [O-001] Lee locked the door. (\`${file}:1\`)`)
    .replace("\n\n## Open questions", "\n| O-001 | — | — | keep | — |\n\n## Open questions"));
  run("validate", [...projectArgs, "--draft-baseline", proposal]);
  run("writes", ["publish-baseline", ...manifest, "--proposal", proposal]);

  const gates = path.join(skills, "revise-draft/references/stage-gates.md");
  const section = (heading) => run("markdown-sections", ["--file", gates, "--section", heading]);
  const reports = [];
  for (const [stage, next, id, technique, issue] of [
    ["diagnostics", "characters", "DIAG-001", "transition", "The exit is abrupt."],
    ["characters", "revision-plan", "CHAR-001", "motivation", "Lee's motive is unclear."],
  ]) {
    const body = path.join(project, ".author-toolkit/body.md");
    const envelope = path.join(project, ".author-toolkit/envelope.json");
    await writeFile(body, `# ${stage}\n\n${issue}\n\n## Language coverage\n\nfull (en)\n`);
    await writeFile(envelope, JSON.stringify({
      audit: stage,
      skill: { name: "fiction-workshop" },
      engine: { name: "conversational", version: "unknown", degraded: false, notes: `operation_coverage=full; subchecks=${technique}; Language coverage: full (en).` },
      findings: [{ id, audit: stage, technique, location: { file, scope: "line", line: 1 }, severity: "suggestion", issue, recommendation: `Clarify ${technique}.`, confidence: "judgment" }],
    }));
    const report = JSON.parse(run("scaffold-report", [...manifest, ...scope, "--preset", stage, "--body", body,
      "--envelope", envelope, "--output-dir", `reports/${stage}`, "--dependency", "draft-baseline.md", "--record-findings", "--json"]));
    reports.push(report.path);
    run("coverage-index", [...manifest, "--scaffold-unit", "--source-report", report.path, "--subcheck", technique,
      "--unit-id", `${stage}-1`, "--unit-out", `reports/coverage/${stage}.json`, "--register"]);
    run("review-brief", projectArgs);
    if (stage === "diagnostics") {
      run("set-pending", [...projectArgs, ...scope, "--operation", stage, "--status", "awaiting_author",
        "--reason", "Continue, skip or hand off?", "--artifact", report.path, "--digest"]);
      const { projection } = JSON.parse(run("check", [...projectArgs, "--digest", "--json"]));
      assert.equal(projection.pending_action.status, "awaiting_author");
    }
    const route = stage === "diagnostics"
      ? run("markdown-sections", ["--route", "revise-draft:diagnostics-new"]).split("### Both diagnostics routes\n")[1]?.split("\n## ")[0]
      : section("4. Characters");
    const transition = route.match(/--operation [a-z-]+ --status [a-z_]+ --session-note-stdin --digest/)?.[0];
    assert.equal(transition, `--operation ${next} --status in_progress --session-note-stdin --digest`);
    const check = JSON.parse(run("check", [...projectArgs, "--full", "--json"]));
    assert.equal(check.valid, true);
    assert.equal(check.evidence.input_mismatches.count, 0);
    const note = `# Session Note: ${next}

- Operation: ${next}
- Active plan: none
- Work performed: Verified ${stage}, ${id} open.
- Author decisions: none
- Artifacts:
  - Reports: ${reports.join(", ")}
  - Backups: none
  - Other: reports/coverage-index.json, reports/review_brief.md
- Open questions: none
- Stale propagation: none
- Next action: Run ${next}.
`;
    const result = JSON.parse(run("set-pending", [...projectArgs, ...scope, ...transition.split(" "),
      "--reason", `Verified ${stage}; run ${next}.`, ...reports.flatMap((item) => ["--artifact", item]),
      "--artifact", "reports/coverage-index.json", "--artifact", "reports/review_brief.md"], note));
    assert.equal(result.pending_action.scope_id, "scope-1");
    assert.equal(result.pending_action.operation, next);
    assert.equal(result.pending_action.status, "in_progress");
    assert.ok(result.pending_action.artifacts.includes(result.session_note.path));
    assert.ok(reports.every((item) => result.pending_action.artifacts.includes(item)));
    assert.equal(await readFile(path.join(project, result.session_note.path), "utf8"), note);
    assert.ok((await readFile(path.join(project, "PROJECT_STATE.md"), "utf8")).includes(`Pending action: \`${next}\` (in_progress)`));
  }
  assert.match(section("5. Revision plan"), /Automatically draft.*current in-scope `open` finding.*`diagnostics` and `characters`/);
  const tracker = await readFile(path.join(project, "audit-tracker.md"), "utf8");
  assert.match(tracker, /^\| DIAG-001 .*\| open \|/m);
  assert.match(tracker, /^\| CHAR-001 .*\| open \|/m);
  assert.equal(await readFile(path.join(project, file), "utf8"), text);
});

test("setup carries self-contained preflight, validation, state, intake, range, and installation CLIs", async (t) => {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporaryRoot = await mkdtemp(path.join(root, ".test-output", "setup-cli-"));
  t.after(() => rm(temporaryRoot, { recursive: true, force: true }));

  const mirror = spawnSync(
    process.execPath,
    [path.join(root, "scripts", "sync-setup-runtime.mjs"), "--check"],
    { encoding: "utf8" },
  );
  assert.equal(mirror.status, 0, mirror.stderr);

  const installedSetup = path.join(temporaryRoot, "setup-author-toolkit");
  await cp(path.dirname(path.dirname(setupReferences)), installedSetup, { recursive: true });
  await cp(
    path.join(root, "skills", "author-project"),
    path.join(temporaryRoot, "author-project"),
    { recursive: true },
  );
  await cp(
    path.join(root, "skills", "author-review"),
    path.join(temporaryRoot, "author-review"),
    { recursive: true },
  );
  const loader = path.join(temporaryRoot, "block-runtime-packages.mjs");
  await writeFile(
    loader,
    `export async function resolve(specifier, context, nextResolve) {
      if (/^(?:ajv|ajv-formats|fast-deep-equal|fast-uri|json-schema-traverse|require-from-string)(?:\\/|$)/.test(specifier)) {
        throw new Error("Runtime package import blocked: " + specifier);
      }
      return nextResolve(specifier, context);
    }
  `,
  );

  const preload = path.join(temporaryRoot, "block-runtime-packages.cjs");
  await writeFile(
    preload,
    `const Module = require("node:module");
    const load = Module._load;
    Module._load = function (request, ...args) {
      if (/^(?:ajv|ajv-formats|fast-deep-equal|fast-uri|json-schema-traverse|require-from-string)(?:\\/|$)/.test(request)) {
        throw new Error("Runtime package require blocked: " + request);
      }
      return load.call(this, request, ...args);
    };
  `,
  );

  const nodeArgs = ["--no-warnings", "--experimental-loader", loader, "--require", preload];
  for (const script of ["inspect-root.mjs", "scaffold-project.mjs", "initialize.mjs", "install-entry-files.mjs", "preflight.mjs", "check.mjs", "read.mjs", "set-pending.mjs", "validate.mjs", "status.mjs", "project-digest.mjs", "findings.mjs", "intake-inventory.mjs", "range.mjs", "doctor.mjs", "prepare-edit-batch.mjs", "revision-plan.mjs", "writes.mjs", "terminology.mjs", "markdown-sections.mjs", "setup-report.mjs", "stage-review.mjs", "review-job.mjs", "scaffold-report.mjs", "review-brief.mjs", "coverage-index.mjs", "record-scope.mjs"]) {
    const result = spawnSync(
      process.execPath,
      [...nodeArgs, path.join(installedSetup, "scripts", script), "--help"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, `${script}: ${result.stderr}`);
  }

  const findingsHelp = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "findings.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(findingsHelp.status, 0, findingsHelp.stderr);
  assert.match(findingsHelp.stdout, /review-matches .*--review-draft-sha256 HASH --review-draft-count N/);
  assert.match(findingsHelp.stdout, /inspect --manifest FILE --finding-id ID/);
  assert.match(findingsHelp.stdout, /compare_if_new/);
  assert.match(
    findingsHelp.stdout,
    /findings\.mjs decide --manifest FILE --finding-id ID --status STATUS --reason TEXT \[--report PATH\] \[--updated-at TIMESTAMP\]/,
  );

  const writesHelp = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "writes.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(writesHelp.status, 0, writesHelp.stderr);
  assert.match(
    writesHelp.stdout,
    /writes\.mjs next-approval-id PREFIX --manifest FILE \[--count N\]/,
  );
  assert.match(
    writesHelp.stdout,
    /writes\.mjs record-approval --manifest FILE --approval-id ID/,
  );
  assert.match(
    writesHelp.stdout,
    /writes\.mjs publish-baseline --manifest FILE --proposal PATH \[--json\]/,
  );
  assert.doesNotMatch(writesHelp.stdout, /stage-baseline|--confirmation/);
  assert.match(writesHelp.stdout, /\.author-toolkit\/baseline-history\//);
  assert.match(writesHelp.stdout, /content_file/);
  assert.match(writesHelp.stdout, /--cleanup-inputs/);
  assert.match(writesHelp.stdout, /--verify/);

  const scaffoldHelp = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "scaffold-report.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(scaffoldHelp.status, 0, scaffoldHelp.stderr);
  assert.match(scaffoldHelp.stdout, /--output-dir PATH/);
  assert.match(scaffoldHelp.stdout, /--no-baseline-dependency/);
  assert.match(scaffoldHelp.stdout, /--record-findings/);
  assert.match(scaffoldHelp.stdout, /--review-draft-sha256/);
  assert.match(scaffoldHelp.stdout, /--review-draft-count/);
  assert.match(scaffoldHelp.stdout, /--preview/);
  assert.match(scaffoldHelp.stdout, /adjustment_reason/);
  assert.match(scaffoldHelp.stdout, /--cleanup-inputs/);
  assert.match(scaffoldHelp.stdout, /defaults an omitted report_id to/);

  const coverageHelp = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "coverage-index.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(coverageHelp.status, 0, coverageHelp.stderr);
  assert.match(coverageHelp.stdout, /--cleanup-inputs/);
  assert.match(coverageHelp.stdout, /--scaffold-unit/);
  assert.match(coverageHelp.stdout, /--register/);

  const markdownSectionsHelp = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "markdown-sections.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(markdownSectionsHelp.status, 0, markdownSectionsHelp.stderr);
  assert.match(markdownSectionsHelp.stdout, /--route NAME/);
  for (const route of Object.keys(READING_ROUTES)) {
    assert.ok(markdownSectionsHelp.stdout.includes(route), `missing route in installed help: ${route}`);
  }

  const setPendingHelp = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "set-pending.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(setPendingHelp.status, 0, setPendingHelp.stderr);
  assert.match(setPendingHelp.stdout, /--session-note-file FILE/);
  assert.match(setPendingHelp.stdout, /--session-note-stdin/);
  assert.match(setPendingHelp.stdout, /--cleanup-inputs/);
  assert.match(setPendingHelp.stdout, /--digest/);
  assert.match(setPendingHelp.stdout, /outside\s+\.author-toolkit\/\.tmp\//);

  const result = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--manifest",
      path.join(root, "examples", "fiction-revision-zh", ".author-toolkit", "project.json"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /5 checks, 0 failures/);

  const rootValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--project-root",
      path.join(root, "examples", "fiction-revision-zh"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(rootValidation.status, 0, rootValidation.stderr);
  assert.match(rootValidation.stdout, /5 checks, 0 failures/);

  const draftBaseline = path.join(temporaryRoot, "draft-baseline.md");
  await writeFile(draftBaseline, `# Draft Baseline

## Observed in the text

### Premise and current conflict

- [O-001] The meeting lasts three days. (\`manuscript/1.md:3\`)

### Principal characters and current choices

### Current arc trends

### World facts and timeline constraints

### Chapter order and manuscript events

## Inferred from the text

| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |
|---|---|---|---|---|

## Unknown or unwritten

| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |
|---|---|---|---|

## Source-fidelity review

| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |
|---|---|---|---|---|
| O-001 | — | — | keep | — |
`, "utf8");
  const draftBaselineValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--draft-baseline",
      draftBaseline,
    ],
    { encoding: "utf8" },
  );
  assert.equal(draftBaselineValidation.status, 0, draftBaselineValidation.stderr);
  assert.match(
    draftBaselineValidation.stdout,
    /  summary: observed=1, review_rows=1 \(keep=1, revise=0, move_inferred=0, move_unknown=0\)/,
  );
  assert.match(draftBaselineValidation.stdout, /1 checks, 0 failures/);

  const projectDraftBaseline = path.join(temporaryRoot, "project-draft-baseline.md");
  await writeFile(
    projectDraftBaseline,
    (await readFile(draftBaseline, "utf8")).replace(
      "(`manuscript/1.md:3`)",
      "(manuscript/chapter-01.md:3，「At 23:10」)",
    ),
    "utf8",
  );
  const projectDraftBaselineValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--project-root",
      path.join(root, "examples", "fiction-revision-en"),
      "--draft-baseline",
      projectDraftBaseline,
    ],
    { encoding: "utf8" },
  );
  assert.equal(projectDraftBaselineValidation.status, 0, projectDraftBaselineValidation.stderr);
  assert.match(
    projectDraftBaselineValidation.stdout,
    /  summary: observed=1, review_rows=1 \(keep=1, revise=0, move_inferred=0, move_unknown=0\)/,
  );
  assert.match(projectDraftBaselineValidation.stdout, /6 checks, 0 failures/);

  const baselineRoot = path.join(temporaryRoot, "baseline-project");
  await cp(path.join(root, "examples", "fiction-revision-en"), baselineRoot, { recursive: true });
  const baselineManifest = path.join(baselineRoot, ".author-toolkit", "project.json");
  const { current_scope: baselineScope } = JSON.parse(await readFile(baselineManifest, "utf8"));
  const proposal = `.author-toolkit/proposals/${baselineScope.scope_id}-draft-baseline.md`;
  await mkdir(path.dirname(path.join(baselineRoot, proposal)), { recursive: true });
  await writeFile(path.join(baselineRoot, proposal), (await readFile(projectDraftBaseline, "utf8")).replace(
    "# Draft Baseline",
    [
      "# Draft Baseline",
      "- Status: proposed",
      `- Scope ID: ${baselineScope.scope_id}`,
      `- Input versions: ${baselineScope.files.map((file) => `${file.path} sha256:${file.sha256}`).join("; ")}`,
      "- Updated at:",
    ].join("\n"),
  ).replace("The meeting lasts three days.", "The log records 23:10."));
  const publication = spawnSync(process.execPath, [
    ...nodeArgs, path.join(installedSetup, "scripts", "writes.mjs"), "publish-baseline",
    "--manifest", baselineManifest, "--proposal", proposal, "--json",
  ], { encoding: "utf8" });
  assert.equal(publication.status, 0, publication.stderr);
  assert.equal(JSON.parse(publication.stdout).target, "draft-baseline.md");
  assert.match(await readFile(path.join(baselineRoot, "draft-baseline.md"), "utf8"), /^- Status: derived$/m);
  const derivedValidation = spawnSync(process.execPath, [
    ...nodeArgs, path.join(installedSetup, "scripts", "validate.mjs"),
    "--project-root", baselineRoot, "--draft-baseline", "draft-baseline.md",
  ], { encoding: "utf8" });
  assert.equal(derivedValidation.status, 0, derivedValidation.stderr);

  const warningDraftBaseline = path.join(temporaryRoot, "warning-draft-baseline.md");
  await writeFile(
    warningDraftBaseline,
    (await readFile(draftBaseline, "utf8")).replace(
      "| O-001 | — | — | keep | — |",
      "| O-001 | The meeting lasts two days. | `manuscript/1.md:3` | revise | The meeting lasts three days. |",
    ),
    "utf8",
  );
  const warningDraftBaselineValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--draft-baseline",
      warningDraftBaseline,
    ],
    { encoding: "utf8" },
  );
  assert.equal(warningDraftBaselineValidation.status, 0, warningDraftBaselineValidation.stderr);
  assert.match(
    warningDraftBaselineValidation.stdout,
    /  summary: observed=1, review_rows=1 \(keep=0, revise=1, move_inferred=0, move_unknown=0\)/,
  );
  assert.match(
    warningDraftBaselineValidation.stdout,
    /  warning: \/Source-fidelity review\/0\/support revise row for O-001 cites only bare path-and-line citation\(s\) without explanatory rationale or verbatim quotation/,
  );

  const zhCrossClauseDraftBaseline = path.join(temporaryRoot, "zh-cross-clause-draft-baseline.md");
  await writeFile(zhCrossClauseDraftBaseline, `# Draft Baseline

## Observed in the text

### Premise and current conflict

- [O-001] 潮汐声音馆在二十三点十分弄丢了十二年的声音。（\`manuscript/chapter-01.md:3\`）
- [O-002] 绿色复制灯停在 03:17:42，显示器上二〇一四年以后的每个文件都变成了灰色。（\`manuscript/chapter-01.md:5\`）

### Principal characters and current choices

### Current arc trends

### World facts and timeline constraints

### Chapter order and manuscript events

## Inferred from the text

| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |
|---|---|---|---|---|

## Unknown or unwritten

| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |
|---|---|---|---|

## Source-fidelity review

| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |
|---|---|---|---|---|
| O-001 | — | — | keep | — |
| O-002 | 第3行写到了绿色复制灯停在 03:17:42。 | 所引 manuscript/chapter-01.md:3 只支持「二十三点十分」与「十二年的声音」；「绿色复制灯」仅见于 manuscript/chapter-01.md:5「绿色复制灯停在 03:17:42」 | revise | 绿色复制灯停在 03:17:42，显示器上二〇一四年以后的每个文件都变成了灰色。 |
`, "utf8");
  const zhCrossClauseValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--project-root",
      path.join(root, "examples", "fiction-revision-zh"),
      "--draft-baseline",
      zhCrossClauseDraftBaseline,
    ],
    { encoding: "utf8" },
  );
  assert.equal(zhCrossClauseValidation.status, 0, zhCrossClauseValidation.stderr);
  assert.match(
    zhCrossClauseValidation.stdout,
    /  summary: observed=2, review_rows=2 \(keep=1, revise=1, move_inferred=0, move_unknown=0\)/,
  );
  assert.doesNotMatch(zhCrossClauseValidation.stdout, /  warning:/);
  assert.match(zhCrossClauseValidation.stdout, /6 checks, 0 failures/);

  const zhM94M96DraftBaseline = path.join(temporaryRoot, "zh-m94-m96-draft-baseline.md");
  await writeFile(zhM94M96DraftBaseline, `# Draft Baseline

## Observed in the text

### Premise and current conflict

- [O-001] 硬盘对话框提示 \`manuscript/chapter-01.md:11\`「目录索引不可用。源介质可能已损坏。」
- [O-002] 潮汐声音馆在“二十三点十分”弄丢了十二年的声音。（\`manuscript/chapter-01.md:3\`）

### Principal characters and current choices

### Stated feelings and observed shifts

### World facts and timeline constraints

### Chapter order and manuscript events

## Inferred from the text

| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |
|---|---|---|---|---|

## Unknown or unwritten

| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |
|---|---|---|---|

## Source-fidelity review

| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |
|---|---|---|---|---|
| O-001 | 硬盘提示文件已永久删除。 | \`manuscript/chapter-01.md:11\` 原文为「目录索引不可用。源介质可能已损坏。」。 | revise | 硬盘对话框提示 \`manuscript/chapter-01.md:11\`「目录索引不可用。源介质可能已损坏。」 |
| O-002 | — | — | keep | — |
`, "utf8");
  const zhM94M96Validation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--project-root",
      path.join(root, "examples", "fiction-revision-zh"),
      "--draft-baseline",
      zhM94M96DraftBaseline,
    ],
    { encoding: "utf8" },
  );
  assert.equal(zhM94M96Validation.status, 0, zhM94M96Validation.stderr);
  assert.match(
    zhM94M96Validation.stdout,
    /  summary: observed=2, review_rows=2 \(keep=1, revise=1, move_inferred=0, move_unknown=0\)/,
  );
  assert.match(
    zhM94M96Validation.stdout,
    /  warning: \/Observed in the text\/\d+ baseline line \d+: Observed assertion quotes "二十三点十分" verbatim from cited manuscript line\(s\)/,
  );
  assert.match(zhM94M96Validation.stdout, /6 checks, 0 failures/);

  const projection = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "read.mjs"),
      "--project-root",
      path.join(root, "examples", "fiction-revision-zh"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(projection.status, 0, projection.stderr);
  assert.equal(JSON.parse(projection.stdout).pending_action.artifact_count, 1);

  const intakeInventory = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "intake-inventory.mjs"),
      "--json",
      "--project-root",
      path.join(root, "examples", "fiction-revision-zh"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(intakeInventory.status, 0, intakeInventory.stderr);
  const inventory = JSON.parse(intakeInventory.stdout);
  const scopedManifest = JSON.parse(await readFile(
    path.join(root, "examples", "fiction-revision-zh", ".author-toolkit", "project.json"),
    "utf8",
  ));
  assert.equal(inventory.files.length, scopedManifest.current_scope.files.length);
  assert.deepEqual(
    inventory.files.map((file) => file.sha256).sort(),
    scopedManifest.current_scope.files.map((file) => file.sha256).sort(),
  );
  assert.ok(inventory.files.every((file) => Number.isSafeInteger(file.characters)));
  assert.ok(inventory.files.every((file) =>
    Number.isSafeInteger(file.lines) &&
    Number.isSafeInteger(file.paragraphs) &&
    file.quartiles &&
    ["p25_line", "p50_line", "p75_line"].every((key) => file.quartiles[key] === null || Number.isSafeInteger(file.quartiles[key]))
  ));

  const indexInspection = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "writes.mjs"),
      "check-index",
      "--manifest",
      path.join(root, "examples", "fiction-revision-zh", ".author-toolkit", "project.json"),
      "--explain",
    ],
    { encoding: "utf8" },
  );
  assert.equal(indexInspection.status, 0, indexInspection.stderr);
  assert.equal(JSON.parse(indexInspection.stdout).valid, true);

  const doctor = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "doctor.mjs"),
      "--require-sibling",
      "author-project",
    ],
    { encoding: "utf8" },
  );
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.match(doctor.stdout, /^Setup payload: \d+ files \(\d+ references, 28 CLIs\); digest [a-f\d]{8}\n/);
  assert.match(doctor.stdout, /Payload failures: 0\nSibling author-project: 7 required files\nSibling author-project failures: 0\nProject entry check: skipped \(no --project-root\)/);
  assert.doesNotMatch(doctor.stdout, /Project entry failures:/);
  assert.doesNotMatch(doctor.stdout, /AGENTS\.md/);

  const newProject = path.join(temporaryRoot, "new-project");
  const reportBegin = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "setup-report.mjs"),
      "begin",
      "--project-root",
      newProject,
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(reportBegin.status, 0, reportBegin.stderr);
  const reportStart = JSON.parse(reportBegin.stdout);
  assert.equal(reportStart.project_branch, "new");
  assert.equal(reportStart.terminology_preset, "setup-report");
  assert.equal(reportStart.terminology, undefined);
  const reportStore = reportStart.report_store;
  const reportCapture = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "setup-report.mjs"),
      "capture",
      "--report-store",
      reportStore,
      "--kind",
      "doctor",
      "--",
      "--require-sibling",
      "author-project",
    ],
    { encoding: "utf8" },
  );
  assert.equal(reportCapture.status, 0, reportCapture.stderr);
  assert.equal(JSON.parse(reportCapture.stdout).valid, true);

  const scaffolding = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "setup-report.mjs"),
      "capture",
      "--report-store",
      reportStore,
      "--kind",
      "scaffold",
      "--",
      "--project-root",
      newProject,
      "--language",
      "zh-CN",
      "--title",
      "安装测试",
      "--created-at",
      "2026-11-16T00:00:00Z",
    ],
    { encoding: "utf8" },
  );
  assert.equal(scaffolding.status, 0, scaffolding.stderr);
  const scaffolded = JSON.parse(scaffolding.stdout);
  assert.equal(scaffolded.valid, true);
  assert.equal(scaffolded.validation.valid, true);
  assert.equal(scaffolded.language, "zh-CN");

  const installedEntryCapture = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "setup-report.mjs"),
      "capture",
      "--report-store",
      reportStore,
      "--kind",
      "entry-files",
      "--",
      "--project-root",
      newProject,
    ],
    { encoding: "utf8" },
  );
  assert.equal(installedEntryCapture.status, 0, installedEntryCapture.stderr);
  const installedCheckCapture = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "setup-report.mjs"),
      "capture",
      "--report-store",
      reportStore,
      "--kind",
      "check",
      "--",
      "--project-root",
      newProject,
      "--diagnose",
    ],
    { encoding: "utf8" },
  );
  assert.equal(installedCheckCapture.status, 0, installedCheckCapture.stderr);
  const installedReport = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "setup-report.mjs"), "render", "--report-store", reportStore],
    { encoding: "utf8" },
  );
  assert.equal(installedReport.status, 0, installedReport.stderr);
  assert.match(installedReport.stdout, /## Installation payload\n/);
  assert.match(installedReport.stdout, /- Initial doctor payload: \d+ files \(\d+ references, 28 CLIs\); digest [a-f\d]{8}; payload failures: 0/);
  assert.match(installedReport.stdout, /- Final diagnostic-check payload: \d+ files \(\d+ references, 28 CLIs\); digest [a-f\d]{8}; payload failures: 0/);
  assert.match(installedReport.stdout, /Language: zh-CN/);
  assert.match(installedReport.stdout, /Current scope hashes: not applicable/);
  assert.match(installedReport.stdout, /Setup readiness: ready/);
  await assert.rejects(readFile(reportStore, "utf8"), { code: "ENOENT" });

  await writeFile(path.join(newProject, "manuscript", "chapter-01.md"), "安装版范围记录。\n");
  const newProjectManifest = path.join(newProject, ".author-toolkit", "project.json");
  const scopeProposal = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "record-scope.mjs"),
      "--json",
      "--manifest",
      newProjectManifest,
      "--scope-id",
      "scope-installation",
      "--description",
      "Installed CLI scope.",
      "--status",
      "proposed",
      "--file",
      "manuscript/chapter-01.md",
      "--created-at",
      "2026-11-16T01:00:00Z",
    ],
    { encoding: "utf8" },
  );
  assert.equal(scopeProposal.status, 0, scopeProposal.stderr);
  assert.equal(JSON.parse(scopeProposal.stdout).current_scope.status, "proposed");
  const scopeConfirmation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "record-scope.mjs"),
      "--manifest",
      newProjectManifest,
      "--scope-id",
      "scope-installation",
      "--confirm",
      "--updated-at",
      "2026-11-16T02:00:00Z",
    ],
    { encoding: "utf8" },
  );
  assert.equal(scopeConfirmation.status, 0, scopeConfirmation.stderr);
  assert.equal(JSON.parse(scopeConfirmation.stdout).current_scope.status, "confirmed");

  const tmpSessionNote = path.join(newProject, ".author-toolkit", ".tmp", "session-note.md");
  await mkdir(path.dirname(tmpSessionNote), { recursive: true });
  await writeFile(
    tmpSessionNote,
    "# Session Note\n\n- Operation: intake\n- Active plan: none\n- Work performed: Confirmed scope.\n- Author decisions: Scope confirmed.\n- Artifacts:\n  - Reports: none\n  - Backups: none\n- Open questions: none\n- Stale propagation: none\n- Next action: Run draft-baseline.\n",
    "utf8",
  );
  const pendingWithNote = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "set-pending.mjs"),
      "--json",
      "--project-root",
      newProject,
      "--operation",
      "intake",
      "--status",
      "awaiting_author",
      "--scope-id",
      "scope-installation",
      "--reason",
      "Scope confirmed; proceed to draft-baseline.",
      "--updated-at",
      "2026-11-16T02:05:00Z",
      "--session-note-file",
      ".author-toolkit/.tmp/session-note.md",
      "--cleanup-inputs",
      "--digest",
    ],
    { encoding: "utf8" },
  );
  assert.equal(pendingWithNote.status, 0, pendingWithNote.stderr);
  const pendingWithNoteResult = JSON.parse(pendingWithNote.stdout);
  assert.equal(pendingWithNoteResult.session_note.path, "sessions/2026-11-16T020500Z_intake.md");
  assert.deepEqual(pendingWithNoteResult.cleaned_inputs, [".author-toolkit/.tmp/session-note.md"]);
  assert.equal(pendingWithNoteResult.digest.refreshed, true);

  const pendingWithStdinNote = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "set-pending.mjs"),
      "--project-root",
      newProject,
      "--operation",
      "intake",
      "--status",
      "awaiting_author",
      "--scope-id",
      "scope-installation",
      "--reason",
      "Stdin session note smoke test.",
      "--updated-at",
      "2026-11-16T02:06:00Z",
      "--session-note-stdin",
      "--digest",
    ],
    {
      encoding: "utf8",
      input: "# Session Note\n\n- Operation: intake\n- Active plan: none\n- Work performed: Verified stdin note.\n- Author decisions: Scope confirmed.\n- Artifacts:\n  - Reports: none\n  - Backups: none\n- Open questions: none\n- Stale propagation: none\n- Next action: Run draft-baseline.\n",
    },
  );
  assert.equal(pendingWithStdinNote.status, 0, pendingWithStdinNote.stderr);
  const pendingWithStdinResult = JSON.parse(pendingWithStdinNote.stdout);
  assert.equal(pendingWithStdinResult.session_note.path, "sessions/2026-11-16T020600Z_intake.md");
  assert.equal(pendingWithStdinResult.digest.refreshed, true);

  const pendingWithTmpArtifact = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "set-pending.mjs"),
      "--project-root",
      newProject,
      "--operation",
      "draft-baseline",
      "--status",
      "awaiting_author",
      "--scope-id",
      "scope-installation",
      "--reason",
      "Must reject ephemeral tmp artifact.",
      "--artifact",
      ".author-toolkit/.tmp/staging.md",
      "--updated-at",
      "2026-11-16T02:07:00Z",
    ],
    { encoding: "utf8" },
  );
  assert.equal(pendingWithTmpArtifact.status, 1, pendingWithTmpArtifact.stdout);
  assert.match(
    pendingWithTmpArtifact.stderr,
    /pending artifact path must reference a persistent project file outside \.author-toolkit\/\.tmp\//,
  );
  const manifestAfterRejectedPending = JSON.parse(await readFile(newProjectManifest, "utf8"));
  assert.equal(manifestAfterRejectedPending.pending_action.reason, "Stdin session note smoke test.");

  const baselineApproval = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "writes.mjs"),
      "record-approval",
      "--manifest",
      newProjectManifest,
      "--approval-id",
      "EDIT-001",
      "--type",
      "edit",
      "--operation",
      "draft-baseline",
      "--scope-id",
      "scope-installation",
      "--path",
      "draft-baseline.md",
      "--reason",
      "Author approved creating draft-baseline.md; action=create; input_sha256=null.",
      "--updated-at",
      "2026-11-16T02:10:00Z",
    ],
    { encoding: "utf8" },
  );
  assert.equal(baselineApproval.status, 0, baselineApproval.stderr);

  const tmpBaselineContent = path.join(newProject, ".author-toolkit", ".tmp", "draft-baseline-content.md");
  const tmpBaselineBatch = path.join(newProject, ".author-toolkit", ".tmp", "draft-baseline-batch.json");
  await writeFile(tmpBaselineContent, "# Draft Baseline\n\nConfirmed smoke baseline.\n", "utf8");
  await writeFile(
    tmpBaselineBatch,
    JSON.stringify({
      files: [
        {
          path: "draft-baseline.md",
          action: "create",
          input_sha256: null,
          content_file: ".author-toolkit/.tmp/draft-baseline-content.md",
        },
      ],
    }),
    "utf8",
  );
  const baselineBackup = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "writes.mjs"),
      "record-backup",
      "--manifest",
      newProjectManifest,
      "--operation",
      "draft-baseline",
      "--scope-id",
      "scope-installation",
      "--approval-id",
      "EDIT-001",
      "--batch",
      ".author-toolkit/.tmp/draft-baseline-batch.json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(baselineBackup.status, 0, baselineBackup.stderr);
  const baselineWrite = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "writes.mjs"),
      "complete-write",
      "--manifest",
      newProjectManifest,
      "--operation",
      "draft-baseline",
      "--scope-id",
      "scope-installation",
      "--approval-id",
      "EDIT-001",
      "--batch",
      ".author-toolkit/.tmp/draft-baseline-batch.json",
      "--recorded-at",
      "2026-11-16T02:15:00Z",
      "--cleanup-inputs",
      "--verify",
    ],
    { encoding: "utf8" },
  );
  assert.equal(baselineWrite.status, 0, baselineWrite.stderr);
  const baselineWriteResult = JSON.parse(baselineWrite.stdout);
  assert.equal(baselineWriteResult.verification.valid, true);
  assert.equal(baselineWriteResult.verification.validation.valid, true);
  assert.equal(baselineWriteResult.verification.execution_gate.valid, true);
  assert.equal(baselineWriteResult.verification.execution_gate.unverified_count, 0);
  assert.deepEqual(baselineWriteResult.cleaned_inputs.sort(), [
    ".author-toolkit/.tmp/draft-baseline-batch.json",
    ".author-toolkit/.tmp/draft-baseline-content.md",
  ]);

  const tmpDiagBody = path.join(newProject, ".author-toolkit", ".tmp", "diag-body.md");
  const tmpDiagEnvelope = path.join(newProject, ".author-toolkit", ".tmp", "diag-envelope.json");
  await writeFile(tmpDiagBody, "# Diagnostics\n\n## Language coverage\n\nfull (zh-CN)\n", "utf8");
  await writeFile(
    tmpDiagEnvelope,
    JSON.stringify({
      audit: "diagnostics",
      skill: { name: "author-review" },
      engine: {
        name: "conversational",
        version: "unknown",
        degraded: false,
        notes: "operation_coverage=full; subchecks=scene-causality; Language coverage: full (zh-CN).",
      },
    }),
    "utf8",
  );
  const scaffoldRecordFindings = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "scaffold-report.mjs"),
      "--manifest",
      newProjectManifest,
      "--output-dir",
      "reports/diagnostics",
      "--body",
      tmpDiagBody,
      "--envelope",
      tmpDiagEnvelope,
      "--created-at",
      "2026-11-16T02:20:00Z",
      "--preset",
      "diagnostics",
      "--scope-id",
      "scope-installation",
      "--dependency",
      "draft-baseline.md",
      "--record-findings",
      "--cleanup-inputs",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(scaffoldRecordFindings.status, 0, scaffoldRecordFindings.stderr);
  const scaffoldRecordResult = JSON.parse(scaffoldRecordFindings.stdout);
  assert.equal(scaffoldRecordResult.path, "reports/diagnostics/2026-11-16T022000Z_diagnostics.md");
  assert.deepEqual(scaffoldRecordResult.record_findings.audit_runs.inserted, [
    "reports/diagnostics/2026-11-16T022000Z_diagnostics.md",
  ]);
  assert.deepEqual(scaffoldRecordResult.cleaned_inputs.sort(), [
    ".author-toolkit/.tmp/diag-body.md",
    ".author-toolkit/.tmp/diag-envelope.json",
  ]);

  const project = path.join(temporaryRoot, "writing-project");
  await cp(path.join(root, "examples", "fiction-revision-zh"), project, { recursive: true });
  await cp(path.join(installedSetup, "assets", "AGENTS.md"), path.join(project, "AGENTS.md"));
  await rm(path.join(project, "CLAUDE.md"), { force: true });
  await symlink("AGENTS.md", path.join(project, "CLAUDE.md"));

  const initialization = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "initialize.mjs"),
      "--project-root",
      project,
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(initialization.status, 0, initialization.stderr);
  const initialized = JSON.parse(initialization.stdout);
  assert.equal(initialized.schema_valid, true);
  assert.equal(initialized.projection.verification, "validated");
  assert.equal(initialized.backup_index.status, "preserved");

  const preflight = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "preflight.mjs"),
      "--project-root",
      project,
      "--digest",
    ],
    { encoding: "utf8" },
  );
  assert.equal(preflight.status, 0, preflight.stderr);
  assert.match(preflight.stdout, /Payload failures: 0\nEntry files: pass/);
  assert.match(preflight.stdout, /Blocking project validation: 5 checks, 0 failures/);
  assert.match(preflight.stdout, /Navigation cache: refreshed PROJECT_STATE.md; snapshot only/);
  assert.match(preflight.stdout, /Preflight: passed/);

  const check = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "check.mjs"), "--project-root", project],
    { encoding: "utf8" },
  );
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stdout, preflight.stdout.replace("Navigation cache: refreshed PROJECT_STATE.md; snapshot only", "Navigation cache: reusable snapshot only; recorded next action remains unevaluated"));

  const startup = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "check.mjs"), "--project-root", project, "--digest", "--json"],
    { encoding: "utf8" },
  );
  assert.equal(startup.status, 0, startup.stderr);
  const startupResult = JSON.parse(startup.stdout);
  assert.equal(startupResult.valid, true);
  assert.deepEqual(startupResult.projection.current_scope.files, initialized.projection.current_scope.files);
  assert.deepEqual(startupResult.projection.paths, initialized.projection.paths);
  assert.equal(startupResult.digest.refreshed, true);
  assert.equal(startupResult.navigation_cache.reusable, true);

  const fullProject = path.join(temporaryRoot, "full-project");
  await createEvidenceFixture(
    path.join(root, "examples", "fiction-revision-en"),
    path.join(installedSetup, "assets"),
    fullProject,
  );
  const full = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "check.mjs"), "--project-root", fullProject, "--full", "--json"],
    { encoding: "utf8" },
  );
  assert.equal(full.status, 0, full.stderr);
  const fullResult = JSON.parse(full.stdout);
  assert.equal(fullResult.valid, true);
  assert.equal(fullResult.execution_gate.valid, true);
  assert.equal(fullResult.evidence.valid, true);
  assert.equal(fullResult.evidence.selection.review_jobs, 3);
  assert.equal(fullResult.evidence.checks.length, 15);

  const coverageEntry = path.join(fullProject, ".author-toolkit", "coverage-entry.json");
  await writeFile(coverageEntry, JSON.stringify({
    operation: "current-scope-review",
    units: ["intent", "standards", "fresh"].map((perspective) => ({
      unit_id: `unit-${perspective}-r2`,
      path: `reports/coverage/unit-${perspective}-r2.json`,
    })),
    synthesis_report: "reports/current-scope-review/fresh-r2.md",
    synthesis_coverage: "full",
  }));
  const coverage = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "coverage-index.mjs"),
      "--manifest",
      path.join(fullProject, ".author-toolkit", "project.json"),
      "--entry",
      ".author-toolkit/coverage-entry.json",
      "--updated-at",
      "2026-11-15T04:00:00Z",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(coverage.status, 0, coverage.stderr);
  assert.equal(JSON.parse(coverage.stdout).unit_count, 3);

  const scaffoldedUnit = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "coverage-index.mjs"),
      "--manifest",
      path.join(fullProject, ".author-toolkit", "project.json"),
      "--scaffold-unit",
      "--source-report",
      "reports/current-scope-review/fresh-r2.md",
      "--unit-id",
      "unit-fresh-smoke",
      "--unit-out",
      "reports/coverage/unit-fresh-smoke.json",
      "--subcheck",
      "fresh-reader",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(scaffoldedUnit.status, 0, scaffoldedUnit.stderr);
  const scaffoldedUnitResult = JSON.parse(scaffoldedUnit.stdout);
  assert.equal(scaffoldedUnitResult.path, "reports/coverage/unit-fresh-smoke.json");
  assert.equal(scaffoldedUnitResult.operation, "current-scope-review");
  assert.deepEqual(scaffoldedUnitResult.subchecks, ["fresh-reader"]);

  const evidenceDigest = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "project-digest.mjs"),
      "--project-root",
      fullProject,
    ],
    { encoding: "utf8" },
  );
  assert.equal(evidenceDigest.status, 0, evidenceDigest.stderr);
  const evidenceCache = await readFile(path.join(fullProject, "PROJECT_STATE.md"), "utf8");
  assert.match(evidenceCache, /Synthesis \(`current-scope-review`\): `reports\/current-scope-review\/fresh-r2.md` \(full\)/);
  assert.match(evidenceCache, /`current-scope`\/`intent` `\.author-toolkit\/reviews\/review-intent-r2.json`/);

  const diagnosisProject = path.join(temporaryRoot, "diagnosis-project");
  await cp(project, diagnosisProject, { recursive: true });
  const projectManifestPath = path.join(diagnosisProject, ".author-toolkit", "project.json");
  const projectManifest = JSON.parse(await readFile(projectManifestPath, "utf8"));
  const projectTrackerPath = path.join(diagnosisProject, projectManifest.paths.audit_tracker);
  await writeFile(
    projectTrackerPath,
    (await readFile(projectTrackerPath, "utf8")).replace(
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|",
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|\n| PLAN-001 | plan | revision-plan | scope-example-revision | `manuscript/chapter-01.md` | approved | Exact test batch. | 2026-11-11T00:00:00Z |",
    ),
  );
  const projectIndexPath = path.join(diagnosisProject, projectManifest.paths.backups, "index.json");
  const projectIndex = JSON.parse(await readFile(projectIndexPath, "utf8"));
  projectIndex.backups.push({
    backup_id: "backup-plan-001",
    approval_id: "PLAN-001",
    operation: "draft-baseline",
    scope_id: "scope-example-revision",
    input_hashes: {},
  });
  await writeFile(projectIndexPath, JSON.stringify(projectIndex));
  const diagnosisInitialization = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "initialize.mjs"),
      "--project-root",
      diagnosisProject,
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(diagnosisInitialization.status, 3, diagnosisInitialization.stderr);
  const diagnosisInitialized = JSON.parse(diagnosisInitialization.stdout);
  assert.equal(diagnosisInitialized.valid, false);
  assert.equal(diagnosisInitialized.schema_valid, true);
  assert.equal(diagnosisInitialized.projection.verification, "recorded_unverified");

  const diagnosis = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "preflight.mjs"),
      "--project-root",
      diagnosisProject,
      "--diagnose",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(diagnosis.status, 1, diagnosis.stderr);
  const diagnosed = JSON.parse(diagnosis.stdout);
  assert.equal(diagnosed.diagnosis.projection.verification, "recorded_unverified");
  assert.deepEqual(diagnosed.diagnosis.current_hashes, {
    verified: true,
    matched: projectManifest.current_scope.files.length,
    total: projectManifest.current_scope.files.length,
  });
  assert.deepEqual(diagnosed.diagnosis.backup_index.records[0].differences, [
    { field: "operation", backup: "draft-baseline", approval: "revision-plan" },
  ]);
  assert.equal(diagnosed.diagnosis.backup_index.records[0].approval.type, "plan");
  assert.equal(diagnosed.diagnosis.backup_index.records[0].diagnosis.code, "non_write_approval");
  assert.equal(diagnosed.diagnosis.execution_recovery.read_only, true);
  assert.equal(diagnosed.diagnosis.execution_recovery.status, "unavailable");
  assert.equal(diagnosed.diagnosis.execution_recovery.current_draft_revision_convergence, "not_established");
  assert.deepEqual(diagnosed.diagnosis.temp_files, {
    read_only: true,
    directory: ".author-toolkit/.tmp",
    count: 0,
    paths: [],
  });

  const diagnosisText = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "preflight.mjs"),
      "--project-root",
      diagnosisProject,
      "--diagnose",
    ],
    { encoding: "utf8" },
  );
  assert.equal(diagnosisText.status, 1, diagnosisText.stderr);
  assert.match(diagnosisText.stdout, /Blocking error: executions:/);
  assert.match(diagnosisText.stdout, /Non-blocking unverified approvals: 0; 0\/0 execution receipts verified/);

  const rangeProject = path.join(temporaryRoot, "range-project");
  await mkdir(path.join(rangeProject, "manuscript"), { recursive: true });
  await writeFile(path.join(rangeProject, "manuscript", "1.md"), "温暖与热带\n", "utf8");
  const range = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "range.mjs"),
      "--project-root",
      rangeProject,
      "manuscript/1.md:1:3-4",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(range.status, 0, range.stderr);
  assert.equal(JSON.parse(range.stdout).text, "与热");

  const scaffoldProject = path.join(temporaryRoot, "scaffold-project");
  await mkdir(path.join(scaffoldProject, ".author-toolkit"), { recursive: true });
  await mkdir(path.join(scaffoldProject, "reports"), { recursive: true });
  await writeFile(
    path.join(scaffoldProject, ".author-toolkit", "project.json"),
    await readFile(path.join(root, "examples", "fiction-revision-en", ".author-toolkit", "project.json"), "utf8"),
  );
  await cp(
    path.join(root, "examples", "fiction-revision-en", "audit-tracker.md"),
    path.join(scaffoldProject, "audit-tracker.md"),
  );
  const draft = JSON.stringify({
    body: "# Report\n\n## Language coverage\n\nfull\n\n## Review coverage\n\nChapter 1\n",
    engine: { notes: "scope_id=scope-example-revision; review_mode=current-scope; subchecks=standards; reviewer=job-1; unit=chapter-01; context_source=isolated; operation_coverage=full; coverage=full" },
    findings: [],
  });
  const staging = spawnSync(process.execPath, [
    ...nodeArgs, path.join(installedSetup, "scripts", "stage-review.mjs"), "--project-root", scaffoldProject,
  ], { input: draft, encoding: "utf8" });
  assert.equal(staging.status, 0, staging.stderr);
  const staged = JSON.parse(staging.stdout);
  const draftSha256 = createHash("sha256").update(draft).digest("hex");
  assert.equal(staged.sha256, draftSha256);
  assert.equal(staged.finding_count, 0);
  const [scaffoldBody, scaffoldEnvelope, reviewDraft, reviewDispositions] =
    [staged.body_path, staged.envelope_path, staged.path, staged.dispositions_path].map((file) => path.join(scaffoldProject, file));
  await writeFile(reviewDispositions, "[]");
  await writeFile(scaffoldBody, "# Report\n\n## Language coverage\n\nfull\n", "utf8");
  await writeFile(scaffoldEnvelope, JSON.stringify({
    report_id: "SCAFFOLD-DEPLOYMENT-001",
    audit: "scaffold-deployment",
    created_at: "2026-11-15T00:00:00Z",
    skill: { name: "author-review" },
    engine: {
      name: "conversational",
      version: "unknown",
      degraded: false,
      notes: "operation_coverage=full; Language coverage: full (en)",
    },
  }), "utf8");
  const scaffold = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "scaffold-report.mjs"),
      "--manifest",
      path.join(scaffoldProject, ".author-toolkit", "project.json"),
      "--output",
      "reports/current-scope-review/scaffold.md",
      "--body",
      scaffoldBody,
      "--envelope",
      scaffoldEnvelope,
      "--review-draft", reviewDraft,
      "--review-draft-sha256", staged.sha256,
      "--review-draft-count", String(staged.finding_count),
      "--review-dispositions", reviewDispositions,
      "--preset",
      "current-scope-review",
      "--scope-id",
      "scope-example-revision",
      "--input",
      "manuscript/chapter-01.md",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(scaffold.status, 0, scaffold.stderr);
  assert.equal(JSON.parse(scaffold.stdout).finding_count, 0);
  assert.deepEqual(JSON.parse(scaffold.stdout).review_draft, { sha256: draftSha256, finding_count: 0 });
  const scaffoldedReport = await readFile(path.join(scaffoldProject, "reports/current-scope-review/scaffold.md"), "utf8");
  assert.match(scaffoldedReport, /"skill": \{\n\s+"name": "author-review",\n\s+"version": "3\.2\.0"\n\s+\}/);
  assert.match(scaffoldedReport, /"findings": \[\]/);
  assert.match(scaffoldedReport, /## Review reconciliation\n\nNo reviewer observations\./);
  const scaffoldValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--report",
      path.join(scaffoldProject, "reports/current-scope-review/scaffold.md"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(scaffoldValidation.status, 0, scaffoldValidation.stderr);

  const briefTracker = (await readFile(path.join(scaffoldProject, "audit-tracker.md"), "utf8"))
    .replaceAll("reports/structure/2026-01-17_structure.md", "reports/current-scope-review/scaffold.md")
    .replace("| STRUCT-004 | structure | story-structure-audit | `manuscript/chapter-01.md`, chapter 1 | open |", "| STRUCT-004 | current-scope-review | author-review-standards | `manuscript/chapter-01.md`, chapter 1 | resolved |")
    .replace("| STRUCT-004 | current-scope-review | author-review-standards | `manuscript/chapter-01.md`, chapter 1 | resolved | reports/current-scope-review/scaffold.md | 2026-01-17T18:00:00Z | No author decision recorded. |", "| STRUCT-004 | current-scope-review | author-review-standards | `manuscript/chapter-01.md`, chapter 1 | resolved | reports/current-scope-review/scaffold.md | 2026-11-15T00:00:00Z | Author retained the structural choice. |");
  await writeFile(path.join(scaffoldProject, "audit-tracker.md"), briefTracker, "utf8");
  const brief = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "review-brief.mjs"),
      "--project-root",
      scaffoldProject,
      "--updated-at",
      "2026-11-15T00:00:00Z",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(brief.status, 0, brief.stderr);
  assert.equal(JSON.parse(brief.stdout).resolved, 1);
  const briefValidation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "validate.mjs"),
      "--review-brief",
      path.join(scaffoldProject, "reports/review_brief.md"),
      "--tracker",
      path.join(scaffoldProject, "audit-tracker.md"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(briefValidation.status, 0, briefValidation.stderr);

  const terminology = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "terminology.mjs"),
      "--section",
      "Contract values",
    ],
    { encoding: "utf8" },
  );
  assert.equal(terminology.status, 0, terminology.stderr);
  assert.match(terminology.stdout, /^## Contract values\n/);
  assert.doesNotMatch(terminology.stdout, /## Core terms|## Operation identifiers/);

  const setupTerminology = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "terminology.mjs"),
      "--preset",
      "setup-report",
    ],
    { encoding: "utf8" },
  );
  assert.equal(setupTerminology.status, 0, setupTerminology.stderr);
  assert.equal(reportStart.terminology_preset, "setup-report");
  assert.match(setupTerminology.stdout, /^## Core terms\n/);
  assert.doesNotMatch(setupTerminology.stdout, /host_visibility|host command visibility/);
  assert.match(setupTerminology.stdout, /`previous scope`/);
  assert.match(setupTerminology.stdout, /Setup `setup\.installation`/);
  assert.doesNotMatch(setupTerminology.stdout, /`manuscript inventory`|`review coverage`|Coverage `coverage`/);
  assert.doesNotMatch(setupTerminology.stdout, /## Writing rules|## Operation identifiers/);

  const reportingTerminology = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "terminology.mjs"),
      "--preset",
      "reporting",
    ],
    { encoding: "utf8" },
  );
  assert.equal(reportingTerminology.status, 0, reportingTerminology.stderr);
  assert.match(reportingTerminology.stdout, /^## Writing rules\n/);
  assert.match(reportingTerminology.stdout, /## Core terms\n/);
  assert.match(reportingTerminology.stdout, /`finding batch upsert`/);
  assert.match(reportingTerminology.stdout, /Report `engine\.name`/);
  assert.doesNotMatch(reportingTerminology.stdout, /## Operation identifiers/);
  assert.doesNotMatch(reportingTerminology.stdout, /`installation status`|`creation batch`|`execution recovery audit`|`navigation cache`/);

  const reportFindingsTerminology = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "terminology.mjs"),
      "--preset",
      "report-findings",
    ],
    { encoding: "utf8" },
  );
  assert.equal(reportFindingsTerminology.status, 0, reportFindingsTerminology.stderr);
  assert.match(reportFindingsTerminology.stdout, /^## Writing rules\n/);
  assert.match(reportFindingsTerminology.stdout, /## Core terms\n/);
  assert.match(reportFindingsTerminology.stdout, /`finding batch upsert`/);
  assert.match(reportFindingsTerminology.stdout, /Report `engine\.name`/);
  assert.doesNotMatch(reportFindingsTerminology.stdout, /## Operation identifiers/);
  assert.doesNotMatch(
    reportFindingsTerminology.stdout,
    /`review job`|`fresh reader`|`reader-state`|`complete write`|`execution receipt`/,
  );
  assert.ok(reportFindingsTerminology.stdout.length < reportingTerminology.stdout.length * 0.5);

  const markdownSections = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "markdown-sections.mjs"),
      "--file",
      path.join(temporaryRoot, "author-project", "references", "operations.md"),
      "--section",
      "Record scope",
    ],
    { encoding: "utf8" },
  );
  assert.equal(markdownSections.status, 0, markdownSections.stderr);
  assert.match(markdownSections.stdout, /^## Record scope\n/);
  assert.match(markdownSections.stdout, /record-scope\.mjs/);
  assert.doesNotMatch(markdownSections.stdout, /## Set pending/);

  const unknownSection = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "markdown-sections.mjs"),
      "--file",
      path.join(temporaryRoot, "author-project", "references", "operations.md"),
      "--section",
      "Record scopes",
    ],
    { encoding: "utf8" },
  );
  assert.equal(unknownSection.status, 1);
  assert.match(unknownSection.stderr, /closest matches:.*Record scope/);
  assert.match(unknownSection.stderr, /available sections:/);

  for (const sibling of ["revise-draft", "revise-fiction", "fiction-workshop"]) {
    await cp(path.join(root, "skills", sibling), path.join(temporaryRoot, sibling), { recursive: true });
  }
  const siblingDoctor = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "doctor.mjs"),
      "--require-sibling",
      "revise-draft",
    ],
    { encoding: "utf8" },
  );
  assert.equal(siblingDoctor.status, 0, siblingDoctor.stderr);
  assert.match(
    siblingDoctor.stdout,
    /Sibling revise-draft: 5 required files\nSibling revise-draft failures: 0/,
  );
  for (const route of ["revise-draft:diagnostics-cont", "revise-draft:diagnostics-new"]) {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [...nodeArgs, path.join(installedSetup, "scripts", "markdown-sections.mjs"), "--route", route],
      { encoding: "utf8" },
    );
    assert.equal(status, 0, stderr);
    for (const source of [
      "author-project/references/operations.md",
      "fiction-workshop/SKILL.md",
      "setup-author-toolkit/assets/references/workflow-reporting.md",
    ]) {
      assert.ok(stdout.includes(`<!-- source: ${path.resolve(installedSetup, "..", source)} -->`));
    }
    assert.match(stdout, /^## Coverage index$/m);
    assert.doesNotMatch(stdout, /^## Recording finding decisions$/m);
    assert.match(stdout, /^## Editorial Personas$/m);
    assert.match(stdout, /^## Finding Format$/m);
    assert.doesNotMatch(stdout, /^## Session Continuity$|^## Stopping Points$/m);
    assert.match(stdout, /## Diagnostic boundary/);
    assert.match(stdout, /carry current in-scope `open` findings into `revision-plan` automatically/);
    assert.match(stdout, /advance past legacy .*finding queues or next-operation waits/);
    assert.match(stdout, /set-pending --operation characters --status in_progress --session-note-stdin --digest.*Operation: characters/);
    assert.match(stdout, /execute \[4\. Characters\].*same turn/);
    assert.doesNotMatch(stdout, /first `?open`? finding/i);
  }

  for (const name of ["characters-cont", "revision-plan-cont", "chapter-revision-cont", "chapter-revision-new", "post-write-cont"]) {
    const route = `revise-draft:${name}`;
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [...nodeArgs, path.join(installedSetup, "scripts", "markdown-sections.mjs"), "--route", route],
      { cwd: temporaryRoot, encoding: "utf8" },
    );
    assert.equal(status, 0, `${route}: ${stderr}`);
    assert.deepEqual([...stdout.matchAll(/^<!-- source: (.+) -->$/gm)].map((match) => match[1]),
      READING_ROUTES[route].map((entry) => path.resolve(temporaryRoot, entry.path)), route);
    assert.ok(!stdout.includes(path.join(root, "skills")), route);
    if (name.startsWith("chapter-revision-")) {
      assert.match(stdout, /prepare-edit-batch\.mjs --preview --repetitions/);
      assert.ok(stdout.includes(`[Revision write gate](${path.resolve(temporaryRoot, "revise-fiction/references/state-and-findings.md")}#revision-write-gate)`));
      assert.match(stdout, /^## 6\. Chapter revision$/m);
      assert.match(stdout, /^### Editing Workflow$/m);
      assert.equal(stdout.match(/^# Context-fit check$/gm)?.length, 1);
    }
  }

  const baselinePubContRoute = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "markdown-sections.mjs"),
      "--route",
      "revise-draft:baseline-pub-cont",
    ],
    { encoding: "utf8" },
  );
  assert.equal(baselinePubContRoute.status, 0, baselinePubContRoute.stderr);
  assert.ok(
    baselinePubContRoute.stdout.includes(
      `<!-- source: ${path.resolve(installedSetup, "..", "author-project/references/operations.md")} -->`,
    ),
  );
  assert.match(baselinePubContRoute.stdout, /^## Publish baseline$/m);
  assert.match(baselinePubContRoute.stdout, /writes\.mjs publish-baseline --manifest/);
  assert.match(baselinePubContRoute.stdout, /^## Stale propagation$/m);
  assert.doesNotMatch(baselinePubContRoute.stdout, /^## (?:Author approvals|Tracker and approvals|Backup and creation commit|Complete write)$/m);
  assert.doesNotMatch(baselinePubContRoute.stdout, /^## Execution recovery and reconciliation$/m);
  assert.doesNotMatch(baselinePubContRoute.stdout, /writes\.mjs record-execution|writes\.mjs reconcile-executions/);

  const allocation = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "findings.mjs"),
      "next-finding-id",
      "STRUCT",
      "--json",
      "--manifest",
      path.join(project, ".author-toolkit", "project.json"),
      "--count",
      "2",
    ],
    { encoding: "utf8" },
  );
  assert.equal(allocation.status, 0, allocation.stderr);
  assert.deepEqual(JSON.parse(allocation.stdout).ids, ["STRUCT-005", "STRUCT-006"]);

  const digest = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "project-digest.mjs"),
      "--project-root",
      project,
    ],
    { encoding: "utf8" },
  );
  assert.equal(digest.status, 0, digest.stderr);
  assert.equal(digest.stdout, "PROJECT_STATE.md\n");
  const cache = await readFile(path.join(project, "PROJECT_STATE.md"), "utf8");
  assert.ok(cache.trimEnd().split("\n").length <= 50);
  assert.match(cache, /Generated navigation cache/);
  assert.match(cache, /> Regenerate with `author-project status --digest` \(`project-digest\.mjs --project-root <project-root>`\); do not hand-maintain this file\./);
  assert.match(cache, /Generated at: `\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z`/);
  assert.match(cache, /Validation at generation: passed/);
  assert.match(cache, /rerun preflight before reuse/);
  assert.match(cache, /Latest session: `sessions\/2026-01-19T090000Z_structure\.md`/);
  assert.match(cache, /Execution evidence: 0\/0 verified; 0 unverified in scope `scope-example-revision`/);
  assert.match(cache, /Next action: .* \(recorded; strategy gates not evaluated\)/);
  assert.match(cache, /## Targeted follow-up after routine `check --digest`/);
  assert.match(cache, /Status: use `author-project status` for recorded blockers and execution evidence\./);
  assert.match(cache, /Validation: use `author-project validate` for current hashes and missing paths\./);
  assert.doesNotMatch(cache, /backups\/index\.json/);

  const status = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "status.mjs"),
      "--manifest",
      path.join(project, ".author-toolkit", "project.json"),
      "--scope-id",
      "scope-example-revision",
      "--require-execution",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(status.status, 0, status.stderr);
  const statusResult = JSON.parse(status.stdout);
  const execution = statusResult.execution;
  assert.equal(execution.scope_id, "scope-example-revision");
  assert.equal(execution.required, 0);
  assert.equal(execution.unverified_count, 0);
  assert.equal(statusResult.recorded_blockers.stale_finding_count, 0);
  assert.equal(statusResult.recorded_blockers.blocked_pending_action, null);
  assert.equal(statusResult.evidence.operation_specific, "not_evaluated");

  await writeFile(
    path.join(project, projectManifest.paths.audit_tracker),
    (await readFile(path.join(project, projectManifest.paths.audit_tracker), "utf8")).replace(
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|",
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|\n| EDIT-001 | edit | chapter-revision | scope-example-revision | `manuscript/chapter-01.md` | approved | Exact test batch. | 2026-11-11T00:00:00Z |",
    ),
  );
  const strictArguments = [
    "--scope-id",
    "scope-example-revision",
    "--require-execution",
    "--json",
  ];
  const strictStatus = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      path.join(installedSetup, "scripts", "status.mjs"),
      "--manifest",
      path.join(project, ".author-toolkit", "project.json"),
      ...strictArguments,
    ],
    { encoding: "utf8" },
  );
  assert.equal(strictStatus.status, 1);
  assert.equal(JSON.parse(strictStatus.stdout).execution.unverified_count, 1);
  assert.match(strictStatus.stderr, /Execution gate failed: 1 unverified approvals/);

  const ordinaryCheck = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "check.mjs"), "--project-root", project, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(ordinaryCheck.status, 0, ordinaryCheck.stderr);
  assert.equal(JSON.parse(ordinaryCheck.stdout).status.execution.unverified_count, 1);

  const strictCheck = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(installedSetup, "scripts", "check.mjs"), "--project-root", project, ...strictArguments],
    { encoding: "utf8" },
  );
  assert.equal(strictCheck.status, 1, strictCheck.stderr);
  const strictCheckResult = JSON.parse(strictCheck.stdout);
  assert.equal(strictCheckResult.status.execution.unverified, undefined);
  assert.deepEqual(strictCheckResult.status.execution.unverified_by_operation, [
    { operation: "chapter-revision", count: 1, first: "EDIT-001", last: "EDIT-001" },
  ]);
  assert.deepEqual(strictCheckResult.execution_gate, {
    scope_id: "scope-example-revision",
    unverified_count: 1,
    valid: false,
  });
  assert.equal(strictCheckResult.navigation_cache.state, "stale");
  assert.equal(strictCheckResult.navigation_cache.next_action, "withheld");
});

test("workflow commands resolve the installed setup CLIs", async () => {
  const files = await markdownFiles(path.join(root, "skills"));
  for (const file of files) {
    const text = await readFile(path.join(root, "skills", file), "utf8");
    assert.doesNotMatch(text, /<toolkit-root>|manual-checks-only/, file);
  }

  const operations = await readFile(
    path.join(root, "skills", "author-project", "references", "read-operations.md"),
    "utf8",
  );
  assert.match(operations, /node <setup-skill-root>\/scripts\/validate\.mjs --manifest/);
  assert.doesNotMatch(operations, /migrate-v3\.mjs/);
  const reporting = await readFile(path.join(canonicalReferences, "workflow-reporting.md"), "utf8");
  assert.match(reporting, /node <setup-skill-root>\/scripts\/terminology\.mjs --preset report-findings/);
  assert.match(reporting, /node <setup-skill-root>\/scripts\/terminology\.mjs --preset reporting/);
});

test("setup carries a byte-identical copy of every shared reference", async () => {
  const [canonicalFiles, setupFiles] = await Promise.all([
    filesUnder(canonicalReferences),
    filesUnder(setupReferences),
  ]);
  assert.deepEqual(setupFiles, canonicalFiles);
  for (const file of canonicalFiles) {
    const [canonical, deployed] = await Promise.all([
      readFile(path.join(canonicalReferences, file), "utf8"),
      readFile(path.join(setupReferences, file), "utf8"),
    ]);
    assert.equal(deployed, canonical, `${file} matches the canonical shared reference`);
  }
});

test("standalone skills carry byte-identical copies of their local contracts", async () => {
  for (const skill of independentSkills) {
    const [canonical, deployed] = await Promise.all([
      readFile(path.join(canonicalReferences, "finding-schema.json"), "utf8"),
      readFile(path.join(root, "skills", skill, "references", "finding-schema.json"), "utf8"),
    ]);
    assert.equal(deployed, canonical, `${skill} carries finding v1`);
  }
  for (const file of ["context-fit.md"]) {
    const canonical = await readFile(path.join(canonicalReferences, file), "utf8");
    for (const skill of ["fiction-workshop", "prose-mechanics"]) {
      const deployed = await readFile(
        path.join(root, "skills", skill, "references", file),
        "utf8",
      );
      assert.equal(deployed, canonical, `${skill} carries ${file}`);
    }
  }
  for (const file of ["avoid-ai-writing-adapter.md", "avoid-ai-writing-zh-CN.md"]) {
    const [canonical, deployed] = await Promise.all([
      readFile(path.join(canonicalReferences, file), "utf8"),
      readFile(path.join(root, "skills", "prose-mechanics", "references", file), "utf8"),
    ]);
    assert.equal(deployed, canonical, `prose-mechanics carries ${file}`);
  }
});

test("deployable skills do not depend on repository-root references", async () => {
  const files = await markdownFiles(path.join(root, "skills"));
  for (const file of files) {
    const text = await readFile(path.join(root, "skills", file), "utf8");
    assert.doesNotMatch(text, /\.\.\/\.\.\/references\//, file);
    assert.doesNotMatch(text, /\.\.\/\.\.\/\.\.\/references\//, file);
    assert.doesNotMatch(text, /toolkit root's `references\//, file);
    assert.doesNotMatch(text, /installed toolkit's `references\//, file);
    assert.doesNotMatch(text, /工具包根目录的 `references\//, file);
  }
});

test("every installed shared reference named by a skill exists in the setup payload", async () => {
  const [files, payload] = await Promise.all([
    markdownFiles(path.join(root, "skills")),
    filesUnder(setupReferences),
  ]);
  const available = new Set(payload);
  const missing = new Set();
  for (const file of files) {
    const text = await readFile(path.join(root, "skills", file), "utf8");
    assert.doesNotMatch(text, /\.author-toolkit\/references\//, file);
    for (const match of text.matchAll(/<setup-skill-root>\/assets\/references\/([A-Za-z0-9._-]+)/g)) {
      if (!available.has(match[1])) missing.add(`${file}: ${match[1]}`);
    }
  }
  assert.deepEqual([...missing].sort(), []);
});

test("setup repairs agent entries, updates known navigation templates and reports preserved paths", async () => {
  const [setup, existingSetup] = await Promise.all([
    readFile(path.join(root, "skills", "setup-author-toolkit", "SKILL.md"), "utf8"),
    readFile(path.join(root, "skills", "setup-author-toolkit", "assets", "setup", "existing-project.md"), "utf8"),
  ]);

  assert.match(setup, /replaces `<project-root>\/AGENTS\.md` with a regular file containing `assets\/AGENTS\.md`/);
  assert.match(setup, /replaces any existing `CLAUDE\.md` file or symlink/);
  assert.match(setup, /setup-report\.mjs capture --report-store <report-store> --kind entry-files -- --project-root <project-root>/);
  assert.match(setup, /After successful entry-file installation, read `<project-root>\/AGENTS\.md` once; it is the entry contract for the next strategy/);
  assert.match(setup, /Do not rely on the host to inject it automatically/);
  assert.match(setup, /captured doctor, initialize-or-scaffold, entry-file, and final-check JSON/);
  assert.match(setup, /Use its command results rather than another directory listing or metadata check of the entry files or registered directories/);
  assert.match(setup, /checks both agent targets before writing/);
  assert.match(setup, /leaves correct entries unchanged/);
  assert.match(setup, /atomically replaces other regular files or symlinks/);
  assert.match(setup, /If either agent target is a directory or special file, or any operation fails, stop/);
  assert.doesNotMatch(setup, /rm -f AGENTS\.md|ln -s AGENTS\.md/);
  assert.match(setup, /applies to new projects and existing v3\.1 projects/);
  assert.match(existingSetup, /perform step 3's entry-file replacement even if later project-state validation fails/);
  assert.match(existingSetup, /Report a validation failure as a project-state blocker and a requested execution-gate failure as a blocker for evidence-dependent operations/);
  assert.match(existingSetup, /without repeating backup index inspection, repairing history, or inferring a migration/);
  assert.match(setup, /except for the two project-root agent entries and eligible older `START_HERE\.md` templates/);
  assert.match(setup, /`<project-root>\/START_HERE\.md` from `assets\/START_HERE\.md`/);
  assert.match(setup, /`created` means the path was absent/);
  assert.match(setup, /`unchanged` means the file already matched the installed template/);
  assert.match(setup, /`replaced`.*atomically updated a regular file with a single hard link.*raw SHA-256 match to a known older template/);
  assert.match(setup, /`preserved` covers custom or unrecognized content, symlinks, files with multiple hard links, directories/);
  assert.match(setup, /When `start_here\.status` is `preserved`.*kept the existing `START_HERE\.md`.*`AGENTS\.md#routing`.*default reply/);
  assert.match(setup, /these results do not require `START_HERE\.md` to exist or match the installed template/);
  assert.doesNotMatch(setup, /`START_HERE\.md` is create-only/);
  const navigation = await readFile(path.join(root, "skills", "setup-author-toolkit", "assets", "START_HERE.md"), "utf8");
  assert.match(navigation, /`PROJECT_STATE\.md`/);
  assert.match(navigation, /`\.author-toolkit\/project\.json`/);
  const agentLinks = [...navigation.matchAll(/\[([^\]]+)\]\(AGENTS\.md#([^)]+)\)/g)];
  assert.ok(agentLinks.length > 0, "START_HERE.md must link to the project instructions");
  for (const [link, heading, anchor] of agentLinks) {
    assert.equal(anchor, heading.toLowerCase().replaceAll(" ", "-"), link);
    await readMarkdownSections({
      filePath: path.join(root, "skills", "setup-author-toolkit", "assets", "AGENTS.md"),
      sections: [heading],
    });
  }
  assert.doesNotMatch(navigation, /check\.mjs --project-root/);
  assert.ok(navigation.indexOf("- Status check:") < navigation.indexOf("- Current navigation:"));
  assert.match(navigation, /A successful `--digest` refresh creates or replaces the optional `PROJECT_STATE\.md` cache/);
  assert.match(navigation, /Read it only after that refresh or when a later check reports `Navigation cache: reusable snapshot only`/);
  assert.match(navigation, /When the cache is absent, stale, or unchecked, use the bounded command results instead/);
  assert.doesNotMatch(navigation, /\[`PROJECT_STATE\.md`\]\(PROJECT_STATE\.md\)/);
  assert.match(navigation, /Start `ask-author` through your host's skill command or skill picker/);
  assert.doesNotMatch(navigation, /\$ask-author\b/);
});

test("setup reads shared references without deploying them into project state", async () => {
  const [setup, instructions] = await Promise.all([
    readFile(path.join(root, "skills", "setup-author-toolkit", "SKILL.md"), "utf8"),
    readFile(path.join(root, "skills", "setup-author-toolkit", "assets", "AGENTS.md"), "utf8"),
  ]);
  assert.match(setup, /Keep every shared runtime contract in this installed skill's `assets\/references\/` payload/);
  assert.match(setup, /copy shared contracts into the writing project/);
  assert.match(setup, /incomplete toolkit installation/);
  assert.doesNotMatch(setup, /Deploy every file|reference-version-conflict|reference-updates/);
  assert.match(setup, /independent skills do not require setup for standalone use/i);
  assert.match(instructions, /`<setup-skill-root>\/assets\/references\/terminology\.md`/);
  assert.match(instructions, /Do not copy contracts into the writing project/);
});

test("setup uses the authoritative payload inventory and bounded doctor", async () => {
  const [setup, existingSetup, operations, instructions, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills", "setup-author-toolkit", "SKILL.md"), "utf8"),
    readFile(path.join(root, "skills", "setup-author-toolkit", "assets", "setup", "existing-project.md"), "utf8"),
    readFile(path.join(root, "skills", "author-project", "references", "read-operations.md"), "utf8"),
    readFile(path.join(root, "skills", "setup-author-toolkit", "assets", "AGENTS.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);
  for (const text of [operations, instructions]) {
    assert.match(text, /scripts\/doctor\.mjs/);
  }
  for (const text of [setup, operations]) {
    assert.match(text, /assets\/payload-manifest\.json/);
  }
  assert.match(setup, /setup-report\.mjs capture --report-store <report-store> --kind doctor -- --require-sibling author-project/);
  assert.match(setup, /Defer project-entry installation and verification to step 3/);
  assert.doesNotMatch(setup, /scripts\/doctor\.mjs --project-root <project-root>/);
  assert.match(setup, /If either installation check fails, report an incomplete toolkit installation and stop/);
  assert.match(setup, /final installation and project-state verification/);
  assert.match(instructions, /Follow the active strategy's startup check, bounded reading routes, and stable operation gates/);
  assert.doesNotMatch(instructions, /scripts\/check\.mjs --project-root <project-root> --digest --json/);
  assert.match(operations, /at most eight operation groups/);
  assert.match(operations, /Use standalone `validate\.mjs` to diagnose a validation failure/);
  assert.match(operations, /--diagnose/);
  assert.match(operations, /recorded_unverified/);
  assert.match(setup, /setup-report\.mjs capture --report-store <report-store> --kind check -- --project-root <project-root> --diagnose/);
  assert.match(existingSetup, /without rerunning preflight/);
  assert.match(existingSetup, /add `--scope-id <current-scope-id> --require-execution` to that same final diagnostic call/);
  assert.match(setup, /without repeating doctor or preflight/);
  assert.match(existingSetup, /without repeating backup index inspection/);
  assert.match(existingSetup, /--explain` only when the reported inconsistency was not already diagnosed/);
  assert.match(readme, /--project-root <root>/);
  assert.match(readme, /internal CLI modules/);
  assert.match(zhReadme, /--project-root <root>/);
  assert.match(zhReadme, /CLI 内部模块/);
});

test("setup branch references are included in the authoritative payload manifest", async () => {
  const payload = JSON.parse(await readFile(
    path.join(root, "skills", "setup-author-toolkit", "assets", "payload-manifest.json"),
    "utf8",
  ));
  const packageManifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.equal(payload.schema_version, "1.1");
  assert.equal(payload.version, packageManifest.version);
  const paths = new Set(payload.files.map((entry) => entry.path));
  assert.ok(paths.has("assets/setup/existing-project.md"));
  assert.ok(paths.has("assets/setup/new-project.md"));
  assert.ok(paths.has("scripts/scaffold-project.mjs"));
  assert.ok(paths.has("scripts/lib/project-scaffold.mjs"));
  assert.ok(paths.has("scripts/setup-report.mjs"));
  assert.ok(paths.has("scripts/lib/setup-report.mjs"));
  assert.ok(paths.has("scripts/lib/terminology.mjs"));
  assert.ok(paths.has("scripts/markdown-sections.mjs"));
  assert.ok(paths.has("scripts/lib/markdown-sections.mjs"));
  assert.ok(paths.has("scripts/lib/approval-records.mjs"));
  assert.ok(paths.has("scripts/lib/finding-recording.mjs"));
  assert.ok(paths.has("scripts/lib/publish-baseline.mjs"));
  assert.equal(paths.has("scripts/lib/stage-baseline.mjs"), false);
  assert.ok(paths.has("scripts/lib/tmp-cleanup.mjs"));
});

test("setup mechanically prechecks sibling author-project dependencies before either branch", async () => {
  const [setup, newProject] = await Promise.all([
    readFile(path.join(root, "skills", "setup-author-toolkit", "SKILL.md"), "utf8"),
    readFile(
      path.join(root, "skills", "setup-author-toolkit", "assets", "setup", "new-project.md"),
      "utf8",
    ),
  ]);
  assert.match(setup, /--kind doctor -- --require-sibling author-project/);
  assert.match(setup, /If either installation check fails/);
  assert.match(setup, /this check creates no project files/);
  assert.doesNotMatch(newProject, /Before step 1, verify|If any file is missing/);
});

test("shared workflows resolve installed setup references without project deployment", async () => {
  const callers = [
    "ask-author",
    "author-handoff",
    "author-review",
    "write-fiction",
    "revise-fiction",
    "revise-draft",
    "revise-increment",
    "revise-request",
  ];
  const [operations, draftRouting, ...entries] = await Promise.all([
    readFile(path.join(root, "skills", "author-project", "references", "read-operations.md"), "utf8"),
    readFile(path.join(root, "skills", "revise-draft", "references", "stage-gates.md"), "utf8"),
    ...callers.map((skill) => readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8")),
  ]);

  assert.match(operations, /read shared runtime contracts directly from its `assets\/references\/` payload/);
  assert.match(operations, /Run the installed doctor before each `read`, `validate`, or `status` operation/);
  assert.match(operations, /incomplete toolkit installation/);
  assert.doesNotMatch(operations, /compare every packaged file|missing project-relative paths|reference-version-conflict/);

  for (const [index, text] of entries.entries()) {
    assert.match(text, /resolve `<setup-skill-root>` as `\.\.\/setup-author-toolkit` relative to this skill's installed directory/i, callers[index]);
    assert.match(text, /incomplete toolkit installation, stop|Stop on missing installation files and report them/, callers[index]);
    assert.doesNotMatch(text, /check the deployed shared references|valid manifest does not prove reference deployment/, callers[index]);
  }

  for (const skill of ["revise-fiction", "revise-draft", "revise-increment", "revise-request"]) {
    const text = skill === "revise-draft" ? draftRouting : entries[callers.indexOf(skill)];
    assert.match(text, /tracker path, and resolved `<setup-skill-root>`/, skill);
  }
  assert.match(
    entries[callers.indexOf("write-fiction")],
    /Include the resolved `<setup-skill-root>` in shared workflow context/,
  );

  const review = entries[callers.indexOf("author-review")];
  const rootResolution = review.indexOf("Resolve `<setup-skill-root>`");
  const contractRead = review.indexOf("`<setup-skill-root>/assets/references/terminology.md`");
  assert.ok(
    rootResolution >= 0 && contractRead > rootResolution,
    "author-review resolves the setup skill before reading its installed contracts",
  );
});

test("standalone entry points name their deployed skill-local contracts", async () => {
  for (const skill of independentSkills) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    assert.match(text, /`references\/finding-schema\.json`/, skill);
  }
  const [prose, languageSupport, chineseRules] = await Promise.all([
    readFile(path.join(root, "skills", "prose-mechanics", "SKILL.md"), "utf8"),
    readFile(path.join(root, "skills", "prose-mechanics", "references", "language-support.md"), "utf8"),
    readFile(path.join(root, "skills", "prose-mechanics", "references", "chinese-rules.md"), "utf8"),
  ]);
  assert.match(prose, /`references\/avoid-ai-writing-adapter\.md`/);
  assert.match(prose, /`references\/context-fit\.md`/);
  assert.match(languageSupport, /\(avoid-ai-writing-adapter\.md\)/);
  assert.match(chineseRules, /\[`avoid-ai-writing-adapter\.md`\]\(avoid-ai-writing-adapter\.md\)/);
});
