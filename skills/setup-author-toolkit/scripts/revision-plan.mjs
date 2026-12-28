#!/usr/bin/env node

import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { patchRevisionPlan, readRevisionPlan, verifyRevisionPlan } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/revision-plan.mjs verify --project-root DIR --plan PATH [--historical] [--json]
  node scripts/revision-plan.mjs patch --project-root DIR --plan PATH
    [--plan-id ID] [--revised-at UTC] [--append-change TEXT]
    [--row JSON ... | --section NAME --id ID --set 'Column=value' ...]

Only verify accepts --json. JSON is already its default output.
Use a project-relative template plan. verify checks Plan ID against <ID>.md,
ordered confirmed scope inputs, declared baselines and batch records. For older
template plans, --historical checks records for the stated scope only. Its JSON
reports records_valid and cannot establish current identity or versions.

patch prints draft Markdown only. Supply at least one change. Use --plan-id for
the new filename stem and --revised-at for a UTC timestamp ending in Z.
--append-change adds a single-line bullet under the unique ## Plan changes.

Repeat --row once per distinct heading and first-column ID in Finding actions,
Chapter batches or Story Bible batches. Use exact non-ID column names and
single-line Markdown strings. Optional expect checks original cells including
Markdown markup, ignoring outer whitespace. For example:
  --row '{"section":"Finding actions","id":"F1","set":{"Batch":"B1"}}'
  --row '{"section":"Chapter batches","id":"B1","set":{"Revision status":"in_progress"},"expect":{"Revision status":"proposed"}}'
For one row, --section NAME --id ID with repeated --set 'Column=value' is also
supported. Any failed check suppresses the entire draft. Save stdout separately,
reassess inputs and verify the new version. Neither command writes files or
grants approval.`;

function parseRow(text, index) {
  let row;
  try {
    row = JSON.parse(text);
  } catch {
    throw new Error(`--row ${index + 1} requires valid JSON`);
  }
  // JSON.parse drops duplicate keys. Count member separators outside strings before and after parsing.
  const members = (json) => json.replace(/"(?:[^"\\]|\\.)*"/g, "").match(/:/g)?.length ?? 0;
  if (members(text) !== members(JSON.stringify(row))) throw new Error(`--row ${index + 1} has duplicate keys`);
  return row;
}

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
      options["append-change"] = { type: "string" };
      options.row = { type: "string", multiple: true };
      options.section = { type: "string" };
      options.id = { type: "string" };
      options.set = { type: "string", multiple: true };
    } else {
      options.historical = { type: "boolean" };
      options.json = { type: "boolean" };
    }
    const { values, tokens } = parseArgs({ args, options, tokens: true });
    const root = values["project-root"];
    const planId = values["plan-id"];
    const revisedAt = values["revised-at"];
    const appendChange = values["append-change"];
    const single = [values.section, values.id, values.set];
    const invalidPatch = command === "patch" && (single.some(Boolean)
      ? !single.every(Boolean) || values.row
      : !values.row && !planId && !revisedAt && !appendChange);
    if (!["verify", "patch"].includes(command) || !root || !values.plan || invalidPatch ||
        Object.keys(values).some((key) => !values[key] || (!options[key].multiple && tokens.filter((token) => token.name === key).length !== 1))) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const markdown = await readRevisionPlan(root, values.plan);
      if (command === "patch") {
        const rows = values.row?.map(parseRow);
        process.stdout.write(patchRevisionPlan(markdown, { ...values, rows, planId, revisedAt, appendChange }));
      } else console.log(JSON.stringify(await verifyRevisionPlan(root, markdown, values)));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
