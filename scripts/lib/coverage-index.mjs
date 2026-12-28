import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { writeJsonAtomic } from "./atomic-json.mjs";
import { validateCoverageIndex } from "./artifacts.mjs";
import { languageCoverageFromEngineNotes, reportEvidenceValue, validateEvidenceReport, validateMarkdownReport } from "./markdown.mjs";
import {
  composeProseNotes, proseAudits, prosePublicationIdentity, proseUnitIdentity, validateProseComposition,
} from "./prose-coverage.mjs";
import { sha256 } from "./state-files.mjs";
import { collectManuscriptInventory } from "./manuscript.mjs";
import { EVIDENCE_REPORT_STAGES } from "./findings.mjs";
import { REPORT_STAGES, validateCoverageIndexSchema, validateCoverageUnitSchema, validateRelativePath } from "./schemas.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";
import { validateManifest } from "./manifest.mjs";
import { applyEvidenceRetention } from "./evidence-retention.mjs";
import { cleanupTemporaryInputs, isInsideRoot } from "./tmp-cleanup.mjs";

function indexPath(manifest) {
  return path.posix.join(manifest.paths.reports, "coverage-index.json");
}

async function readIndex(projectRoot, manifest) {
  const file = path.resolve(projectRoot, indexPath(manifest));
  let index;
  try {
    await assertRegularFile(projectRoot, file);
    index = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`cannot read existing coverage index: ${error.message}`);
  }
  if (!validateCoverageIndex(index).valid) {
    throw new Error("existing coverage index is invalid; reconcile it before registration");
  }
  return index;
}

async function assertRegularFile(root, target) {
  if (!(await lstat(target)).isFile() || !isInsideRoot(await realpath(root), await realpath(target))) {
    throw new Error(`expected a regular file beneath ${root}: ${target}`);
  }
}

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
    await assertRegularFile(path.resolve(projectRoot, manifest.paths.reports), reportPath);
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

function currentInputs(projectRoot, manifest) {
  const scope = manifest.current_scope;
  const hashes = new Map(scope.files.map((file) => [file.path, file.sha256]));
  let manuscriptPaths;
  const actual = new Map();
  return async (report, unit) => {
    const selected = new Map(unit?.paths.map((file) => [file.path, file.sha256]));
    const dependencies = new Set(unit?.dependencies.map((file) => file.path));
    const inputs = new Map();
    for (const input of report.inputs) {
      if (inputs.has(input.path)) throw new Error(`duplicate source input: ${input.path}`);
      inputs.set(input.path, input);
      if (unit && !selected.has(input.path) && !dependencies.has(input.path)) {
        if (hashes.has(input.path)) continue;
        if (unit.scope_id !== scope.scope_id) {
          manuscriptPaths ??= collectManuscriptInventory(projectRoot, manifest.manuscript_root, manifest.paths)
            .then(({ files }) => new Set(files.map((file) => file.path)));
          if ((await manuscriptPaths).has(input.path)) continue;
        }
      }
      const file = path.resolve(projectRoot, input.path);
      if (!actual.has(input.path)) {
        await assertRegularFile(projectRoot, file);
        actual.set(input.path, sha256(await readFile(file)));
      }
      if (input.version_type !== "sha256" || actual.get(input.path) !== input.version.toLowerCase() ||
          (hashes.has(input.path) && actual.get(input.path) !== hashes.get(input.path))) {
        throw new Error(`stale or unverifiable ${hashes.has(input.path) ? "input" : "dependency"}: ${input.path}`);
      }
    }
    for (const file of unit?.paths ?? []) {
      if (hashes.get(file.path) !== file.sha256 || inputs.get(file.path)?.version.toLowerCase() !== file.sha256 ||
          dependencies.has(file.path)) throw new Error(`coverage path does not match source and current scope: ${file.path}`);
    }
  };
}

async function readUnits(projectRoot, manifest, index, operation, verify) {
  const entries = index?.entries ?? [];
  const position = entries.findIndex((entry) => entry.operation === operation);
  const records = [];
  const ids = new Map();
  for (const entry of entries) {
    for (const { unit_id } of entry.units) ids.set(unit_id, (ids.get(unit_id) ?? 0) + 1);
  }
  for (const [i, reference] of (entries[position]?.units ?? []).entries()) {
    const location = `/entries/${position}/units/${i}`;
    const errors = [];
    const record = { reference, errors, location };
    records.push(record);
    try {
      if (!projectReport(projectRoot, manifest, reference.path)) throw new Error("coverage units must be beneath the registered reports path");
      await assertRegularFile(path.resolve(projectRoot, manifest.paths.reports), path.resolve(projectRoot, reference.path));
      const unit = await readJson(projectRoot, reference.path, "coverage unit", errors);
      const schema = validateCoverageUnitSchema(unit);
      if (!schema.valid) {
        errors.push(...schema.errors.map((item) => ({ ...item, instancePath: `${location}${item.instancePath}` })));
        continue;
      }
      record.unit = unit;
      if (ids.get(unit.unit_id) > 1 || (unit.unit_id !== reference.unit_id && ids.has(unit.unit_id))) {
        errors.push(failure(location, `coverage unit ID is referenced more than once: ${unit.unit_id}`));
      }
      if (unit.unit_id !== reference.unit_id || unit.operation !== operation) {
        errors.push(failure(location, "coverage unit ID and operation must match the index reference"));
      }
      if (unit.kind !== "local" || unit.coverage !== "full") {
        errors.push(failure(location, "a coverage index entry composes only full local coverage units"));
      }
      const source = await validateReportReference(projectRoot, manifest, unit.source_report,
        `${location}/source_report`, operation, unit.scope_id, "coverage source report");
      errors.push(...source.errors);
      if (source.errors.length) continue;
      const report = source.envelope;
      errors.push(...validateCoverageUnitDependencies(unit, report, location).errors);
      if (operation === "prose") {
        record.identity = proseUnitIdentity(unit, report, location, manifest);
        errors.push(...record.identity.errors);
      }
      record.audit = record.identity?.audits[0] ?? report.audit;
      if (verify && !errors.length) {
        if (!record.identity?.audits.length && (reportEvidenceValue(report.engine.notes, "scope_id") !== unit.scope_id ||
            reportEvidenceValue(report.engine.notes, "operation_coverage") !== "full" ||
            report.engine.degraded || languageCoverageFromEngineNotes(report.engine.notes) !== "full")) {
          throw new Error("reuse requires matching source scope, full operation and language coverage and a non-degraded run");
        }
        await verify(report, unit);
      }
    } catch (error) {
      errors.push(failure(location, error.message));
    }
  }
  const pairs = new Map();
  for (const record of records.filter((record) => record.identity?.audits.length && !record.errors.length)) {
    for (const file of record.unit.paths) {
      const key = `${file.path}\0${record.audit}`;
      const other = pairs.get(key);
      if (other) {
        for (const item of [record, other]) {
          item.errors.push(failure(item.location, `duplicate prose coverage for ${file.path} / ${record.audit}`));
        }
      } else pairs.set(key, record);
    }
  }
  return records;
}

async function validateComposition(projectRoot, manifest, entry, records, verify, request) {
  const errors = [];
  const scope = manifest.current_scope;
  let synthesis;
  if (entry.synthesis_report) {
    const report = await validateReportReference(projectRoot, manifest, entry.synthesis_report,
      "/synthesis_report", entry.operation, scope.scope_id, "synthesis report");
    errors.push(...report.errors);
    if (!report.errors.length && entry.synthesis_coverage === "full") {
      synthesis = report.envelope;
      if (verify) {
        try {
          await verify(synthesis);
        } catch (error) {
          errors.push(failure("/synthesis_report", error.message));
        }
      }
    }
  }
  if (entry.operation === "prose") {
    errors.push(...validateProseComposition(records, synthesis, manifest, "/synthesis_report", request));
  }
  return errors;
}

export async function validateCoverageRegistration(projectRoot, manifest, index, operation, verify, request) {
  const validation = validateCoverageIndex(index);
  if (!validation.valid) return validation;
  if (index.scope_id !== manifest.current_scope?.scope_id) {
    return result([failure("/scope_id", "coverage index scope_id must match the confirmed current scope")]);
  }
  const entry = index.entries.find((entry) => entry.operation === operation);
  if (!entry) return result([failure("/entries", `missing operation: ${operation}`)]);
  const records = await readUnits(projectRoot, manifest, index, operation, verify);
  const checked = result([...records.flatMap((record) => record.errors),
    ...await validateComposition(projectRoot, manifest, entry, records, verify, request)]);
  if (checked.valid && request) checked.first_needed = missingCoverage(records, request)[0] ?? null;
  return checked;
}

async function reusableUnits(projectRoot, manifest, index, operation, verify) {
  const records = await readUnits(projectRoot, manifest, index, operation, verify);
  const usable = records.filter((record) => !record.errors.length);
  const invalid = records.filter((record) => record.errors.length).map((record) => ({
    ...record.reference, audit: record.audit, source_report: record.unit?.source_report, reason: formatErrors(record.errors),
  }));
  return { usable, invalid };
}

function coverageSelection(manifest, operation, audits, inputPaths) {
  const scope = manifest.current_scope;
  if (!REPORT_STAGES.includes(operation)) throw new Error(`unknown coverage operation: ${operation}`);
  if (scope?.status !== "confirmed") throw new Error("coverage inspection requires a confirmed current scope");
  const paths = scope.files.map((file) => file.path).filter((file) => !inputPaths.length || inputPaths.includes(file));
  if (inputPaths.length && inputPaths.length !== paths.length) throw new Error("select unique current-scope paths");
  if (new Set(audits).size !== audits.length || audits.some((audit) => !audit.trim() ||
      (operation === "prose" && !proseAudits.has(audit)))) throw new Error("select unique, known audits");
  const selected = audits.length ? audits : operation === "prose" ? [...proseAudits.keys()] : [];
  return { audits: selected, paths };
}

function missingCoverage(usable, { audits, paths }) {
  const missing = [];
  for (const audit of audits) {
    const covered = new Set(usable.filter((record) => record.audit === audit).flatMap(({ unit }) => unit.paths.map((file) => file.path)));
    for (const path of paths) if (!covered.has(path)) missing.push({ audit, path });
  }
  return missing;
}

export async function inspectCoverage({ projectRoot, manifest, operation, audits = [], inputPaths = [] }) {
  const scope = manifest.current_scope;
  const request = coverageSelection(manifest, operation, audits, inputPaths);
  const { audits: selected, paths } = request;
  const index = await readIndex(projectRoot, manifest);
  const entry = index?.entries.find((entry) => entry.operation === operation);
  const verify = currentInputs(projectRoot, manifest);
  const { usable, invalid } = await reusableUnits(projectRoot, manifest, index, operation, verify);
  const missing = missingCoverage(usable, request);
  const synthesisErrors = entry
    ? await validateComposition(projectRoot, manifest, entry, usable, verify, request) : [];
  return {
    operation,
    scope_id: scope.scope_id,
    usable: usable.filter(({ audit, unit }) => (!selected.length || selected.includes(audit)) && unit.paths.some((file) => paths.includes(file.path)))
      .map(({ reference, audit, unit }) => ({ ...reference, audit, source_report: unit.source_report, paths: unit.paths.map((file) => file.path) })),
    invalid,
    missing,
    first_needed: missing[0] ?? null,
    synthesis_report: entry?.synthesis_report ?? null,
    synthesis_coverage: entry?.synthesis_coverage ?? null,
    synthesis_errors: synthesisErrors.map((item) => item.message),
  };
}

export function composeCoverageIndex(index, entry, scopeId, updatedAt) {
  const entries = (index?.entries ?? []).filter((candidate) => candidate.operation !== entry.operation);
  entries.push(entry);
  return { schema_version: "1.0.0", scope_id: scopeId, entries, updated_at: updatedAt };
}

// Run before creating the immutable report. The requested pass comes from the
// caller, independently of the report's own description of what it covered.
export async function prepareProsePublication({
  projectRoot, manifest, report, accumulate, audits = [], inputPaths = [],
}) {
  if (report.stage !== "prose") return null;
  const notes = report.engine.notes;
  const synthesis = report.audit === "prose";
  const derive = synthesis && accumulate;
  const explicit = Boolean(accumulate || audits.length);
  let identity;
  if (!derive) {
    identity = prosePublicationIdentity(report, manifest, accumulate);
    if (!identity) return null;
    if (identity.errors.length) throw new Error(formatErrors(identity.errors));
    if (!identity.audits.length) {
      if (!explicit) return null;
      throw new Error("expected a standard prose audit or synthesis");
    }
  }
  if (!synthesis && !explicit) return null;
  const request = coverageSelection(manifest, "prose", audits, inputPaths);
  if (!synthesis) {
    if (!request.audits.includes(report.audit)) throw new Error(`prose audit outside the requested selection: ${report.audit}`);
    const targets = report.inputs.filter((input) => manifest.current_scope.files.some((file) => file.path === input.path));
    if (targets.length !== request.paths.length || targets.some((input) => !request.paths.includes(input.path))) {
      throw new Error("select prose manuscript inputs only with --input");
    }
    return { request, subchecks: identity.checks };
  }

  const verify = currentInputs(projectRoot, manifest);
  await verify(report);
  const index = await readIndex(projectRoot, manifest);
  const { usable } = await reusableUnits(projectRoot, manifest, index, "prose", verify);
  const selected = usable.filter(({ identity, audit, unit }) => identity?.audits.length &&
    request.audits.includes(audit) && unit.paths.some(({ path }) => request.paths.includes(path)));
  const resolved = derive ? composeProseNotes(notes, selected, request) : notes;
  const candidate = { ...report, engine: { ...report.engine, notes: resolved } };
  const errors = validateProseComposition(usable, candidate, manifest, "/engine/notes", request);
  if (errors.length) throw new Error(formatErrors(errors));
  const sources = selected.map(({ audit, unit }) => ({ audit, path: unit.source_report }));
  return { request, notes: resolved, sources };
}

export async function updateCoverageIndex({
  projectRoot,
  manifestPath,
  manifest,
  entryFile,
  accumulate,
  synthesisReport,
  synthesisCoverage,
  updatedAt = new Date().toISOString(),
  cleanupInputs = false,
}) {
  if (!manifest.current_scope || manifest.current_scope.status !== "confirmed") {
    throw new Error("coverage index registration requires a confirmed current scope");
  }
  return withProjectWriteLock(manifestPath, manifest, async () => {
    await checkManifest(manifestPath, manifest);
    const previous = await readIndex(projectRoot, manifest);
    let entry;
    if (accumulate) {
      entry = { operation: accumulate, units: [], synthesis_report: synthesisReport, synthesis_coverage: synthesisCoverage };
    } else {
      const input = await readEntry(projectRoot, entryFile);
      if (!input.valid) throw new Error(formatErrors(input.errors));
      entry = input.entry;
    }
    const registration = await registerEntry({ projectRoot, manifest, previous, entry, updatedAt, accumulate });
    const cleaned = cleanupInputs ? await cleanupTemporaryInputs(projectRoot, [path.resolve(projectRoot, entryFile)]) : [];
    return { ...registration, cleaned_inputs: cleaned };
  });
}

async function checkManifest(manifestPath, manifest) {
  const recorded = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!validateManifest(recorded).valid || JSON.stringify(recorded) !== JSON.stringify(manifest)) {
    throw new Error("project manifest changed before coverage index registration; reread it before retrying");
  }
}

async function registerEntry({ projectRoot, manifest, previous, entry, updatedAt, accumulate, onWritten, beforeRename, request }) {
  const scopeId = manifest.current_scope.scope_id;
  const verify = accumulate ? currentInputs(projectRoot, manifest) : undefined;
  let excluded;
  if (accumulate) {
    if (accumulate !== entry.operation) throw new Error("--accumulate must match the source operation");
    const { usable, invalid } = await reusableUnits(projectRoot, manifest, previous, entry.operation, verify);
    entry.units.unshift(...usable.map(({ reference }) => reference));
    if (!entry.units.length) throw new Error("accumulation requires at least one reusable coverage unit");
    excluded = invalid;
  }
  const index = composeCoverageIndex(previous, entry, scopeId, updatedAt);
  const validation = await validateCoverageRegistration(projectRoot, manifest, index, entry.operation, verify, request);
  if (!validation.valid) throw new Error(formatErrors(validation.errors));
  const destination = path.resolve(projectRoot, indexPath(manifest));
  await mkdir(path.dirname(destination), { recursive: true });
  await writeJsonAtomic(destination, index, { beforeRename });
  onWritten?.();
  const retention = manifest.evidence_retention?.mode === "bounded"
    ? await applyEvidenceRetention({ projectRoot, operation: entry.operation, locked: true, pendingEntry: entry, pendingUpdatedAt: updatedAt })
    : null;
  return {
    path: indexPath(manifest),
    operation: entry.operation,
    scope_id: scopeId,
    unit_count: entry.units.length,
    synthesis_report: entry.synthesis_report,
    synthesis_coverage: entry.synthesis_coverage,
    operation_count: index.entries.length,
    updated_at: updatedAt,
    ...(accumulate ? { excluded } : {}),
    ...(request ? { first_needed: validation.first_needed } : {}),
    evidence_retention: retention ? {
      deleted_count: retention.deleted_count,
      failed_count: retention.failures.length,
      valid: retention.valid,
    } : null,
  };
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

  if (operation === "prose") {
    const { errors } = proseUnitIdentity(unit, envelope, sourceReportPath, manifest);
    if (errors.length) throw new Error(formatErrors(errors));
  }
  return { unit, unitTarget };
}

// The report publisher already owns the write lock. Validate and stage the
// entire index before recording findings, then publish the index by rename.
export async function accumulateProseReport({ projectRoot, manifest, report, reportPath, publication, beforeRename }) {
  const { request, subchecks } = publication;
  const options = { projectRoot, manifest, accumulate: "prose", updatedAt: new Date().toISOString() };
  if (subchecks) {
    return scaffoldCoverageUnit({
      ...options,
      sourceReportPath: reportPath,
      unitId: report.report_id,
      unitOutPath: path.posix.join(manifest.paths.reports, "coverage", report.report_id + ".json"),
      subchecks,
    }, { locked: true, beforeRename, request });
  }
  const previous = await readIndex(projectRoot, manifest);
  const entry = { operation: "prose", units: [], synthesis_report: reportPath, synthesis_coverage: "full" };
  return { registration: await registerEntry({ ...options, previous, entry, request, beforeRename }) };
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
  accumulate,
  synthesisReport,
  synthesisCoverage,
  updatedAt = new Date().toISOString(),
}, { locked = false, beforeRename, request } = {}) {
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

  const execute = async () => {
    if (!locked) await checkManifest(manifestPath, manifest);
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

    const previous = await readIndex(projectRoot, manifest);
    for (const existing of previous?.entries ?? []) {
      if (register && existing.operation === unit.operation) continue;
      if (existing.units.some((ref) => path.resolve(projectRoot, ref.path) === unitTarget)) {
        throw new Error(`coverage unit output is already indexed: ${unitOutPath}`);
      }
    }
    const entry = {
      operation: unit.operation,
      units: [{ unit_id: unit.unit_id, path: unitOutPath }],
      synthesis_report: synthesisReport ?? (register ? sourceReportPath : null),
      synthesis_coverage: resolvedSynthesisCoverage ?? synthesisCoverage ?? null,
    };

    let previousUnitBytes = null;
    try {
      previousUnitBytes = await readFile(unitTarget);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    if (accumulate && previousUnitBytes !== null) throw new Error(`coverage unit output already exists: ${unitOutPath}`);
    await mkdir(path.dirname(unitTarget), { recursive: true });
    await writeJsonAtomic(unitTarget, unit);
    if (!register && !accumulate) return baseOutput(unit);

    let indexWritten = false;
    try {
      const registration = await registerEntry({
        projectRoot, manifest, previous, entry, updatedAt, accumulate, beforeRename, request,
        onWritten: () => { indexWritten = true; },
      });
      return { ...baseOutput(unit), registration };
    } catch (error) {
      if (!indexWritten) {
        if (previousUnitBytes === null) await rm(unitTarget, { force: true });
        else await writeFile(unitTarget, previousUnitBytes);
      }
      throw error;
    }
  };
  return locked ? execute() : withProjectWriteLock(manifestPath, manifest, execute);
}
