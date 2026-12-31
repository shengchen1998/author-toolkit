#!/usr/bin/env node

import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { parseJson, patchRevisionPlan, readRevisionPlan, revisionPlanRefreshInputs, saveRevisionPlan, verifyRevisionPlan } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/revision-plan.mjs verify --project-root DIR --plan PATH [--historical | [--summary] [--batch ID]] [--json]
  node scripts/revision-plan.mjs refresh-inputs --project-root DIR --plan PATH [--json]
  node scripts/revision-plan.mjs patch --project-root DIR --plan PATH
    [--plan-id ID] [--revised-at UTC] [--append-change TEXT]
    [--row JSON ... | --section NAME --id ID --set 'Column=value' ...]
    [--refresh [--save [--json]]]

verify, refresh-inputs and patch --refresh --save return JSON by default and accept --json.
Use a project-relative template plan. verify checks Plan ID against <ID>.md,
ordered confirmed scope inputs, declared baselines and batch records. For older
template plans, --historical checks records for the stated scope only. Its JSON
reports records_valid and cannot establish current identity or versions.
For a current plan, --summary groups Finding actions IDs by tracker status
(including unmatched), counts rows with no Author decision and totals batch
statuses across both tables. These counts do not establish evidence currency
or current-draft revision convergence.
--batch ID verifies the entire current plan and returns selection.batches
from both tables and selection.finding_actions with that exact Batch cell.
Check split batches, related decisions and dependencies separately.

refresh-inputs prints JSON for --refresh on the same confirmed scope and
ordered paths. It hashes the baselines used in the source plan and omits
unused ones. Check the versions, baseline contents and evidence before use.
This read-only projection neither verifies batch records nor adopts the plan.

patch prints draft Markdown unless --save is set. Supply at least one change. Use --plan-id for
the new filename stem and --revised-at for a UTC timestamp ending in Z.
--append-change adds a single-line bullet under the unique ## Plan changes.

Repeat --row once per distinct heading and first-column ID in Finding actions,
Chapter batches or Story Bible batches. Use exact non-ID column names and
single-line Markdown strings. Optional expect checks original cells including
Markdown markup, ignoring outer whitespace. For example:
  --row '{"section":"Finding actions","id":"F1","set":{"Batch":"B1"}}'
  --row '{"section":"Chapter batches","id":"B1","set":{"Revision status":"in_progress"},"expect":{"Revision status":"proposed"}}'
For one row, --section NAME --id ID with repeated --set 'Column=value' is also
supported.

--refresh requires a new --plan-id, --revised-at and --append-change. Reassess
evidence first. Supply one nonempty UTF-8 JSON object on stdin. Optional fields:
  inputs: ordered [[path,sha256],...] for the same scope and paths, or
    "unchanged" to retain and verify the existing manuscript versions
  story_bible, draft_baseline: [path,sha256] or "unused"
  source_reports, other_evidence: complete single-line text for the source
    reports and other evidence and confirmed requests fields, respectively
  replace_pending: object keyed by the exact table names above. For each
    included table supply all pending rows in order as arrays of strings
    in template column order. [] removes all pending rows in that table.
Omitted fields and tables stay unchanged apart from explicit row edits.
Rows with author decisions and done or deferred batches are protected. An
approved batch can only move to done with a verified receipt. That edit may
fill a missing Backup ID and update Result or follow-up.
Edits to pending rows in a replaced table must move them into protected status
before replacement. New rows require no decision or write IDs and only proposed
or in_progress batch status. For row edits only: {"inputs":"unchanged"}
Only --refresh verifies the result against the project. Add --save to create
.author-toolkit/revision-plan/<new-id>.md under the project write lock and
return its path and sha256. Existing files are never overwritten. Verify the
saved file and reassess evidence before adoption. Neither command grants approval.`;

const args = process.argv.slice(2);
if (hasHelpFlag(args)) {
  console.log(usage);
} else {
  try {
    const command = args.shift();
    const options = { "project-root": { type: "string" }, plan: { type: "string" }, json: { type: "boolean" } };
    if (command === "patch") {
      options.refresh = { type: "boolean" };
      options.save = { type: "boolean" };
      options["plan-id"] = { type: "string" };
      options["revised-at"] = { type: "string" };
      options["append-change"] = { type: "string" };
      options.row = { type: "string", multiple: true };
      options.section = { type: "string" };
      options.id = { type: "string" };
      options.set = { type: "string", multiple: true };
    } else if (command === "verify") {
      options.historical = { type: "boolean" };
      options.summary = { type: "boolean" };
      options.batch = { type: "string" };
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
    const invalidRefresh = values.refresh && (!planId || !revisedAt || !appendChange || process.stdin.isTTY);
    if (!["verify", "refresh-inputs", "patch"].includes(command) || !root || !values.plan || invalidPatch || invalidRefresh ||
        (values.save && !values.refresh) || (command === "patch" && values.json && !values.save) ||
        (values.historical && (values.summary || values.batch)) ||
        Object.keys(values).some((key) => !values[key] || (!options[key].multiple && tokens.filter((token) => token.name === key).length !== 1))) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      if (command === "patch") {
        const rows = values.row?.map((text, i) => parseJson(text, `--row ${i + 1}`));
        const refresh = values.refresh
          ? parseJson(new TextDecoder("utf-8", { fatal: true }).decode(await buffer(process.stdin)), "--refresh")
          : undefined;
        const changes = { ...values, rows, planId, revisedAt, appendChange, refresh };
        if (values.save) {
          console.log(JSON.stringify(await saveRevisionPlan(root, changes)));
        } else {
          const draft = patchRevisionPlan(await readRevisionPlan(root, values.plan), changes);
          if (values.refresh) await verifyRevisionPlan(root, draft, { plan: `${planId}.md` });
          process.stdout.write(draft);
        }
      } else {
        const markdown = await readRevisionPlan(root, values.plan);
        const result = command === "refresh-inputs"
          ? await revisionPlanRefreshInputs(root, markdown, values.plan)
          : await verifyRevisionPlan(root, markdown, values);
        console.log(JSON.stringify(result));
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
