import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { clone, readManifest, root } from "./helpers.mjs";

const tool = path.join(root, "scripts", "intake-inventory.mjs");

function run(args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: "utf8" });
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function fixture(t, files) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const projectRoot = await mkdtemp(path.join(output, "intake-inventory-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const manifest = clone(await readManifest("en"));
  delete manifest.current_scope;
  delete manifest.pending_action;
  manifest.paths.reports = "manuscript/reports";
  await mkdir(path.join(projectRoot, ".author-toolkit"), { recursive: true });
  await writeFile(
    path.join(projectRoot, ".author-toolkit", "project.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  for (const [relativePath, contents] of Object.entries(files)) {
    const target = path.join(projectRoot, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
  return { projectRoot, manifestPath: path.join(projectRoot, ".author-toolkit", "project.json") };
}

test("intake inventory returns Unicode counts, raw-byte hashes, and exclusions without writing state", async (t) => {
  const bomText = `${String.fromCodePoint(0xfeff)}# 标题\n`;
  const emojiText = "A😀\r\n";
  const values = await fixture(t, {
    "manuscript/1.md": bomText,
    "manuscript/2.txt": emojiText,
    "manuscript/cover.png": "cover",
    "manuscript/nested/3.markdown": "third",
    "manuscript/reports/hidden.md": "operational",
  });
  const before = await readFile(values.manifestPath, "utf8");

  const result = run(["--project-root", values.projectRoot]);
  assert.equal(result.status, 0, result.stderr);
  const inventory = JSON.parse(result.stdout);
  assert.equal(inventory.valid, true);
  assert.equal(inventory.manuscript_root, "manuscript");
  assert.deepEqual(inventory.files, [
    {
      path: "manuscript/1.md",
      characters: 6,
      sha256: sha256(Buffer.from(bomText)),
      lines: 1,
      paragraphs: 1,
      quartiles: { p25_line: 1, p50_line: 1, p75_line: 1 },
    },
    {
      path: "manuscript/2.txt",
      characters: 4,
      sha256: sha256(Buffer.from(emojiText)),
      lines: 1,
      paragraphs: 1,
      quartiles: { p25_line: 1, p50_line: 1, p75_line: 1 },
    },
    {
      path: "manuscript/nested/3.markdown",
      characters: 5,
      sha256: sha256(Buffer.from("third")),
      lines: 1,
      paragraphs: 1,
      quartiles: { p25_line: 1, p50_line: 1, p75_line: 1 },
    },
  ]);
  assert.deepEqual(inventory.excluded_files, ["manuscript/cover.png", "manuscript/reports/hidden.md"]);
  assert.equal(await readFile(values.manifestPath, "utf8"), before);

  const byManifest = run(["--manifest", values.manifestPath]);
  assert.equal(byManifest.status, 0, byManifest.stderr);
  assert.deepEqual(JSON.parse(byManifest.stdout), inventory);
});

test("intake inventory computes deterministic lines, paragraphs, and quartile lines", async (t) => {
  const emptyText = "";
  const blankNewlines = "\n\n";
  const crlfMultiParagraph = "alpha\r\nbeta\r\n\r\ngamma\r\n   \t \r\ndelta\r\n";
  const unicodeNoTrailingNewline = "一二\n三四五六七八\n\n😀😀😀😀\n九十";
  const equalLines = "aaa\nbbb\nccc\nddd\n";
  const values = await fixture(t, {
    "manuscript/01-empty.md": emptyText,
    "manuscript/02-blanks.md": blankNewlines,
    "manuscript/03-crlf.md": crlfMultiParagraph,
    "manuscript/04-unicode.md": unicodeNoTrailingNewline,
    "manuscript/05-equal.md": equalLines,
  });

  const result = run(["--project-root", values.projectRoot]);
  assert.equal(result.status, 0, result.stderr);
  const inventory = JSON.parse(result.stdout);
  assert.deepEqual(inventory.files, [
    {
      path: "manuscript/01-empty.md",
      characters: 0,
      sha256: sha256(Buffer.from(emptyText)),
      lines: 0,
      paragraphs: 0,
      quartiles: { p25_line: null, p50_line: null, p75_line: null },
    },
    {
      path: "manuscript/02-blanks.md",
      characters: 2,
      sha256: sha256(Buffer.from(blankNewlines)),
      lines: 2,
      paragraphs: 0,
      quartiles: { p25_line: 1, p50_line: 1, p75_line: 2 },
    },
    {
      path: "manuscript/03-crlf.md",
      characters: 36,
      sha256: sha256(Buffer.from(crlfMultiParagraph)),
      lines: 6,
      paragraphs: 3,
      quartiles: { p25_line: 2, p50_line: 4, p75_line: 5 },
    },
    {
      path: "manuscript/04-unicode.md",
      characters: 18,
      sha256: sha256(Buffer.from(unicodeNoTrailingNewline)),
      lines: 5,
      paragraphs: 2,
      quartiles: { p25_line: 2, p50_line: 2, p75_line: 4 },
    },
    {
      path: "manuscript/05-equal.md",
      characters: 16,
      sha256: sha256(Buffer.from(equalLines)),
      lines: 4,
      paragraphs: 1,
      quartiles: { p25_line: 1, p50_line: 2, p75_line: 3 },
    },
  ]);
});

test("intake inventory rejects invalid UTF-8 instead of counting replacement characters", async (t) => {
  const values = await fixture(t, { "manuscript/bad.md": Buffer.from([0xff]) });
  const result = run(["--project-root", values.projectRoot]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /manuscript is not valid UTF-8: manuscript\/bad\.md/);
});

test("intake inventory validates arguments and exposes help", async (t) => {
  const values = await fixture(t, { "manuscript/1.md": "one" });
  for (const args of [
    [],
    ["--project-root", values.projectRoot, "--manifest", values.manifestPath],
    ["--project-root"],
    ["--unknown"],
  ]) {
    const result = run(args);
    assert.equal(result.status, 2, `${JSON.stringify(args)}: ${result.stderr}`);
  }
  const help = run(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Unicode code-point count/);
  assert.match(help.stdout, /lines, paragraphs, and quartiles/);
  assert.match(help.stdout, /p25_line, p50_line/);
  assert.match(help.stdout, /p75_line/);
  assert.match(help.stdout, /inventory order, not author-/);
  assert.match(help.stdout, /writes nothing/);
});
