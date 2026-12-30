import { lstat, readFile, realpath } from "node:fs/promises";

import { readProjectReviewJobs } from "./evidence-inspection.mjs";
import { validateEvidenceReport } from "./markdown.mjs";
import { assertRegularFile, reportInputHashes, resolveReportDestination } from "./report-inputs.mjs";
import { currentReviewFiles, readReviewJobBytes, validateReviewJobWithProject } from "./review.mjs";
import { checkReviewLocations } from "./review-locations.mjs";
import { readReviewObservations, reviewNotes } from "./review-reconciliation.mjs";
import { readRevisionPlan, verifyRevisionPlan } from "./revision-plan.mjs";
import { parseJson, sha256 } from "./state-files.mjs";

// Each node carries its own manuscript ranges and only its direct links.
// Keep the structural step separate from the report's unit identifier.
export function reviewUnits(job, stateId) {
  const chunks = new Map();
  const volumes = new Map();
  function unit(record, step, id, children) {
    const sequence = record.sequence ?? job.chunks.length + 1;
    const context = job.perspective === "fresh" && sequence > 1 ? `reader-state:${stateId}:${sequence}` : "isolated";
    return {
      record, step, children, sources: record.sources ?? children.flatMap((child) => child.sources),
      identity: {
        scope_id: job.scope_id, review_mode: job.mode, subchecks: job.perspective,
        unit: id, reviewer: job.job_id, context_source: context,
      },
    };
  }
  for (const chunk of job.chunks) {
    chunks.set(chunk.chunk_id, unit(chunk, `chunk:${chunk.chunk_id}`, chunk.chunk_id, []));
  }
  for (const volume of job.volumes) {
    const children = volume.chunk_ids.map((id) => chunks.get(id));
    volumes.set(volume.volume_id, unit(volume, `volume:${volume.volume_id}`, volume.volume_id, children));
  }
  const book = unit(job.book, "book", "book", job.book.volume_ids.map((id) => volumes.get(id)));
  return [...chunks.values(), ...volumes.values(), book];
}

function requiredInputs(node, hashes) {
  const sources = new Map(node.sources.map(({ path, sha256 }) => [path, sha256]));
  return [
    ...[...sources].map(([path, version]) => ({ path, version_type: "sha256", version })),
    ...node.children.map(({ record: { report } }) => ({ path: report, version_type: "sha256", version: hashes.get(report) })),
  ];
}

function checkIdentity(envelope, node, stage, audit) {
  const fields = reviewNotes(envelope.engine.notes, "report");
  const { unit } = node.identity;
  if (envelope.stage !== stage || envelope.skill.name !== "author-review" ||
      envelope.audit !== audit || envelope.findings.some((finding) => finding.audit !== audit)) {
    throw new Error(`${unit}: report stage, skill or audit does not match the review job`);
  }
  for (const [name, value] of Object.entries(node.identity)) {
    if (fields.get(name) !== value) throw new Error(`${unit}: report ${name} does not match the review job`);
  }
  if (fields.get("operation_coverage") === "skipped" && node.record.status === "complete") {
    throw new Error(`${unit}: a skipped review cannot be complete`);
  }
  return { operation_coverage: fields.get("operation_coverage"), language_coverage: fields.get("language coverage") };
}

// The caller may have reused a historical identity, merged observations or
// adjusted a judgment. Only the retained reviewer's own current fields travel.
async function projectObservations(projectRoot, markdown, envelope, sources, manuscripts) {
  const originals = readReviewObservations(markdown, envelope);
  await checkReviewLocations(projectRoot, [...originals, ...envelope.findings], sources, { manuscripts });
  return originals.map(({ technique, severity, location, issue, recommendation, confidence }) =>
    ({ technique, severity, location, issue, recommendation, confidence }));
}

// Dispatch projects the next assignment. Advancement checks that same projection
// after linking the report in memory, when the next assignment has changed.
function synthesisTarget(job, nodes, target, childHashes, verifyReport, advance) {
  if (childHashes) {
    if (job.perspective === "fresh") throw new Error("fresh review may receive only its own reader-state for continuation");
    if (!target?.children.length) throw new Error("synthesis input requires a volume or book as the next review step");
    const reports = new Set(target.children.map((child) => child.record.report));
    if (reports.size !== target.children.length || reports.size !== childHashes.size ||
        [...reports].some((file) => !childHashes.has(file))) {
      throw new Error("--child-sha256 must match every direct child report exactly once");
    }
    return target;
  }
  if (!verifyReport && !advance) return;
  const linked = advance ? target :
    nodes.find(({ record }) => record.status === "complete" && record.report === verifyReport.path);
  if (!linked) throw new Error("review report is not linked to a completed unit");
  if (job.perspective !== "fresh" && linked.children.length) {
    if (!/^[a-f0-9]{64}$/.test((advance ?? verifyReport).synthesisInputSha256)) {
      throw new Error("intent and standards syntheses require --synthesis-input-sha256 from dispatch");
    }
    return linked;
  }
  if ((advance ?? verifyReport).synthesisInputSha256 !== undefined) {
    throw new Error("--synthesis-input-sha256 applies only to intent and standards syntheses");
  }
}

// The job, current scope, manuscript versions and reader-state have already
// passed validateReviewJobWithProject. Never infer reading or coverage here.
export async function inspectReviewReports(projectRoot, manifest, job, { next, state_id }, {
  childHashes, publication, verifyReport, nextSynthesisInput,
} = {}) {
  const nodes = reviewUnits(job, state_id);
  const target = nodes.find((node) => node.step === next);
  if (publication && !target) throw new Error(`no review unit ready for publication: ${next}`);
  const advance = publication?.advance;
  if (advance && job.perspective === "fresh") throw new Error("save fresh reader-state separately before review-job advance");
  if (advance && target.record.report) throw new Error(`review unit already names a report: ${target.record.report}`);
  const synthesis = synthesisTarget(job, nodes, target, childHashes, verifyReport, advance);

  // The caller has already pinned the sole direct child's path and hash on
  // advance. Multiple children still need an explicit set of published hashes.
  const projectNext = nextSynthesisInput && verifyReport && job.perspective !== "fresh" &&
    target?.children.length === 1 && target.children[0].record.report === verifyReport.path;

  const stage = job.mode === "final" ? "final-review" : "current-scope-review";
  const audit = job.perspective === "fresh" ? "author-review-fresh-reader" : `author-review-${job.perspective}`;
  const root = await realpath(projectRoot);
  const hashInput = reportInputHashes(root);
  const hashes = new Map();
  const manuscripts = new Map();
  const permitted = new Set(job.files.map((file) => file.path));
  if (job.perspective === "intent") {
    permitted.add(manifest.paths.story_bible);
    permitted.add("draft-baseline.md");
  }

  async function inspect(node, { markdown, envelope }, trace) {
    const { unit } = node.identity;
    const coverage = checkIdentity(envelope, node, stage, audit);
    if (advance && node === target && coverage.operation_coverage === "skipped") {
      throw new Error(`${unit}: a skipped review cannot be complete`);
    }
    const inputs = new Map(envelope.inputs.map((input) => [input.path, input]));
    if (inputs.size !== envelope.inputs.length) throw new Error(`${unit}: duplicate report inputs`);
    const links = new Set(node.children.map((child) => child.record.report));
    for (const { path: file, version } of requiredInputs(node, hashes)) {
      const input = inputs.get(file);
      if (input?.version_type !== "sha256" || input.version !== version) {
        const reason = links.has(file)
          ? (input ? "stale child report dependency" : "missing child report dependency")
          : "missing or mismatched manuscript inputs";
        throw new Error(`${unit}: ${reason}: ${file}`);
      }
    }
    for (const [file, input] of inputs) {
      if (links.has(file)) continue;
      if (input.version_type !== "sha256" || await hashInput(file) !== input.version) {
        throw new Error(`${unit}: stale or unverifiable report input: ${file}`);
      }
      if (permitted.has(file)) continue;
      if (job.perspective !== "intent") throw new Error(`${unit}: unexpected ${job.perspective} dependency: ${file}`);
      // An intent review may cite a verified plan at a custom location.
      await verifyRevisionPlan(root, await readRevisionPlan(root, file), { plan: file });
      permitted.add(file);
    }
    if (trace) {
      const observations = await projectObservations(root, markdown, envelope, node.sources, manuscripts);
      return { unit, sources: node.sources, ...coverage, observations };
    }
  }

  // Read completed nodes in dependency order. A parent must cite the actual
  // child bytes, including when the parent is the last report in the chain.
  const projected = new Map();
  // Only projection needs the original observations in this subtree. Other
  // volumes can have legacy reports without a reconciliation section.
  const direct = new Set(synthesis?.children);
  if (projectNext) direct.add(target.children[0]);
  const traced = new Set([...direct].flatMap((child) => [child, ...child.children]));
  for (const node of nodes) {
    const { report, status } = node.record;
    if (status !== "complete") continue;
    const id = node.identity.unit;
    const { target: file, reportsRoot } = resolveReportDestination(root, manifest, report);
    await assertRegularFile(reportsRoot, file);
    if (hashes.has(report) || (await lstat(file)).nlink !== 1 || await realpath(file) !== file) {
      throw new Error(`${id}: duplicate or unexpected child report alias`);
    }
    const bytes = await readFile(file);
    const hash = sha256(bytes);
    if ((childHashes?.has(report) && childHashes.get(report) !== hash) ||
        (verifyReport?.path === report && verifyReport.sha256 !== hash)) {
      throw new Error(`${id}: child report SHA-256 mismatch`);
    }
    const markdown = new TextDecoder("utf8", { fatal: true }).decode(bytes);
    const result = validateEvidenceReport(markdown);
    if (!result.valid) throw new Error(`${id}: invalid or stale child report: ${report}`);
    hashes.set(report, hash);
    const trace = traced.has(node) || verifyReport?.path === report;
    const projection = await inspect(node, { markdown, envelope: result.envelope }, trace);
    if (direct.has(node)) projected.set(node, projection);
  }
  if (publication) {
    await inspect(target, publication, true);
    await checkReviewLocations(root, publication.citations, target.sources, { manuscripts });
  }
  const result = {};
  if (target) {
    result.review_unit = { stage, audit, ...target.identity, sources: target.sources, inputs: requiredInputs(target, hashes) };
  }
  function projection(node) {
    const { job_id, scope_id, mode, perspective } = job;
    const { unit } = node.identity;
    const inputs = requiredInputs(node, hashes);
    const children = node.children.map((child) => projected.get(child));
    const synthesis_input = { job_id, scope_id, mode, perspective, unit, inputs, children };
    return { synthesis_input, synthesis_input_sha256: sha256(JSON.stringify(synthesis_input)) };
  }
  if (projectNext) Object.assign(result, projection(target));
  if (!synthesis) return result;
  const input = projection(synthesis);
  if (childHashes) return { ...result, ...input };
  const { synthesis_input_sha256, synthesis_input: { job_id, unit } } = input;
  if ((advance ?? verifyReport).synthesisInputSha256 !== synthesis_input_sha256) {
    throw new Error(`${unit}: synthesis input SHA-256 mismatch with dispatch`);
  }
  if (verifyReport) {
    result.synthesis = { job_id, unit, report: verifyReport.path, report_sha256: verifyReport.sha256, synthesis_input_sha256 };
  }
  return result;
}

export async function synthesisInput(projectRoot, manifest, job, next, childHashes) {
  const result = await inspectReviewReports(projectRoot, manifest, job, { next }, { childHashes });
  return result.synthesis_input;
}

export async function checkReviewPublication(projectRoot, manifest, envelope, reviewJobFile, markdown, citations, advance) {
  if (!reviewJobFile) {
    const fields = reviewNotes(envelope.engine.notes, "report");
    const reviewer = fields.get("reviewer");
    // A standalone report can cite author-supplied versions. Consolidations
    // combine several jobs. Neither declares a single review assignment.
    if (!reviewer || fields.get("subchecks") === "intent,standards,fresh") return;
    // Older callers may omit the path. Bind a known job by exact identity.
    const jobs = await readProjectReviewJobs(projectRoot, manifest, fields.get("scope_id"));
    const matches = jobs.filter((job) => job.job_id === reviewer);
    if (matches.length > 1) throw new Error("ambiguous reviewer identity, supply --review-job");
    if (!matches.length) {
      const files = manifest.current_scope?.files ?? [];
      if (!files.some((file) => envelope.inputs.some((input) => input.path === file.path &&
          input.version_type === "sha256" && input.version === file.sha256))) {
        throw new Error("missing or mismatched manuscript inputs for review");
      }
      return;
    }
    reviewJobFile = matches[0].path;
  }
  const bytes = await readReviewJobBytes(projectRoot, manifest, reviewJobFile);
  if (advance && sha256(bytes) !== advance.jobSha256) throw new Error("review job changed, validate before publishing");
  const job = parseJson(new TextDecoder("utf8", { fatal: true }).decode(bytes), "--review-job");
  const files = await currentReviewFiles(projectRoot, manifest);
  const result = await validateReviewJobWithProject(job, projectRoot, manifest.current_scope, files);
  if (!result.valid) throw new Error(`invalid review job: ${result.errors[0].message}`);
  const assignment = await inspectReviewReports(projectRoot, manifest, job, result, {
    publication: { envelope, markdown, citations, advance },
  });
  return assignment.review_unit;
}
