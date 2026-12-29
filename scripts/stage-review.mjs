#!/usr/bin/env node

import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { stageReviewDraft } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/stage-review.mjs --project-root DIR [--json] < draft.json

The isolated reviewer supplies one UTF-8 JSON draft on stdin, for example:
  {"body":"Review text with scope and coverage","engine":{"notes":"scope_id=s1; review_mode=current-scope; subchecks=standards; reviewer=job-1; unit=chunk-1; context_source=isolated; operation_coverage=partial; coverage=full"},"findings":[]}
Use the assigned scope, mode, perspective, logical reviewer, unit and context.
Include actual coverage, applicable inputs and every current observation as a
complete finding v2 with a unique provisional ID. Use [] only for no observations.
Omit the "## Review reconciliation" heading. The CLI adds it at publication.
For caller consolidation use subchecks=intent,standards,fresh and unit=book.

Only the original bytes are written, create-only under .author-toolkit/.tmp/.
JSON returns path, sha256, finding_count and identity. Return them unchanged
to the caller. body_path, envelope_path and dispositions_path are unused names
for the caller's separate final inputs. This command reads no project history
and publishes no reports.`;

if (hasHelpFlag(process.argv.slice(2))) {
  console.log(usage);
} else {
  try {
    const { values, tokens } = parseArgs({
      options: { "project-root": { type: "string" }, json: { type: "boolean" } }, tokens: true,
    });
    const root = values["project-root"];
    if (!root || tokens.filter(({ name }) => name === "project-root").length !== 1 || process.stdin.isTTY) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const result = await stageReviewDraft(root, await buffer(process.stdin));
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
