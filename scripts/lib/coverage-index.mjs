import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { writeJsonAtomic } from "./atomic-json.mjs";
import { validateCoverageIndex } from "./artifacts.mjs";
import { validateEvidenceReport, validateMarkdownReport } from "./markdown.mjs";
import { validateCoverageIndexSchema, validateCoverageUnitSchema, validateRelativePath } from "./schemas.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";
import { validateManifest } from "./manifest.mjs";
import { applyEvidenceRetention } from "./evidence-retention.mjs";
import { cleanupTemporaryInputs, isInsideRoot } from "./tmp-cleanup.mjs";

const EVIDENCE_REPORT_STAGES = new Set([
  "draft-baseline",
  "diagnostics",
  "current-scope-review",
  "final-review",
]);
const SYNTHESIS_COVERAGES = new Set(["full", "partial", "skipped"]);

function failure(instancePath, message) {
  return { instancePath, keyword: "coverage-registration", message, params: {} };
}

function result(errors) {
  return { valid: errors.length === 0, errors };
}

async function readJson(projectRoot, relativePath, label, errors) {
  if (!validateRelativePath(relativePath).valid || !relativePath.endsWith(".json")) {
    errors.push(failure("", `${label} must be a portable project-relative JSON path`));
    return null;
  }
  const target = path.resolve(projectRoot, relativePath);
  const relative = path.relative(projectRoot, target);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    errors.push(failure("", `${label} must stay inside the project root`));
    return null;
  }
  try {
    const stats = await lstat(target);
    if (!stats.isFile()) {
      errors.push(failure("", `${label} must name a regular file: ${relativePath}`));
      return null;
    }
    return JSON.parse(await readFile(target, "utf8"));
  } catch (error) {
    errors.push(failure("", `cannot read ${label} ${relativePath}: ${error.message}`));
    return null;
  }
}

async function readEntry(projectRoot, entryFile) {
  const errors = [];
  const entry = await readJson(projectRoot, entryFile, "coverage entry", errors);
  if (!entry) return result(errors);
  const schema = validateCoverageIndexSchema({
    schema_version: "1.0.0",
    scope_id: "entry-validation",
    entries: [entry],
    updated_at: "2000-01-01T00:00:00Z",
  });
  for (const error of schema.errors) {
    errors.push({ ...error, instancePath: error.instancePath.replace(/^\/entries\/0/, "") });
  }
  return { ...result(errors), entry };
}

export function validateCoverageUnitDependencies(unit, reportEnvelope, location = "") {
  const errors = [];
  const dependencies = Array.isArray(unit?.dependencies) ? unit.dependencies : [];
  if (dependencies.length === 0) return result(errors);
  const inputs = Array.isArray(reportEnvelope?.inputs) ? reportEnvelope.inputs : [];

  for (const [index, dependency] of dependencies.entries()) {
    if (!dependency || typeof dependency !== "object") continue;
    const pathMatches = inputs.filter(
      (input) => input && typeof input === "object" && input.path === dependency.path,
    );
    const exactMatch = pathMatches.some(
      (input) => input.version_type === "sha256" && input.version === dependency.sha256,
    );
    if (exactMatch) continue;
    const instancePath = `${location}/dependencies/${index}`;
    const sha256Match = pathMatches.find((input) => input.version_type === "sha256");
    if (sha256Match) {
      errors.push({
        instancePath,
        keyword: "coverage-dependencies",
        message: `coverage unit dependency SHA-256 does not match source report input: ${dependency.path} (unit=${dependency.sha256}, report=${sha256Match.version})`,
        params: {},
      });
    } else if (pathMatches.length > 0) {
      errors.push({
        instancePath,
        keyword: "coverage-dependencies",
        message: `coverage unit dependency requires a sha256 entry in source report inputs: ${dependency.path} (found version_type=${pathMatches[0].version_type})`,
        params: {},
      });
    } else {
      errors.push({
        instancePath,
        keyword: "coverage-dependencies",
        message: `coverage unit dependency is missing from source report inputs: ${dependency.path}`,
        params: {},
      });
    }
  }
  return result(errors);
}

async function validateReportReference(projectRoot, manifest, relativePath, location, operation, scopeId, label) {
  const errors = [];
  if (!validateRelativePath(relativePath).valid || !relativePath.endsWith(".md") ||
      !projectReport(projectRoot, manifest, relativePath)) {
    return {
      errors: [failure(location, `${label} must be Markdown beneath the registered reports path`)],
      envelope: null,
    };
  }
  let envelope = null;
  try {
    const reportPath = path.resolve(projectRoot, relativePath);
    if (!(await lstat(reportPath)).isFile()) throw new Error("report must be a regular file");
    const report = validateMarkdownReport(await readFile(reportPath, "utf8"));
    envelope = report.envelope ?? null;
    errors.push(...report.errors.map((error) => ({
      ...error,
      instancePath: `${location}${error.instancePath}`,
    })));
    if (report.envelope?.stage !== operation) {
      errors.push(failure(location, `${label} stage must match the operation`));
    }
    const reportScope = report.envelope?.engine?.notes?.match(/(?:^|\s)scope_id=([^\s;]+)/)?.[1];
    if (reportScope && reportScope !== scopeId) {
      errors.push(failure(location, `${label} scope_id must match the coverage index`));
    }
  } catch (error) {
    errors.push(failure(location, `cannot read ${label} ${relativePath}: ${error.message}`));
  }
  return { errors, envelope };
}

function projectReport(projectRoot, manifest, relativePath) {
  const reportsRoot = path.resolve(projectRoot, manifest.paths.reports);
  const target = path.resolve(projectRoot, relativePath);
  return path.dirname(target) === reportsRoot || path.dirname(target).startsWith(`${reportsRoot}${path.sep}`);
}

export async function validateCoverageRegistration(projectRoot, manifest, index, operation) {
  const errors = [];
  const indexValidation = validateCoverageIndex(index);
  errors.push(...indexValidation.errors);
  if (indexValidation.valid && index.scope_id !== manifest.current_scope?.scope_id) {
    errors.push(failure("/scope_id", "coverage index scope_id must match the confirmed current scope"));
  }

  const seenUnits = new Set(index.entries
    .filter((entry) => entry.operation !== operation)
    .flatMap((entry) => entry.units.map((reference) => reference.unit_id)));
  for (const [entryIndex, entry] of index.entries.entries()) {
    if (entry.operation !== operation) continue;
    for (const [unitIndex, reference] of (Array.isArray(entry.units) ? entry.units : []).entries()) {
      const location = `/entries/${entryIndex}/units/${unitIndex}`;
      if (!projectReport(projectRoot, manifest, reference.path)) {
        errors.push(failure(`${location}/path`, "coverage units must be beneath the registered reports path"));
        continue;
      }
      const unit = await readJson(projectRoot, reference.path, "coverage unit", errors);
      if (!unit) continue;
      const schema = validateCoverageUnitSchema(unit);
      errors.push(...schema.errors.map((error) => ({
        ...error,
        instancePath: `${location}${error.instancePath}`,
      })));
      if (seenUnits.has(unit.unit_id)) {
        errors.push(failure(`${location}/unit_id`, `coverage unit ID is referenced more than once: ${unit.unit_id}`));
      }
      seenUnits.add(unit.unit_id);
      if (unit.unit_id !== reference.unit_id || unit.operation !== entry.operation) {
        errors.push(failure(location, "coverage unit ID and operation must match the index reference"));
      }
      if (unit.kind !== "local" || unit.coverage !== "full") {
        errors.push(failure(`${location}/unit_id`, "a coverage index entry composes only full local coverage units"));
      }
      const sourceReport = await validateReportReference(
        projectRoot,
        manifest,
        unit.source_report,
        `${location}/source_report`,
        entry.operation,
        unit.scope_id,
        "coverage source report",
      );
      errors.push(...sourceReport.errors);
      if (sourceReport.envelope) {
        errors.push(...validateCoverageUnitDependencies(unit, sourceReport.envelope, location).errors);
      }
    }
    if (entry.synthesis_report) {
      const synthesisReport = await validateReportReference(
        projectRoot,
        manifest,
        entry.synthesis_report,
        `/entries/${entryIndex}/synthesis_report`,
        entry.operation,
        index.scope_id,
        "synthesis report",
      );
      errors.push(...synthesisReport.errors);
    }
  }
  return result(errors);
}

export function composeCoverageIndex(index, entry, scopeId, updatedAt) {
  const entries = (index?.entries ?? []).filter((candidate) => candidate.operation !== entry.operation);
  entries.push(entry);
  return { schema_version: "1.0.0", scope_id: scopeId, entries, updated_at: updatedAt };
}

export async function updateCoverageIndex({
  projectRoot,
  manifestPath,
  manifest,
  entryFile,
  updatedAt = new Date().toISOString(),
  cleanupInputs = false,
}) {
  if (!manifest.current_scope || manifest.current_scope.status !== "confirmed") {
    throw new Error("coverage index registration requires a confirmed current scope");
  }
  const scopeId = manifest.current_scope.scope_id;
  return withProjectWriteLock(manifestPath, manifest, async () => {
    const recordedManifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!validateManifest(recordedManifest).valid || JSON.stringify(recordedManifest) !== JSON.stringify(manifest)) {
      throw new Error("project manifest changed before coverage index registration; reread it before retrying");
    }
    const entryResult = await readEntry(projectRoot, entryFile);
    if (!entryResult.valid) {
      throw new Error(entryResult.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
    }
    const indexPath = path.posix.join(manifest.paths.reports, "coverage-index.json");
    let previous = null;
    try {
      previous = JSON.parse(await readFile(path.resolve(projectRoot, indexPath), "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw new Error(`cannot read existing coverage index: ${error.message}`);
    }
    if (previous !== null && !validateCoverageIndex(previous).valid) {
      throw new Error("existing coverage index is invalid; reconcile it before registration");
    }
    const index = composeCoverageIndex(previous, entryResult.entry, scopeId, updatedAt);
    const validation = await validateCoverageRegistration(projectRoot, manifest, index, entryResult.entry.operation);
    if (!validation.valid) {
      throw new Error(validation.errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; "));
    }
    const destination = path.resolve(projectRoot, indexPath);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeJsonAtomic(destination, index);
    const retention = manifest.evidence_retention?.mode === "bounded"
      ? await applyEvidenceRetention({ projectRoot, operation: entryResult.entry.operation, locked: true, pendingEntry: entryResult.entry, pendingUpdatedAt: updatedAt })
      : null;
    const resolvedEntryFile = path.resolve(projectRoot, entryFile);
    const cleanedInputs = cleanupInputs
      ? await cleanupTemporaryInputs(projectRoot, [resolvedEntryFile])
      : [];
    return {
      path: indexPath,
      operation: entryResult.entry.operation,
      scope_id: scopeId,
      unit_count: entryResult.entry.units.length,
      synthesis_report: entryResult.entry.synthesis_report,
      synthesis_coverage: entryResult.entry.synthesis_coverage,
      operation_count: index.entries.length,
      updated_at: updatedAt,
      evidence_retention: retention ? {
        deleted_count: retention.deleted_count,
        failed_count: retention.failures.length,
        valid: retention.valid,
      } : null,
      cleaned_inputs: cleanedInputs,
    };
  });
}

function formatErrors(errors) {
  return errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; ");
}

async function resolveReportsPath(projectRoot, manifest, relativePath, label, extension) {
  if (
    typeof relativePath !== "string" ||
    !validateRelativePath(relativePath).valid ||
    !relativePath.endsWith(extension) ||
    !projectReport(projectRoot, manifest, relativePath)
  ) {
    throw new Error(`${label} must be a portable project-relative ${extension} path beneath the registered reports path`);
  }
  const target = path.resolve(projectRoot, relativePath);
  const rel = path.relative(projectRoot, target);
  if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`${label} must stay inside the project root`);
  }
  const reportsRoot = path.resolve(projectRoot, manifest.paths.reports);
  let reportsReal;
  try {
    reportsReal = await realpath(reportsRoot);
  } catch (error) {
    throw new Error(`registered reports path is missing or unreadable: ${error.message}`);
  }
  return { target, reportsRoot, reportsReal };
}

async function assertAncestorWithinReports(dirPath, reportsReal, label) {
  let current = dirPath;
  while (true) {
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new Error(`${label} parent path must be a real directory beneath the registered reports path`);
      }
      const currentReal = await realpath(current);
      if (currentReal !== reportsReal && !isInsideRoot(reportsReal, currentReal)) {
        throw new Error(`${label} must stay inside the registered reports path`);
      }
      return;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const parent = path.dirname(current);
      if (parent === current) {
        throw new Error(`${label} must stay inside the registered reports path`);
      }
      current = parent;
    }
  }
}

async function buildScaffoldedCoverageUnit({
  projectRoot,
  manifest,
  sourceReportPath,
  unitId,
  unitOutPath,
  subchecks,
  inputPaths = [],
  dependencyPaths = [],
  createdAt,
}) {
  const { target: reportTarget, reportsReal } = await resolveReportsPath(
    projectRoot,
    manifest,
    sourceReportPath,
    "source report",
    ".md",
  );
  let reportStats;
  try {
    reportStats = await lstat(reportTarget);
  } catch (error) {
    throw new Error(`cannot read source report ${sourceReportPath}: ${error.message}`);
  }
  if (reportStats.isSymbolicLink() || !reportStats.isFile()) {
    throw new Error(`source report must be a regular non-symlink file: ${sourceReportPath}`);
  }
  const reportReal = await realpath(reportTarget);
  if (!isInsideRoot(reportsReal, reportReal)) {
    throw new Error(`source report must stay inside the registered reports path: ${sourceReportPath}`);
  }

  const reportMarkdown = await readFile(reportTarget, "utf8");
  const baseValidation = validateMarkdownReport(reportMarkdown);
  if (!baseValidation.valid) {
    throw new Error(`source report validation failed: ${formatErrors(baseValidation.errors)}`);
  }
  const { envelope } = baseValidation;
  if (EVIDENCE_REPORT_STAGES.has(envelope.stage)) {
    const evidenceValidation = validateEvidenceReport(reportMarkdown);
    if (!evidenceValidation.valid) {
      throw new Error(`source report evidence validation failed: ${formatErrors(evidenceValidation.errors)}`);
    }
  }

  const operation = envelope.stage;
  const scopeId = manifest.current_scope.scope_id;
  const reportScope = envelope.engine?.notes?.match(/(?:^|\s)scope_id=([^\s;]+)/)?.[1];
  if (reportScope && reportScope !== scopeId) {
    throw new Error(`source report scope_id (${reportScope}) does not match confirmed current scope (${scopeId})`);
  }

  const { target: unitTarget, reportsReal: unitReportsReal } = await resolveReportsPath(
    projectRoot,
    manifest,
    unitOutPath,
    "coverage unit output",
    ".json",
  );
  if (unitTarget === path.resolve(projectRoot, manifest.paths.reports, "coverage-index.json")) {
    throw new Error("coverage unit output must not overwrite coverage-index.json");
  }
  await assertAncestorWithinReports(path.dirname(unitTarget), unitReportsReal, "coverage unit output");
  try {
    const existingStats = await lstat(unitTarget);
    if (existingStats.isSymbolicLink() || !existingStats.isFile()) {
      throw new Error(`coverage unit output destination must be a regular file, not a symlink or directory: ${unitOutPath}`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const scopeFileSet = new Set(manifest.current_scope.files.map((file) => file.path));
  const sha256Inputs = (Array.isArray(envelope.inputs) ? envelope.inputs : []).filter(
    (input) => input && typeof input === "object" && input.version_type === "sha256" && typeof input.path === "string",
  );
  const sha256ByPath = new Map();
  for (const input of sha256Inputs) {
    const existing = sha256ByPath.get(input.path);
    if (existing !== undefined && existing !== input.version) {
      throw new Error(`source report has conflicting sha256 inputs for path: ${input.path}`);
    }
    sha256ByPath.set(input.path, input.version);
  }

  const paths = [];
  const selectedPathSet = new Set();
  if (inputPaths.length > 0) {
    for (const inputPath of inputPaths) {
      if (typeof inputPath !== "string" || !validateRelativePath(inputPath).valid) {
        throw new Error(`--path must be a portable project-relative path: ${inputPath}`);
      }
      if (selectedPathSet.has(inputPath)) {
        throw new Error(`duplicate coverage unit path: ${inputPath}`);
      }
      if (!scopeFileSet.has(inputPath)) {
        throw new Error(`coverage unit path is not in the confirmed current scope: ${inputPath}`);
      }
      const hash = sha256ByPath.get(inputPath);
      if (!hash) {
        throw new Error(`coverage unit path does not match a sha256 input in source report: ${inputPath}`);
      }
      selectedPathSet.add(inputPath);
      paths.push({ path: inputPath, sha256: hash });
    }
  } else {
    for (const input of sha256Inputs) {
      if (!scopeFileSet.has(input.path) || selectedPathSet.has(input.path)) continue;
      selectedPathSet.add(input.path);
      paths.push({ path: input.path, sha256: input.version });
    }
    if (paths.length === 0) {
      throw new Error("source report contains no current-scope sha256 inputs");
    }
  }

  const dependencies = [];
  const selectedDepSet = new Set();
  if (dependencyPaths.length > 0) {
    for (const dependencyPath of dependencyPaths) {
      if (typeof dependencyPath !== "string" || !validateRelativePath(dependencyPath).valid) {
        throw new Error(`--dependency must be a portable project-relative path: ${dependencyPath}`);
      }
      if (selectedDepSet.has(dependencyPath)) {
        throw new Error(`duplicate coverage unit dependency: ${dependencyPath}`);
      }
      if (selectedPathSet.has(dependencyPath)) {
        throw new Error(`coverage unit dependency must not overlap selected paths: ${dependencyPath}`);
      }
      const hash = sha256ByPath.get(dependencyPath);
      if (!hash) {
        throw new Error(`coverage unit dependency does not match a sha256 input in source report: ${dependencyPath}`);
      }
      selectedDepSet.add(dependencyPath);
      dependencies.push({ path: dependencyPath, sha256: hash });
    }
  } else {
    for (const input of sha256Inputs) {
      if (scopeFileSet.has(input.path) || selectedPathSet.has(input.path) || selectedDepSet.has(input.path)) continue;
      selectedDepSet.add(input.path);
      dependencies.push({ path: input.path, sha256: input.version });
    }
  }

  if (!Array.isArray(subchecks) || subchecks.length === 0) {
    throw new Error("at least one subcheck is required");
  }
  const normalizedSubchecks = [];
  const seenSubchecks = new Set();
  for (const raw of subchecks) {
    if (typeof raw !== "string") {
      throw new Error("each subcheck must be a non-empty string");
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new Error("subcheck names must be non-empty");
    }
    if (seenSubchecks.has(trimmed)) {
      throw new Error(`duplicate subcheck: ${trimmed}`);
    }
    seenSubchecks.add(trimmed);
    normalizedSubchecks.push(trimmed);
  }

  const unit = {
    schema_version: "1.0.0",
    unit_id: unitId,
    source_report: sourceReportPath,
    scope_id: scopeId,
    operation,
    kind: "local",
    paths,
    subchecks: normalizedSubchecks,
    dependencies,
    coverage: "full",
    created_at: createdAt ?? envelope.created_at,
  };

  const schemaValidation = validateCoverageUnitSchema(unit);
  if (!schemaValidation.valid) {
    throw new Error(`coverage unit schema validation failed: ${formatErrors(schemaValidation.errors)}`);
  }
  const dependencyValidation = validateCoverageUnitDependencies(unit, envelope);
  if (!dependencyValidation.valid) {
    throw new Error(`coverage unit dependency validation failed: ${formatErrors(dependencyValidation.errors)}`);
  }

  return { unit, unitTarget, scopeId };
}

export async function scaffoldCoverageUnit({
  projectRoot,
  manifestPath,
  manifest,
  sourceReportPath,
  unitId,
  unitOutPath,
  subchecks,
  inputPaths = [],
  dependencyPaths = [],
  createdAt,
  register = false,
  synthesisReport,
  synthesisCoverage,
  updatedAt = new Date().toISOString(),
}) {
  if (!manifest?.current_scope || manifest.current_scope.status !== "confirmed") {
    throw new Error("coverage unit scaffolding requires a confirmed current scope");
  }
  const resolvedSynthesisCoverage = register ? (synthesisCoverage ?? "full") : undefined;
  if (register && !SYNTHESIS_COVERAGES.has(resolvedSynthesisCoverage)) {
    throw new Error(`invalid synthesis_coverage: ${resolvedSynthesisCoverage}`);
  }
  if (register && !Number.isFinite(Date.parse(updatedAt))) {
    throw new Error(`invalid updated_at timestamp: ${updatedAt}`);
  }

  const baseOutput = (unit) => ({
    path: unitOutPath,
    unit_id: unit.unit_id,
    operation: unit.operation,
    scope_id: unit.scope_id,
    source_report: unit.source_report,
    path_count: unit.paths.length,
    dependency_count: unit.dependencies.length,
    subchecks: unit.subchecks,
    created_at: unit.created_at,
  });

  if (!register) {
    const { unit, unitTarget } = await buildScaffoldedCoverageUnit({
      projectRoot,
      manifest,
      sourceReportPath,
      unitId,
      unitOutPath,
      subchecks,
      inputPaths,
      dependencyPaths,
      createdAt,
    });
    await mkdir(path.dirname(unitTarget), { recursive: true });
    await writeJsonAtomic(unitTarget, unit);
    return baseOutput(unit);
  }

  return withProjectWriteLock(manifestPath, manifest, async () => {
    const recordedManifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!validateManifest(recordedManifest).valid || JSON.stringify(recordedManifest) !== JSON.stringify(manifest)) {
      throw new Error("project manifest changed before coverage unit registration; reread it before retrying");
    }
    const { unit, unitTarget, scopeId } = await buildScaffoldedCoverageUnit({
      projectRoot,
      manifest,
      sourceReportPath,
      unitId,
      unitOutPath,
      subchecks,
      inputPaths,
      dependencyPaths,
      createdAt,
    });

    const indexPath = path.posix.join(manifest.paths.reports, "coverage-index.json");
    let previous = null;
    try {
      previous = JSON.parse(await readFile(path.resolve(projectRoot, indexPath), "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw new Error(`cannot read existing coverage index: ${error.message}`);
    }
    if (previous !== null && !validateCoverageIndex(previous).valid) {
      throw new Error("existing coverage index is invalid; reconcile it before registration");
    }

    const entry = {
      operation: unit.operation,
      units: [{ unit_id: unit.unit_id, path: unitOutPath }],
      synthesis_report: synthesisReport ?? sourceReportPath,
      synthesis_coverage: resolvedSynthesisCoverage,
    };
    const entrySchema = validateCoverageIndexSchema({
      schema_version: "1.0.0",
      scope_id: scopeId,
      entries: [entry],
      updated_at: updatedAt,
    });
    if (!entrySchema.valid) {
      throw new Error(formatErrors(entrySchema.errors));
    }

    let previousUnitBytes = null;
    try {
      previousUnitBytes = await readFile(unitTarget);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    await mkdir(path.dirname(unitTarget), { recursive: true });
    await writeJsonAtomic(unitTarget, unit);

    let indexWritten = false;
    try {
      const index = composeCoverageIndex(previous, entry, scopeId, updatedAt);
      const validation = await validateCoverageRegistration(projectRoot, manifest, index, entry.operation);
      if (!validation.valid) {
        throw new Error(formatErrors(validation.errors));
      }
      const indexDestination = path.resolve(projectRoot, indexPath);
      await mkdir(path.dirname(indexDestination), { recursive: true });
      await writeJsonAtomic(indexDestination, index);
      indexWritten = true;
      const retention = manifest.evidence_retention?.mode === "bounded"
        ? await applyEvidenceRetention({
            projectRoot,
            operation: entry.operation,
            locked: true,
            pendingEntry: entry,
            pendingUpdatedAt: updatedAt,
          })
        : null;
      return {
        ...baseOutput(unit),
        registration: {
          path: indexPath,
          operation: entry.operation,
          scope_id: scopeId,
          unit_count: entry.units.length,
          synthesis_report: entry.synthesis_report,
          synthesis_coverage: entry.synthesis_coverage,
          operation_count: index.entries.length,
          updated_at: updatedAt,
          evidence_retention: retention ? {
            deleted_count: retention.deleted_count,
            failed_count: retention.failures.length,
            valid: retention.valid,
          } : null,
        },
      };
    } catch (error) {
      if (!indexWritten) {
        if (previousUnitBytes === null) {
          await rm(unitTarget, { force: true }).catch(() => {});
        } else {
          await writeFile(unitTarget, previousUnitBytes).catch(() => {});
        }
      }
      throw error;
    }
  });
}
