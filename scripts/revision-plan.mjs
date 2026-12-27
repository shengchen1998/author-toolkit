#!/usr/bin/env node

import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { patchRevisionPlan, readRevisionPlan, verifyRevisionPlan } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/revision-plan.mjs verify --project-root DIR --plan PATH [--historical]
  node scripts/revision-plan.mjs patch --project-root DIR --plan PATH
    [--plan-id ID] [--revised-at UTC] [--section NAME --id ID --set 'Column=value' ...]

Use a project-relative template plan. verify checks Plan ID against <ID>.md,
ordered confirmed scope inputs, declared baselines and batch records. For older
template plans, --historical checks records for the stated scope only. Its JSON
reports records_valid and cannot establish current identity or versions.

patch prints draft Markdown only. Supply at least one change. Use --plan-id for
the new filename stem and --revised-at for a UTC timestamp ending in Z. To edit
one row, select Finding actions, Chapter batches or Story Bible batches by exact
heading and first-column ID. Repeat --set for distinct single-line non-ID cells,
e.g. --set 'Revision status=in_progress'. Save stdout separately, reassess inputs
and verify the new version. Neither command writes files or grants approval.`;

const args = process.argv.slice(2);
if (hasHelpFlag(args)) {
  console.log(usage);
} else {
  try {
    const command = args.shift();
    const options = { "project-root": { type: "string" }, plan: { type: "string" } };
    if (command === "patch") {
      options["plan-id"] = { type: "string" };
      options["revised-at"] = { type: "string" };
      options.section = { type: "string" };
      options.id = { type: "string" };
      options.set = { type: "string", multiple: true };
    } else {
      options.historical = { type: "boolean" };
    }
    const { values, tokens } = parseArgs({ args, options, tokens: true });
    const root = values["project-root"];
    const planId = values["plan-id"];
    const revisedAt = values["revised-at"];
    const row = [values.section, values.id, values.set];
    const invalidPatch = command === "patch" && (row.some(Boolean) ? !row.every(Boolean) : !planId && !revisedAt);
    if (!["verify", "patch"].includes(command) || !root || !values.plan || invalidPatch ||
        Object.keys(values).some((key) => !values[key] || (key !== "set" && tokens.filter((token) => token.name === key).length !== 1))) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const markdown = await readRevisionPlan(root, values.plan);
      if (command === "patch") process.stdout.write(patchRevisionPlan(markdown, { ...values, planId, revisedAt }));
      else console.log(JSON.stringify(await verifyRevisionPlan(root, markdown, values)));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
