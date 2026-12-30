#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  inspectCoverage,
  projectRootFromManifest,
  scaffoldCoverageUnit,
  updateCoverageIndex,
  validateManifest,
} from "./lib/index.mjs";
import { proseAudits } from "./lib/prose-coverage.mjs";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/coverage-index.mjs --manifest FILE --inspect OPERATION
    [--audit NAME]... [--path PATH]... [--json]

  node scripts/coverage-index.mjs --manifest FILE --entry FILE
    [--updated-at TIMESTAMP] [--cleanup-inputs] [--json]

  node scripts/coverage-index.mjs --manifest FILE --scaffold-unit
    --source-report PATH --unit-id ID --unit-out PATH
    --subcheck NAME [--subcheck NAME]...
    [--path PATH]... [--dependency PATH]... [--created-at TIMESTAMP]
    [--register | --accumulate OPERATION] [--updated-at TIMESTAMP]
    [--synthesis-report PATH] [--synthesis-coverage full|partial|skipped] [--json]

  node scripts/coverage-index.mjs --manifest FILE --accumulate OPERATION
    --synthesis-report PATH --synthesis-coverage full|partial|skipped [--updated-at TIMESTAMP] [--json]

--inspect reads one operation by key. Each usable unit lists its paths and
declared subchecks. Select audits in order and current-scope paths (default
all). For prose the default audits are:
${[...proseAudits.keys()].join(", ")}

--entry replaces one operation in <paths.reports>/coverage-index.json.
--cleanup-inputs removes --entry only after success, for regular non-symlink
files inside <project-root>/.author-toolkit/.tmp/.

--scaffold-unit derives a full local coverage unit from source report sha256
inputs (all scope paths and non-scope dependencies unless subsets selected).
--register replaces the operation with this unit, defaulting synthesis to the
source report and full. --accumulate instead retains reusable units under the
shared lock and clears prior synthesis unless both synthesis flags are supplied.
Use a fresh unit output path. Failed registration rolls back the unit file.
Other operations are preserved. Coverage is declared by the caller.
Argument errors exit 2; validation and filesystem failures exit 1.`);
}

function options(args) {
  const result = { subchecks: [], inputPaths: [], dependencyPaths: [], audits: [] };
  const scalarNames = {
    "--manifest": "manifestPath",
    "--entry": "entryFile",
    "--inspect": "operation",
    "--accumulate": "accumulate",
    "--updated-at": "updatedAt",
    "--source-report": "sourceReportPath",
    "--unit-id": "unitId",
    "--unit-out": "unitOutPath",
    "--created-at": "createdAt",
    "--synthesis-report": "synthesisReport",
    "--synthesis-coverage": "synthesisCoverage",
  };
  const arrayNames = {
    "--audit": "audits",
    "--subcheck": "subchecks",
    "--path": "inputPaths",
    "--dependency": "dependencyPaths",
  };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--json") result.json = true;
    else if (argument === "--cleanup-inputs") result.cleanupInputs = true;
    else if (argument === "--scaffold-unit") result.scaffoldUnit = true;
    else if (argument === "--register") result.register = true;
    else if (Object.hasOwn(scalarNames, argument) && args[index + 1]?.trim() && !args[index + 1].startsWith("-")) {
      if (result[scalarNames[argument]]) throw argumentError(`duplicate argument: ${argument}`);
      result[scalarNames[argument]] = args[++index];
    } else if (Object.hasOwn(arrayNames, argument) && args[index + 1] && !args[index + 1].startsWith("-")) {
      result[arrayNames[argument]].push(args[++index]);
    } else {
      throw argumentError(`unknown or incomplete argument: ${argument}`);
    }
  }
  if (!result.manifestPath) throw argumentError("--manifest is required");
  const modes = [result.operation, result.entryFile, result.accumulate || result.scaffoldUnit];
  if (modes.filter(Boolean).length !== 1) throw argumentError("select one of --inspect, --entry, or --scaffold-unit/--accumulate");
  if (result.cleanupInputs && !result.entryFile) throw argumentError("--cleanup-inputs requires --entry");
  if (result.audits.length && !result.operation) throw argumentError("--audit requires --inspect");
  if (!result.operation && !result.scaffoldUnit && result.inputPaths.length) throw argumentError("--path requires --inspect or --scaffold-unit");
  if (result.scaffoldUnit) {
    if (!result.sourceReportPath || !result.unitId || !result.unitOutPath || !result.subchecks.length) {
      throw argumentError("--scaffold-unit requires --source-report, --unit-id, --unit-out, and at least one --subcheck");
    }
  } else if (result.sourceReportPath || result.unitId || result.unitOutPath || result.subchecks.length ||
      result.dependencyPaths.length || result.createdAt || result.register) {
    throw argumentError("unit options require --scaffold-unit");
  }
  if (result.accumulate) {
    if (result.register) throw argumentError("--accumulate and --register are mutually exclusive");
    if ((!result.scaffoldUnit || result.synthesisReport || result.synthesisCoverage) &&
        !(result.synthesisReport && result.synthesisCoverage)) {
      throw argumentError("provide both --synthesis-report and --synthesis-coverage");
    }
  } else if (!result.register && (result.synthesisReport || result.synthesisCoverage || (!result.entryFile && result.updatedAt))) {
    throw argumentError("synthesis and registration options require --register or --accumulate");
  }
  if (result.synthesisCoverage && !["full", "partial", "skipped"].includes(result.synthesisCoverage)) {
    throw argumentError("--synthesis-coverage must be one of: full, partial, skipped");
  }
  for (const flag of ["--created-at", "--updated-at"]) {
    const value = result[scalarNames[flag]];
    if (value && !Number.isFinite(Date.parse(value))) throw argumentError(`${flag} must be a valid timestamp`);
  }
  result.manifestPath = path.resolve(result.manifestPath);
  return result;
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const selection = options(args);
    const manifest = JSON.parse(await readFile(selection.manifestPath, "utf8"));
    if (!validateManifest(manifest).valid) throw new Error("coverage index operation requires a valid v3.1 project manifest");
    const projectRoot = projectRootFromManifest(selection.manifestPath);
    const run = selection.operation ? inspectCoverage : selection.scaffoldUnit ? scaffoldCoverageUnit : updateCoverageIndex;
    const result = await run({ ...selection, manifest, projectRoot });
    if (selection.json || selection.operation) {
      console.log(JSON.stringify({ valid: true, ...result }, null, 2));
    } else {
      console.log(`ok - ${result.path}`);
      if (selection.scaffoldUnit) {
        console.log(`operation: ${result.operation}; paths: ${result.path_count}; dependencies: ${result.dependency_count}; subchecks: ${result.subchecks.length}`);
        if (result.registration) {
          console.log(`registered - ${result.registration.path} (units: ${result.registration.unit_count}; synthesis: ${result.registration.synthesis_coverage})`);
        }
      } else {
        console.log(`operation: ${result.operation}; units: ${result.unit_count}; synthesis: ${result.synthesis_coverage}`);
      }
      for (const item of (result.registration ?? result).excluded ?? []) console.log(`excluded ${item.path}: ${item.reason}`);
    }
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
