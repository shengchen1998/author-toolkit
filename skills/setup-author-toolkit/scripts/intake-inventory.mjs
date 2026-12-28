#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  projectRootFromManifest,
  readIntakeInventory,
  validateManifest,
} from "./lib/index.mjs";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/intake-inventory.mjs --project-root DIR
  node scripts/intake-inventory.mjs --manifest FILE

JSON is the default output. The optional --json flag preserves it.

Return every current manuscript path, Unicode code-point count, SHA-256 hash,
structure metrics (lines, paragraphs, and quartiles { p25_line, p50_line,
p75_line }), and non-manuscript inventory exclusion as JSON. Hashes cover the
exact file bytes; counts cover the decoded text, including whitespace and
Markdown markup. lines counts 1-based lines (0 for empty files, dropping a
single trailing empty element after a final newline); paragraphs counts
contiguous runs of non-whitespace lines; quartiles reports the first 1-based
line whose cumulative raw-line Unicode code points (including line endings)
reach 25%, 50%, and 75% of characters (all null for empty files). Files must
contain valid UTF-8. The result uses inventory order, not author-confirmed
reading order. The command reads no shared-state artifacts beyond the manifest
and writes nothing. Argument errors exit 2; validation and filesystem failures
exit 1.`);
}

function options(args) {
  const result = {};
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--json") continue;
    if (["--project-root", "--manifest"].includes(args[index]) && args[index + 1] && !args[index + 1].startsWith("-")) {
      const field = args[index] === "--project-root" ? "projectRoot" : "manifest";
      result[field] = path.resolve(args[++index]);
    } else {
      throw argumentError(`unknown or incomplete argument: ${args[index]}`);
    }
  }
  if (Boolean(result.projectRoot) === Boolean(result.manifest)) {
    throw argumentError("provide exactly one of --project-root DIR or --manifest FILE");
  }
  return result;
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const selection = options(args);
    const manifestPath = selection.manifest ?? path.join(selection.projectRoot, ".author-toolkit", "project.json");
    const projectRoot = selection.projectRoot ?? projectRootFromManifest(manifestPath);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!validateManifest(manifest).valid) {
      throw new Error("intake inventory requires a valid v3.1 project manifest");
    }
    const inventory = await readIntakeInventory({ projectRoot, manifest });
    console.log(JSON.stringify({
      valid: true,
      manuscript_root: manifest.manuscript_root,
      ...inventory,
    }, null, 2));
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
