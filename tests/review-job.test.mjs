import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  checkReviewCoverage,
  validateReaderState,
  validateReaderStateForJob,
  validateReaderStateMarkdown,
  validateReviewJob,
  validateReviewJobWithProject,
} from "../scripts/lib/index.mjs";
import { root } from "./helpers.mjs";

const timestamp = "2026-11-04T00:00:00Z";
const hash = "a".repeat(64);

function reviewJob() {
  return {
    schema_version: "1.0.0",
    job_id: "review-001",
    mode: "final",
    perspective: "fresh",
    scope_id: "scope-1",
    status: "complete",
    coverage: "full",
    files: [{ path: "manuscript/chapter-001.md", sha256: hash, line_count: 160 }],
    chunks: [
      {
        chunk_id: "chunk-001",
        sequence: 1,
        status: "complete",
        sources: [
          {
            path: "manuscript/chapter-001.md",
            sha256: hash,
            line_start: 1,
            line_end: 80,
          },
        ],
        report: "reports/final/fresh/chunk-001.md",
      },
      {
        chunk_id: "chunk-002",
        sequence: 2,
        status: "complete",
        sources: [
          {
            path: "manuscript/chapter-001.md",
            sha256: hash,
            line_start: 81,
            line_end: 160,
          },
        ],
        report: "reports/final/fresh/chunk-002.md",
      },
    ],
    volumes: [
      {
        volume_id: "volume-001",
        chunk_ids: ["chunk-001", "chunk-002"],
        status: "complete",
        report: "reports/final/fresh/volume-001.md",
      },
    ],
    book: {
      volume_ids: ["volume-001"],
      status: "complete",
      report: "reports/final/fresh/book.md",
    },
    context_budget: { profile: "fresh-reader-standard", estimate_tokens: 24000 },
    next_chunk_id: null,
    reviewer_state_path: ".author-toolkit/sessions/review-001-reader.md",
    created_at: timestamp,
    updated_at: timestamp,
  };
}

test("review completion requires complete source ranges and chunk-volume-book synthesis", () => {
  const job = reviewJob();
  assert.equal(validateReviewJob(job).valid, true);
  assert.equal(checkReviewCoverage(job).coverage, "full");

  const incomplete = structuredClone(job);
  incomplete.status = "in_progress";
  incomplete.coverage = "partial";
  incomplete.chunks[1].status = "pending";
  incomplete.chunks[1].report = null;
  incomplete.volumes[0].status = "pending";
  incomplete.volumes[0].report = null;
  incomplete.book.status = "pending";
  incomplete.book.report = null;
  incomplete.next_chunk_id = "chunk-002";
  assert.equal(validateReviewJob(incomplete).valid, true);
  assert.equal(checkReviewCoverage(incomplete).coverage, "partial");

  const premature = structuredClone(incomplete);
  premature.status = "complete";
  premature.coverage = "full";
  const result = validateReviewJob(premature);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.keyword === "review-completion"));

  const lineGap = structuredClone(job);
  lineGap.chunks[1].sources[0].line_start = 82;
  assert.equal(checkReviewCoverage(lineGap).coverage, "partial");
  assert.equal(validateReviewJob(lineGap).valid, false);
});

test("review progress respects the resume pointer and identifies missing synthesis links", () => {
  const job = { ...reviewJob(), status: "interrupted", coverage: "partial", perspective: "intent" };
  job.volumes[0].chunk_ids.pop();
  assert.equal(validateReviewJob(job).next, "check:unsynthesized_chunks:chunk-002");
  job.volumes.push({ ...job.volumes[0], chunk_ids: ["chunk-002"], volume_id: "volume-002" });
  assert.equal(validateReviewJob(job).next, "check:unsynthesized_volumes:volume-002");
  for (const unit of [...job.chunks, ...job.volumes, job.book]) {
    Object.assign(unit, { status: "interrupted", report: null });
  }
  assert.equal(validateReviewJob(job).next, "chunk:chunk-001");
  job.next_chunk_id = "chunk-002";
  assert.equal(validateReviewJob(job).next, "chunk:chunk-002");
});

async function reviewProject(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "review-job-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, "manuscript"));
  const job = { ...reviewJob(), perspective: "intent" };
  const chapter = job.files[0];
  const scope = { scope_id: job.scope_id, status: "confirmed", files: [] };
  const save = async (file, text) => {
    await writeFile(path.join(directory, file), text);
    return { path: file, sha256: createHash("sha256").update(text).digest("hex") };
  };
  const update = async (text) => {
    const source = await save(chapter.path, text);
    scope.files = [source];
    chapter.sha256 = source.sha256;
    for (const chunk of job.chunks) chunk.sources[0].sha256 = source.sha256;
  };
  const validate = () => validateReviewJobWithProject(job, directory, scope);
  return { job, scope, save, update, validate };
}

test("project review jobs require current ordered inputs, with ordered subsets in request mode", async (t) => {
  const { job, scope, save, update, validate } = await reviewProject(t);
  await update("Line\n".repeat(160));
  scope.files.unshift(await save("manuscript/prologue.md", "Prologue\n"));
  assert.equal((await validate()).valid, false);
  job.mode = "request";
  assert.equal((await validate()).valid, true);
  job.files = [job.files[0], { ...scope.files[0], line_count: 1 }];
  assert.equal((await validate()).valid, false);
  job.files.reverse();
  assert.equal((await validate()).valid, true);
  scope.files[1] = { ...scope.files[1], sha256: "c".repeat(64) };
  assert.equal((await validate()).valid, false);
  scope.files[1] = job.files[1];
  scope.status = "proposed";
  assert.equal((await validate()).valid, false);
});

test("project review checks actual file length even when the job and its ranges agree", async (t) => {
  const { job, update, validate } = await reviewProject(t);
  job.mode = "current-scope";
  const chapter = job.files[0];
  const last = job.chunks[1].sources[0];
  const body = `${"段落\n".repeat(80)}甲\n\n乙`;
  await update(body);
  chapter.line_count = 83;
  last.line_end = 83;
  assert.equal((await validate()).next, "collect");

  last.line_end = 81;
  const gap = await validate();
  assert.equal(gap.valid, false);
  assert.equal(gap.coverage.coverage, "partial");

  chapter.line_count = 81;
  assert.equal(validateReviewJob(job).valid, true);
  const short = await validate();
  assert.equal(short.valid, false);
  assert.equal(short.next, undefined);
  assert.equal(short.errors[0].instancePath, "/files/0/line_count");
  assert.match(short.errors[0].message, /81.*83/);

  job.mode = "request";
  assert.equal((await validate()).valid, false);
  chapter.line_count = 83;
  assert.equal((await validate()).next, "collect");
  job.mode = "final";
  last.line_end = 83;
  for (const version of [`${body}\n`, `${body}\n`.replaceAll("\n", "\r\n")]) {
    await update(version);
    assert.equal((await validate()).next, "collect");
  }
  for (const [version, lines] of [
    [`${body}\n\n丙`, 85],
    [body.replace("甲\n\n乙", "甲乙"), 81],
    [`${body}\n\n`, 84],
  ]) {
    await update(version);
    const changed = await validate();
    assert.equal(changed.valid, false);
    assert.equal(changed.errors[0].instancePath, "/files/0/line_count");
    assert.ok(changed.errors[0].message.endsWith(String(lines)));
    chapter.line_count = lines;
    last.line_end = lines;
    assert.equal((await validate()).valid, true);
  }
});

test("review dispatch rejects unreadable sources and same-length changes after scope confirmation", async (t) => {
  const { job, save, update, validate } = await reviewProject(t);
  Object.assign(job, { status: "prepared", coverage: "partial", next_chunk_id: "chunk-001" });
  for (const unit of [...job.chunks, ...job.volumes, job.book]) {
    Object.assign(unit, { status: "pending", report: null });
  }
  await update("A\n".repeat(160));
  assert.equal((await validate()).next, "chunk:chunk-001");
  await save(job.files[0].path, "B\n".repeat(160));
  assert.equal((await validate()).errors[0].instancePath, "/files/0/sha256");
  await update(Buffer.from([0xff]));
  assert.match((await validate()).errors[0].message, /not valid UTF-8/);
  await update("");
  assert.match((await validate()).errors[0].message, /line count 0/);
});

test("fresh review sequence numbers are continuous for resumable state", () => {
  const job = reviewJob();
  job.chunks[1].sequence = 3;
  const result = validateReviewJob(job);

  assert.equal(result.valid, false);
  assert.equal(checkReviewCoverage(job).coverage, "partial");
  assert.ok(result.errors.some((error) => error.keyword === "review-sequence"));
});

test("fresh review rejects reversed manuscript source order", () => {
  const job = reviewJob();
  const firstSource = job.chunks[0].sources[0];
  job.chunks[0].sources[0] = job.chunks[1].sources[0];
  job.chunks[1].sources[0] = firstSource;
  const result = validateReviewJob(job);

  assert.equal(result.valid, false);
  assert.equal(checkReviewCoverage(job).coverage, "partial");
  assert.ok(result.errors.some((error) => error.keyword === "review-order"));
});

test("fresh review completion is a prefix and resumes at the first incomplete chunk", () => {
  const job = reviewJob();
  job.status = "in_progress";
  job.coverage = "partial";
  job.chunks[0].status = "pending";
  job.chunks[0].report = null;
  job.volumes[0].status = "pending";
  job.volumes[0].report = null;
  job.book.status = "pending";
  job.book.report = null;
  const result = validateReviewJob(job);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.keyword === "review-progress"));
  assert.ok(
    result.errors.some(
      (error) => error.keyword === "review-resume" && error.instancePath === "/next_chunk_id",
    ),
  );
});

test("review coverage counts every source line exactly once for every perspective", () => {
  for (const perspective of ["fresh", "intent", "standards"]) {
    const job = reviewJob();
    job.perspective = perspective;
    job.chunks[1].sources[0].line_start = 80;

    assert.equal(checkReviewCoverage(job).coverage, "partial", perspective);
    assert.equal(validateReviewJob(job).valid, false, perspective);
  }
});

test("request review completes declared passages without claiming full-file coverage", () => {
  const job = reviewJob();
  job.mode = "request";
  job.perspective = "intent";
  job.chunks[0].sources[0].line_end = 20;
  job.chunks[1].sources[0].line_start = 100;
  job.volumes[0].report = "reports/current-scope-review/request/volume-001.md";
  job.book.report = "reports/current-scope-review/request/synthesis.md";

  assert.equal(checkReviewCoverage(job).coverage, "full");
  assert.equal(validateReviewJob(job).valid, true);

  job.mode = "current-scope";
  assert.equal(checkReviewCoverage(job).coverage, "partial");
  assert.equal(validateReviewJob(job).valid, false);
});

test("request review preserves sequential nonoverlapping passage reading", () => {
  const job = reviewJob();
  job.mode = "request";
  job.perspective = "intent";
  job.chunks[1].sources[0].line_start = 80;
  const result = validateReviewJob(job);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.keyword === "review-order"));
});

test("malformed review references return validation errors instead of throwing", () => {
  const job = reviewJob();
  job.volumes[0].chunk_ids = { unexpected: "chunk-001" };
  job.book.volume_ids = { unexpected: "volume-001" };

  assert.doesNotThrow(() => validateReviewJob(job));
  assert.equal(validateReviewJob(job).valid, false);
  assert.equal(checkReviewCoverage(job).coverage, "partial");
});

function readerState() {
  return {
    schema_version: "1.0.0",
    state_id: "reader-001",
    job_id: "review-001",
    scope_id: "scope-1",
    perspective: "fresh",
    status: "in_progress",
    next_sequence: 2,
    chunks: [
      {
        chunk_id: "chunk-001",
        sequence: 1,
        sources: [
          {
            path: "manuscript/chapter-001.md",
            sha256: hash,
            line_start: 1,
            line_end: 80,
          },
        ],
        report: "reports/final/fresh/chunk-001.md",
      },
    ],
    summary: "The protagonist's immediate goal is clear, but the stakes are not yet stable.",
    open_questions: ["What changes if the winter ferry leaves?"],
    updated_at: timestamp,
  };
}

test("reader state validates as JSON or Markdown and preserves continuous fresh progress", () => {
  const state = readerState();
  assert.equal(validateReaderState(state).valid, true);
  const markdown = `# Reader state\n\n${state.summary}\n\n\`\`\`json\n${JSON.stringify(state, null, 2)}\n\`\`\`\n`;
  assert.equal(validateReaderStateMarkdown(markdown).valid, true);

  const gap = structuredClone(state);
  gap.chunks[0].sequence = 2;
  gap.next_sequence = 3;
  const result = validateReaderState(gap);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.keyword === "reader-sequence"));

  assert.equal(validateReaderStateMarkdown("# Missing state").valid, false);
});

test("fresh reader state must cover the completed prefix and cannot finish before the last chunk", () => {
  const job = reviewJob();
  const state = readerState();
  assert.equal(validateReaderStateForJob(state, job).valid, false);
  const gap = structuredClone(job);
  gap.chunks[0].status = "pending";
  assert.ok(validateReaderStateForJob(state, gap).errors.some((error) => error.keyword === "reader-job-chain"));
  Object.assign(job, { status: "in_progress", coverage: "partial", next_chunk_id: "chunk-002" });
  for (const unit of [job.chunks[1], job.volumes[0], job.book]) {
    Object.assign(unit, { status: "pending", report: null });
  }
  assert.equal(validateReviewJob(job).valid, true);
  assert.equal(validateReaderStateForJob(state, job).valid, true);
  assert.equal(validateReaderStateForJob({ ...state, status: "complete" }, job).valid, false);
  assert.equal(validateReaderStateForJob({ ...state, chunks: [], next_sequence: 1 }, job).valid, false);
});

test("fresh reader state matches its job identity, chunks, sources, reports, and file order", () => {
  const job = reviewJob();
  job.files = [
    { path: "manuscript/chapter-001.md", sha256: hash, line_count: 80 },
    { path: "manuscript/chapter-002.md", sha256: "b".repeat(64), line_count: 80 },
  ];
  job.chunks = [
    {
      ...job.chunks[0],
      sources: [
        {
          path: "manuscript/chapter-001.md",
          sha256: hash,
          line_start: 1,
          line_end: 80,
        },
        {
          path: "manuscript/chapter-002.md",
          sha256: "b".repeat(64),
          line_start: 1,
          line_end: 80,
        },
      ],
    },
  ];
  job.volumes[0].chunk_ids = ["chunk-001"];
  const state = readerState();
  state.status = "complete";
  state.chunks[0].sources = structuredClone(job.chunks[0].sources);

  assert.equal(validateReviewJob(job).valid, true);
  assert.equal(validateReaderStateForJob(state, job).valid, true);

  const reversed = structuredClone(state);
  reversed.chunks[0].sources.reverse();
  assert.equal(validateReaderState(reversed).valid, true);
  const reversedResult = validateReaderStateForJob(reversed, job);
  assert.equal(reversedResult.valid, false);
  assert.ok(reversedResult.errors.some((error) => error.keyword === "reader-job-order"));

  for (const [field, replacement] of Object.entries({
    job_id: "review-002",
    scope_id: "scope-2",
    perspective: "intent",
  })) {
    const mismatched = structuredClone(state);
    mismatched[field] = replacement;
    assert.equal(validateReaderState(mismatched).valid, true, field);
    const result = validateReaderStateForJob(mismatched, job);
    assert.equal(result.valid, false, field);
    assert.ok(
      result.errors.some((error) => error.keyword === "reader-job-identity"),
      field,
    );
  }

  const wrongHash = structuredClone(state);
  wrongHash.chunks[0].sources[0].sha256 = "c".repeat(64);
  assert.equal(validateReaderState(wrongHash).valid, true);
  const hashResult = validateReaderStateForJob(wrongHash, job);
  assert.equal(hashResult.valid, false);
  assert.ok(hashResult.errors.some((error) => error.keyword === "reader-job-source"));

  const wrongReport = structuredClone(state);
  wrongReport.chunks[0].report = "reports/final/fresh/other.md";
  assert.equal(validateReaderState(wrongReport).valid, true);
  const reportResult = validateReaderStateForJob(wrongReport, job);
  assert.equal(reportResult.valid, false);
  assert.ok(reportResult.errors.some((error) => error.keyword === "reader-job-report"));

  const unknownChunk = structuredClone(state);
  unknownChunk.chunks[0].chunk_id = "chunk-unknown";
  const chunkResult = validateReaderStateForJob(unknownChunk, job);
  assert.equal(chunkResult.valid, false);
  assert.ok(chunkResult.errors.some((error) => error.keyword === "reader-job-chunk"));

  const skippedChunk = readerState();
  const secondJobChunk = reviewJob().chunks[1];
  skippedChunk.chunks[0] = {
    chunk_id: secondJobChunk.chunk_id,
    sequence: 1,
    sources: structuredClone(secondJobChunk.sources),
    report: secondJobChunk.report,
  };
  assert.equal(validateReaderState(skippedChunk).valid, true);
  const chainResult = validateReaderStateForJob(skippedChunk, reviewJob());
  assert.equal(chainResult.valid, false);
  assert.ok(chainResult.errors.some((error) => error.keyword === "reader-job-chain"));
});
