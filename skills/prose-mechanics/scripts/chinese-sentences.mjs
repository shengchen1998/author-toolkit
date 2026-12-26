#!/usr/bin/env node

import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const pageSize = 40;
const help = `Usage:
  node chinese-sentences.mjs --file FILE [--lines FIRST-LAST] [--tolerance R] [--offset N]

Read one UTF-8 file relative to the working directory. JSON includes raw-byte
SHA-256 and sentence lengths (Han characters + Latin runs + decimal digit runs).
Use 1-based inclusive start lines. Only --tolerance (decimal 0 to 1) enables
overlapping triples. Both adjacent pairs must satisfy abs(x-y)/max(x,y) <= R.
The second and third sentences may start beyond LAST. Each list reports its full
total and at most ${pageSize} items. Pass next_offset to continue on the same input.`;

function options(args) {
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      file: { type: "string" },
      lines: { type: "string" },
      tolerance: { type: "string" },
      offset: { type: "string", default: "0" },
    },
  });
  const names = tokens.filter((token) => token.kind === "option").map((token) => token.name);
  if (new Set(names).size !== names.length) throw new Error("duplicate option");
  const { file, lines, tolerance, offset } = values;
  if (!file?.trim() || /^(?:[~/]|[a-zA-Z][\w+.-]*:)|\\/.test(file) || file.split("/").includes("..")) {
    throw new Error("--file requires a portable relative path");
  }
  if (tolerance !== undefined && !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(tolerance)) {
    throw new Error("--tolerance requires a decimal from 0 to 1");
  }
  if (!/^\d+$/.test(offset) || !Number.isSafeInteger(Number(offset))) {
    throw new Error("--offset requires a nonnegative integer");
  }
  if (lines !== undefined && !/^[1-9]\d*-[1-9]\d*$/.test(lines)) {
    throw new Error("--lines requires FIRST-LAST with positive integers");
  }
  return {
    file,
    range: lines?.split("-").map(Number),
    tolerance: tolerance === undefined ? null : Number(tolerance),
    offset: Number(offset),
  };
}

function* sentences(lines) {
  let current = null;
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    const divider = /^(?:#{1,6}(?:\s|$)|(?:[-*_—＊=]\s*){3,}$)/u.test(line);
    const dialogue = /^(?:“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』)$/u.test(line);
    if (current && (!line || divider || dialogue)) {
      yield current;
      current = null;
    }
    if (divider) {
      yield null;
      continue;
    }
    let ordinal = 0;
    for (const [, end, han] of line.matchAll(/([。！？!?]|…{2,})[”’」』]*|([\p{Unified_Ideograph}〇])|\p{Script=Latin}+|\p{Nd}+/gu)) {
      if (end) {
        if (current) yield current;
        current = null;
        continue;
      }
      current ??= { line: index + 1, ordinal: ++ordinal, han: 0, tokens: 0, length: 0 };
      current[han ? "han" : "tokens"]++;
      current.length++;
    }
    if (current && dialogue) {
      yield current;
      current = null;
    }
  }
  if (current) yield current;
}

async function measure({ file, range, tolerance, offset }) {
  const relative = path.relative(await realpath("."), await realpath(file));
  if (relative.split(path.sep)[0] === ".." || path.isAbsolute(relative) || !(await lstat(file)).isFile()) {
    throw new Error("--file must be a regular file inside the working directory");
  }
  const bytes = await readFile(file);
  const lines = new TextDecoder("utf-8", { fatal: true }).decode(bytes).split(/\r\n?|\n/);
  if (lines.at(-1) === "") lines.pop();
  const [first, last] = range ?? [1, lines.length];
  if (range && (first > last || last > lines.length)) throw new Error("invalid or out-of-bounds --lines range");

  const result = {
    path: file,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    start_lines: lines.length ? [first, last] : null,
    count_unit: "mixed",
    length_rule: "Han characters + Latin runs + decimal digit runs",
    tolerance,
    offset,
    sentences: { total: 0, items: [] },
    triples: tolerance === null ? null : { total: 0, items: [] },
  };
  function record(list, item) {
    if (list.total >= offset && list.items.length < pageSize) list.items.push(item);
    list.total++;
  }
  const selected = (sentence) => first <= sentence.line && sentence.line <= last;
  const close = (x, y) => Math.abs(x - y) / Math.max(x, y) <= tolerance;
  let a, b;
  for (const c of sentences(lines)) {
    if (c && selected(c)) record(result.sentences, c);
    if (result.triples && a && b && c && selected(a) && close(a.length, b.length) && close(b.length, c.length)) {
      record(result.triples, { line: a.line, ordinal: a.ordinal, lengths: [a.length, b.length, c.length] });
    }
    a = b;
    b = c;
  }
  result.next_offset = result.sentences.total > offset + pageSize ? offset + pageSize : null;
  return result;
}

const args = process.argv.slice(2);
const flags = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
if (flags.includes("--help") || flags.includes("-h")) {
  console.log(help);
} else {
  let selection;
  try {
    selection = options(args);
    console.log(JSON.stringify(await measure(selection)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = selection ? 1 : 2;
  }
}
