#!/usr/bin/env node

import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { finalizeReviewDraft, stageReviewDraft } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/stage-review.mjs --project-root DIR [--review-job PATH] [--json] < draft.json
  node scripts/stage-review.mjs --project-root DIR --finalize DRAFT_PATH
       --review-draft-sha256 HASH --review-draft-count N [--json] < final.json

The isolated reviewer supplies one UTF-8 JSON draft on stdin, for example:
  {"body":"Review text with scope and coverage","engine":{"notes":"scope_id=s1; review_mode=current-scope; subchecks=standards; reviewer=job-1; unit=chunk-1; context_source=isolated; operation_coverage=partial; coverage=full"},"findings":[]}
Use the assigned scope, mode, perspective, logical reviewer, unit and context.
Include actual coverage, applicable inputs and every current observation as a
complete finding v2 with a unique provisional ID. Use [] only for no observations.
For an assigned unit pass --review-job PATH. Include a short location.quote for
each line. Use scope=passage with line, end_line and ordered … fragments for
evidence across lines. In the body cite verbatim text as \`path:line\`「quote」
or \`path:start-end\`「quote」. Check suggested lines against the assigned text,
correct the draft and resubmit. The CLI never relocates an observation.
Omit the "## Review reconciliation" heading. The CLI adds it at publication.
For caller consolidation omit --review-job and use subchecks=intent,standards,fresh and unit=book.

The reviewer stages the original bytes create-only under .author-toolkit/.tmp/.
JSON returns path, sha256, finding_count and identity. Return them unchanged
to the caller. body_path, envelope_path and dispositions_path are unused names
for the caller's separate final inputs.

Only the caller uses --finalize. Supply the returned project-relative path,
sha256 and finding_count, omit --review-job and send one UTF-8 JSON object
on stdin with exactly body (Markdown string), envelope (object) and dispositions
(array). The CLI verifies the original, creates the three files without overwriting
and returns the same paths, identity, sha256 and finding_count. Use scaffold-report
to check dispositions and publish. Neither mode reads project history.`;

if (hasHelpFlag(process.argv.slice(2))) {
  console.log(usage);
} else {
  try {
    const { values, tokens } = parseArgs({
      options: {
        "project-root": { type: "string" }, "review-job": { type: "string" }, json: { type: "boolean" },
        finalize: { type: "string" }, "review-draft-sha256": { type: "string" }, "review-draft-count": { type: "string" },
      },
      tokens: true,
    });
    const { "project-root": root, "review-job": job, finalize, "review-draft-sha256": hash, "review-draft-count": count } = values;
    const validMode = finalize === undefined
      ? job !== "" && hash === undefined && count === undefined
      : finalize && job === undefined && /^[a-f0-9]{64}$/.test(hash) &&
        /^(0|[1-9]\d*)$/.test(count) && Number.isSafeInteger(Number(count));
    if (!root || !validMode || tokens.length !== Object.keys(values).length || process.stdin.isTTY) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const bytes = await buffer(process.stdin);
      const result = finalize
        ? await finalizeReviewDraft(root, bytes, { path: finalize, sha256: hash, finding_count: Number(count) })
        : await stageReviewDraft(root, bytes, job);
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
