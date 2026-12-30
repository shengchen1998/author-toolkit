import { readFile } from "node:fs/promises";
import path from "node:path";

import { assertRegularFile } from "./report-inputs.mjs";
import { inspectReviewReports } from "./review-synthesis.mjs";
import { currentReviewFiles, readReviewJobBytes, validateReviewJob, validateReviewJobWithProject } from "./review.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { parseJson, sha256, writeJsonAtomic } from "./state-files.mjs";
import { trackerAuditRunReports } from "./tracker.mjs";
import { withVerifiedProjectWriteLock } from "./write-lock.mjs";

function requireValid(result) {
  if (!result.valid) throw new Error(`invalid review job: ${result.errors[0].message}`);
  return result;
}

// The caller confirms actual reading and coverage before advancing. Only the
// next unit can change. Fresh continuity must already match the proposed link.
export async function advanceReviewJob(projectRoot, options) {
  return withVerifiedProjectWriteLock(projectRoot, (root, manifest) => advanceReviewJobLocked(root, manifest, options));
}

// Both standalone recovery and report publication use this transition under
// the verified project write lock. The registered report must already exist.
export async function advanceReviewJobLocked(root, manifest, { jobPath, jobSha256, report, reportSha256, synthesisInputSha256, nextSynthesisInput }) {
  if (!validateRelativePath(jobPath).valid || !jobPath.endsWith(".json") ||
      !validateRelativePath(report).valid || ![jobSha256, reportSha256].every((hash) => /^[a-f0-9]{64}$/.test(hash))) {
    throw new Error("expected project-relative job and report paths and their SHA-256 hashes");
  }
  const file = path.resolve(root, jobPath);
  async function readCurrent() {
    const bytes = await readReviewJobBytes(root, manifest, jobPath);
    if (sha256(bytes) !== jobSha256) throw new Error("review job changed, validate before advancing");
    return bytes;
  }
  const job = parseJson(new TextDecoder("utf8", { fatal: true }).decode(await readCurrent()), "--review-job");
  const { next } = requireValid(validateReviewJob(job));
  const unit = next === "book" ? job.book :
    job.chunks.find((item) => next === `chunk:${item.chunk_id}`) ??
    job.volumes.find((item) => next === `volume:${item.volume_id}`);
  if (!unit || (unit.report && unit.report !== report)) throw new Error(`cannot link report at ${next}`);
  const tracker = path.resolve(root, manifest.paths.audit_tracker);
  await assertRegularFile(root, tracker);
  const registered = trackerAuditRunReports(await readFile(tracker, "utf8")).reports;
  if (!registered.has(report)) throw new Error(`missing Audit runs entry for ${report}`);

  Object.assign(unit, { report, status: "complete" });
  job.next_chunk_id = job.chunks.find((item) => item.status !== "complete")?.chunk_id ?? null;
  job.status = next === "book" ? "complete" : "in_progress";
  job.coverage = next === "book" ? "full" : "partial";
  job.updated_at = new Date().toISOString();
  const sources = await currentReviewFiles(root, manifest);
  const checked = requireValid(await validateReviewJobWithProject(job, root, manifest.current_scope, sources));
  const assignment = await inspectReviewReports(root, manifest, job, checked, {
    nextSynthesisInput, verifyReport: { path: report, sha256: reportSha256, synthesisInputSha256 },
  });
  await writeJsonAtomic(file, job, { beforeRename: readCurrent });
  return { path: jobPath, sha256: sha256(`${JSON.stringify(job, null, 2)}\n`), next: checked.next, ...assignment };
}
