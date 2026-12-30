#!/usr/bin/env node

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  validateCoverageIndex,
  validateCoverageUnit,
  validateCreationBatch,
  validateCreationCommit,
  validateDraftBaseline,
  validateDraftBaselineWithProject,
  validateEvidenceReport,
  inspectProjectManifest,
  inspectReviewReports,
  validateMarkdownReport,
  validateReaderState,
  validateReaderStateMarkdown,
  validateReviewJob,
  validateReviewJobWithProject,
  validateReviewBrief,
  validateSchemaDefinitions,
  reportFindingIdentities,
  validateFindingBatch,
  validateStoryState,
  validateStoryStateMarkdown,
  projectRootFromManifest,
  parseJson,
  resolveProjectInput,
} from "./lib/index.mjs";
import { assertRegularFile, inspectReportInputs, reportInputHashes } from "./lib/report-inputs.mjs";
import { inspectProjectStateDrift } from "./lib/state-drift.mjs";
import { sha256 } from "./lib/state-files.mjs";
import { isInsideRoot } from "./lib/tmp-cleanup.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const synthesis = args.includes("--synthesis-input");
const details = args.includes("--details");
const root = fileURLToPath(new URL("../", import.meta.url));
const examples = ["fiction-revision-en", "fiction-revision-zh"];
const artifactTypes = [
  { key: "creationBatches", option: "--creation-batch", validate: validateCreationBatch },
  { key: "creationCommits", option: "--creation-commit", validate: validateCreationCommit },
  {
    key: "draftBaselines",
    option: "--draft-baseline",
    validate: validateDraftBaseline,
    validateMarkdown: validateDraftBaseline,
  },
  { key: "coverageUnits", option: "--coverage-unit", validate: validateCoverageUnit },
  { key: "coverageIndexes", option: "--coverage-index", validate: validateCoverageIndex },
  { key: "reviewJobs", option: "--review-job", validate: validateReviewJob },
  {
    key: "reviewBriefs",
    option: "--review-brief",
    validate: validateReviewBrief,
    validateMarkdown: validateReviewBrief,
  },
  {
    key: "readerStates",
    option: "--reader-state",
    validate: validateReaderState,
    validateMarkdown: validateReaderStateMarkdown,
  },
  {
    key: "storyStates",
    option: "--story-state",
    validate: validateStoryState,
    validateMarkdown: validateStoryStateMarkdown,
  },
];

function usage() {
  console.log(`Usage:
  node scripts/validate.mjs [--json]
  node scripts/validate.mjs [--manifest FILE] [--project-root DIR] [--report FILE] [--tracker FILE]...
  node scripts/validate.mjs --project-root DIR --report FILE [--report FILE]... --json [--details]
  node scripts/validate.mjs [--creation-batch FILE] [--creation-commit FILE]...
  node scripts/validate.mjs [--draft-baseline FILE]...
  node scripts/validate.mjs [--coverage-unit FILE] [--coverage-index FILE]...
  node scripts/validate.mjs [--review-job FILE] [--review-brief FILE --tracker FILE] [--reader-state FILE] [--story-state FILE]...
  node scripts/validate.mjs --project-root DIR --review-job FILE --synthesis-input --child-sha256 PATH=HASH [--child-sha256 PATH=HASH]... --json

With no inputs, all schemas, example manifests, and reports are checked.
Add --json to any invocation for { valid, checks, failures } on stdout
(exit 0 or 1). Usage errors return { valid: false, error } on stderr (exit 2).
Checks include path, valid, errors and applicable warnings, summary or review
progress and next. Text is the default.
With one selected project, relative artifact and tracker paths resolve against
its root; standalone inputs resolve against the current working directory.
Manifest and project-root arguments always resolve against the current directory.
With --project-root, reports must be regular files inside the project.
With one --project-root and --json, each passing --report check includes its
SHA-256, declared coverage and identity, finding IDs and input versions. Compare
each declared SHA-256 with its project file once per invocation. A null matches
means unverifiable. inputs_match requires a match for every input and no duplicate
paths. This read-only comparison does not change validation or establish reuse.
Show up to 12 inputs and 12 finding IDs per report, or all with --details.
With exactly one --project-root, draft-baseline Markdown also receives
current-scope citation checks and derived baselines must match the confirmed
scope and current manuscript versions; standalone and pure --manifest modes stay structural.
Each passing --review-job prints declared progress and the next structural step.
Add --project-root DIR to check ordered versions against the confirmed scope,
verify file hashes and line counts against the manuscript and validate each
fresh job's linked reader-state. Request jobs may use a subset. Completed units
must cite their assigned manuscript and direct child versions. JSON includes
job_sha256 and, at a reading step, review_unit with identity, ranges and required
inputs for the caller. Never forward the caller's record to a reviewer.
For one intent or standards job at next volume or book, --synthesis-input
requires each direct child report's project-relative path and published SHA-256.
After successful validation give only the job check's synthesis_input to the
reviewer. Its inputs identify draft dependencies. Keep the reports private.
Missing reconciliation evidence blocks projection. Record the accompanying
synthesis_input_sha256 (SHA-256 of UTF-8 JSON.stringify(synthesis_input))
with the actual dispatch and pass it to review-job advance using
--synthesis-input-sha256. A digest alone cannot prove reviewer isolation.
Check authorization and evidence separately, including before collection.
Passing draft-baseline checks also print an indented disposition summary line
and any non-blocking warning lines. Passing project checks also print any
non-blocking state-drift warning lines.`);
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function markdownFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await markdownFiles(target)));
    else if (entry.isFile() && entry.name.endsWith(".md")) files.push(target);
  }
  return files.sort();
}

function parseArguments(args) {
  const childHashes = new Map();
  const selection = {
    manifests: [],
    projectRoots: [],
    reports: [],
    trackers: [],
    ...Object.fromEntries(artifactTypes.map(({ key }) => [key, []])),
  };
  const destinations = {
    "--manifest": "manifests",
    "--project-root": "projectRoots",
    "--report": "reports",
    "--tracker": "trackers",
    ...Object.fromEntries(artifactTypes.map(({ key, option }) => [option, key])),
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--json" || argument === "--details" || argument === "--synthesis-input") continue;
    if (argument === "--child-sha256") {
      const match = args[++index]?.match(/^(.+)=([a-f0-9]{64})$/);
      if (!match || childHashes.has(match[1])) throw new Error("--child-sha256 requires a distinct PATH=HASH");
      childHashes.set(match[1], match[2]);
      continue;
    }
    const destination = destinations[argument];
    if (!Object.hasOwn(destinations, argument) || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw new Error(`Unknown or incomplete argument: ${argument}`);
    }
    const value = args[index + 1];
    selection[destination].push(["manifests", "projectRoots"].includes(destination) ? path.resolve(value) : value);
    index += 1;
  }
  if (synthesis || childHashes.size) {
    const count = Object.values(selection).reduce((sum, files) => sum + files.length, 0);
    if (!synthesis || !childHashes.size || !json || count !== 2 ||
        selection.reviewJobs.length !== 1 || selection.projectRoots.length !== 1) {
      throw new Error("--synthesis-input requires --json, one --project-root, one --review-job and --child-sha256 for each child");
    }
  }
  return { selection, childHashes };
}

function diagnostic({ instancePath, keyword, code, message }) {
  // Keep locations and remedies without copying source quotations or parser excerpts.
  const detail = message.includes(" is not valid JSON") ? "Invalid JSON" : message
    .replace(/; expected=".*$/su, "")
    .replace(/Observed assertion quotes ".*" verbatim/su, "Observed assertion quotes text verbatim");
  return { instancePath: instancePath ?? "", keyword, code, message: detail };
}

function reviewProgress(job, coverage) {
  const counts = (units, incomplete) => ({ complete: units.length - incomplete.length, total: units.length });
  return {
    job_id: job.job_id, mode: job.mode, perspective: job.perspective,
    status: job.status, coverage: job.coverage,
    chunks: counts(job.chunks, coverage.incomplete_chunks),
    volumes: counts(job.volumes, coverage.incomplete_volumes),
    book: job.book.status,
  };
}

async function main() {
  const { selection, childHashes } = parseArguments(args);
  selection.manifests.push(...selection.projectRoots.map((projectRoot) =>
    path.join(projectRoot, ".author-toolkit", "project.json"),
  ));
  const selectedProjectRoot = selection.manifests.length === 1
    ? projectRootFromManifest(selection.manifests[0])
    : null;
  const inspectReports = json && selectedProjectRoot && selection.projectRoots.length === 1 && selection.reports.length > 0;
  if (details && !inspectReports) throw new Error("--details requires --json, --report and exactly one --project-root");
  const draftBaselineProjectRoot = selection.projectRoots.length === 1
    ? selection.projectRoots[0]
    : null;
  const checkReviewProject = selection.reviewJobs.length > 0 && selection.projectRoots.length > 0;
  if (checkReviewProject && !selectedProjectRoot) {
    throw new Error("--review-job with --project-root requires exactly one project");
  }
  for (const key of ["reports", "trackers", ...artifactTypes.map(({ key }) => key)]) {
    selection[key] = selection[key].map((file) => selectedProjectRoot
      ? resolveProjectInput(selectedProjectRoot, file)
      : path.resolve(file));
  }
  if (selection.reports.length && selection.manifests.length &&
      (!selectedProjectRoot || selection.reports.some((file) => !isInsideRoot(selectedProjectRoot, file)))) {
    throw new Error("finding identity checks require reports from exactly one selected manifest project");
  }
  if (
    selection.trackers.length > 1 ||
    (selection.reviewBriefs.length > 0 && selection.trackers.length !== 1) ||
    (selection.reviewBriefs.length === 0 && selection.reports.length === 0 && selection.trackers.length > 0)
  ) {
    throw new Error("--tracker requires --review-brief or --report");
  }

  const useDefaults = Object.values(selection).every((files) => files.length === 0);
  const displayPath = (file) => useDefaults ? path.relative(root, file) : file;

  let checks = 0;
  let failures = 0;
  const rows = [];

  function hasDraftBaselineSummary(summary) {
    return (
      summary !== null &&
      typeof summary === "object" &&
      typeof summary.observed === "number" &&
      typeof summary.review_rows === "number" &&
      typeof summary.keep === "number" &&
      typeof summary.revise === "number" &&
      typeof summary.move_inferred === "number" &&
      typeof summary.move_unknown === "number"
    );
  }

  function check(label, result, job) {
    checks += 1;
    if (!result.valid) failures += 1;
    const progress = result.valid && job ? reviewProgress(job, result.coverage) : null;
    if (json) {
      const row = { path: label, valid: result.valid, errors: result.errors.map(diagnostic) };
      if (result.unsupported) row.unsupported = true;
      if (result.warnings?.length) row.warnings = result.warnings.map(diagnostic);
      if (hasDraftBaselineSummary(result.summary)) row.summary = result.summary;
      if (result.report) row.report = result.report;
      if (result.job_sha256) row.job_sha256 = result.job_sha256;
      if (result.review_unit) row.review_unit = result.review_unit;
      if (result.synthesis_input) {
        row.synthesis_input = result.synthesis_input;
        row.synthesis_input_sha256 = result.synthesis_input_sha256;
      }
      if (progress) Object.assign(row, { progress, next: result.next });
      rows.push(row);
      return;
    }
    if (result.valid) {
      console.log(`ok - ${label}`);
      if (hasDraftBaselineSummary(result.summary)) {
        const s = result.summary;
        console.log(
          `  summary: observed=${s.observed}, review_rows=${s.review_rows} (keep=${s.keep}, revise=${s.revise}, move_inferred=${s.move_inferred}, move_unknown=${s.move_unknown})`,
        );
        if (Array.isArray(result.warnings)) {
          for (const warning of result.warnings) {
            console.log(`  warning: ${warning.instancePath || "/"} ${warning.message}`);
          }
        }
      }
      if (progress) {
        const { job_id, mode, perspective, status, coverage, chunks, volumes, book } = progress;
        console.log(
          `  declared: job=${job_id} mode=${mode} perspective=${perspective} ` +
          `status=${status} coverage=${coverage} chunks=${chunks.complete}/${chunks.total} ` +
          `volumes=${volumes.complete}/${volumes.total} book=${book} next=${result.next}`,
        );
      }
      return;
    }
    console.error(`not ok - ${label}`);
    for (const error of result.errors) {
      console.error(`  ${error.instancePath || "/"} ${error.message}`);
    }
  }

  if (useDefaults) {
    check("JSON Schema definitions", validateSchemaDefinitions());
    for (const example of examples) {
      const directory = path.join(root, "examples", example);
      selection.manifests.push(path.join(directory, ".author-toolkit", "project.json"));
      selection.reports.push(...(await markdownFiles(path.join(directory, "reports"))));
    }
  }

  let reviewManifest;
  const reviewSources = new Map();
  for (const file of selection.manifests) {
    const inspection = await inspectProjectManifest(file);
    const { warnings } = inspection.valid && inspection.manifest
      ? await inspectProjectStateDrift(inspection.manifest, file)
      : { warnings: [] };
    for (const result of inspection.checks) {
      const suffix = result.path === "manifest" ? "" : `#${result.path}`;
      check(`${displayPath(file)}${suffix}`, result.path === "manifest" ? { ...result, warnings } : result);
      if (!json && result.unsupported) {
        console.error(
          "  unsupported project detected; only v3.1 fiction manifests are supported",
        );
      }
    }
    if (inspection.valid && checkReviewProject) reviewManifest = inspection.manifest;
    if (!json) {
      for (const warning of warnings) {
        console.log(`  warning: ${warning.instancePath || "/"} ${warning.message}`);
      }
    }
  }

  const reportInputs = [];
  const hashInput = inspectReports ? reportInputHashes(selectedProjectRoot) : null;
  for (const file of selection.reports) {
    try {
      if (selection.projectRoots.length) await assertRegularFile(selectedProjectRoot, file);
      const bytes = await readFile(file);
      const markdown = bytes.toString("utf8");
      const parsed = validateMarkdownReport(markdown);
      const needsEvidence = ["draft-baseline", "diagnostics", "current-scope-review"].includes(
        parsed.envelope?.stage,
      );
      const result = needsEvidence ? validateEvidenceReport(markdown) : parsed;
      if (result.valid && hashInput) {
        result.report = await inspectReportInputs(bytes, result.envelope, hashInput, details);
      }
      check(displayPath(file), result);
      if (parsed.envelope) reportInputs.push({ path: file, envelope: parsed.envelope });
    } catch (error) {
      check(displayPath(file), {
        valid: false,
        errors: [{ instancePath: "", message: error.message }],
      });
    }
  }

  if (!useDefaults && reportInputs.length > 0 && (reportInputs.length > 1 || selection.manifests.length > 0 || selection.trackers.length > 0)) {
    try {
      let tracker = "";
      if (selection.trackers.length === 1) {
        tracker = await readFile(selection.trackers[0], "utf8");
      } else if (selection.manifests.length === 1) {
        const manifestFile = selection.manifests[0];
        const manifest = await readJson(manifestFile);
        const projectRoot = projectRootFromManifest(manifestFile);
        tracker = await readFile(path.resolve(projectRoot, manifest.paths.audit_tracker), "utf8");
      }
      const history = [];
      let bounded = false;
      if (selection.manifests.length === 1) {
        const manifestFile = selection.manifests[0];
        const manifest = await readJson(manifestFile);
        bounded = manifest.evidence_retention?.mode === "bounded";
        const projectRoot = projectRootFromManifest(manifestFile);
        history.push(...await reportFindingIdentities(projectRoot, manifest.paths.reports));
        for (const report of reportInputs) {
          report.path = path.relative(projectRoot, report.path).replaceAll(path.sep, "/");
        }
      }
      const result = validateFindingBatch(reportInputs, tracker, history, {
        bounded,
      });
      for (const file of selection.reports) {
        const reportPath = selection.manifests.length === 1
          ? path.relative(projectRootFromManifest(selection.manifests[0]), file).replaceAll(path.sep, "/")
          : file;
        const errors = result.errors.filter((error) => error.report === reportPath);
        check(`${displayPath(file)}#finding-identity`, { valid: errors.length === 0, errors });
      }
    } catch (error) {
      check("finding identity", { valid: false, errors: [{ instancePath: "", message: error.message }] });
    }
  }

  for (const type of artifactTypes) {
    for (const file of selection[type.key]) {
      try {
        const isMarkdown = type.validateMarkdown && /\.(?:md|markdown)$/i.test(file);
        let result;
        let value;
        if (isMarkdown) {
          const markdown = await readFile(file, "utf8");
          result = type.key === "draftBaselines" && draftBaselineProjectRoot
            ? await validateDraftBaselineWithProject(markdown, draftBaselineProjectRoot)
            : type.validateMarkdown(
                markdown,
                ...(type.key === "reviewBriefs" ? [await readFile(selection.trackers[0], "utf8")] : []),
              );
        } else if (type.key === "reviewJobs" && checkReviewProject) {
          await assertRegularFile(selectedProjectRoot, file);
          const bytes = await readFile(file);
          value = parseJson(new TextDecoder("utf8", { fatal: true }).decode(bytes), "--review-job");
          result = await validateReviewJobWithProject(value, selectedProjectRoot, reviewManifest?.current_scope, reviewSources);
          if (result.valid) {
            const assignment = await inspectReviewReports(selectedProjectRoot, reviewManifest, value, result, {
              childHashes: synthesis ? childHashes : undefined,
            });
            Object.assign(result, assignment, { job_sha256: sha256(bytes) });
          }
        } else {
          value = await readJson(file);
          result = type.validate(value);
        }
        check(displayPath(file), result, type.key === "reviewJobs" ? value : null);
      } catch (error) {
        check(displayPath(file), {
          valid: false,
          errors: [{ instancePath: "", message: error.message }],
        });
      }
    }
  }

  if (json) console.log(JSON.stringify({ valid: failures === 0, checks: rows, failures }));
  else console.log(`${checks} checks, ${failures} failures`);
  if (failures > 0) process.exitCode = 1;
}

try {
  if (hasHelpFlag(args)) usage();
  else await main();
} catch (error) {
  if (json) console.error(JSON.stringify({ valid: false, error: error.message }));
  else {
    console.error(error.message);
    usage();
  }
  process.exitCode = 2;
}
