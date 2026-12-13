import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  READING_ROUTES,
  readMarkdownRoute,
  readMarkdownSections,
} from "../scripts/lib/markdown-sections.mjs";
import { root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "markdown-sections.mjs");

function run(args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: "utf8" });
}

async function fixture(t, text) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "markdown-sections-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const filePath = path.join(temporary, "guide.md");
  await writeFile(filePath, text);
  return filePath;
}

test("prints the preamble and exact sections at their own heading levels", async (t) => {
  const filePath = await fixture(t, `# Guide

Opening rules.

\`\`\`md
## Not a heading
\`\`\`

## Alpha

Alpha body.

### Digest

Digest body.

#### Detail

Detail body.

### Next

Next body.

## Beta

Beta body.
`);
  const result = run([
    "--file", filePath,
    "--preamble",
    "--section", "Beta",
    "--section", "Digest",
    "--section", "Digest",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `# Guide

Opening rules.

\`\`\`md
## Not a heading
\`\`\`

### Digest

Digest body.

#### Detail

Detail body.

## Beta

Beta body.
`);
  assert.doesNotMatch(result.stdout, /Alpha body|Next body/);
});

test("reads the actual first-scope Digest section without a line-range calculation", () => {
  const result = run([
    "--file", path.join(root, "skills/author-project/references/read-operations.md"),
    "--section", "Digest",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^### Digest\n/);
  assert.match(result.stdout, /Write session notes with/);
  assert.doesNotMatch(result.stdout, /^### Status|^## /m);
});

test("rejects missing and ambiguous sections and invalid arguments", async (t) => {
  const filePath = await fixture(t, "# Guide\n\n## Duplicate\n\nA\n\n## Duplicate\n\nB\n");
  const unknown = run(["--file", filePath, "--section", "Missing"]);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown Markdown section: Missing \(available sections: Guide, Duplicate\)/);
  assert.doesNotMatch(unknown.stderr, /closest matches:/);
  assert.equal(unknown.stdout, "");

  const ambiguous = run(["--file", filePath, "--section", "Duplicate"]);
  assert.equal(ambiguous.status, 1);
  assert.match(ambiguous.stderr, /ambiguous Markdown section: Duplicate/);

  for (const args of [
    [],
    ["--file"],
    ["--file", filePath],
    ["--file", filePath, "--file", filePath, "--preamble"],
    ["--file", filePath, "--section"],
    ["--file", filePath, "--preamble", "--preamble"],
    ["--file", filePath, "--unknown"],
  ]) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stdout, /Usage:/);
  }
});

test("lists available sections and prioritizes close matches for unknown sections", async (t) => {
  const filePath = await fixture(t, `# Guide

\`\`\`md
## Ignored Fence Heading
\`\`\`

## Draft baseline

Baseline body.

### Digest

Digest body.

## Review coverage

Review body.

## Final review

Final body.
`);

  const caseMismatch = run(["--file", filePath, "--section", "digest"]);
  assert.equal(caseMismatch.status, 1);
  assert.match(
    caseMismatch.stderr,
    /^unknown Markdown section: digest \(closest matches: Digest; available sections: Guide, Draft baseline, Digest, Review coverage, Final review\)/,
  );
  assert.doesNotMatch(caseMismatch.stderr, /Ignored Fence Heading/);

  const typo = run(["--file", filePath, "--section", "Digst"]);
  assert.equal(typo.status, 1);
  assert.match(
    typo.stderr,
    /^unknown Markdown section: Digst \(closest matches: Digest; available sections: Guide, Draft baseline, Digest, Review coverage, Final review\)/,
  );

  const separatorMismatch = run(["--file", filePath, "--section", "draft_baseline"]);
  assert.equal(separatorMismatch.status, 1);
  assert.match(
    separatorMismatch.stderr,
    /^unknown Markdown section: draft_baseline \(closest matches: Draft baseline; available sections:/,
  );

  const partial = run(["--file", filePath, "--section", "Review"]);
  assert.equal(partial.status, 1);
  assert.match(
    partial.stderr,
    /^unknown Markdown section: Review \(closest matches: Final review, Review coverage; available sections:/,
  );

  const multiMissing = run(["--file", filePath, "--section", "digest", "--section", "draft-baseline"]);
  assert.equal(multiMissing.status, 1);
  assert.match(
    multiMissing.stderr,
    /^unknown Markdown section: digest, draft-baseline \(closest matches: Draft baseline, Digest; available sections:/,
  );

  const headingless = await fixture(t, "Plain paragraph without any Markdown headings.\n");
  const noHeadings = run(["--file", headingless, "--section", "Overview"]);
  assert.equal(noHeadings.status, 1);
  assert.match(noHeadings.stderr, /^unknown Markdown section: Overview \(available sections: none\)/);
});

test("expands all 7 canonical --route presets with source headers and matches single-file reads", async () => {
  const expectedRoutes = [
    "revise-draft:first-scope-before",
    "revise-draft:first-scope-after-cont",
    "revise-draft:first-scope-after-new",
    "revise-draft:baseline-pub-cont",
    "revise-draft:baseline-pub-new",
    "revise-draft:diagnostics-cont",
    "revise-draft:diagnostics-new",
  ];
  assert.deepEqual(Object.keys(READING_ROUTES), expectedRoutes);

  const setupRoot = path.join(root, "skills", "setup-author-toolkit");
  for (const route of expectedRoutes) {
    const cliResult = run(["--route", route]);
    assert.equal(cliResult.status, 0, `${route}: ${cliResult.stderr}`);
    const expectedBlocks = [];
    for (const entry of READING_ROUTES[route]) {
      const content = await readMarkdownSections({
        filePath: path.join(setupRoot, "..", entry.path),
        sections: entry.sections,
        preamble: Boolean(entry.preamble),
      });
      expectedBlocks.push(`<!-- source: ${entry.path} -->\n\n${content}`);
    }
    const expectedOutput = expectedBlocks.join("\n\n");
    assert.equal(cliResult.stdout, `${expectedOutput}\n`, route);
    assert.equal(await readMarkdownRoute({ route, setupRoot }), expectedOutput, route);
    assert.doesNotMatch(cliResult.stdout, /<!-- source: author-project\/references\/read-operations\.md -->/);
  }

  const firstScopeBefore = await readMarkdownRoute({ route: "revise-draft:first-scope-before", setupRoot });
  const firstScopeAfterCont = await readMarkdownRoute({ route: "revise-draft:first-scope-after-cont", setupRoot });
  const firstScopeAfterNew = await readMarkdownRoute({ route: "revise-draft:first-scope-after-new", setupRoot });
  assert.doesNotMatch(firstScopeBefore, /^## Author approvals$/m);
  assert.doesNotMatch(firstScopeAfterNew, /^## Author approvals$/m);
  for (const output of [firstScopeAfterCont, firstScopeAfterNew]) {
    assert.match(output, /^## Finding allocation and ingestion$/m);
    assert.doesNotMatch(output, /^## Recording finding decisions$/m);
    assert.doesNotMatch(output, /^## Finding records and audit runs$/m);
  }

  const baselinePubCont = await readMarkdownRoute({ route: "revise-draft:baseline-pub-cont", setupRoot });
  const baselinePubNew = await readMarkdownRoute({ route: "revise-draft:baseline-pub-new", setupRoot });
  for (const output of [baselinePubCont, baselinePubNew]) {
    assert.match(output, /^## Author approvals$/m);
    assert.match(output, /^## Stale propagation$/m);
    assert.doesNotMatch(output, /^## Evidence reuse across skills$/m);
    assert.doesNotMatch(output, /^## Coverage units and synthesis$/m);
  }

  const diagnosticsCont = await readMarkdownRoute({ route: "revise-draft:diagnostics-cont", setupRoot });
  const diagnosticsNew = await readMarkdownRoute({ route: "revise-draft:diagnostics-new", setupRoot });
  assert.doesNotMatch(diagnosticsCont, /^## Finding allocation and ingestion$/m);
  assert.match(diagnosticsNew, /^## Finding allocation and ingestion$/m);
  for (const output of [diagnosticsCont, diagnosticsNew]) {
    assert.doesNotMatch(output, /^## Recording finding decisions$/m);
    assert.doesNotMatch(output, /^## Finding records and audit runs$/m);
    assert.doesNotMatch(output, /^## Direct entry and skips$/m);
    assert.doesNotMatch(output, /^## Strategy switching and evidence reuse$/m);
    assert.doesNotMatch(output, /^## Current-draft revision convergence and reports$/m);
    assert.doesNotMatch(output, /^## Current-draft revision convergence$/m);
    assert.doesNotMatch(output, /^## Session Continuity$/m);
    assert.doesNotMatch(output, /^## Stopping Points$/m);
    assert.match(output, /^## 3\. Diagnostics$/m);
    assert.match(output, /^### Both diagnostics routes$/m);
    assert.match(output, /^## Coverage index$/m);
    assert.match(output, /^## Review brief$/m);
    assert.match(output, /^## Review brief and decision reuse$/m);
    assert.match(output, /^## Living tracker$/m);
    assert.match(output, /<!-- source: fiction-workshop\/SKILL\.md -->/);
    assert.match(output, /^## Editorial Personas$/m);
    assert.match(output, /^## Finding Format$/m);
    assert.match(output, /<!-- source: setup-author-toolkit\/assets\/references\/workflow-reporting\.md -->/);
    assert.match(output, /^## Diagnostic boundary$/m);
  }
});

test("resolves --route relative to setupRoot in an installed skills layout", async (t) => {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "markdown-sections-installed-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));

  const installedSetup = path.join(temporary, "setup-author-toolkit");
  await mkdir(path.join(installedSetup, "assets"), { recursive: true });
  await mkdir(path.join(installedSetup, "scripts", "lib"), { recursive: true });
  await writeFile(path.join(installedSetup, "assets", "payload-manifest.json"), "{}\n");
  await Promise.all([
    cp(path.join(root, "scripts", "markdown-sections.mjs"), path.join(installedSetup, "scripts", "markdown-sections.mjs")),
    cp(path.join(root, "scripts", "lib", "cli-help.mjs"), path.join(installedSetup, "scripts", "lib", "cli-help.mjs")),
    cp(path.join(root, "scripts", "lib", "markdown-sections.mjs"), path.join(installedSetup, "scripts", "lib", "markdown-sections.mjs")),
    cp(path.join(root, "scripts", "lib", "setup-payload.mjs"), path.join(installedSetup, "scripts", "lib", "setup-payload.mjs")),
  ]);

  const siblingFixtures = {
    "revise-draft/references/stage-gates.md": [
      "# Installed Stage Gates",
      "",
      "Preamble text.",
      "",
      "## 1. Intake",
      "",
      "Installed intake body.",
      "",
      "## 3. Diagnostics",
      "",
      "Installed diagnostics body.",
      "",
      "### Both diagnostics routes",
      "",
      "Installed both diagnostics body.",
      "",
    ].join("\n"),
    "author-project/references/operations.md": [
      "# Installed Operations",
      "",
      "Ops preamble.",
      "",
      "## Paths and manifest identity",
      "A",
      "## Shared scope and evidence",
      "B",
      "## Recording finding decisions",
      "F",
      "## Intake inventory",
      "C",
      "## Coverage index",
      "G",
      "## Review brief",
      "H",
      "## Record scope",
      "D",
      "## Set pending",
      "E",
      "",
    ].join("\n"),
    "revise-fiction/references/state-and-findings.md": [
      "# Installed State",
      "",
      "State preamble.",
      "",
      "## Task-based reading",
      "1",
      "## Review brief and decision reuse",
      "6",
      "## Living tracker",
      "7",
      "## Author decision loop",
      "2",
      "## Author approvals",
      "3",
      "## Scope and input currency",
      "4",
      "## Pending actions and session writes",
      "5",
      "",
    ].join("\n"),
    "fiction-workshop/SKILL.md": [
      "# Installed Workshop",
      "",
      "Workshop preamble.",
      "",
      "## Session Continuity",
      "S",
      "## Editorial Personas",
      "P",
      "## Stopping Points",
      "T",
      "## Finding Format",
      "F",
      "",
    ].join("\n"),
    "setup-author-toolkit/assets/references/workflow-reporting.md": [
      "# Installed Workflow Reporting",
      "",
      "Reporting preamble.",
      "",
      "## Diagnostic boundary",
      "",
      "Installed boundary body.",
      "",
    ].join("\n"),
  };
  for (const [relativePath, contents] of Object.entries(siblingFixtures)) {
    const target = path.join(temporary, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }

  const installedTool = path.join(installedSetup, "scripts", "markdown-sections.mjs");
  const result = spawnSync(
    process.execPath,
    [installedTool, "--route", "revise-draft:first-scope-before"],
    { cwd: temporary, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /<!-- source: revise-draft\/references\/stage-gates\.md -->\n\n# Installed Stage Gates/);
  assert.match(result.stdout, /Installed intake body\./);
  assert.match(result.stdout, /<!-- source: author-project\/references\/operations\.md -->\n\n# Installed Operations/);
  assert.match(result.stdout, /<!-- source: revise-fiction\/references\/state-and-findings\.md -->\n\n# Installed State/);
  assert.doesNotMatch(result.stdout, /^## Author approvals$/m);

  const diagResult = spawnSync(
    process.execPath,
    [installedTool, "--route", "revise-draft:diagnostics-cont"],
    { cwd: temporary, encoding: "utf8" },
  );
  assert.equal(diagResult.status, 0, diagResult.stderr);
  assert.match(diagResult.stdout, /<!-- source: author-project\/references\/operations\.md -->\n\n## Coverage index/);
  assert.doesNotMatch(diagResult.stdout, /^## Recording finding decisions$/m);
  assert.match(diagResult.stdout, /^## Editorial Personas$/m);
  assert.match(diagResult.stdout, /^## Finding Format$/m);
  assert.doesNotMatch(diagResult.stdout, /^## Session Continuity$|^## Stopping Points$/m);
  assert.match(
    diagResult.stdout,
    /<!-- source: setup-author-toolkit\/assets\/references\/workflow-reporting\.md -->\n\n# Installed Workflow Reporting/,
  );
  assert.match(diagResult.stdout, /Installed boundary body\./);
});

test("rejects unknown --route names and conflicting --route combinations with exit 2", async (t) => {
  const filePath = await fixture(t, "# Guide\n\n## Alpha\n\nA\n");
  const routeNames = Object.keys(READING_ROUTES);

  for (const badRoute of ["unknown-route", "toString"]) {
    const result = run(["--route", badRoute]);
    assert.equal(result.status, 2, badRoute);
    assert.match(result.stderr, new RegExp(`unknown Markdown reading route: ${badRoute}`));
    for (const name of routeNames) {
      assert.ok(result.stderr.includes(name), `missing route ${name} in error: ${result.stderr}`);
    }
    assert.match(result.stdout, /Usage:/);

    await assert.rejects(
      () => readMarkdownRoute({ route: badRoute, setupRoot: path.join(root, "skills", "setup-author-toolkit") }),
      (error) => error.code === "ERR_ARGUMENT" && routeNames.every((name) => error.message.includes(name)),
    );
  }

  for (const args of [
    ["--route"],
    ["--route", "revise-draft:first-scope-before", "--route", "revise-draft:diagnostics-cont"],
    ["--route", "revise-draft:first-scope-before", "--file", filePath],
    ["--file", filePath, "--route", "revise-draft:first-scope-before"],
    ["--route", "revise-draft:first-scope-before", "--preamble"],
    ["--preamble", "--route", "revise-draft:first-scope-before"],
    ["--route", "revise-draft:first-scope-before", "--section", "Alpha"],
    ["--section", "Alpha", "--route", "revise-draft:first-scope-before"],
  ]) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stdout, /Usage:/);
  }
});

test("exposes help without reading a file", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--file FILE/);
  assert.match(result.stdout, /--route NAME/);
  assert.match(result.stdout, /--section NAME/);
  assert.match(result.stdout, /--preamble/);
  for (const name of Object.keys(READING_ROUTES)) {
    assert.ok(result.stdout.includes(name), `missing route ${name} in --help`);
  }
  assert.match(result.stdout, /writes nothing/);
});
