import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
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

test("accepts unambiguous heading anchors with or without # and deduplicates title aliases", async (t) => {
  const file = path.join(root, "skills/author-project/references/operations.md");
  const exact = run(["--file", file, "--section", "Review matches"]);
  const anchor = run(["--file", file, "--section", "review-matches"]);
  assert.equal(anchor.status, 0, anchor.stderr);
  assert.match(anchor.stdout, /^## Review matches\n/);
  assert.equal(anchor.stdout, exact.stdout);

  const filePath = await fixture(t, [
    "~~~md", "## Digest", "~~~",
    "## 1. 中文：`foo_bar`", "A", "## Ignore", "B", "## Digest", "C",
  ].join("\n"));
  const result = run([
    "--file", filePath, "--section", "digest", "--section", "#1-中文foo_bar", "--section", "Digest",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "## 1. 中文：`foo_bar`\nA\n\n## Digest\nC\n");
});

test("prefers an exact title and refuses ambiguous or path-like anchor requests", async (t) => {
  const filePath = await fixture(t, "## Review matches\nA\n## review-matches\nB\n## Other title\nC\n## Other title!\nD\n");
  const exact = run(["--file", filePath, "--section", "review-matches"]);
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(exact.stdout, "## review-matches\nB\n");
  for (const section of ["#review-matches", "other-title"]) {
    const result = run(["--file", filePath, "--section", "Review matches", "--section", section]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ambiguous Markdown section/);
    assert.equal(result.stdout, "");
  }
  const pathLike = run(["--file", filePath, "--section", "../guide.md#review-matches"]);
  assert.equal(pathLike.status, 1);
  assert.match(pathLike.stderr, /unknown Markdown section/);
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

  const caseMismatch = run(["--file", filePath, "--section", "DIGEST"]);
  assert.equal(caseMismatch.status, 1);
  assert.match(
    caseMismatch.stderr,
    /^unknown Markdown section: DIGEST \(closest matches: Digest; available sections: Guide, Draft baseline, Digest, Review coverage, Final review\)/,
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

  const multiMissing = run(["--file", filePath, "--section", "DIGEST", "--section", "Draft-baseline"]);
  assert.equal(multiMissing.status, 1);
  assert.match(
    multiMissing.stderr,
    /^unknown Markdown section: DIGEST, Draft-baseline \(closest matches: Draft baseline, Digest; available sections:/,
  );

  const headingless = await fixture(t, "Plain paragraph without any Markdown headings.\n");
  const noHeadings = run(["--file", headingless, "--section", "Overview"]);
  assert.equal(noHeadings.status, 1);
  assert.match(noHeadings.stderr, /^unknown Markdown section: Overview \(available sections: none\)/);
});

function extractMarkdownLinksOutsideCode(text) {
  const links = [];
  let fence = null;
  let start = 0;

  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline + 1;
    const line = text.slice(start, newline === -1 ? text.length : newline);
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);

    if (fence) {
      const closing = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/);
      if (closing && closing[1][0] === fence.character && closing[1].length >= fence.length) {
        fence = null;
      }
    } else if (fenceMatch && !(fenceMatch[1][0] === "`" && line.slice(fenceMatch[0].length).includes("`"))) {
      fence = { character: fenceMatch[1][0], length: fenceMatch[1].length };
    } else {
      let index = 0;
      while (index < line.length) {
        if (line[index] === "\\" && index + 1 < line.length) {
          index += 2;
          continue;
        }
        if (line[index] === "`") {
          let tickEnd = index;
          while (tickEnd < line.length && line[tickEnd] === "`") tickEnd += 1;
          const tickCount = tickEnd - index;
          let search = tickEnd;
          let close = -1;
          while (search < line.length) {
            if (line[search] === "`") {
              let runEnd = search;
              while (runEnd < line.length && line[runEnd] === "`") runEnd += 1;
              if (runEnd - search === tickCount) {
                close = search;
                break;
              }
              search = runEnd;
            } else {
              search += 1;
            }
          }
          index = close === -1 ? tickEnd : close + tickCount;
          continue;
        }
        if (line[index] === "[") {
          let depth = 1;
          let j = index + 1;
          while (j < line.length) {
            if (line[j] === "\\" && j + 1 < line.length) {
              j += 2;
              continue;
            }
            if (line[j] === "`") {
              let tickEnd = j;
              while (tickEnd < line.length && line[tickEnd] === "`") tickEnd += 1;
              const tickCount = tickEnd - j;
              let search = tickEnd;
              let close = -1;
              while (search < line.length) {
                if (line[search] === "`") {
                  let runEnd = search;
                  while (runEnd < line.length && line[runEnd] === "`") runEnd += 1;
                  if (runEnd - search === tickCount) {
                    close = search;
                    break;
                  }
                  search = runEnd;
                } else {
                  search += 1;
                }
              }
              j = close === -1 ? tickEnd : close + tickCount;
              continue;
            }
            if (line[j] === "[") depth += 1;
            else if (line[j] === "]") {
              depth -= 1;
              if (depth === 0) break;
            }
            j += 1;
          }
          if (depth === 0 && line[j + 1] === "(") {
            let parenDepth = 1;
            let k = j + 2;
            while (k < line.length) {
              if (line[k] === "\\" && k + 1 < line.length) {
                k += 2;
                continue;
              }
              if (line[k] === "(") parenDepth += 1;
              else if (line[k] === ")") {
                parenDepth -= 1;
                if (parenDepth === 0) break;
              }
              k += 1;
            }
            if (parenDepth === 0) {
              const rawTarget = line.slice(j + 2, k).trim();
              const angle = rawTarget.match(/^<([^>\r\n]+)>/);
              const destination = angle ? angle[1] : rawTarget.split(/\s+/)[0];
              links.push(destination);
              index = k + 1;
              continue;
            }
          }
        }
        index += 1;
      }
    }
    start = end;
  }

  return links;
}

test("expands all canonical --route presets with resolved source headers and links", async () => {
  const expectedRoutes = [
    "revise-draft:first-scope-before",
    "revise-draft:first-scope-after-cont",
    "revise-draft:first-scope-after-new",
    "revise-draft:baseline-pub-cont",
    "revise-draft:baseline-pub-new",
    "revise-draft:diagnostics-cont",
    "revise-draft:diagnostics-new",
    "revise-draft:characters-cont",
    "revise-draft:revision-plan-cont",
    "revise-draft:chapter-revision-cont",
    "revise-draft:chapter-revision-new",
    "revise-draft:post-write-cont",
  ];
  assert.deepEqual(Object.keys(READING_ROUTES), expectedRoutes);

  const setupRoot = path.join(root, "skills", "setup-author-toolkit");
  const skillsRoot = path.resolve(setupRoot, "..");
  for (const route of expectedRoutes) {
    const cliResult = run(["--route", route]);
    assert.equal(cliResult.status, 0, `${route}: ${cliResult.stderr}`);
    const apiOutput = await readMarkdownRoute({ route, setupRoot });
    assert.equal(cliResult.stdout, `${apiOutput}\n`, route);
    assert.equal(/^## Revision write gate$/m.test(apiOutput), route.includes(":chapter-revision-"), route);
    assert.equal(/^## Revision loop$/m.test(apiOutput), route.endsWith(":post-write-cont"), route);
    assert.doesNotMatch(apiOutput, /^## (?:Revision scope after edits|Complete write|Execution recovery and reconciliation)$/m, route);
    assert.doesNotMatch(apiOutput, /^### Digest$/m, route);
    if (/:(?:baseline-pub|diagnostics)-/.test(route)) {
      assert.match(apiOutput, /\[Revision loop\]\(#revision-loop\)/, route);
    }
    if (route.endsWith("-new") || route.endsWith("-before")) {
      const loop = apiOutput.split("## Author decision loop\n")[1]?.split("\n## ")[0];
      assert.ok(loop, route);
      assert.match(loop, /Author-facing replies:.*preserve machine output.*current question or options.*no queue or invocation summary/, route);
      assert.match(loop, /#revision-write-gate.*before presenting even one edit or resuming a selection/, route);
      assert.match(loop, /End with three choices:.*Accept C1.*write this exact change directly if the combined checks pass/, route);
    }

    let cursor = 0;
    for (const entry of READING_ROUTES[route]) {
      const resolvedPath = path.resolve(setupRoot, "..", entry.path);
      const header = `<!-- source: ${resolvedPath} -->\n\n`;
      const headerIndex = apiOutput.indexOf(header, cursor);
      assert.ok(headerIndex >= cursor, `${route}: missing resolved header ${header}`);
      cursor = headerIndex + header.length;
    }
    assert.equal(/<!-- source: .*author-project\/references\/read-operations\.md -->/.test(cliResult.stdout),
      route.endsWith(":post-write-cont"), route);
  }

  const singleFilePreamble = await readMarkdownSections({
    filePath: path.join(skillsRoot, "revise-draft/references/stage-gates.md"),
    preamble: true,
    sections: [],
  });
  assert.ok(
    singleFilePreamble.includes(
      "[Author decision loop](../../revise-fiction/references/state-and-findings.md#author-decision-loop)",
    ),
  );
  assert.doesNotMatch(singleFilePreamble, /^<!-- source:/m);

  const firstScopeBefore = await readMarkdownRoute({ route: "revise-draft:first-scope-before", setupRoot });
  const firstScopeAfterCont = await readMarkdownRoute({ route: "revise-draft:first-scope-after-cont", setupRoot });
  const firstScopeAfterNew = await readMarkdownRoute({ route: "revise-draft:first-scope-after-new", setupRoot });
  assert.doesNotMatch(firstScopeBefore, /^## Author approvals$/m);
  assert.doesNotMatch(firstScopeAfterNew, /^## Author approvals$/m);
  assert.ok(
    firstScopeBefore.includes(
      `[Digest](${path.join(skillsRoot, "author-project/references/read-operations.md")}#digest)`,
    ),
  );
  assert.ok(
    firstScopeBefore.includes(
      `[\`author-project\`'s \`assets/session-note-template.md\`](${path.join(skillsRoot, "author-project/assets/session-note-template.md")})`,
    ),
  );
  for (const output of [firstScopeAfterCont, firstScopeAfterNew]) {
    assert.match(output, /^## Finding allocation and ingestion$/m);
    assert.doesNotMatch(output, /^## Recording finding decisions$/m);
    assert.doesNotMatch(output, /^## Finding records and audit runs$/m);
    assert.ok(
      output.includes(
        `[intake report template](${path.join(skillsRoot, "revise-draft/assets/intake-report-template.md")})`,
      ),
    );
  }

  const baselinePubCont = await readMarkdownRoute({ route: "revise-draft:baseline-pub-cont", setupRoot });
  const baselinePubNew = await readMarkdownRoute({ route: "revise-draft:baseline-pub-new", setupRoot });
  assert.doesNotMatch(baselinePubCont, /^## 2\. Draft baseline$/m);
  assert.match(baselinePubNew, /^## 2\. Draft baseline$/m);
  assert.match(baselinePubNew, /^### Source-fidelity review$/m);
  assert.doesNotMatch(baselinePubCont, /^## Author decision loop$/m);
  assert.match(baselinePubNew, /^## Author decision loop$/m);
  for (const output of [baselinePubCont, baselinePubNew]) {
    assert.match(output, /^## Publish baseline$/m);
    assert.match(output, /writes\.mjs publish-baseline --manifest/);
    assert.match(output, /--operation diagnostics --status in_progress --artifact draft-baseline\.md --digest/);
    assert.doesNotMatch(output, /^## (?:Author approvals|Tracker and approvals|Backup and creation commit|Complete write)$/m);
    assert.doesNotMatch(output, /writes\.mjs (?:stage-baseline|record-approval|record-backup|complete-write)|--confirmation/);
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
    assert.match(output, /preserve prior decisions and carry current in-scope `open` findings into `revision-plan` automatically/);
    assert.match(output, /advance past legacy `diagnostics` \/ `awaiting_author` finding queues or next-operation waits/);
    assert.match(output, /never call `decide` for it or for `continue`/);
    assert.doesNotMatch(output, /^## Revalidating stale findings$/m);
    assert.match(output, /--operation characters --status in_progress --session-note-stdin --digest.*Operation: characters/);
    assert.match(output, /execute \[4\. Characters\].*same turn without a next-operation question/);
    assert.doesNotMatch(output, /diagnosis-only|`diagnostics` as `awaiting_author`|--operation diagnostics --status awaiting_author/);
    assert.doesNotMatch(output, /first `?open`? finding|process every finding through|all findings have tracker decisions/i);
    assert.match(output, /^## Coverage index$/m);
    assert.match(output, /^## Review brief$/m);
    assert.match(output, /^## Review brief and decision reuse$/m);
    assert.match(output, /^## Living tracker$/m);
    assert.ok(output.includes(`<!-- source: ${path.join(skillsRoot, "fiction-workshop/SKILL.md")} -->`));
    assert.match(output, /^## Editorial Personas$/m);
    assert.match(output, /^## Finding Format$/m);
    assert.ok(
      output.includes(
        `<!-- source: ${path.join(skillsRoot, "setup-author-toolkit/assets/references/workflow-reporting.md")} -->`,
      ),
    );
    assert.ok(
      output.includes(
        `[controlled workflow terminology](${path.join(skillsRoot, "setup-author-toolkit/assets/references/terminology.md")})`,
      ),
    );
    assert.match(output, /^## Diagnostic boundary$/m);
  }
});

test("resolves every file link across all READING_ROUTES outputs to an existing file on disk", async () => {
  const setupRoot = path.join(root, "skills", "setup-author-toolkit");
  const uriScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

  for (const route of Object.keys(READING_ROUTES)) {
    const output = await readMarkdownRoute({ route, setupRoot });
    const links = extractMarkdownLinksOutsideCode(output);
    let fileLinks = 0;

    for (const target of links) {
      if (!target || target.startsWith("#") || uriScheme.test(target)) continue;
      fileLinks += 1;
      const hashIndex = target.indexOf("#");
      const filePart = hashIndex === -1 ? target : target.slice(0, hashIndex);
      assert.ok(
        path.isAbsolute(filePart),
        `${route}: expected absolute resolved path for link target ${target}`,
      );
      const info = await stat(filePart);
      assert.ok(info.isFile(), `${route}: expected existing file for link target ${target}`);
    }

    assert.ok(fileLinks > 0, `${route}: expected at least one resolved file link`);
  }
});

test("numbered source blocks reconstruct a large route with its original headers and resolved links", () => {
  const route = "revise-draft:chapter-revision-new";
  const entries = READING_ROUTES[route];
  const whole = run(["--route", route]);
  assert.equal(whole.status, 0, whole.stderr);
  const list = run(["--part", "list", "--route", route]);
  assert.equal(list.status, 0, list.stderr);
  const paths = entries.map(({ path: file }) => path.join(root, "skills", file));
  assert.equal(list.stdout, paths.map((file, i) => `${i + 1}/${paths.length} ${file}\n`).join(""));

  const blocks = paths.map((file, index) => {
    const part = index + 1;
    const result = run(["--route", route, "--part", String(part)]);
    assert.equal(result.status, 0, result.stderr);
    const label = `part ${part}/${paths.length}: ${route}`;
    const start = `<!-- ${label} -->\n`;
    const end = `\n<!-- end ${label} -->\n`;
    assert.ok(result.stdout.startsWith(`${start}<!-- source: ${file} -->\n\n`));
    assert.ok(result.stdout.endsWith(end));
    return result.stdout.slice(start.length, -end.length);
  });
  assert.equal(`${blocks.join("\n\n")}\n`, whole.stdout);
});

test("listing parts reads no source files and a selected part needs only its own source", async (t) => {
  const temporary = path.dirname(await fixture(t, "# Guide"));
  const setupRoot = path.join(temporary, "setup-author-toolkit");
  const route = "revise-draft:chapter-revision-new";
  const parts = READING_ROUTES[route];
  const source = path.join(temporary, parts.at(-1).path);
  const list = await readMarkdownRoute({ route, setupRoot, part: "list" });
  assert.ok(list.endsWith(`${parts.length}/${parts.length} ${source}`));
  await mkdir(path.dirname(source), { recursive: true });
  await writeFile(source, "# Context\n[Terms](terms.md)\n");
  const output = await readMarkdownRoute({ route, setupRoot, part: parts.length });
  assert.ok(output.includes(`[Terms](${path.join(path.dirname(source), "terms.md")})`));
  await assert.rejects(readMarkdownRoute({ route, setupRoot, part: 1 }), { code: "ENOENT" });
});

test("resolves --route relative to setupRoot in an installed skills layout and preserves code and non-relative links", async (t) => {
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
      "Preamble text with [template](../assets/tpl.md), [anchor](#1-intake), [external](https://example.com/guide#top), [mail](mailto:author@example.com), and [abs](/abs/manual.md#sec).",
      "Inline code `[not a link](../assets/tpl.md)` and ``[double](sibling.md#x)``, plus [`code label`](../assets/tpl.md#frag).",
      "",
      "```md",
      "[fenced backtick](../assets/tpl.md#keep)",
      "```",
      "",
      "~~~md",
      "[fenced tilde](../../author-project/references/operations.md#keep)",
      "~~~",
      "",
      "## 1. Intake",
      "",
      "Installed intake body referencing [ops](../../author-project/references/operations.md#record-scope).",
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
      "Ops preamble referencing [read ops](read-operations.md#digest).",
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
      "Reporting preamble with [terms](terminology.md).",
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
  const stageGatesPath = path.resolve(temporary, "revise-draft/references/stage-gates.md");
  const operationsPath = path.resolve(temporary, "author-project/references/operations.md");
  const statePath = path.resolve(temporary, "revise-fiction/references/state-and-findings.md");
  const reportingPath = path.resolve(temporary, "setup-author-toolkit/assets/references/workflow-reporting.md");

  assert.ok(result.stdout.includes(`<!-- source: ${stageGatesPath} -->\n\n# Installed Stage Gates`));
  assert.ok(result.stdout.includes(`[template](${path.resolve(temporary, "revise-draft/assets/tpl.md")})`));
  assert.ok(result.stdout.includes("[anchor](#1-intake)"));
  assert.ok(result.stdout.includes("[external](https://example.com/guide#top)"));
  assert.ok(result.stdout.includes("[mail](mailto:author@example.com)"));
  assert.ok(result.stdout.includes("[abs](/abs/manual.md#sec)"));
  assert.ok(result.stdout.includes("`[not a link](../assets/tpl.md)`"));
  assert.ok(result.stdout.includes("``[double](sibling.md#x)``"));
  assert.ok(result.stdout.includes(`[\`code label\`](${path.resolve(temporary, "revise-draft/assets/tpl.md")}#frag)`));
  assert.ok(result.stdout.includes("```md\n[fenced backtick](../assets/tpl.md#keep)\n```"));
  assert.ok(
    result.stdout.includes("~~~md\n[fenced tilde](../../author-project/references/operations.md#keep)\n~~~"),
  );
  assert.ok(result.stdout.includes(`[ops](${operationsPath}#record-scope)`));
  assert.ok(result.stdout.includes(`<!-- source: ${operationsPath} -->\n\n# Installed Operations`));
  assert.ok(
    result.stdout.includes(
      `[read ops](${path.resolve(temporary, "author-project/references/read-operations.md")}#digest)`,
    ),
  );
  assert.ok(result.stdout.includes(`<!-- source: ${statePath} -->\n\n# Installed State`));
  assert.doesNotMatch(result.stdout, /^## Author approvals$/m);

  const fileModeResult = spawnSync(
    process.execPath,
    [installedTool, "--file", stageGatesPath, "--preamble"],
    { cwd: temporary, encoding: "utf8" },
  );
  assert.equal(fileModeResult.status, 0, fileModeResult.stderr);
  assert.ok(fileModeResult.stdout.includes("[template](../assets/tpl.md)"));
  assert.doesNotMatch(fileModeResult.stdout, /<!-- source:/);

  const diagResult = spawnSync(
    process.execPath,
    [installedTool, "--route", "revise-draft:diagnostics-cont"],
    { cwd: temporary, encoding: "utf8" },
  );
  assert.equal(diagResult.status, 0, diagResult.stderr);
  assert.ok(diagResult.stdout.includes(`<!-- source: ${operationsPath} -->\n\n## Coverage index`));
  assert.doesNotMatch(diagResult.stdout, /^## Recording finding decisions$/m);
  assert.match(diagResult.stdout, /^## Editorial Personas$/m);
  assert.match(diagResult.stdout, /^## Finding Format$/m);
  assert.doesNotMatch(diagResult.stdout, /^## Session Continuity$|^## Stopping Points$/m);
  assert.ok(diagResult.stdout.includes(`<!-- source: ${reportingPath} -->\n\n# Installed Workflow Reporting`));
  assert.ok(
    diagResult.stdout.includes(
      `[terms](${path.resolve(temporary, "setup-author-toolkit/assets/references/terminology.md")})`,
    ),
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
    ["--file", filePath, "--preamble", "--part", "1"],
    ["--part", "list"],
    ["--route", "revise-draft:first-scope-before", "--part"],
    ["--route", "revise-draft:first-scope-before", "--part", "1", "--part", "list"],
    ...["0", "-1", "1.5", "2e0", "4", "all"].map((value) => [
      "--route", "revise-draft:first-scope-before", "--part", value,
    ]),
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
  assert.match(result.stdout, /--part list\|N/);
  assert.match(result.stdout, /--section NAME/);
  assert.match(result.stdout, /--preamble/);
  for (const name of Object.keys(READING_ROUTES)) {
    assert.ok(result.stdout.includes(name), `missing route ${name} in --help`);
  }
  assert.match(result.stdout, /writes nothing/);
});
