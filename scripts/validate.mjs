#!/usr/bin/env node

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  validateCoverageIndex,
  validateCoverageUnit,
  validateCreationBatch,
  validateCreationCommit,
  validateDraftBaseline,
  validateDraftBaselineWithProject,
  validateEvidenceReport,
  inspectProjectManifest,
  validateManifest,
  validateMarkdownReport,
  validateReaderState,
  validateReaderStateMarkdown,
  validateReviewJob,
  validateReviewBrief,
  validateSchemaDefinitions,
  reportFindingIdentities,
  validateFindingBatch,
  validateStoryState,
  validateStoryStateMarkdown,
  projectRootFromManifest,
  resolveProjectInput,
  validateTracker,
} from "./lib/index.mjs";
import { inspectProjectStateDrift } from "./lib/state-drift.mjs";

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
  node scripts/validate.mjs
  node scripts/validate.mjs [--manifest FILE] [--project-root DIR] [--report FILE] [--tracker FILE]...
  node scripts/validate.mjs [--creation-batch FILE] [--creation-commit FILE]...
  node scripts/validate.mjs [--draft-baseline FILE]...
  node scripts/validate.mjs [--coverage-unit FILE] [--coverage-index FILE]...
  node scripts/validate.mjs [--review-job FILE] [--review-brief FILE --tracker FILE] [--reader-state FILE] [--story-state FILE]...

With no options, all schemas, example manifests, and reports are checked.
With one selected project, relative artifact and tracker paths resolve against
its root; standalone inputs resolve against the current working directory.
Manifest and project-root arguments always resolve against the current directory.
With exactly one --project-root, draft-baseline Markdown also receives
current-scope citation checks and derived baselines must match the confirmed
scope and current manuscript versions; standalone and pure --manifest modes stay structural.
Each passing --review-job prints declared progress and the next structural step.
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
  const selection = {
    manifests: [],
    projectRoots: [],
    reports: [],
    trackers: [],
    ...Object.fromEntries(artifactTypes.map(({ key }) => [key, []])),
    help: false,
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
    if (argument === "--help" || argument === "-h") {
      selection.help = true;
      continue;
    }
    const destination = destinations[argument];
    if (!destination || !args[index + 1]) {
      throw new Error(`Unknown or incomplete argument: ${argument}`);
    }
    const value = args[index + 1];
    selection[destination].push(["manifests", "projectRoots"].includes(destination) ? path.resolve(value) : value);
    index += 1;
  }
  return selection;
}

async function main() {
  const selection = parseArguments(process.argv.slice(2));
  if (selection.help) {
    usage();
    return;
  }
  selection.manifests.push(...selection.projectRoots.map((projectRoot) =>
    path.join(projectRoot, ".author-toolkit", "project.json"),
  ));
  const selectedProjectRoot = selection.manifests.length === 1
    ? projectRootFromManifest(selection.manifests[0])
    : null;
  const draftBaselineProjectRoot = selection.projectRoots.length === 1
    ? selection.projectRoots[0]
    : null;
  for (const key of ["reports", "trackers", ...artifactTypes.map(({ key }) => key)]) {
    selection[key] = selection[key].map((file) => selectedProjectRoot
      ? resolveProjectInput(selectedProjectRoot, file)
      : path.resolve(file));
  }
  if (
    selection.trackers.length > 1 ||
    (selection.reviewBriefs.length > 0 && selection.trackers.length !== 1) ||
    (selection.reviewBriefs.length === 0 && selection.reports.length === 0 && selection.trackers.length > 0)
  ) {
    throw new Error("--tracker requires --review-brief or --report");
  }

  const useDefaults = Object.entries(selection).every(
    ([key, files]) => key === "help" || files.length === 0,
  );
  const displayPath = (file) => useDefaults ? path.relative(root, file) : file;

  let checks = 0;
  let failures = 0;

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

  function check(label, result) {
    checks += 1;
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
      return;
    }
    failures += 1;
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

  for (const file of selection.manifests) {
    const inspection = await inspectProjectManifest(file);
    for (const result of inspection.checks) {
      const suffix = result.path === "manifest" ? "" : `#${result.path}`;
      check(`${displayPath(file)}${suffix}`, result);
      if (result.unsupported) {
        console.error(
          "  unsupported project detected; only v3.1 fiction manifests are supported",
        );
      }
    }
    if (inspection.valid && inspection.manifest) {
      const drift = await inspectProjectStateDrift(inspection.manifest, file);
      for (const warning of drift.warnings) {
        console.log(`  warning: ${warning.instancePath || "/"} ${warning.message}`);
      }
    }
  }

  const reportInputs = [];
  for (const file of selection.reports) {
    try {
      const markdown = await readFile(file, "utf8");
      const parsed = validateMarkdownReport(markdown);
      const needsEvidence = ["draft-baseline", "diagnostics", "current-scope-review"].includes(
        parsed.envelope?.stage,
      );
      check(displayPath(file), needsEvidence ? validateEvidenceReport(markdown) : parsed);
      if (parsed.envelope) reportInputs.push({ path: file, envelope: parsed.envelope });
    } catch (error) {
      check(displayPath(file), {
        valid: false,
        errors: [{ instancePath: "", message: error.message }],
      });
    }
  }

  if (!useDefaults && reportInputs.length > 0 && (reportInputs.length > 1 || selection.manifests.length > 0 || selection.trackers.length > 0)) {
    const identityReports = selection.manifests.length === 1
      ? reportInputs.filter((report) => {
        const relative = path.relative(projectRootFromManifest(selection.manifests[0]), report.path);
        return relative && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
      })
      : reportInputs;
    if (identityReports.length !== reportInputs.length || (!useDefaults && selection.manifests.length > 1 && selection.reports.length > 0)) {
      throw new Error("finding identity checks require reports from exactly one selected manifest project");
    }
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
      const result = validateFindingBatch(identityReports, tracker, history, {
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
        } else {
          value = await readJson(file);
          result = type.validate(value);
        }
        check(displayPath(file), result);
        if (type.key === "reviewJobs" && result.valid) {
          const chunks = value.chunks.length;
          const volumes = value.volumes.length;
          console.log(
            `  declared: job=${value.job_id} mode=${value.mode} perspective=${value.perspective} ` +
            `status=${value.status} coverage=${value.coverage} ` +
            `chunks=${chunks - result.coverage.incomplete_chunks.length}/${chunks} ` +
            `volumes=${volumes - result.coverage.incomplete_volumes.length}/${volumes} ` +
            `book=${value.book.status} next=${result.next}`,
          );
        }
      } catch (error) {
        check(displayPath(file), {
          valid: false,
          errors: [{ instancePath: "", message: error.message }],
        });
      }
    }
  }

  console.log(`${checks} checks, ${failures} failures`);
  if (failures > 0) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  usage();
  process.exitCode = 2;
}
