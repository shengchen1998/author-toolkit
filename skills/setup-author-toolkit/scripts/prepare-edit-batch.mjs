#!/usr/bin/env node

import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { prepareEditBatch, previewEditBatch } from "./lib/index.mjs";

const usage = `Usage:
  node scripts/prepare-edit-batch.mjs --project-root DIR --scope-id ID [--json]
    (--preview [--context N] [--repetitions] | --output .author-toolkit/.tmp/NAME.json) < edits.json

Both modes return JSON by default. --json is optional.
Read strict UTF-8 JSON from stdin:
  {"files":[{"path":"manuscript/1.md","input_sha256":"<64 lowercase hex digits>",
    "edits":[{"before":"unique literal","after":"exact replacement"}]}]}

For --preview only, the direct object may include scope_id matching --scope-id.
Group edits by path in the confirmed current scope. Each nonempty before must
match exactly once in the original with no overlaps. Use an empty after for removal.

To reuse whole items, supply instead:
  {"operation":"prose","candidates":["sessions/2026-01-18T090000Z-002_prose.md#C5"]}
Use the returned session_note.path and distinct C numbers. Each note needs one
top-level '- Operation:' matching its filename and the selected operation
(chapter-revision, prose or ai-cleanup) and one top-level '- Work performed:'.
Keep example fences on separate lines with 0–3 spaces relative to their field's
two-space indent. Close every fence. Keep examples out of nested lists, HTML
blocks and comments.
Outside fences, indent each direct item under Work performed with exactly two
spaces. Use one line with the confirmed scope_id and the files array above:
  - Candidate C5 {"scope_id":"scope-1","files":[{"path":"manuscript/1.md","input_sha256":"<hash>","edits":[{"before":"old","after":"new"}]}]}
Only selected items are combined. A shared path must have the same input_sha256.

--preview writes nothing. Shows hashes, original 1-based edit number, line and
column, and original and combined excerpts. --context gives Unicode code points
per side (0–2000, default 120). Each text marks the change by zero-based offset
and full length in code points. Changes over 2000 points truncate on the right.
--repetitions adds up to three repeated phrases touching the edit per preview
(four Han characters or three space-separated Latin words, exact case).
Counts refer to the shown excerpts. first_affected_occurrence is 1-based in
the combined excerpt. Assess meaning and intentional repetition in context.
On zero matches a preview may suggest one differing character and its position.
Verify the literal source and resubmit. No suggestion can produce a batch.
--output creates a fresh modify-only --batch for record-backup and complete-write.
Read the combined result in context before recording approval. Neither mode
grants approval or changes the manuscript.`;

if (hasHelpFlag(process.argv.slice(2))) {
  console.log(usage);
} else {
  try {
    const { values } = parseArgs({ options: {
      "project-root": { type: "string" },
      "scope-id": { type: "string" },
      json: { type: "boolean" },
      preview: { type: "boolean" },
      repetitions: { type: "boolean" },
      context: { type: "string" },
      output: { type: "string" },
    } });
    const { "project-root": root, "scope-id": scope, preview, context, repetitions, output } = values;
    if (!root || !scope || process.stdin.isTTY || (preview ? output !== undefined : !output) ||
        (repetitions && !preview) || (context !== undefined && (!preview || !/^\d+$/.test(context) || Number(context) > 2000))) {
      console.error(usage);
      process.exitCode = 2;
    } else {
      const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await buffer(process.stdin)));
      const result = preview
        ? await previewEditBatch(root, scope, input, context === undefined ? undefined : Number(context), { repetitions })
        : await prepareEditBatch(root, scope, output, input);
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.code?.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}
