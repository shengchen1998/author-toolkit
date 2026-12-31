#!/usr/bin/env node

import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const pageSize = 40;
const help = `Usage:
  node chinese-sentences.mjs --file FILE [--lines FIRST-LAST] [--tolerance R] [--summary | --offset N] [--json]

  node chinese-sentences.mjs --file FILE --literal TERM [--literal TERM ...] [--offset N] [--json]

Both modes return JSON by default. --json is optional.

Literal mode measures the whole decoded file (including line endings, excluding
the initial BOM). Count non-overlapping exact matches per term within each line.
The literals array contains { term, total, lines } in argument order. Each
term's lines array gives paged line numbers, repeated per hit.

Read one UTF-8 file relative to the working directory. JSON includes raw-byte
SHA-256 and sentence lengths (Han characters + Latin runs + decimal digit runs).
Use 1-based inclusive start lines. Only --tolerance (decimal 0 to 1) enables
overlapping triples. Both adjacent pairs must satisfy abs(x-y)/max(x,y) <= R.
The second and third sentences may start beyond LAST. Sentence mode pages
sentences.items and, with --tolerance, triples.items. Each list reports its full
total and at most ${pageSize} items. In either paged mode, use the top-level
next_offset as --offset on the same input until next_offset is null.

--summary measures all sentences starting in the selected lines (default:
whole file). It returns sentences.{total,mean,median,min,max} and, with
--tolerance, triples.total. No items are returned and next_offset is null.
With no sentences the four length statistics are null. Do not combine
--summary with --literal or --offset.`;

function options(args) {
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      file: { type: "string" },
      json: { type: "boolean" },
      literal: { type: "string", multiple: true },
      lines: { type: "string" },
      tolerance: { type: "string" },
      offset: { type: "string" },
      summary: { type: "boolean" },
    },
  });
  const names = tokens.filter((token) => token.kind === "option" && token.name !== "literal").map((token) => token.name);
  if (new Set(names).size !== names.length) throw new Error("duplicate option");
  const { file, lines, tolerance, offset = "0", literal, summary } = values;
  if (summary && (literal || values.offset !== undefined)) {
    throw new Error("--summary cannot be combined with --literal or --offset");
  }
  if (literal && (lines !== undefined || tolerance !== undefined || new Set(literal).size !== literal.length ||
      literal.some((term) => !term.trim() || /[\r\n]/.test(term)))) {
    throw new Error("--literal requires distinct nonblank single-line terms without --lines or --tolerance");
  }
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
    literal,
    summary,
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

function literalCounts(text, lines, terms, offset) {
  let codePoints = 0;
  let han = 0;
  for (const point of text) {
    codePoints++;
    if (/[\p{Unified_Ideograph}〇]/u.test(point)) han++;
  }
  const literals = terms.map((term) => {
    const hits = { term, total: 0, lines: [] };
    for (const [index, line] of lines.entries()) {
      for (let at = line.indexOf(term); at !== -1; at = line.indexOf(term, at + term.length)) {
        if (hits.total >= offset && hits.lines.length < pageSize) hits.lines.push(index + 1);
        hits.total++;
      }
    }
    return hits;
  });
  const next = offset + pageSize;
  return { code_points: codePoints, han, literals, next_offset: literals.some((item) => item.total > next) ? next : null };
}

function lengthStats(counts, total) {
  if (!total) return { mean: null, median: null, min: null, max: null };
  const lengths = [...counts.keys()].sort((a, b) => a - b);
  let sum = 0, seen = 0, lower, upper;
  for (const length of lengths) {
    const count = counts.get(length);
    sum += count * length;
    seen += count;
    if (seen >= total / 2) lower ??= length;
    if (seen > total / 2) upper ??= length;
  }
  return { mean: sum / total, median: (lower + upper) / 2, min: lengths[0], max: lengths.at(-1) };
}

async function measure({ file, range, tolerance, offset, literal, summary }) {
  const relative = path.relative(await realpath("."), await realpath(file));
  if (relative.split(path.sep)[0] === ".." || path.isAbsolute(relative) || !(await lstat(file)).isFile()) {
    throw new Error("--file must be a regular file inside the working directory");
  }
  const bytes = await readFile(file);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const lines = text.split(/\r\n?|\n/);
  if (lines.at(-1) === "") lines.pop();
  const [first, last] = range ?? [1, lines.length];
  if (range && (first > last || last > lines.length)) throw new Error("invalid or out-of-bounds --lines range");

  const source = { path: file, sha256: createHash("sha256").update(bytes).digest("hex"), offset };
  if (literal) return { ...source, ...literalCounts(text, lines, literal, offset) };
  const counts = summary ? new Map() : null;
  const list = () => summary ? { total: 0 } : { total: 0, items: [] };
  const result = {
    ...source,
    start_lines: lines.length ? [first, last] : null,
    count_unit: "mixed",
    length_rule: "Han characters + Latin runs + decimal digit runs",
    tolerance,
    sentences: list(),
    triples: tolerance === null ? null : list(),
  };
  function record(list, item) {
    if (!summary && list.total >= offset && list.items.length < pageSize) list.items.push(item);
    list.total++;
  }
  const selected = (sentence) => first <= sentence.line && sentence.line <= last;
  const close = (x, y) => Math.abs(x - y) / Math.max(x, y) <= tolerance;
  let a, b;
  for (const c of sentences(lines)) {
    if (c && selected(c)) {
      record(result.sentences, c);
      if (counts) counts.set(c.length, (counts.get(c.length) ?? 0) + 1);
    }
    if (result.triples && a && b && c && selected(a) && close(a.length, b.length) && close(b.length, c.length)) {
      record(result.triples, { line: a.line, ordinal: a.ordinal, lengths: [a.length, b.length, c.length] });
    }
    a = b;
    b = c;
  }
  if (counts) Object.assign(result.sentences, lengthStats(counts, result.sentences.total));
  result.next_offset = !summary && result.sentences.total > offset + pageSize ? offset + pageSize : null;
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
