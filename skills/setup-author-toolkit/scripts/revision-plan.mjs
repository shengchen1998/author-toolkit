#!/usr/bin/env node

import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { patchRevisionPlan, readRevisionPlan, verifyRevisionPlan } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/revision-plan.mjs verify --project-root DIR --plan PATH
  node scripts/revision-plan.mjs patch --project-root DIR --plan PATH
    --section NAME --id ID --set 'Column=value' [--set 'Column=value' ...]

Use a project-relative template plan. verify checks current-scope batch rows
against project records and prints JSON. patch prints draft Markdown only,
without evidence checks. Select Finding actions, Chapter batches or Story Bible
batches by exact heading and first-column ID. Supply single-line Markdown cells
using exact non-ID column names, e.g. --set 'Revision status=in_progress'.
Save stdout separately and verify the new version. Neither command writes
files, grants approval or decides how to split a batch.`;

const args = process.argv.slice(2);
if (hasHelpFlag(args)) {
  console.log(usage);
} else {
  try {
    const command = args.shift();
    const options = { "project-root": { type: "string" }, plan: { type: "string" } };
    if (command === "patch") {
      options.section = { type: "string" };
      options.id = { type: "string" };
      options.set = { type: "string", multiple: true };
    }
    const { values, tokens } = parseArgs({ args, options, tokens: true });
    if (!["verify", "patch"].includes(command) || Object.keys(options).some((key) => !values[key] ||
        (key !== "set" && tokens.filter((token) => token.name === key).length !== 1))) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const root = values["project-root"];
      const markdown = await readRevisionPlan(root, values.plan);
      if (command === "patch") process.stdout.write(patchRevisionPlan(markdown, values));
      else console.log(JSON.stringify(await verifyRevisionPlan(root, markdown)));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
