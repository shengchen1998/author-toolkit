import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { currentReviewFiles, validateReaderStateForJob, validateReviewJob } from "./review.mjs";
import { parseJson, sha256 } from "./state-files.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

const directory = ".author-toolkit/reviews";
const pending = { status: "pending", report: null };

function fields(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`expected a ${label} object`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`unexpected ${label} field: ${key}`);
  }
}

function requireValid(result) {
  if (!result.valid) throw new Error(result.errors.map((e) => `${e.instancePath} ${e.message}`).join("; "));
}

function buildJob(spec, files) {
  const { job_id, scope_id, mode, perspective, context_budget } = spec;
  const request = mode === "request";
  let { chunks, volumes } = spec;
  if (chunks === undefined && !request && files.size === 1) {
    chunks = [{ chunk_id: "chunk-1", sources: [...files.keys()] }];
  }
  if (!Array.isArray(chunks) || !chunks.length) throw new Error("explicit review chunks are required");
  const selected = new Set();
  function sourceRange(value) {
    if (typeof value === "string") {
      if (request) throw new Error("request review requires explicit line ranges");
      value = { path: value, line_start: 1, line_end: files.get(value)?.line_count };
    }
    fields(value, ["path", "line_start", "line_end"], "source");
    const file = files.get(value.path);
    if (!file) throw new Error(`review source outside the confirmed scope: ${value.path}`);
    selected.add(file.path);
    return { ...value, sha256: file.sha256 };
  }
  chunks = chunks.map((chunk, index) => {
    fields(chunk, ["chunk_id", "sources"], "chunk");
    if (!Array.isArray(chunk.sources)) throw new Error("chunk sources must be an array");
    return { chunk_id: chunk.chunk_id, sequence: index + 1, ...pending, sources: chunk.sources.map(sourceRange) };
  });
  const ids = chunks.map((chunk) => chunk.chunk_id);
  if (volumes === undefined) volumes = [{ volume_id: "volume-1", chunk_ids: ids }];
  if (!Array.isArray(volumes)) throw new Error("volumes must be an array");
  volumes = volumes.map((volume) => {
    fields(volume, ["volume_id", "chunk_ids"], "volume");
    return { ...volume, ...pending };
  });
  const now = new Date().toISOString();
  const job = {
    schema_version: "1.0.0", job_id, scope_id, mode, perspective, context_budget,
    status: "prepared", coverage: "partial", files: [...files.values()].filter((file) => !request || selected.has(file.path)),
    chunks, volumes, book: { volume_ids: volumes.map((v) => v.volume_id), ...pending },
    next_chunk_id: ids[0], reviewer_state_path: `${directory}/${job_id}-state.json`, created_at: now, updated_at: now,
  };
  const result = validateReviewJob(job);
  requireValid(result);
  const grouped = volumes.flatMap((volume) => volume.chunk_ids);
  if (grouped.length !== ids.length || grouped.some((id, index) => id !== ids[index])) {
    throw new Error("volumes must group all chunks exactly once in reading order");
  }
  if (new Set([...ids, ...job.book.volume_ids, "book"]).size !== ids.length + volumes.length + 1) {
    throw new Error("review unit IDs must be distinct across chunks, volumes and book");
  }
  // A pending job has no completed coverage yet. Check the planned reading order and boundaries.
  if (!request) {
    let index = 0;
    let line = 1;
    for (const source of chunks.flatMap((chunk) => chunk.sources)) {
      if (source.path !== job.files[index]?.path || source.line_start !== line) {
        throw new Error("review chunks must cover every manuscript line exactly once in reading order");
      }
      line = source.line_end + 1;
      if (source.line_end === job.files[index].line_count) {
        index += 1;
        line = 1;
      }
    }
    if (index !== job.files.length) throw new Error("review chunks leave uncovered manuscript lines");
  }
  return { job, next: result.next };
}

async function createJson(root, relative, value, created) {
  const target = path.join(root, relative);
  const temporary = path.join(root, directory, `.${randomUUID()}.tmp`);
  const text = `${JSON.stringify(value, null, 2)}\n`;
  await writeFile(temporary, text, { flag: "wx", mode: 0o600 });
  try {
    await link(temporary, target);
    created.push(target);
  } finally {
    await unlink(temporary);
  }
  return sha256(text);
}

export async function withReviewJobLock(projectRoot, operation) {
  const root = await realpath(projectRoot);
  const manifestPath = path.join(root, ".author-toolkit/project.json");
  if (await realpath(manifestPath) !== manifestPath || !(await lstat(manifestPath)).isFile()) {
    throw new Error("expected a regular project manifest without symlinks");
  }
  const original = await readFile(manifestPath);
  const manifest = parseJson(new TextDecoder("utf8", { fatal: true }).decode(original), "project manifest");
  requireValid(validateManifest(manifest));
  const backupRoot = path.resolve(root, manifest.paths.backups);
  if (await realpath(backupRoot) !== backupRoot) throw new Error("backup path must not traverse symlinks");
  return withProjectWriteLock(manifestPath, manifest, async () => {
    if (!(await readFile(manifestPath)).equals(original)) throw new Error("project manifest changed before review job update");
    return operation(root, manifest);
  });
}

export async function prepareReviewJob(projectRoot, spec) {
  fields(spec, ["job_id", "scope_id", "mode", "perspective", "context_budget", "chunks", "volumes"], "review job");
  return withReviewJobLock(projectRoot, async (root, manifest) => {
    if (manifest.current_scope?.status !== "confirmed" || spec.scope_id !== manifest.current_scope.scope_id) {
      throw new Error("review job requires the confirmed current scope");
    }
    const { job, next } = buildJob(spec, await currentReviewFiles(root, manifest));
    const reviews = path.join(root, directory);
    await mkdir(reviews, { recursive: true, mode: 0o700 });
    if (await realpath(reviews) !== reviews) throw new Error("review path must not traverse symlinks");
    const relative = `${directory}/${job.job_id}.json`;
    const created = [];
    try {
      if (job.perspective === "fresh") {
        const state = {
          schema_version: "1.0.0", state_id: randomUUID(), job_id: job.job_id, scope_id: job.scope_id,
          perspective: "fresh", status: "in_progress", next_sequence: 1, chunks: [], open_questions: [],
          summary: "", updated_at: job.created_at,
        };
        requireValid(validateReaderStateForJob(state, job));
        await createJson(root, job.reviewer_state_path, state, created);
      }
      const hash = await createJson(root, relative, job, created);
      return { path: relative, sha256: hash, next, job };
    } catch (error) {
      for (const file of created.reverse()) await unlink(file);
      throw error;
    }
  });
}
