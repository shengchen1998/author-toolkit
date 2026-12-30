#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  READING_ROUTES,
  readMarkdownRoute,
  readMarkdownSections,
} from "./lib/markdown-sections.mjs";
import { resolveSetupRoot } from "./lib/setup-payload.mjs";

const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
const setupRoot = resolveSetupRoot(path.join(scriptRoot, ".."));

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  const routeList = Object.keys(READING_ROUTES)
    .map((name) => `  - ${name}`)
    .join("\n");
  console.log(`Usage:
  node scripts/markdown-sections.mjs --file FILE [--preamble] [--section NAME]...
  node scripts/markdown-sections.mjs --route NAME [--part list|N]

Print the requested Markdown sections in document order. --section matches
exact ATX heading text first, then a unique lowercase heading anchor such as
review-matches or "#review-matches". Sections end before the next heading of
the same or a higher level. --preamble prints content before the first level-two heading.
Headings inside fenced code blocks are ignored. At least one --section or
--preamble is required with --file.

--route NAME expands a named multi-file reading route from the sibling skills
directory, resolving source headers and relative Markdown file links to
installed paths. Mutually exclusive with --file, --preamble, and --section.
With --route, use --part list to list the numbered source paths without reading
them. --part N prints one source block (1-based) with matching start and end
markers. Omit --part to print the entire route.
Available routes:
${routeList}

This helper writes nothing and does not inspect project state. Argument errors
exit 2; read failures and unknown or ambiguous sections exit 1.`);
}

function options(args) {
  const result = { sections: [], preamble: false };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--route") {
      const route = args[++index];
      if (!route || route.startsWith("--")) throw argumentError("--route requires a name");
      if (result.route) throw argumentError("--route cannot be repeated");
      result.route = route;
    } else if (args[index] === "--part") {
      if (result.part !== undefined) throw argumentError("--part cannot be repeated");
      const part = args[++index];
      if (part !== "list" && !/^[1-9]\d*$/.test(part)) {
        throw argumentError("--part requires list or a positive integer");
      }
      result.part = part === "list" ? part : Number(part);
    } else if (args[index] === "--file") {
      const filePath = args[++index];
      if (!filePath || filePath.startsWith("--")) throw argumentError("--file requires a path");
      if (result.filePath) throw argumentError("--file cannot be repeated");
      result.filePath = filePath;
    } else if (args[index] === "--section") {
      const section = args[++index];
      if (!section || section.startsWith("--")) throw argumentError("--section requires a name");
      if (!result.sections.includes(section)) result.sections.push(section);
    } else if (args[index] === "--preamble") {
      if (result.preamble) throw argumentError("--preamble cannot be repeated");
      result.preamble = true;
    } else {
      throw argumentError(`unknown argument: ${args[index]}`);
    }
  }
  if (result.route) {
    if (result.filePath || result.preamble || result.sections.length > 0) {
      throw argumentError("--route cannot be combined with --file, --preamble, or --section");
    }
    return { route: result.route, part: result.part };
  }
  if (result.part !== undefined) throw argumentError("--part requires --route");
  if (!result.filePath) throw argumentError("--file or --route is required");
  if (!result.preamble && result.sections.length === 0) {
    throw argumentError("at least one --section or --preamble is required");
  }
  return result;
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const selection = options(args);
    console.log(
      selection.route
        ? await readMarkdownRoute({ ...selection, setupRoot })
        : await readMarkdownSections({ ...selection, allowAnchors: true }),
    );
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
