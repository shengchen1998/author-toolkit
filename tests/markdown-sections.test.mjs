import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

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

test("exposes help without reading a file", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--file FILE/);
  assert.match(result.stdout, /--section NAME/);
  assert.match(result.stdout, /--preamble/);
  assert.match(result.stdout, /writes nothing/);
});
