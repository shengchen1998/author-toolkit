import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { compareReports } from "./artifact-time.mjs";
import { validateCoverageIndex } from "./artifacts.mjs";
import { validateCoverageRegistration, validateCoverageUnitDependencies } from "./coverage-index.mjs";
import { reportFindingIdentities, validateFindingBatch } from "./findings.mjs";
import { trackerHistoryAsReports, validateTrackerFindingHistory } from "./tracker-history.mjs";
import { extractReportEnvelope, validateEvidenceReport, validateMarkdownReport } from "./markdown.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { validateReviewBrief } from "./review-brief.mjs";
import { inspectReviewReaderState, reviewJobScopeErrors, reviewJobSourceErrors, validateReviewJob } from "./review.mjs";
import { validateCoverageUnitSchema, validateRelativePath } from "./schemas.mjs";
import { trackerAuditRunReports } from "./tracker.mjs";

const evidenceStages = new Set(["draft-baseline", "diagnostics", "current-scope-review"]);

export async function projectJobFiles(projectRoot, manifest) {
  const sessionsRoot = validateRelativePath(manifest.paths.sessions).valid
    ? path.resolve(projectRoot, manifest.paths.sessions)
    : path.join(projectRoot, manifest.paths.sessions);
  return [
    ...await regularFiles(path.join(projectRoot, ".author-toolkit", "reviews"), ".json"),
    ...await regularFiles(sessionsRoot, ".json"),
  ];
}

export async function readProjectReviewJobs(projectRoot, manifest, selectedScopeId) {
  const jobFiles = await projectJobFiles(projectRoot, manifest);
  const jobs = [];
  for (const file of jobFiles) {
    const relativePath = path.relative(projectRoot, file).replaceAll(path.sep, "/");
    let job;
    try {
      job = JSON.parse(await readFile(file, "utf8"));
    } catch {
      continue;
    }
    if (job?.schema_version !== "1.0.0" && (path.basename(file).startsWith("review-") || path.basename(file).startsWith("job-"))) {
      continue;
    }
    if (job?.schema_version !== "1.0.0" || typeof job.job_id !== "string" || typeof job.mode !== "string" ||
        typeof job.perspective !== "string" || job.scope_id !== selectedScopeId || !Array.isArray(job.chunks) ||
        !Array.isArray(job.volumes)) continue;
    if (typeof job.perspective === "string" && typeof job.mode === "string") {
      const record = { ...job, path: relativePath };
      jobs.push(record);
    }
  }
  return jobs.sort((left, right) =>
    left.mode.localeCompare(right.mode) || left.perspective.localeCompare(right.perspective));
}

export async function selectProjectReviewJobs(projectRoot, manifest, selectedScopeId) {
  return latestReviewJobs(await readProjectReviewJobs(projectRoot, manifest, selectedScopeId));
}

export function latestReviewJobs(jobs) {
  const jobsByGroup = new Map();
  for (const record of jobs) {
    const group = `${record.mode}\0${record.perspective}`;
    const previous = jobsByGroup.get(group);
    if (!previous || latest(record, previous) === record) jobsByGroup.set(group, record);
  }
  return [...jobsByGroup.values()];
}

// A complete job describes recorded work. Only collect can establish that its
// reports, dependencies, actual reading and reviewer contexts support reuse.
function reviewCoverage(scope, selectedScopeId, jobs, details) {
  if (scope?.status !== "confirmed" || scope.scope_id !== selectedScopeId) return null;
  const modes = {};
  for (const { job, validation, readerValid } of jobs) {
    if (!["current-scope", "final", "request"].includes(job.mode) ||
        !["intent", "standards", "fresh"].includes(job.perspective)) continue;
    const mode = modes[job.mode] ??= { intent: null, standards: null, fresh: null };
    if (!validation.valid) {
      mode[job.perspective] = { path: job.path, valid: false, inputs_match_scope: null };
      continue;
    }
    const files = details ? job.files : job.files.slice(0, 3);
    mode[job.perspective] = {
      path: job.path,
      job_id: job.job_id,
      valid: readerValid,
      status: job.status,
      coverage: job.coverage,
      inputs_match_scope: reviewJobScopeErrors(job, scope).length === 0,
      files: files.map(({ path, sha256 }) => ({ path, sha256 })),
      omitted_file_count: job.files.length - files.length,
    };
  }
  for (const mode of Object.values(modes)) {
    mode.jobs_complete = Object.values(mode).every((job) =>
      job?.valid && job.inputs_match_scope && job.status === "complete" && job.coverage === "full");
  }
  return modes;
}

function failure(message) {
  return { valid: false, errors: [{ instancePath: "", keyword: "evidence-inspection", message, params: {} }] };
}

function notApplicable() {
  return { valid: true, status: "not_applicable", errors: [] };
}

function latest(left, right) {
  const leftTime = Date.parse(left.updated_at ?? left.created_at ?? "");
  const rightTime = Date.parse(right.updated_at ?? right.created_at ?? "");
  if (leftTime !== rightTime) return leftTime > rightTime ? left : right;
  return left.path > right.path ? left : right;
}

async function regularFiles(directory, extension) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await regularFiles(target, extension));
    else if (entry.isFile() && entry.name.endsWith(extension)) files.push(target);
  }
  return files.sort();
}

export function selectLatestReports(records, bounded) {
  const latestByAudit = new Map();
  let latestReport = null;
  for (const record of records) {
    if (!latestReport || compareReports(record, latestReport) > 0) latestReport = record;
    const key = `${record.envelope.stage}\0${record.envelope.audit}`;
    const previous = latestByAudit.get(key);
    if (!previous || compareReports(record, previous) > 0) latestByAudit.set(key, record);
  }
  const paths = new Set();
  for (const record of latestByAudit.values()) {
    if (!bounded || !["prose", "ai-cleanup", "current-scope-review"].includes(record.envelope.stage)) {
      paths.add(record.path);
    }
  }
  if (latestReport) paths.add(latestReport.path);
  return { latestReport, auditCount: latestByAudit.size, paths };
}

function reportScopeId(envelope) {
  return envelope?.engine?.notes?.match(/(?:^|\s)scope_id=([^\s;]+)/)?.[1];
}

function inputMismatches(scope, selectedScopeId, reports, selectedReports, units) {
  if (scope?.scope_id !== selectedScopeId) return null;
  const hashes = new Map(scope.files.map((file) => [file.path, file.sha256]));
  const operations = new Set();
  const items = [];
  let count = 0;
  const compare = (artifact, inputs) => {
    const seen = new Set();
    for (const { path, sha256 } of inputs) {
      const current = hashes.get(path);
      if (!current || !/^[0-9a-f]{64}$/i.test(sha256) || current === sha256.toLowerCase() || seen.has(path)) continue;
      seen.add(path);
      operations.add(artifact.operation);
      count += 1;
      if (items.length < 12) items.push({ ...artifact, input_path: path, reason: "current_scope_sha256_mismatch" });
    }
  };
  const sourcePaths = new Map();
  for (const unit of units.values()) {
    const source = unit.source_report;
    if (selectedReports.has(source) || reports.get(source)?.stage !== unit.operation) continue;
    if (!sourcePaths.has(source)) sourcePaths.set(source, new Set());
    const paths = sourcePaths.get(source);
    for (const input of unit.paths) paths.add(input.path);
  }
  for (const [path, envelope] of reports) {
    if (reportScopeId(envelope) !== selectedScopeId) continue;
    const paths = sourcePaths.get(path);
    if (!selectedReports.has(path) && !paths) continue;
    const inputs = envelope.inputs.filter((input) => input.version_type === "sha256" && (!paths || paths.has(input.path)))
      .map((input) => ({ path: input.path, sha256: input.version }));
    compare({ path, operation: envelope.stage }, inputs);
  }
  for (const [path, unit] of units) {
    if (reports.get(unit.source_report)?.stage !== unit.operation) continue;
    compare({ path, operation: unit.operation, source_report: unit.source_report }, unit.paths);
  }
  return { count, operations: [...operations].sort(), items, omitted_count: count - items.length };
}

export async function inspectProjectEvidence(manifest, manifestPath, { scopeId, details = false } = {}) {
  const projectRoot = projectRootFromManifest(manifestPath);
  const selectedScopeId = scopeId ?? manifest.current_scope?.scope_id;
  if (!selectedScopeId) {
    return { valid: false, scope_id: null, checks: [{ path: "evidence/scope", ...failure("full evidence inspection requires --scope-id or a recorded current scope") }] };
  }

  const checks = [];
  const reportRecords = [];
  const reportEnvelopes = new Map();
  const coverageUnits = [];
  const linkedReports = new Set();
  const selectedReports = new Set();
  const validReports = new Map();
  const indexedUnits = new Map();
  const linkReport = (report, selected = true) => {
    linkedReports.add(report);
    if (selected) selectedReports.add(report);
  };
  const check = (relativePath, result) => {
    checks.push({
      path: relativePath,
      valid: result.valid,
      ...(result.status ? { status: result.status } : {}),
      errors: result.errors,
    });
    return result.valid;
  };
  const resolve = (relativePath) => {
    if (typeof relativePath !== "string" || !validateRelativePath(relativePath).valid) return null;
    const absolute = path.resolve(projectRoot, relativePath);
    const relative = path.relative(projectRoot, absolute);
    return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : absolute;
  };
  const readJson = async (relativePath) => {
    const absolute = resolve(relativePath);
    if (!absolute) throw new Error("artifact path must stay inside the project root");
    return JSON.parse(await readFile(absolute, "utf8"));
  };
  const readReport = async (relativePath, identity = false) => {
    const absolute = resolve(relativePath);
    if (!absolute) return check(relativePath, failure("report path must be a portable project-relative path"));
    let markdown;
    try {
      markdown = await readFile(absolute, "utf8");
    } catch (error) {
      return check(relativePath, failure(error.message));
    }
    const parsed = validateMarkdownReport(markdown);
    const result = evidenceStages.has(parsed.envelope?.stage) ? validateEvidenceReport(markdown) : parsed;
    if (check(relativePath, result)) validReports.set(relativePath, parsed.envelope);
    if (parsed.envelope) {
      reportEnvelopes.set(relativePath, parsed.envelope);
      const record = { path: relativePath, envelope: parsed.envelope };
      if (identity) reportRecords.push(record);
    }
    return result.valid;
  };

  const trackerPath = path.resolve(projectRoot, manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  const briefPath = path.posix.join(manifest.paths.reports, "review_brief.md");
  try {
    check(briefPath, validateReviewBrief(await readFile(resolve(briefPath), "utf8"), tracker));
  } catch (error) {
    check(briefPath, error.code === "ENOENT" ? notApplicable() : failure(error.message));
  }

  const indexPath = path.posix.join(manifest.paths.reports, "coverage-index.json");
  try {
    const index = await readJson(indexPath);
    const currentIndex = check(indexPath, validateCoverageIndex(index)) && index.scope_id === selectedScopeId;
    if (index.scope_id !== selectedScopeId) {
      check(`${indexPath}#scope`, failure(`coverage index scope_id must be ${selectedScopeId}`));
    }
    if (currentIndex && index.entries.some((entry) => entry.operation === "prose")) {
      const target = manifest.current_scope?.scope_id === selectedScopeId
        ? manifest : { ...manifest, current_scope: { scope_id: selectedScopeId } };
      const validation = await validateCoverageRegistration(projectRoot, target, index, "prose");
      if (!validation.valid) check(`${indexPath}#prose`, validation);
    }
    const unitIds = new Set();
    const indexUnitKeys = new Set();
    const validatedUnits = new Set();
    for (const [entryIndex, entry] of (Array.isArray(index.entries) ? index.entries : []).entries()) {
      if (entry.synthesis_report) linkReport(entry.synthesis_report, currentIndex);
      for (const [unitIndex, reference] of (Array.isArray(entry.units) ? entry.units : []).entries()) {
        const key = `${entry.operation}\0${reference.unit_id}`;
        if (indexUnitKeys.has(key)) {
          check(`${indexPath}#unit-${entryIndex}-${unitIndex}`, failure(`duplicate coverage unit within operation: ${reference.unit_id}`));
        }
        indexUnitKeys.add(key);
        if (typeof reference.path !== "string" || !validateRelativePath(reference.path).valid) {
          check(`${indexPath}#unit-${entryIndex}-${unitIndex}`, failure("coverage unit path must be portable and project-relative"));
          continue;
        }
        let unit;
        try {
          unit = await readJson(reference.path);
          if (!validatedUnits.has(reference.path)) {
            const valid = check(reference.path, validateCoverageUnitSchema(unit));
            if (valid && currentIndex && unit.unit_id === reference.unit_id && unit.operation === entry.operation) {
              indexedUnits.set(reference.path, unit);
            }
            validatedUnits.add(reference.path);
          }
        } catch (error) {
          check(reference.path, failure(error.message));
          continue;
        }
        if (unitIds.has(unit.unit_id)) {
          check(`${reference.path}#identity`, failure(`coverage unit ID is referenced more than once: ${unit.unit_id}`));
        }
        unitIds.add(unit.unit_id);
        if (unit.unit_id !== reference.unit_id || unit.operation !== entry.operation) {
          check(`${reference.path}#identity`, failure("coverage unit ID and operation must match its index reference"));
        }
        linkedReports.add(unit.source_report);
        if (typeof unit.source_report === "string") {
          coverageUnits.push({ path: reference.path, unit });
        }
      }
    }
  } catch (error) {
    check(indexPath, error.code === "ENOENT" ? notApplicable() : failure(error.message));
  }

  for (const file of await projectJobFiles(projectRoot, manifest)) {
    if (!path.basename(file).startsWith("review-") && !path.basename(file).startsWith("job-")) continue;
    const relativePath = path.relative(projectRoot, file).replaceAll(path.sep, "/");
    try {
      const job = JSON.parse(await readFile(file, "utf8"));
      if (job?.schema_version !== "1.0.0") check(relativePath, failure("review job schema_version must be 1.0.0"));
    } catch (error) {
      check(relativePath, failure(`cannot read review job: ${error.message}`));
    }
  }
  const selectedJobs = await selectProjectReviewJobs(projectRoot, manifest, selectedScopeId);
  const inspectedJobs = [];
  const reviewSources = new Map();
  for (const record of selectedJobs) {
    const { path: pathLabel, ...job } = record;
    let validation = validateReviewJob(job);
    // An older job can still be the latest for its perspective. Its line
    // numbers describe that version, so only check sources on a scope match.
    if (validation.valid && !reviewJobScopeErrors(job, manifest.current_scope).length) {
      const errors = await reviewJobSourceErrors(job, projectRoot, reviewSources);
      if (errors.length) validation = { valid: false, errors };
    }
    const validJob = check(pathLabel, validation);
    for (const report of [...job.chunks, ...job.volumes, job.book].map((unit) => unit?.report)) {
      if (report) linkReport(report, validJob);
    }
    const readerValid = job.perspective !== "fresh" ||
      check(job.reviewer_state_path, await inspectReviewReaderState(projectRoot, job));
    inspectedJobs.push({ job: record, validation, readerValid });
  }

  const reportFiles = await regularFiles(resolve(manifest.paths.reports), ".md");
  const scopedReports = [];
  for (const file of reportFiles) {
    const relativePath = path.relative(projectRoot, file).replaceAll(path.sep, "/");
    if (relativePath === briefPath) continue;
    let envelope;
    try {
      envelope = extractReportEnvelope(await readFile(file, "utf8"));
    } catch {
      continue;
    }
    if (reportScopeId(envelope) !== selectedScopeId) continue;
    scopedReports.push({ path: relativePath, envelope });
  }
  const latest = selectLatestReports(scopedReports, manifest.evidence_retention?.mode === "bounded");
  for (const reportPath of latest.paths) linkReport(reportPath);
  for (const relativePath of [...linkedReports].sort()) {
    if (typeof relativePath === "string") await readReport(relativePath, true);
  }
  const checkedUnitDependencies = new Set();
  for (const { path: unitPath, unit } of coverageUnits) {
    const dependencyKey = `${unitPath}\0${unit.source_report}`;
    if (checkedUnitDependencies.has(dependencyKey)) continue;
    checkedUnitDependencies.add(dependencyKey);
    const envelope = reportEnvelopes.get(unit.source_report);
    if (!envelope) continue;
    const dependencies = validateCoverageUnitDependencies(unit, envelope);
    if (!dependencies.valid) check(`${unitPath}#dependencies`, dependencies);
  }

  const history = await reportFindingIdentities(projectRoot, manifest.paths.reports);
  const bounded = manifest.evidence_retention?.mode === "bounded";
  const identities = validateFindingBatch(reportRecords, tracker, bounded ? trackerHistoryAsReports(tracker) : history, { bounded });
  if (bounded) {
    check("tracker#finding-history", validateTrackerFindingHistory(tracker, reportRecords));
  }
  const reportIds = new Map();
  for (const record of history) {
    if (reportIds.has(record.envelope.report_id)) {
      check(`${record.path}#report-id`, failure(`duplicate report ID: ${record.envelope.report_id}; also used by ${reportIds.get(record.envelope.report_id)}`));
    } else {
      reportIds.set(record.envelope.report_id, record.path);
    }
  }
  const auditRuns = trackerAuditRunReports(tracker);
  for (const record of reportRecords) {
    const errors = identities.errors.filter((item) => item.report === record.path);
    check(`${record.path}#finding-identity`, { valid: errors.length === 0, errors });
    if (auditRuns.present && !auditRuns.reports.has(record.path)) {
      check(
        `${record.path}#audit-run`,
        failure(`report is not registered in tracker ## Audit runs: ${record.path}`),
      );
    }
  }
  if (reportRecords.length === 0) check("evidence/reports", failure("no selected-scope immutable evidence reports were found"));
  if (selectedJobs.length === 0) check("evidence/review-jobs", notApplicable());

  return {
    valid: checks.every((result) => result.valid),
    scope_id: selectedScopeId,
    review_coverage: reviewCoverage(manifest.current_scope, selectedScopeId, inspectedJobs, details),
    input_mismatches: inputMismatches(manifest.current_scope, selectedScopeId, validReports, selectedReports, indexedUnits),
    selection: {
      latest_report: latest.latestReport?.path ?? null,
      latest_reports_by_stage_and_audit: latest.auditCount,
      review_jobs: selectedJobs.length,
      linked_reports: linkedReports.size,
    },
    checks: details ? checks : checks.map((result) => result.valid ? {
      path: result.path,
      valid: true,
      ...(result.status ? { status: result.status } : {}),
      errors: [],
    } : {
      path: result.path,
      valid: false,
      errors: result.errors.slice(0, 12),
      ...(result.errors.length > 12 ? { omitted_error_count: result.errors.length - 12 } : {}),
    }),
  };
}
