import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { root } from "./helpers.mjs";

const tool = path.join(root, "skills/prose-mechanics/scripts/chinese-sentences.mjs");

async function fixture(t, content) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const cwd = await mkdtemp(path.join(output, "chinese-prose-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(path.join(cwd, "合成 稿.md"), content);
  return cwd;
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd, encoding: "utf8" });
}

function measure(cwd, ...args) {
  const result = run(cwd, "--file", "合成 稿.md", ...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("counts overlapping triples by first line, keeping distinct starts and both inclusive edges", async (t) => {
  function manuscript(lengths) {
    const lines = Array(47).fill("");
    const starts = [31, 33, 35, 37, 37, 37, 39, 41, 43, 45, 47];
    starts.forEach((line, i) => { lines[line - 1] += "甲".repeat(lengths[i]) + "。"; });
    return lines.join("\n");
  }
  const cwd = await fixture(t, manuscript([5, 4, 5, 6, 5, 4, 5, 6, 5, 4, 5]));
  const args = ["--lines", "33-41", "--tolerance", "0.2"];
  const before = measure(cwd, ...args);
  assert.deepEqual(before.start_lines, [33, 41]);
  assert.equal(before.tolerance, 0.2);
  assert.equal(before.triples.total, 7);
  assert.deepEqual(before.triples.items.map(({ line }) => line), [33, 35, 37, 37, 37, 39, 41]);
  assert.deepEqual(before.triples.items.slice(2, 5).map(({ ordinal }) => ordinal), [1, 2, 3]);
  assert.deepEqual(before.triples.items.at(-1).lengths, [6, 5, 4]);
  assert.equal(measure(cwd, "--lines", "33-33", "--tolerance", "0.19").triples.total, 0);

  await writeFile(path.join(cwd, "合成 稿.md"), manuscript([5, 4, 5, 6, 1, 4, 1, 6, 5, 4, 5]));
  const after = measure(cwd, ...args);
  assert.notEqual(after.sha256, before.sha256);
  assert.equal(after.triples.total, 2);
  assert.deepEqual(after.triples.items.map(({ line }) => line), [33, 41]);
});

test("measures mixed units, Chinese punctuation, dialogue and soft wraps without a default tolerance", async (t) => {
  const text = "\uFEFF# 标题\r\n“**𠀀甲**；ＡＢ12……！”「乙…丙？」丁!戊?\r\n己\r\n庚。\r\n『辛』\r\n壬\r\n";
  const cwd = await fixture(t, text);
  const result = measure(cwd);
  assert.equal(result.path, "合成 稿.md");
  assert.equal(result.sha256, createHash("sha256").update(text).digest("hex"));
  assert.equal(result.count_unit, "mixed");
  assert.equal(result.triples, null);
  assert.deepEqual(result.sentences.items[0], { line: 2, ordinal: 1, han: 2, tokens: 2, length: 4 });
  assert.deepEqual(result.sentences.items.map(({ line, length }) => [line, length]), [
    [2, 4], [2, 2], [2, 1], [2, 1], [3, 2], [5, 1], [6, 1],
  ]);
  assert.equal(await readFile(path.join(cwd, "合成 稿.md"), "utf8"), text);
  assert.deepEqual(await readdir(cwd), ["合成 稿.md"]);
});

test("soft wraps inside dialogue and following narration preserve lengths and triple counts", async (t) => {
  const args = ["--tolerance", "0.2"];
  for (const [plain, wrapped, lengths] of [
    ["“甲乙。”丙。丁。", "“甲\n乙。”丙。丁。", [2, 1, 1]],
    ["「甲。」乙丙。丁。", "「甲。」乙\n丙。丁。", [1, 2, 1]],
    ["‘甲。’乙‘丙’丁。戊。", "‘甲。’乙‘丙’\n丁。戊。", [1, 3, 1]],
  ]) {
    for (const text of [plain, wrapped]) {
      const result = measure(await fixture(t, text), ...args);
      assert.deepEqual(result.sentences.items.map(({ length }) => length), lengths, text);
      assert.equal(result.triples.total, 0, text);
    }
  }
});

test("only a standalone quoted line closes unpunctuated dialogue and preserves following ordinals", async (t) => {
  const cwd = await fixture(t, "甲\n 『乙』 \n丙。\n“丁\n戊。”己。庚。");
  const result = measure(cwd, "--tolerance", "0");
  assert.deepEqual(result.sentences.items.map(({ line, ordinal, length }) => [line, ordinal, length]), [
    [1, 1, 1], [2, 1, 1], [3, 1, 1], [4, 1, 2], [5, 1, 1], [5, 2, 1],
  ]);
  assert.equal(result.triples.total, 1);
});

test("paginates complete counts and keeps triples within scenes", async (t) => {
  const cwd = await fixture(t, "甲。乙。\n* * *\n丙。丁。\n## 标题\n" + "甲。".repeat(50));
  const first = measure(cwd, "--tolerance", "0");
  assert.equal(first.sentences.total, 54);
  assert.equal(first.triples.total, 48);
  assert.ok(first.next_offset > 0 && first.next_offset < first.triples.total);
  const next = measure(cwd, "--tolerance", "0", "--offset", String(first.next_offset));
  assert.equal(next.next_offset, null);
  for (const list of ["sentences", "triples"]) {
    assert.equal(next[list].total, first[list].total);
    assert.equal(first[list].items.length + next[list].items.length, first[list].total);
  }
  assert.equal(next.triples.items.at(-1).ordinal, 48);
});

test("sentence summary includes lengths beyond the first page and skips all detail lists", async (t) => {
  const cwd = await fixture(t, "甲乙丙丁戊己庚辛壬癸。".repeat(20) + "甲。".repeat(20) + "乙丙丁戊。甲乙丙丁戊。");
  const page = measure(cwd, "--tolerance", "0");
  assert.equal(page.next_offset, 40);
  assert.equal(page.sentences.next_offset, undefined);
  const summary = measure(cwd, "--summary", "--tolerance", "0", "--json");
  assert.equal(summary.sha256, page.sha256);
  assert.equal(summary.next_offset, null);
  assert.deepEqual(summary.sentences, { total: 42, mean: 229 / 42, median: 4.5, min: 1, max: 10 });
  assert.deepEqual(summary.triples, { total: page.triples.total });
});

test("summary selects sentence starts and uses the same mixed lengths and triple boundaries", async (t) => {
  const cwd = await fixture(t, "# 标题\n甲\n乙。ABC12。甲乙丙。丁\n戊己庚。辛。");
  const result = measure(cwd, "--lines", "3-3", "--summary", "--tolerance", "1");
  assert.deepEqual(result.start_lines, [3, 3]);
  assert.equal(result.count_unit, "mixed");
  assert.deepEqual(result.sentences, { total: 3, mean: 3, median: 3, min: 2, max: 4 });
  assert.deepEqual(result.triples, { total: 2 });
  const empty = measure(cwd, "--summary", "--lines", "1-1");
  assert.deepEqual(empty.sentences, { total: 0, mean: null, median: null, min: null, max: null });
  assert.equal(empty.triples, null);
  assert.equal(empty.next_offset, null);
});

test("rejects invalid ranges, tolerances, arguments, paths and malformed UTF-8", async (t) => {
  const cwd = await fixture(t, "甲。\n乙。\n");
  for (const args of [
    ["--lines", "0-1"], ["--lines", "2-1"], ["--lines", "1-3"], ["--lines", "1.5-2"],
    ["--tolerance", ""], ["--tolerance", "NaN"], ["--tolerance", "1.1"], ["--tolerance=-0.1"],
    ["--offset", "-2"], ["--file", "合成 稿.md"], ["--unsupported"],
    ["--summary", "--literal", "甲"], ["--summary", "--offset", "0"], ["--summary", "--summary"],
  ]) {
    const result = run(cwd, "--file", "合成 稿.md", ...args);
    assert.notEqual(result.status, 0, args.join(" "));
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
  assert.equal(run(cwd, "--file", "../合成 稿.md").status, 2);
  assert.equal(run(cwd, "--file", path.join(cwd, "合成 稿.md")).status, 2);
  await writeFile(path.join(cwd, "合成 稿.md"), Buffer.from([0xff]));
  assert.equal(run(cwd, "--file", "合成 稿.md").status, 1);
});

test("literal profiles count exact whole-file matches and page repeated lines on one version", async (t) => {
  const text = "甲甲甲。𠀀〇😀\r\n甲甲。.*\n" + "乙".repeat(41);
  const cwd = await fixture(t, "\uFEFF" + text);
  const args = ["甲甲", ".*", "甲。𠀀", "〇😀甲", "乙"].flatMap((term) => ["--literal", term]);
  const result = measure(cwd, ...args);
  assert.deepEqual(measure(cwd, ...args, "--json"), result);
  assert.equal(result.code_points, [...text].length);
  assert.equal(result.han, 48);
  assert.deepEqual(result.literals.map((item) => item.total), [2, 1, 1, 0, 41]);
  assert.deepEqual(result.literals[0], { term: "甲甲", total: 2, lines: [1, 2] });
  assert.deepEqual(result.literals.at(-1).lines, Array(40).fill(3));
  const next = measure(cwd, ...args, "--offset", String(result.next_offset));
  assert.equal(next.sha256, measure(cwd).sha256);
  assert.deepEqual(next.literals.at(-1).lines, [3]);
  assert.equal(next.next_offset, null);
  for (const extra of [["--literal", ""], ["--literal", "乙"], ["--lines", "1-2"], ["--tolerance", "0"]]) {
    assert.equal(run(cwd, "--file", "合成 稿.md", ...args, ...extra).status, 2);
  }
});
