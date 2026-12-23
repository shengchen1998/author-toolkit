import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { builtinModules } from "node:module";
import path from "node:path";
import test from "node:test";

import { root } from "./helpers.mjs";

const BARE_NODE_BUILTINS = new Set(
  builtinModules.filter((name) => !name.startsWith("node:")),
);

const STATIC_IMPORT_OR_EXPORT_FROM =
  /^[ ]*(?:import|export)\s+(?:(?:\*\s+as\s+[$_\w]+|\*|\{[^}]*\}|[$_\w]+)(?:\s*,\s*(?:\*\s+as\s+[$_\w]+|\{[^}]*\}))?)\s+from\s+["']([^"']+)["']/gm;
const STATIC_SIDE_EFFECT_IMPORT = /^[ ]*import\s+["']([^"']+)["']/gm;

async function collectMjsFiles(directory, prefix) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      if (relative === "tests/.tmp") continue;
      files.push(...await collectMjsFiles(path.join(directory, entry.name), relative));
    } else if (entry.isFile() && entry.name.endsWith(".mjs")) {
      files.push(relative);
    }
  }
  return files.sort();
}

function lineNumberAt(source, index) {
  let line = 1;
  for (let offset = 0; offset < index; offset += 1) {
    if (source.charCodeAt(offset) === 10) line += 1;
  }
  return line;
}

function findBareBuiltinImports(source) {
  const violations = [];
  for (const regex of [STATIC_IMPORT_OR_EXPORT_FROM, STATIC_SIDE_EFFECT_IMPORT]) {
    regex.lastIndex = 0;
    for (const match of source.matchAll(regex)) {
      const specifier = match[1];
      if (BARE_NODE_BUILTINS.has(specifier)) {
        violations.push({
          line: lineNumberAt(source, match.index),
          specifier,
        });
      }
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

function findLeadingTabLines(source) {
  const lines = source.split(/\r?\n/);
  const offending = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\t/.test(lines[index])) {
      offending.push(index + 1);
    }
  }
  return offending;
}

test("all .mjs files under scripts/ and tests/ use the node: prefix for Node built-in imports", async () => {
  const files = [
    ...await collectMjsFiles(path.join(root, "scripts"), "scripts"),
    ...await collectMjsFiles(path.join(root, "tests"), "tests"),
  ];
  assert.ok(files.includes("scripts/writes.mjs"));
  assert.ok(files.includes("scripts/lib/publish-baseline.mjs"));
  assert.ok(files.includes("tests/code-style.test.mjs"));
  assert.ok(files.every((file) => !file.startsWith("skills/setup-author-toolkit/")));

  const violations = [];
  for (const relative of files) {
    const source = await readFile(path.join(root, relative), "utf8");
    for (const finding of findBareBuiltinImports(source)) {
      violations.push(`${relative}:${finding.line} uses bare Node built-in "${finding.specifier}" (expected "node:${finding.specifier}")`);
    }
  }

  assert.deepEqual(violations, []);
});

test("no .mjs file under scripts/ or tests/ uses leading tab indentation", async () => {
  const files = [
    ...await collectMjsFiles(path.join(root, "scripts"), "scripts"),
    ...await collectMjsFiles(path.join(root, "tests"), "tests"),
  ];
  assert.ok(files.length > 0);

  const violations = [];
  for (const relative of files) {
    const source = await readFile(path.join(root, relative), "utf8");
    for (const line of findLeadingTabLines(source)) {
      violations.push(`${relative}:${line} uses leading tab indentation`);
    }
  }

  assert.deepEqual(violations, []);
});

test("static code-style helpers detect bare Node built-ins and leading tabs without false positives", () => {
  const sample = [
    "import path from \"node:path\";",
    "import { readFile } from \"fs/promises\";",
    "import {",
    "  createHash,",
    "} from 'crypto';",
    "import * as cp from \"child_process\";",
    "import \"fs\";",
    "export { join } from \"path\";",
    "export * from \"node:url\";",
    "export { readJson } from \"./state-files.mjs\";",
    "import Ajv from \"ajv/dist/2020.js\";",
    "export function demo() {",
    "  return \"from \\\"fs\\\"\";",
    "}",
  ].join("\n");

  assert.deepEqual(findBareBuiltinImports(sample), [
    { line: 2, specifier: "fs/promises" },
    { line: 3, specifier: "crypto" },
    { line: 6, specifier: "child_process" },
    { line: 7, specifier: "fs" },
    { line: 8, specifier: "path" },
  ]);

  const tabSample = [
    "function demo() {",
    "\tconst indented = true;",
    "  const inlineTab = \"a\\tb\";",
    "  return indented && inlineTab;",
    "}",
  ].join("\n");

  assert.deepEqual(findLeadingTabLines(tabSample), [2]);
});
