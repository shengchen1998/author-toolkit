#!/usr/bin/env node

import { readMarkdownSections } from "./lib/markdown-sections.mjs";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/markdown-sections.mjs --file FILE [--preamble] [--section NAME]...

Print the requested Markdown sections in document order. Sections match exact
ATX heading text at any level and end before the next heading of the same or a
higher level. --preamble prints content before the first level-two heading.
Headings inside fenced code blocks are ignored. At least one --section or
--preamble is required. This helper writes nothing and does not inspect project
state. Argument errors exit 2; read failures and unknown or ambiguous sections
exit 1.`);
}

function options(args) {
  const result = { sections: [], preamble: false };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--file") {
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
  if (!result.filePath) throw argumentError("--file is required");
  if (!result.preamble && result.sections.length === 0) {
    throw argumentError("at least one --section or --preamble is required");
  }
  return result;
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    usage();
  } else {
    const selection = options(args);
    console.log(await readMarkdownSections(selection));
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
