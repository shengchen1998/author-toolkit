import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { assertRegularFile } from "./report-inputs.mjs";
import { checkReviewLocations, reviewCitations } from "./review-locations.mjs";
import { inspectReviewDraft } from "./review-reconciliation.mjs";
import { reviewUnits } from "./review-synthesis.mjs";
import { readReviewJobBytes, reviewJobScopeErrors, validateReviewJob } from "./review.mjs";
import { createFileAtomic, parseJson, sha256 } from "./state-files.mjs";
import { cleanupTemporaryInputs } from "./tmp-cleanup.mjs";

function decodeDraft(bytes, label = "--review-draft") {
  return parseJson(new TextDecoder("utf8", { fatal: true }).decode(bytes), label);
}

function reviewPaths(prefix) {
  return {
    path: `${prefix}.draft.json`, body_path: `${prefix}.md`,
    envelope_path: `${prefix}.json`, dispositions_path: `${prefix}.dispositions.json`,
  };
}

export function checkDraftScope(scope, scopeId, inputs) {
  if (scope?.status !== "confirmed" || scope.scope_id !== scopeId) {
    throw new Error("review draft must match the confirmed current scope");
  }
  const versions = new Map(scope.files.map((item) => [item.path, item.sha256]));
  for (const input of inputs ?? []) {
    if (versions.has(input.path) && (input.version_type !== "sha256" || input.version !== versions.get(input.path))) {
      throw new Error(`review draft input conflicts with current scope: ${input.path}`);
    }
  }
}

// Check only scope and assignment metadata here. Never load prior reports,
// decisions or reader-state into the isolated reviewer's result.
async function draftSources(root, identity, inputs, jobFile) {
  const file = path.join(root, ".author-toolkit/project.json");
  await assertRegularFile(root, file);
  const decode = (bytes) => parseJson(new TextDecoder("utf8", { fatal: true }).decode(bytes), "review metadata");
  const manifest = decode(await readFile(file));
  const scope = manifest.current_scope;
  if (!validateManifest(manifest).valid) throw new Error("invalid review project manifest");
  checkDraftScope(scope, identity.scope_id, inputs);
  if (!jobFile) return scope.files;
  const job = decode(await readReviewJobBytes(root, manifest, jobFile));
  const checked = validateReviewJob(job);
  if (!checked.valid || reviewJobScopeErrors(job, scope).length || identity.reviewer !== job.job_id ||
      identity.subchecks !== job.perspective || identity.review_mode !== job.mode) {
    throw new Error("review draft does not match the assigned review job");
  }
  const unit = reviewUnits(job).find((node) => node.step === checked.next);
  if (!unit || identity.unit !== unit.identity.unit) throw new Error("review draft does not match the next unit");
  return unit.sources;
}

export async function stageReviewDraft(projectRoot, bytes, jobFile) {
  const draft = decodeDraft(bytes);
  const identity = inspectReviewDraft(draft);
  const root = await realpath(projectRoot);
  const toolkit = path.join(root, ".author-toolkit");
  const temporary = path.join(toolkit, ".tmp");
  if (!(await lstat(toolkit)).isDirectory()) throw new Error("expected a non-symlink .author-toolkit directory");
  const citations = [...draft.findings, ...reviewCitations(draft.body)];
  if (jobFile || citations.some(({ location }) => location.line !== undefined || location.quote !== undefined)) {
    const sources = await draftSources(root, identity, draft.inputs, jobFile);
    await checkReviewLocations(root, citations, sources, { suggest: Boolean(jobFile) });
  }
  await mkdir(temporary, { recursive: true, mode: 0o700 });
  if (!(await lstat(temporary)).isDirectory() || await realpath(temporary) !== temporary) {
    throw new Error("expected a non-symlink project .author-toolkit/.tmp directory");
  }

  // Job and unit IDs stay in the draft. Each attempt gets unrelated, portable filenames.
  const paths = reviewPaths(`.author-toolkit/.tmp/review-${randomUUID()}`);
  await createFileAtomic(path.join(root, paths.path), bytes);
  return { ...identity, ...paths, sha256: sha256(bytes) };
}

export function verifyReviewDraft(bytes, expectedHash, expectedCount) {
  const hash = sha256(bytes);
  if (hash !== expectedHash) throw new Error("--review-draft-sha256 must match the reviewer's original bytes");
  const draft = decodeDraft(bytes);
  if (!Array.isArray(draft?.findings) || draft.findings.length !== expectedCount) {
    throw new Error("--review-draft-count must match the reviewer's explicit findings array");
  }
  return { draft, evidence: { sha256: hash, finding_count: expectedCount } };
}

export async function stagedReviewPaths(projectRoot, draftPath) {
  const pattern = /^(\.author-toolkit\/\.tmp\/review-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.draft\.json$/;
  const match = pattern.exec(draftPath);
  if (!match) throw new Error("expected the original project-relative staged draft path");
  const paths = reviewPaths(match[1]);
  const root = await realpath(projectRoot);
  const file = path.join(root, paths.path);
  const stats = await lstat(file);
  if (!stats.isFile() || stats.nlink !== 1 || await realpath(file) !== file) {
    throw new Error("expected a regular staged draft without aliases");
  }
  return { root, file, paths };
}

// The caller supplies final inputs. Publication still owns reconciliation and job checks.
export async function finalizeReviewDraft(projectRoot, bytes, original) {
  const { root, file, paths } = await stagedReviewPaths(projectRoot, original.path);
  const { draft, evidence } = verifyReviewDraft(await readFile(file), original.sha256, original.finding_count);
  const identity = inspectReviewDraft(draft);
  const inputs = decodeDraft(bytes, "--finalize");
  if (typeof inputs?.body !== "string" || !inputs.body.trim() || !inputs.body.isWellFormed() ||
      !inputs.envelope || typeof inputs.envelope !== "object" || Array.isArray(inputs.envelope) ||
      !Array.isArray(inputs.dispositions) || Object.keys(inputs).length !== 3) {
    throw new Error("--finalize requires exactly a body string, envelope object and dispositions array");
  }
  const created = [];
  try {
    await createFileAtomic(path.join(root, paths.body_path), inputs.body, created);
    await createFileAtomic(path.join(root, paths.envelope_path), JSON.stringify(inputs.envelope), created);
    await createFileAtomic(path.join(root, paths.dispositions_path), JSON.stringify(inputs.dispositions), created);
  } catch (error) {
    await cleanupTemporaryInputs(root, created);
    throw error;
  }
  return { ...identity, ...paths, ...evidence };
}
