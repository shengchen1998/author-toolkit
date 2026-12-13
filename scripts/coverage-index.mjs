#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import {
  projectRootFromManifest,
  scaffoldCoverageUnit,
  updateCoverageIndex,
  validateManifest,
} from "./lib/index.mjs";

const SYNTHESIS_COVERAGES = new Set(["full", "partial", "skipped"]);

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/coverage-index.mjs --manifest FILE --entry FILE
    [--updated-at TIMESTAMP] [--cleanup-inputs] [--json]

  node scripts/coverage-index.mjs --manifest FILE --scaffold-unit
    --source-report PATH --unit-id ID --unit-out PATH
    --subcheck NAME [--subcheck NAME]...
    [--path PATH]... [--dependency PATH]... [--created-at TIMESTAMP]
    [--register [--synthesis-report PATH] [--synthesis-coverage full|partial|skipped] [--updated-at TIMESTAMP]]
    [--json]

Mode 1 (--entry):
Register one complete operation entry in <paths.reports>/coverage-index.json.
The entry supplies operation, full local coverage unit references, synthesis_report, and
synthesis_coverage. Existing entries for other operations are preserved. Every
referenced unit and report, the complete index, and the confirmed current scope
are validated before a verified atomic replacement under the shared write lock.
--cleanup-inputs removes --entry only after a successful registration, and only
when it is a regular non-symlink file inside <project-root>/.author-toolkit/.tmp/.

Mode 2 (--scaffold-unit):
Derive and validate one full local coverage unit JSON from a validated source
report under <paths.reports>, writing it atomically to --unit-out. Paths and
dependencies are derived from sha256 entries in the source report envelope
(all current-scope sha256 inputs by default, or an explicit subset via --path;
all non-scope sha256 inputs by default, or an explicit subset via --dependency).
With --register, also compose and atomically register the single-unit operation
entry in <paths.reports>/coverage-index.json under the shared write lock
(rolling back the unit file if registration fails).

This records declared evidence; it does not infer semantic coverage or currency.
Argument errors exit 2; validation and filesystem failures exit 1.`);
}

function options(args) {
  const result = {
    json: false,
    cleanupInputs: false,
    scaffoldUnit: false,
    register: false,
    subchecks: [],
    inputPaths: [],
    dependencyPaths: [],
  };
  const scalarNames = {
    "--manifest": "manifest",
    "--entry": "entryFile",
    "--updated-at": "updatedAt",
    "--source-report": "sourceReportPath",
    "--unit-id": "unitId",
    "--unit-out": "unitOutPath",
    "--created-at": "createdAt",
    "--synthesis-report": "synthesisReport",
    "--synthesis-coverage": "synthesisCoverage",
  };
  const arrayNames = {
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
    else if (scalarNames[argument] && args[index + 1] && !args[index + 1].startsWith("-")) {
      result[scalarNames[argument]] = args[++index];
    } else if (arrayNames[argument] && args[index + 1] && !args[index + 1].startsWith("-")) {
      result[arrayNames[argument]].push(args[++index]);
    } else {
      throw argumentError(`unknown or incomplete argument: ${argument}`);
    }
  }

  if (!result.manifest) throw argumentError("--manifest is required");
  if (result.scaffoldUnit && result.entryFile) {
    throw argumentError("--scaffold-unit and --entry are mutually exclusive");
  }
  if (result.scaffoldUnit && result.cleanupInputs) {
    throw argumentError("--cleanup-inputs is mutually exclusive with --scaffold-unit");
  }

  const hasScaffoldOnlyOption = Boolean(
    result.sourceReportPath ||
    result.unitId ||
    result.unitOutPath ||
    result.subchecks.length > 0 ||
    result.inputPaths.length > 0 ||
    result.dependencyPaths.length > 0 ||
    result.createdAt ||
    result.register ||
    result.synthesisReport ||
    result.synthesisCoverage,
  );

  if (!result.scaffoldUnit) {
    if (hasScaffoldOnlyOption) {
      throw argumentError(
        "--source-report, --unit-id, --unit-out, --subcheck, --path, --dependency, --created-at, --register, --synthesis-report, and --synthesis-coverage require --scaffold-unit",
      );
    }
    if (!result.entryFile) throw argumentError("--manifest and either --entry or --scaffold-unit are required");
    if (result.updatedAt && !Number.isFinite(Date.parse(result.updatedAt))) {
      throw argumentError("--updated-at must be a valid timestamp");
    }
  } else {
    if (!result.sourceReportPath || !result.unitId || !result.unitOutPath || result.subchecks.length === 0) {
      throw argumentError("--scaffold-unit requires --source-report, --unit-id, --unit-out, and at least one --subcheck");
    }
    if (!result.register && (result.synthesisReport || result.synthesisCoverage || result.updatedAt)) {
      throw argumentError("--synthesis-report, --synthesis-coverage, and --updated-at require --register with --scaffold-unit");
    }
    if (result.synthesisCoverage && !SYNTHESIS_COVERAGES.has(result.synthesisCoverage)) {
      throw argumentError("--synthesis-coverage must be one of: full, partial, skipped");
    }
    if (result.createdAt && !Number.isFinite(Date.parse(result.createdAt))) {
      throw argumentError("--created-at must be a valid timestamp");
    }
    if (result.updatedAt && !Number.isFinite(Date.parse(result.updatedAt))) {
      throw argumentError("--updated-at must be a valid timestamp");
    }
  }

  result.manifest = path.resolve(result.manifest);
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
      throw new Error("coverage index operation requires a valid v3.1 project manifest");
    }
    const projectRoot = projectRootFromManifest(selection.manifest);
    if (selection.scaffoldUnit) {
      const result = await scaffoldCoverageUnit({
        projectRoot,
        manifestPath: selection.manifest,
        manifest,
        sourceReportPath: selection.sourceReportPath,
        unitId: selection.unitId,
        unitOutPath: selection.unitOutPath,
        subchecks: selection.subchecks,
        inputPaths: selection.inputPaths,
        dependencyPaths: selection.dependencyPaths,
        createdAt: selection.createdAt,
        register: selection.register,
        synthesisReport: selection.synthesisReport,
        synthesisCoverage: selection.synthesisCoverage,
        updatedAt: selection.updatedAt,
      });
      if (selection.json) {
        console.log(JSON.stringify({ valid: true, ...result }, null, 2));
      } else {
        console.log(`ok - ${result.path}`);
        console.log(
          `operation: ${result.operation}; paths: ${result.path_count}; dependencies: ${result.dependency_count}; subchecks: ${result.subchecks.length}`,
        );
        if (result.registration) {
          console.log(
            `registered - ${result.registration.path} (units: ${result.registration.unit_count}; synthesis: ${result.registration.synthesis_coverage})`,
          );
        }
      }
    } else {
      const result = await updateCoverageIndex({
        projectRoot,
        manifestPath: selection.manifest,
        manifest,
        entryFile: selection.entryFile,
        updatedAt: selection.updatedAt,
        cleanupInputs: selection.cleanupInputs,
      });
      if (selection.json) {
        console.log(JSON.stringify({ valid: true, ...result }, null, 2));
      } else {
        console.log(`ok - ${result.path}`);
        console.log(`operation: ${result.operation}; units: ${result.unit_count}; synthesis: ${result.synthesis_coverage}`);
      }
    }
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
