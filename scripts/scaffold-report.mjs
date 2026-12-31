#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { timestampWarnings } from "./lib/artifact-time.mjs";
import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  projectRootFromManifest,
  REPORT_STAGES,
  validateManifest,
} from "./lib/index.mjs";
import { writeScaffoldedReport } from "./lib/report-scaffold.mjs";
import { proseAudits } from "./lib/prose-coverage.mjs";
import { resolveSetupRoot } from "./lib/setup-payload.mjs";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/scaffold-report.mjs --manifest FILE
    (--output PATH | --output-dir PATH | --preview)
    --body FILE --envelope FILE [--created-at TIMESTAMP]
    [--review-draft FILE --review-draft-sha256 HASH --review-draft-count N --review-dispositions FILE]
    [--review-job FILE [--advance-job JOB_SHA256 [--synthesis-input-sha256 HASH]]] [--preview-sha256 HASH]
    [--preset STAGE --scope-id ID [--input PATH ...] [--fill-inventory] [--author-goal TEXT]]
    [--accumulate prose] [--audit NAME ...]
    [--dependency PATH ...] [--no-baseline-dependency]
    [--record-findings] [--reuse-finding-id ID ...] [--cleanup-inputs] [--json]

Create one report v2 beneath the manifest's registered reports path.
Supply either --output PATH or --output-dir PATH (mutually exclusive).
--output-dir derives <output-dir>/<YYYY-MM-DDTHHMMSSZ>_<stage>.md from the
resolved UTC created_at timestamp and stage beneath the registered reports path.
The body supplies the human-readable report and Language coverage section.
The body must not contain fenced code blocks; the CLI appends the single
fenced report v2 \`json\` block. The envelope supplies report fields and findings;
skill.name selects the installed sibling SKILL.md whose declared version fills
skill.version. A conflicting supplied skill.version is rejected. The CLI defaults
a missing findings field to [] outside reviews and defaults an omitted report_id to
<STAGE>-<YYYYMMDDTHHMMSSZ> when a valid stage is present. created_at is optional;
when both --created-at and envelope.created_at are omitted, the CLI uses the current UTC time.
Same-second reruns can add -002, -003, ... after Z to automatic filenames and
IDs. Explicit timestamps fix the derived filename and warn if over 5 minutes
in the future. Supply --created-at as an RFC 3339 date-time, for example 2026-11-29T18:10:56Z. A stage
preset supplies schema_version, stage, project language, current-scope SHA-256
inputs, and scope_id in engine.notes. In an und project only, --preset prose
also accepts an explicit en or zh family tag in envelope.language for selected
sources. Keep und for a mixed synthesis. Repeat --input to select scope files;
otherwise all are selected. Repeat --dependency (with or without --preset) to
hash non-scope regular files inside the project root and append them as SHA-256
inputs; duplicate input paths are rejected. envelope.inputs supplies additional
non-scope inputs. For revise-draft with --preset intake, the body must contain
every bullet label and level-two heading from the installed intake report
template, in any order. Its manuscript inventory table must contain exactly the
current-scope paths in reading order with current Unicode code-point counts and
SHA-256 hashes. This intake mode checks scope currency and rejects --input;
additional non-scope envelope.inputs and --dependency inputs remain accepted.
Use --fill-inventory only for revise-draft intake with a confirmed scope.
Leave the template's inventory header and separator with no rows. The CLI
fills and checks the published rows without rewriting the supplied body.
Without the flag, supply the complete table. Use UTF-8 for all report inputs.
For revise-draft intake, pass --author-goal TEXT for the latest request
on one line (unknown if unspecified). Leave exactly one Current author goal
field blank or set to unknown in the body. Prior approvals belong in session
records. Omit the option to supply the goal directly in a fresh body.
With --preset diagnostics or --preset characters, when a regular
draft-baseline.md file exists at the project root and is absent from resolved
inputs, the CLI fails before writing or cleaning up inputs; pass
--dependency draft-baseline.md, or pass --no-baseline-dependency when the pass
intentionally does not depend on draft-baseline.md (only valid with those
presets and rejected if draft-baseline.md is already in resolved inputs).
For diagnostics and characters write current conclusions. Publication rejects
appending to a retained report's whole body beyond the shared template when
scope, stage and audit match but a shared input has a different SHA-256.
For findings with location.quote whose location.file matches a current-hash
SHA-256 input, the CLI verifies the quotation against the file before
publication. The CLI validates the complete report before publication and
refuses to overwrite any existing destination. JSON includes sha256 of the
published Markdown. --record-findings ingests the
newly created report into the audit tracker under the shared write lock
(returning record_findings in JSON output). Failure before tracker replacement
rolls back only the new report. On subsequent failure retain it and verify
the tracker and job before resuming. Use direct, non-symlink output directories.
For --preset prose, repeat --audit NAME in requested order for a narrower
selection (default all 18). A full standard synthesis must match that selection
and the verified units on the selected inputs. Full standard sources must
declare the exact subchecks in engine.notes. With --record-findings, add
--accumulate prose to register a full source as one unit (ID = report_id,
path = <reports>/coverage/<report_id>.json), or publish the final synthesis
(audit = prose) with derived requested_audits, subchecks and source links.
Conflicting declarations fail. JSON coverage.registration.first_needed
is the first remaining gap for these audits and inputs. Standard audits:
${[...proseAudits.keys()].join(", ")}
With --record-findings, repeat --reuse-finding-id ID for reconciled repeats.
Omit both technique and issue on each named finding. The CLI fills only those
fields from matching history. Supply the same stage and finding audit, current
location and all other required fields. Keep new evidence in the report body.
For current-scope-review and final-review only, always pass two separate files:
--review-draft is the reviewer's original JSON draft with explicit finding v2
findings. Pass --review-draft-sha256 and --review-draft-count from the reviewer's
stage-review.mjs output, including for zero findings. The CLI checks the same
bytes it parses and records the hash and original count in the report and JSON
review_draft. --review-dispositions is a JSON array with one row per original ID:
{"source_id":"READER-012","finding_id":"READER-003"} or
{"source_id":"READER-013","exclude_reason":"Outside the assigned passage"}.
For one source per retained ID, omit envelope.findings to carry forward the
draft observations with the mapped IDs. Repeat --reuse-finding-id for repeats.
Only technique and issue come from history. For merges or editorial changes
supply the full final findings array (omit technique and issue on named repeats).
Every final finding needs a source of the same audit. On each mapping where
severity or confidence changes, include a nonblank adjustment_reason.
When assigning a new ID, add comparisons on that source for all prior decisions
flagged compare_if_new by findings.mjs review-matches, including omitted matches.
Example: {"source_id":"READER-014","finding_id":"READER-014",
  "comparisons":{"READER-002":"Timing was settled. The destination is unclear."}}
Compare the text or reader effect and explain how the decision still applies.
Use --preview with the same review inputs and reuse flags to see final findings
and changes as JSON. It writes nothing, reserves no IDs and excludes --cleanup-inputs.
For a merge or changed severity or confidence, inspect the preview and pass its
preview_sha256 as --preview-sha256 when publishing. Changes to the draft, body,
dispositions, resolved fields or input versions require a new preview. Publication
rechecks identities under the write lock and returns changes in review JSON.
Use --review-job FILE (absolute or project-relative) to check the assigned unit
and required inputs against the job at preview and publication. Keep a short
location.quote for each line in both original and final findings. Use the
literal citation format from stage-review --help for manuscript quotes in the body.
Preserve each declared draft input path, version type and version. Additional
inputs are allowed. Keep identity fields consistent in engine.notes and never
raise declared operation or language coverage.
With either review preset, omitted review_mode, subchecks, unit, reviewer and
context_source are copied from draft engine.notes when declared. The CLI also
hashes omitted SHA-256 Markdown inputs named by the draft beneath the registered
reports path and requires the draft versions to match. Use direct paths without
aliases. Supply other dependencies explicitly. Verify assignment and provenance.
After checking reading, isolation and coverage for intent or standards, add
--advance-job JOB_SHA256 with project-relative --review-job, --record-findings
and --json. Use all four files from one stage-review attempt without aliases.
For volumes and books pass --synthesis-input-sha256 from dispatch.
Verify completion conditions before the book. The CLI links only the report
it just registered. review_job contains the advance result and the next
single-child synthesis input when available. Cleanup waits for advancement.
On failure inspect the report, tracker and job. Recover a registered report
with review-job advance only. For fresh, publish separately and save the
reader's state before advancing. Do not combine --advance-job with --preview.
For no observations use explicit findings: [] and dispositions []. The CLI adds the Review
reconciliation section to the body. Keep the final --envelope separate.
--cleanup-inputs removes --body, --envelope and both review inputs only after successful report
publication (and finding ingestion when --record-findings is given), and only
when each is a regular non-symlink file inside <project-root>/.author-toolkit/.tmp/.
It does not infer findings, coverage, parent-child links, or unhashed non-scope
input versions. Argument errors exit 2; validation and filesystem failures exit 1.`);
}

function options(args) {
  const result = {
    json: false,
    cleanupInputs: false,
    noBaselineDependency: false,
    recordFindings: false,
    reuseFindingIds: [],
    audits: [],
    inputPaths: [],
    dependencyPaths: [],
  };
  const names = {
    "--manifest": "manifest",
    "--output": "output",
    "--output-dir": "outputDir",
    "--body": "body",
    "--envelope": "envelope",
    "--review-draft": "reviewDraftFile",
    "--review-job": "reviewJobFile",
    "--advance-job": "jobSha256",
    "--synthesis-input-sha256": "synthesisInputSha256",
    "--preview-sha256": "previewSha256",
    "--review-draft-sha256": "reviewDraftSha256",
    "--review-draft-count": "reviewDraftCount",
    "--review-dispositions": "reviewDispositionsFile",
    "--created-at": "createdAt",
    "--preset": "preset",
    "--author-goal": "authorGoal",
    "--accumulate": "accumulate",
    "--audit": "audits",
    "--scope-id": "scopeId",
    "--input": "inputPaths",
    "--dependency": "dependencyPaths",
    "--reuse-finding-id": "reuseFindingIds",
  };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--json") {
      result.json = true;
    } else if (argument === "--preview") {
      result.preview = true;
      result.json = true;
    } else if (argument === "--cleanup-inputs") {
      result.cleanupInputs = true;
    } else if (argument === "--fill-inventory") {
      result.fillInventory = true;
    } else if (argument === "--no-baseline-dependency") {
      result.noBaselineDependency = true;
    } else if (argument === "--record-findings") {
      result.recordFindings = true;
    } else if (names[argument] && args[index + 1] && !args[index + 1].startsWith("-")) {
      const field = names[argument];
      const value = args[++index];
      if (["accumulate", "authorGoal", "reviewJobFile", "previewSha256", "jobSha256", "synthesisInputSha256"].includes(field) && result[field]) {
        throw argumentError(`duplicate ${argument}`);
      }
      if (field === "reviewDraftSha256" || field === "reviewDraftCount") {
        if (result[field] !== undefined) throw argumentError(`duplicate ${argument}`);
        if (field === "reviewDraftCount" && (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)))) {
          throw argumentError("--review-draft-count requires a nonnegative integer");
        }
        result[field] = field === "reviewDraftCount" ? Number(value) : value;
      } else if (field === "reviewDraftFile" || field === "reviewDispositionsFile") {
        if (result[field]) throw argumentError(`duplicate ${argument}`);
        result[field] = path.resolve(value);
      } else if (Array.isArray(result[field])) result[field].push(value);
      else result[field] = value;
    } else {
      throw argumentError(`unknown or incomplete argument: ${argument}`);
    }
  }
  for (const field of ["manifest", "body", "envelope"]) {
    if (!result[field]) throw argumentError(`${field} is required`);
  }
  if (result.output && result.outputDir) {
    throw argumentError("--output and --output-dir are mutually exclusive");
  }
  if (result.preview && (!result.reviewDraftFile || result.cleanupInputs || result.accumulate)) {
    throw argumentError("--preview requires --review-draft and excludes --cleanup-inputs and --accumulate");
  }
  if (result.reviewJobFile && !result.reviewDraftFile) throw argumentError("--review-job requires --review-draft");
  if (result.jobSha256 && (!result.reviewJobFile || path.isAbsolute(result.reviewJobFile) || !result.recordFindings ||
      !result.json || result.preview || !/^[a-f0-9]{64}$/.test(result.jobSha256))) {
    throw argumentError("--advance-job requires a job SHA-256, project-relative --review-job, --record-findings and --json without --preview");
  }
  if (result.synthesisInputSha256 && (!result.jobSha256 || !/^[a-f0-9]{64}$/.test(result.synthesisInputSha256))) {
    throw argumentError("--synthesis-input-sha256 requires --advance-job and a lowercase SHA-256");
  }
  if (result.previewSha256 && (!result.reviewDraftFile || result.preview || !/^[a-f0-9]{64}$/.test(result.previewSha256))) {
    throw argumentError("--preview-sha256 requires a lowercase SHA-256 and --review-draft without --preview");
  }
  if (!result.output && !result.outputDir && !result.preview) {
    throw argumentError("either --output or --output-dir is required");
  }
  for (const field of ["manifest", "body", "envelope"]) {
    result[field] = path.resolve(result[field]);
  }
  if (result.preset && !REPORT_STAGES.includes(result.preset)) {
    throw argumentError(`--preset must be one of: ${REPORT_STAGES.join(", ")}`);
  }
  if (result.preset && !result.scopeId) {
    throw argumentError("--scope-id is required with --preset");
  }
  if (!result.preset && (result.scopeId || result.inputPaths.length > 0)) {
    throw argumentError("--scope-id and --input require --preset");
  }
  if (result.fillInventory && result.preset !== "intake") {
    throw argumentError("--fill-inventory requires --preset intake");
  }
  if (result.authorGoal !== undefined && result.preset !== "intake") {
    throw argumentError("--author-goal requires --preset intake");
  }
  if (result.noBaselineDependency && !["diagnostics", "characters"].includes(result.preset)) {
    throw argumentError("--no-baseline-dependency requires --preset diagnostics or --preset characters");
  }
  if (result.accumulate && (result.accumulate !== "prose" || !result.recordFindings || result.preset !== "prose")) {
    throw argumentError("--accumulate prose requires --preset prose --record-findings");
  }
  if (result.audits.length && (result.preset !== "prose" || new Set(result.audits).size !== result.audits.length ||
      result.audits.some((name) => !proseAudits.has(name)))) {
    throw argumentError("--audit requires --preset prose and unique standard audit names");
  }
  if (result.reuseFindingIds.length && !result.recordFindings && !result.preview) {
    throw argumentError("--reuse-finding-id requires --record-findings");
  }
  if (new Set(result.reuseFindingIds).size !== result.reuseFindingIds.length) {
    throw argumentError("duplicate --reuse-finding-id");
  }
  if (result.createdAt && !Number.isFinite(Date.parse(result.createdAt))) {
    throw argumentError("--created-at must be a valid timestamp; use an RFC 3339 date-time such as 2026-11-29T18:10:56Z");
  }
  return result;
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const selection = options(args);
    const manifest = JSON.parse(await readFile(selection.manifest, "utf8"));
    if (!validateManifest(manifest).valid) {
      throw new Error("report scaffolding requires a valid v3.1 project manifest");
    }
    const scriptRoot = fileURLToPath(new URL("../", import.meta.url));
    const result = await writeScaffoldedReport({
      projectRoot: projectRootFromManifest(selection.manifest),
      manifestPath: selection.manifest,
      setupRoot: resolveSetupRoot(scriptRoot),
      manifest,
      destination: selection.output,
      outputDir: selection.outputDir,
      bodyFile: selection.body,
      envelopeFile: selection.envelope,
      reviewDraftFile: selection.reviewDraftFile,
      reviewJobFile: selection.reviewJobFile,
      advanceJob: selection.jobSha256 && {
        jobSha256: selection.jobSha256, synthesisInputSha256: selection.synthesisInputSha256,
      },
      previewSha256: selection.previewSha256,
      reviewDraftSha256: selection.reviewDraftSha256,
      reviewDraftCount: selection.reviewDraftCount,
      reviewDispositionsFile: selection.reviewDispositionsFile,
      createdAt: selection.createdAt,
      preset: selection.preset,
      scopeId: selection.scopeId,
      inputPaths: selection.inputPaths,
      fillInventory: selection.fillInventory,
      authorGoal: selection.authorGoal,
      dependencyPaths: selection.dependencyPaths,
      noBaselineDependency: selection.noBaselineDependency,
      recordFindings: selection.recordFindings,
      accumulate: selection.accumulate,
      audits: selection.audits,
      reuseFindingIds: selection.reuseFindingIds,
      cleanupInputs: selection.cleanupInputs,
      preview: selection.preview,
    });
    const warnings = result.preview ? [] : timestampWarnings(result.created_at, "created_at");
    if (selection.json) {
      console.log(JSON.stringify({ valid: true, ...result, ...(warnings.length ? { warnings } : {}) }, null, 2));
    } else {
      console.log(`ok - ${result.path}`);
      for (const warning of warnings) console.log(`warning: ${warning.message}`);
      console.log(`findings: ${result.finding_count}`);
      if (result.coverage) {
        const { registration } = result.coverage;
        console.log(`coverage: ${result.coverage.path ?? registration.synthesis_report}`);
        console.log(`first_needed: ${JSON.stringify(registration.first_needed)}`);
      }
      if (result.record_findings) {
        const auditRunCount =
          result.record_findings.audit_runs.inserted.length +
          result.record_findings.audit_runs.updated.length;
        console.log(
          `recorded: inserted=${result.record_findings.inserted.length}, updated=${result.record_findings.updated.length}, audit_runs=${auditRunCount}`,
        );
      }
    }
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
