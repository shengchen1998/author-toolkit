#!/usr/bin/env node

import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { prepareEditBatch } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/prepare-edit-batch.mjs --project-root DIR --scope-id ID
    --output .author-toolkit/.tmp/NAME.json < edits.json

Read strict UTF-8 JSON from stdin:
  {"files":[{"path":"manuscript/1.md","input_sha256":"<64 lowercase hex digits>",
    "edits":[{"before":"unique literal","after":"exact replacement"}]}]}

Group accepted edits by path in the confirmed current scope. Each nonempty
before must match exactly once in the original with no overlaps. Use an empty
after for removal. Creates a new modify-only --batch for record-backup and
complete-write. Read the combined result in context before recording approval.
Preparation neither grants approval nor changes the manuscript.`;

if (hasHelpFlag(process.argv.slice(2))) {
  console.log(usage);
} else {
  try {
    const { values } = parseArgs({ options: {
      "project-root": { type: "string" },
      "scope-id": { type: "string" },
      output: { type: "string" },
    } });
    if (!values["project-root"] || !values["scope-id"] || !values.output || process.stdin.isTTY) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(await buffer(process.stdin));
      const result = await prepareEditBatch(values["project-root"], values["scope-id"], values.output, JSON.parse(raw));
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
