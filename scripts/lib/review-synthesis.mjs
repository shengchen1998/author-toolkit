import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";

import { validateEvidenceReport } from "./markdown.mjs";
import { assertRegularFile, inspectReportInputs, quotationMatches, readReviewSource, reportInputHashes } from "./report-inputs.mjs";
import { resolveReportDestination } from "./report-scaffold.mjs";
import { readReviewObservations, reviewNotes } from "./review-reconciliation.mjs";
import { readRevisionPlan, verifyRevisionPlan } from "./revision-plan.mjs";
import { sha256 } from "./state-files.mjs";

function checkIdentity(envelope, job, unit) {
  const fields = reviewNotes(envelope.engine.notes, "report");
  const expected = {
    scope_id: job.scope_id, review_mode: job.mode, subchecks: job.perspective,
    unit, reviewer: job.job_id, context_source: "isolated",
  };
  const stage = job.mode === "final" ? "final-review" : "current-scope-review";
  if (envelope.stage !== stage || envelope.skill.name !== "author-review" ||
      envelope.audit !== `author-review-${job.perspective}` ||
      envelope.findings.some((finding) => finding.audit !== envelope.audit)) {
    throw new Error(`${unit}: child report stage, skill or audit does not match the review job`);
  }
  for (const [name, value] of Object.entries(expected)) {
    if (fields.get(name) !== value) throw new Error(`${unit}: child report ${name} does not match the review job`);
  }
  if (fields.get("operation_coverage") === "skipped") throw new Error(`${unit}: child review was skipped`);
  return { operation_coverage: fields.get("operation_coverage"), language_coverage: fields.get("language coverage") };
}

function locationRanges(sources, location) {
  const ranges = [];
  for (const source of sources) {
    if (source.path !== location.file) continue;
    const last = ranges.at(-1);
    if (last && last.end + 1 === source.line_start) last.end = source.line_end;
    else ranges.push({ start: source.line_start, end: source.line_end });
  }
  if (!location.line) return ranges;
  const start = location.line;
  const end = location.end_line ?? start;
  return end >= start && ranges.some((range) => start >= range.start && end <= range.end) ? [{ start, end }] : [];
}

// The caller may have reused a historical identity, merged observations or
// adjusted a judgment. Only the retained reviewer's own current fields travel.
async function projectObservations(projectRoot, markdown, envelope, sources, manuscripts) {
  const observations = [];
  for (const finding of readReviewObservations(markdown, envelope)) {
    const { technique, severity, location, issue, recommendation, confidence } = finding;
    const ranges = locationRanges(sources, location);
    if (!ranges.length) throw new Error("review observation lies outside the assigned source ranges");
    if (location.quote) {
      const file = location.file;
      if (!manuscripts.has(file)) {
        const { sha256 } = sources.find((item) => item.path === file);
        const { lines } = await readReviewSource(projectRoot, file, sha256);
        manuscripts.set(file, lines);
      }
      const lines = manuscripts.get(file);
      const quote = location.quote.replaceAll("\r\n", "\n");
      if (!ranges.some(({ start, end }) => quotationMatches(lines.slice(start - 1, end).join("\n"), quote))) {
        throw new Error("review quotation does not match the assigned source ranges");
      }
    }
    observations.push({ technique, severity, location, issue, recommendation, confidence });
  }
  return observations;
}

// Only after validateReviewJobWithProject has checked the job, scope and live
// manuscript. The next structural step selects the exact set of children.
export async function synthesisInput(projectRoot, manifest, job, next, childHashes) {
  if (job.perspective === "fresh") throw new Error("fresh review may receive only its own reader-state for continuation");
  if (next !== "book" && !next.startsWith("volume:")) {
    throw new Error("synthesis input requires a volume or book as the next review step");
  }
  const chunks = new Map(job.chunks.map((chunk) => [chunk.chunk_id, chunk]));
  const volumes = new Map(job.volumes.map((volume) => [volume.volume_id, volume]));
  const unit = next === "book" ? "book" : next.slice("volume:".length);
  const selected = next === "book"
    ? job.book.volume_ids.map((id) => volumes.get(id))
    : volumes.get(unit).chunk_ids.map((id) => chunks.get(id));
  const reports = new Set(selected.map((child) => child.report));
  if (reports.size !== selected.length || reports.size !== childHashes.size ||
      selected.some((child) => !childHashes.has(child.report))) {
    throw new Error("--child-sha256 must match every direct child report exactly once");
  }

  const hashInput = reportInputHashes(projectRoot);
  const manuscripts = new Map();
  const permitted = new Set(job.files.map((file) => file.path));
  if (job.perspective === "intent") {
    permitted.add(manifest.paths.story_bible);
    permitted.add("draft-baseline.md");
  }
  const root = await realpath(projectRoot);
  async function inspect(child, expectedHash) {
    const id = child.chunk_id ?? child.volume_id;
    const { target, reportsRoot } = resolveReportDestination(root, manifest, child.report);
    await assertRegularFile(reportsRoot, target);
    if ((await lstat(target)).nlink !== 1 || await realpath(target) !== target) {
      throw new Error(`${id}: unexpected child report alias`);
    }
    const bytes = await readFile(target);
    if (sha256(bytes) !== expectedHash) throw new Error(`${id}: child report SHA-256 mismatch`);
    const markdown = new TextDecoder("utf8", { fatal: true }).decode(bytes);
    const result = validateEvidenceReport(markdown);
    if (!result.valid) throw new Error(`${id}: invalid child report`);
    const { envelope } = result;
    const coverage = checkIdentity(envelope, job, id);
    const report = await inspectReportInputs(bytes, envelope, hashInput);
    if (!report.inputs_match) throw new Error(`${id}: stale, duplicate or unverifiable child report inputs`);
    const linked = child.chunk_ids?.map((key) => chunks.get(key)) ?? [];
    const sources = child.sources ?? linked.flatMap((chunk) => chunk.sources);
    const inputs = new Map(envelope.inputs.map((input) => [input.path, input.version]));
    if (sources.some((source) => inputs.get(source.path) !== source.sha256)) {
      throw new Error(`${id}: missing or mismatched manuscript inputs`);
    }
    const links = new Set(linked.map((chunk) => chunk.report));
    for (const file of inputs.keys()) {
      if (links.has(file) || permitted.has(file)) continue;
      if (job.perspective !== "intent") throw new Error(`${id}: unexpected standards dependency`);
      // An intent review may cite a verified plan at a custom location.
      await verifyRevisionPlan(root, await readRevisionPlan(root, file), { plan: file });
      permitted.add(file);
    }
    // Check the chain through the chunks, returning only the direct level.
    for (const chunk of linked) {
      if (!inputs.has(chunk.report)) throw new Error(`${id}: missing child report dependency`);
      await inspect(chunk, inputs.get(chunk.report));
    }
    const observations = await projectObservations(root, markdown, envelope, sources, manuscripts);
    return { unit: id, sources, ...coverage, observations };
  }

  const inputs = [];
  const children = [];
  for (const child of selected) {
    const version = childHashes.get(child.report);
    children.push(await inspect(child, version));
    inputs.push({ path: child.report, version_type: "sha256", version });
  }
  const { job_id, scope_id, mode, perspective } = job;
  return { job_id, scope_id, mode, perspective, unit, inputs, children };
}
