import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { exampleRoot, readManifest, root } from "./helpers.mjs";

const validator = path.join(root, "scripts", "validate.mjs");
const timestamp = "2026-11-04T00:00:00Z";
const hash = "a".repeat(64);

function runValidator(args) {
  return spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

function artifacts() {
  const source = { path: "manuscript/chapter-001.md", sha256: hash };
  return {
    batch: {
      schema_version: "1.0.0",
      batch_id: "batch-001",
      operation: "chapter-creation",
      source_mode: "ai",
      status: "proposed",
      scope_id: "scope-1",
      plan: {
        summary: "Draft the chapter.",
        context: [],
        dependency_fingerprint: hash,
      },
      files: [
        {
          path: source.path,
          action: "create",
          input_sha256: null,
          output_sha256: null,
          status: "pending",
        },
      ],
      story_state: [],
      approvals: [],
      commit: null,
      next_action: "Approve the plan.",
      created_at: timestamp,
      updated_at: timestamp,
    },
    commit: {
      schema_version: "1.0.0",
      batch_id: "batch-001",
      commit_id: "commit-001",
      status: "prepared",
      scope_before_id: "scope-1",
      scope_after_id: "scope-1",
      files: [
        {
          path: source.path,
          action: "create",
          input_sha256: null,
          output_sha256: null,
          backup_id: null,
          status: "pending",
        },
      ],
      created_at: timestamp,
      updated_at: timestamp,
    },
    unit: {
      schema_version: "1.0.0",
      unit_id: "unit-001",
      source_report: "reports/diagnostics/chapter-001.md",
      scope_id: "scope-1",
      operation: "diagnostics",
      kind: "local",
      paths: [source],
      subchecks: ["scene-causality"],
      dependencies: [],
      coverage: "full",
      created_at: timestamp,
    },
    index: {
      schema_version: "1.0.0",
      scope_id: "scope-1",
      entries: [],
      updated_at: timestamp,
    },
    job: {
      schema_version: "1.0.0",
      job_id: "review-001",
      mode: "current-scope",
      perspective: "intent",
      scope_id: "scope-1",
      status: "prepared",
      coverage: "partial",
      files: [{ ...source, line_count: 1 }],
      chunks: [
        {
          chunk_id: "chunk-001",
          sequence: 1,
          status: "pending",
          sources: [{ ...source, line_start: 1, line_end: 1 }],
          report: null,
        },
      ],
      volumes: [
        {
          volume_id: "volume-001",
          chunk_ids: ["chunk-001"],
          status: "pending",
          report: null,
        },
      ],
      book: { volume_ids: ["volume-001"], status: "pending", report: null },
      context_budget: { profile: "standard", estimate_tokens: 1000 },
      next_chunk_id: "chunk-001",
      reviewer_state_path: ".author-toolkit/sessions/review-001-reader.md",
      created_at: timestamp,
      updated_at: timestamp,
    },
    reader: {
      schema_version: "1.0.0",
      state_id: "reader-001",
      job_id: "review-001",
      scope_id: "scope-1",
      perspective: "intent",
      status: "in_progress",
      next_sequence: 1,
      chunks: [],
      summary: "",
      open_questions: [],
      updated_at: timestamp,
    },
    story: {
      schema_version: "1.0.0",
      state_id: "chapter-001",
      level: "chapter",
      scope_id: "scope-1",
      updated_at: timestamp,
      sources: [source],
      summary: "Ning enters the city.",
      records: [],
      children: [],
    },
  };
}

async function temporaryDirectory(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "cli-artifacts-"));
  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

async function writeJson(directory, name, value) {
  const file = path.join(directory, name);
  await writeFile(file, JSON.stringify(value), "utf8");
  return file;
}

test("the public CLI accepts repeated options for every new artifact", async (t) => {
  const directory = await temporaryDirectory(t);
  const values = artifacts();
  const files = {};
  for (const name of ["batch", "commit", "unit", "index", "job", "story"]) {
    files[name] = await writeJson(directory, `${name}.json`, values[name]);
  }
  files.reader = path.join(directory, "reader.md");
  await writeFile(
    files.reader,
    `# Reader state\n\n\`\`\`json\n${JSON.stringify(values.reader, null, 2)}\n\`\`\`\n`,
    "utf8",
  );

  const result = runValidator([
    "--creation-batch",
    files.batch,
    "--creation-batch",
    files.batch,
    "--creation-commit",
    files.commit,
    "--coverage-unit",
    files.unit,
    "--coverage-index",
    files.index,
    "--review-job",
    files.job,
    "--reader-state",
    files.reader,
    "--story-state",
    files.story,
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /8 checks, 0 failures/);
});

test("review jobs show one structural next step per valid job through collection", async (t) => {
  const directory = await temporaryDirectory(t);
  const { job } = artifacts();
  const args = [];
  const expected = [];
  async function add(next) {
    args.push("--review-job", await writeJson(directory, `job-${args.length}.json`, job));
    expected.push(next);
  }
  await add("chunk:chunk-001");
  job.status = "in_progress";
  job.next_chunk_id = null;
  Object.assign(job.chunks[0], { status: "complete", report: "reports/chunk.md" });
  for (const perspective of ["intent", "standards", "fresh"]) {
    job.perspective = perspective;
    await add("volume:volume-001");
  }
  job.files[0].line_count = 2;
  await add("check:uncovered_files");
  job.mode = "request";
  await add("volume:volume-001");
  Object.assign(job.volumes[0], { status: "complete", report: "reports/volume.md" });
  await add("book");
  Object.assign(job.book, { status: "complete", report: "reports/book.md" });
  await add("check:status+coverage");
  Object.assign(job, { status: "complete", coverage: "full" });
  await add("collect");
  const result = runValidator(args);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual([...result.stdout.matchAll(/ next=(\S+)/g)].map((match) => match[1]), expected);
  assert.match(result.stdout, /perspective=fresh .*chunks=1\/1 volumes=0\/1 book=pending next=volume:volume-001/);
  assert.match(result.stdout, /mode=request .*next=collect/);
  job.mode = "final";
  const invalid = runValidator(["--review-job", await writeJson(directory, "invalid.json", job)]);
  assert.equal(invalid.status, 1);
  assert.doesNotMatch(invalid.stdout, /next=/);
});

test("validator resolves project artifacts from an outside cwd and preserves standalone cwd inputs", async (t) => {
  const directory = await temporaryDirectory(t);
  const projectRoot = path.join(directory, "project");
  await cp(path.join(root, "examples", "fiction-revision-en"), projectRoot, { recursive: true });
  const values = artifacts();
  const files = {};
  for (const name of ["batch", "commit", "unit", "index", "job", "story"]) {
    files[name] = await writeJson(projectRoot, `${name}.json`, values[name]);
  }
  files.reader = path.join(projectRoot, "reader.md");
  await writeFile(
    files.reader,
    `# Reader state\n\n\`\`\`json\n${JSON.stringify(values.reader, null, 2)}\n\`\`\`\n`,
    "utf8",
  );

  const result = runValidator([
    "--manifest", path.join(projectRoot, ".author-toolkit", "project.json"),
    "--report", "reports/structure/2026-01-17_structure.md",
    "--tracker", "audit-tracker.md",
    "--creation-batch", "batch.json",
    "--creation-commit", "commit.json",
    "--coverage-unit", "unit.json",
    "--coverage-index", "index.json",
    "--review-job", "job.json",
    "--reader-state", "reader.md",
    "--story-state", "story.json",
  ]);
  assert.equal(result.status, 0, result.stderr);

  const standalone = runValidator(["--creation-batch", path.relative(root, files.batch)]);
  assert.equal(standalone.status, 0, standalone.stderr);
});

test("clean prose audits accumulate units from returned report paths after input cleanup", async (t) => {
  const project = path.join(await temporaryDirectory(t), "project");
  await cp(exampleRoot(), project, { recursive: true });
  const tmp = path.join(project, ".author-toolkit/.tmp");
  await mkdir(tmp, { recursive: true });
  const { current_scope: scope } = await readManifest();
  function run(script, args) {
    const result = spawnSync(process.execPath, [
      path.join(root, "scripts", script), "--manifest", ".author-toolkit/project.json", ...args, "--json",
    ], { cwd: project, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }

  const units = [];
  for (const audit of ["active-passive", "parallel-structure"]) {
    const body = path.join(tmp, "body.md");
    await writeFile(body, `# ${audit}\n\n## Language coverage\n\nCoverage: full (en).\n`);
    const envelope = await writeJson(tmp, "envelope.json", {
      audit,
      skill: { name: "prose-mechanics" },
      engine: {
        name: "conversational", version: "unknown", degraded: false,
        notes: `operation_coverage=full; coverage=full; subchecks=${audit}`,
      },
    });
    const report = run("scaffold-report.mjs", [
      "--preset", "prose", "--scope-id", scope.scope_id, "--output-dir", "reports/prose",
      "--body", body, "--envelope", envelope, "--created-at", `2026-11-04T00:00:0${units.length}Z`,
      "--record-findings", "--cleanup-inputs",
    ]);
    assert.equal(report.finding_count, 0);
    assert.deepEqual(report.record_findings.audit_runs.inserted, [report.path]);
    for (const file of [body, envelope]) await assert.rejects(readFile(file), { code: "ENOENT" });

    const unit = run("coverage-index.mjs", [
      "--scaffold-unit", "--source-report", report.path, "--subcheck", audit,
      "--unit-id", audit, "--unit-out", `reports/coverage/${audit}.json`,
    ]);
    const saved = JSON.parse(await readFile(path.join(project, unit.path), "utf8"));
    assert.equal(saved.source_report, report.path);
    assert.deepEqual(saved.paths, scope.files);
    assert.deepEqual(saved.subchecks, [audit]);
    units.push({ unit_id: unit.unit_id, path: unit.path });
    const entry = { operation: "prose", units, synthesis_report: null, synthesis_coverage: null };
    await writeJson(tmp, "entry.json", entry);
    const index = run("coverage-index.mjs", ["--entry", ".author-toolkit/.tmp/entry.json", "--cleanup-inputs"]);
    assert.deepEqual(JSON.parse(await readFile(path.join(project, index.path), "utf8")).entries, [entry]);
  }
});

test("review brief CLI validates resolved and dismissed decisions against the tracker", async (t) => {
  const directory = await temporaryDirectory(t);
  const tracker = `## Findings

| Finding ID | Stage | Audit | Location | Status | Current report | Updated | Decision or stale reason |
|---|---|---|---|---|---|---|---|
| READER-001 | current-scope-review | fresh | manuscript/chapter-001.md:12 | dismissed | reports/current-scope-review/old.md | ${timestamp} | Intentional prop detail |
| INTENT-002 | current-scope-review | intent | manuscript/chapter-001.md | resolved | [report](reports/current-scope-review/fix.md) | ${timestamp} | Verified corrected timeline |
| STANDARD-003 | current-scope-review | standards | manuscript/chapter-001.md:20 | open | reports/current-scope-review/open.md | ${timestamp} | Awaiting author choice |
`;
  const brief = `# Review Brief

- Updated: ${timestamp}
- Tracker: \`audit-tracker.md\`

## Resolved decisions

| Finding ID | Location | Decision reason | Current report |
|---|---|---|---|
| INTENT-002 | manuscript/chapter-001.md | Verified corrected timeline | reports/current-scope-review/fix.md |

## Dismissed decisions

| Finding ID | Location | Decision reason | Current report |
|---|---|---|---|
| READER-001 | manuscript/chapter-001.md:12 | Intentional prop detail | reports/current-scope-review/old.md |
`;
  const trackerFile = path.join(directory, "tracker.md");
  const briefFile = path.join(directory, "brief.md");
  await writeFile(trackerFile, tracker);
  await writeFile(briefFile, brief);
  const valid = runValidator(["--review-brief", briefFile, "--tracker", trackerFile]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /1 checks, 0 failures/);

  const forged = brief.replace("Intentional prop detail", "A different reason");
  const forgedFile = path.join(directory, "forged.md");
  await writeFile(forgedFile, forged);
  assert.equal(runValidator(["--review-brief", forgedFile, "--tracker", trackerFile]).status, 1);
  assert.equal(runValidator(["--review-brief", briefFile]).status, 2);
});

test("artifact validation failures exit 1 and argument errors exit 2", async (t) => {
  const directory = await temporaryDirectory(t);
  const commit = artifacts().commit;
  commit.status = "committed";
  commit.files[0].status = "written";
  commit.files[0].output_sha256 = "b".repeat(64);
  const file = await writeJson(directory, "commit.json", commit);

  const invalid = runValidator(["--creation-commit", file]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /every file to be verified/);
  assert.equal(runValidator(["--coverage-unit"]).status, 2);
  assert.equal(runValidator(["--unknown", file]).status, 2);
});
