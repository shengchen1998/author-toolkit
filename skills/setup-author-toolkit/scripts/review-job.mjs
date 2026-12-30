#!/usr/bin/env node

import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { advanceReviewJob, parseJson, prepareReviewJob } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/review-job.mjs prepare --project-root DIR [--json]
  node scripts/review-job.mjs advance --project-root DIR --review-job PATH
    --job-sha256 HASH --report PATH --report-sha256 HASH
    [--synthesis-input-sha256 HASH] [--next-synthesis-input] [--json]

prepare reads one UTF-8 JSON object on stdin. Choose a new job_id and the
confirmed scope_id, mode (current-scope, final or request), perspective
(intent, standards or fresh) and context_budget. For example, for one file
that fits one reading assignment:
  {"job_id":"round-1","scope_id":"scope-1","mode":"current-scope","perspective":"standards","context_budget":{"profile":"one scene","estimate_tokens":4096}}
For multiple files or split readings add chunks in reading order, e.g.
  "chunks":[{"chunk_id":"c1","sources":["manuscript/1.md",{"path":"manuscript/2.md","line_start":1,"line_end":5}]}]
A path selects a whole file. Request review requires explicit ranges throughout.
Supply "volumes":[{"volume_id":"v1","chunk_ids":["c1"]}] for custom grouping.
Omission selects one volume. Use distinct unit IDs and reserve book.
Creates .author-toolkit/reviews/<job_id>.json and initial fresh reader-state
when applicable. Returns path, sha256, next and job. Never reuse a job ID.

advance links one registered report after the caller verifies reading, coverage
and isolation. Supply project-relative paths and the exact job and report hashes.
For intent and standards volumes and books, pass --synthesis-input-sha256
with the digest of synthesis_input used at dispatch. Copy the returned
synthesis reference into the session note with the actual dispatch details.
Omit this option for chunks and fresh review.
Add --next-synthesis-input to return synthesis_input and synthesis_input_sha256
when the next intent or standards synthesis has just this report as its only
child. Otherwise these fields are absent. For other intent or standards
syntheses and on resume use validate --synthesis-input with all child hashes.
For fresh, save the reader's own updated state matching the new link first.
The book step declares full job coverage. Verify all completion conditions before
this step. Returns path, sha256, next and any next review_unit for the caller.
On interruption validate the job and check the report, tracker and any state
before retrying. Neither command publishes a report or performs collection.`;

const args = process.argv.slice(2);
if (hasHelpFlag(args)) {
  console.log(usage);
} else {
  try {
    const command = args.shift();
    const required = ["project-root"];
    if (command === "advance") required.push("review-job", "job-sha256", "report", "report-sha256");
    const options = Object.fromEntries(required.map((name) => [name, { type: "string" }]));
    if (command === "advance") {
      options["synthesis-input-sha256"] = { type: "string" };
      options["next-synthesis-input"] = { type: "boolean" };
    }
    const { values, tokens } = parseArgs({ args, options: { ...options, json: { type: "boolean" } }, tokens: true });
    if (!["prepare", "advance"].includes(command) || required.some((name) => !values[name]) ||
        tokens.length !== Object.keys(values).length || (command === "prepare" && process.stdin.isTTY)) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const root = values["project-root"];
      const result = command === "prepare"
        ? await prepareReviewJob(root, parseJson(new TextDecoder("utf8", { fatal: true }).decode(await buffer(process.stdin)), "prepare"))
        : await advanceReviewJob(root, {
          jobPath: values["review-job"], jobSha256: values["job-sha256"],
          report: values.report, reportSha256: values["report-sha256"],
          synthesisInputSha256: values["synthesis-input-sha256"],
          nextSynthesisInput: values["next-synthesis-input"],
        });
      console.log(JSON.stringify(result));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
