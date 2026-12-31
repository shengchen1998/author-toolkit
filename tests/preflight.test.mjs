import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { exampleRoot, root } from "./helpers.mjs";

const scopeId = "scope-example-revision";
const timestamp = "2026-11-09T00:00:00Z";

function run(args, installedTool = path.join(root, "scripts", "preflight.mjs")) {
  return spawnSync(process.execPath, [installedTool, ...args], { cwd: root, encoding: "utf8" });
}

async function fixture(t, cache = null) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const temporary = await mkdtemp(path.join(root, ".test-output", "preflight-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const setupRoot = path.join(temporary, "setup-author-toolkit");
  await cp(path.join(root, "skills", "setup-author-toolkit"), setupRoot, { recursive: true });
  for (const name of ["author-project", "revise-fiction", "revise-draft"]) {
    await cp(path.join(root, "skills", name), path.join(temporary, name), { recursive: true });
  }
  const projectRoot = path.join(temporary, "project");
  await cp(exampleRoot("en"), projectRoot, { recursive: true });
  await cp(
    path.join(setupRoot, "assets", "AGENTS.md"),
    path.join(projectRoot, "AGENTS.md"),
  );
  await rm(path.join(projectRoot, "CLAUDE.md"), { force: true });
  await symlink("AGENTS.md", path.join(projectRoot, "CLAUDE.md"));
  if (cache !== null) await writeFile(path.join(projectRoot, "PROJECT_STATE.md"), cache);
  return {
    temporary,
    setupRoot,
    projectRoot,
    manifestPath: path.join(projectRoot, ".author-toolkit", "project.json"),
  };
}

test("preflight combines payload, validation, and ordinary status in one bounded summary", async (t) => {
  const { projectRoot } = await fixture(t);
  const result = run(["--project-root", projectRoot]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /Payload failures: 0/);
  assert.match(result.stdout, /Entry files: pass/);
  assert.match(result.stdout, /Installation: passed\nProject state: passed\nStrategy gate: not requested/);
  assert.doesNotMatch(result.stdout, /Host visibility/);
  assert.match(result.stdout, /Blocking project validation: 5 checks, 0 failures/);
  assert.match(result.stdout, new RegExp(`Scope: ${scopeId} \\(confirmed\\)`));
  assert.match(result.stdout, /Non-blocking unverified approvals: 0; 0\/0 execution receipts verified/);
  assert.match(result.stdout, /Operation-specific evidence: not evaluated/);
  assert.match(result.stdout, /Navigation cache: absent/);
  assert.match(result.stdout, /Preflight: passed/);
  assert.ok(result.stdout.trimEnd().split("\n").length <= 18);
  await assert.rejects(readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), { code: "ENOENT" });
});

test("preflight defaults to current scope and refreshes the navigation cache only on request", async (t) => {
  const { projectRoot } = await fixture(t);
  const result = run(["--project-root", projectRoot, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.setup, {
    installation: "passed",
    project_state: "passed",
    strategy_gate: "not_requested",
  });
  assert.equal(parsed.status.execution.scope_id, scopeId);
  assert.equal(parsed.execution_gate, null);
  assert.equal(parsed.digest, null);
  assert.equal(parsed.projection, null);
  assert.equal(parsed.navigation_cache.state, "absent");
  assert.deepEqual(parsed.state_drift_warnings, []);
  await assert.rejects(readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), { code: "ENOENT" });

  const digest = run(["--project-root", projectRoot, "--digest"]);
  assert.equal(digest.status, 0, digest.stderr);
  assert.match(digest.stdout, /Navigation cache: refreshed PROJECT_STATE.md; snapshot only/);
  assert.match(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), /Generated navigation cache/);
  const reuse = run(["--project-root", projectRoot, "--json"]);
  assert.equal(JSON.parse(reuse.stdout).navigation_cache.reusable, true);
  assert.match(reuse.stdout, /"next_action": "recorded_unevaluated"/);
});

test("preflight marks caches generated before manifest creation or updates stale", async (t) => {
  for (const field of ["created_at", "updated_at"]) {
    const { projectRoot, manifestPath } = await fixture(t);
    const generated = run(["--project-root", projectRoot, "--digest", "--json"]);
    assert.equal(generated.status, 0, generated.stderr);
    const generatedAt = JSON.parse(generated.stdout).navigation_cache.generated_at;
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest[field] = new Date(Date.parse(generatedAt) + 1000).toISOString();
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const result = run(["--project-root", projectRoot, "--diagnose", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.validation.valid, true);
    assert.equal(output.navigation_cache.format_valid, true);
    assert.equal(output.navigation_cache.state, "stale");
    assert.equal(output.navigation_cache.reusable, false);
    assert.equal(output.navigation_cache.next_action, "withheld");
    assert.ok(output.navigation_cache.issues.includes(`cache generated before manifest ${field}`));
  }
});

test("preflight compares cache scope and pending fields with the current manifest", async (t) => {
  for (const change of ["scope", "pending"]) {
    const { projectRoot, manifestPath } = await fixture(t);
    const generated = run(["--project-root", projectRoot, "--digest", "--json"]);
    assert.equal(generated.status, 0, generated.stderr);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (change === "scope") {
      manifest.current_scope.scope_id = "scope-example-replacement";
      manifest.pending_action.scope_id = "scope-example-replacement";
    } else {
      manifest.pending_action.reason = "A different current pending reason after the cache was generated.";
    }
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const result = run(["--project-root", projectRoot, "--diagnose", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.validation.valid, true);
    assert.equal(output.navigation_cache.format_valid, true);
    assert.equal(output.navigation_cache.state, "stale");
    assert.equal(output.navigation_cache.reusable, false);
    const issue = change === "scope" ? "cache scope differs from current manifest" : "cache pending action differs from current manifest";
    assert.ok(output.navigation_cache.issues.includes(issue));
  }

  const { projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.pending_action.reason = `A long pending reason with \`code\` and a backslash \\. ${"x".repeat(300)}`;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const generated = run(["--project-root", projectRoot, "--digest", "--json"]);
  assert.equal(generated.status, 0, generated.stderr);
  const reuse = run(["--project-root", projectRoot, "--json"]);
  assert.equal(reuse.status, 0, reuse.stderr);
  assert.equal(JSON.parse(reuse.stdout).navigation_cache.reusable, true);
});

test("preflight digest returns the validated bounded manifest projection in JSON", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const result = run(["--project-root", projectRoot, "--digest", "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.payload.version, "3.2.0");
  assert.match(parsed.payload.payload_digest, /^[a-f\d]{64}$/);
  assert.deepEqual(parsed.projection.paths, manifest.paths);
  assert.equal(parsed.projection.language, manifest.language);
  assert.deepEqual(parsed.projection.current_scope.files, manifest.current_scope.files);
  assert.deepEqual(
    parsed.projection.pending_action.artifacts,
    manifest.pending_action.artifacts.slice(0, 2),
  );
  assert.equal(parsed.projection.pending_action.artifact_count, manifest.pending_action.artifacts.length);
  assert.equal(parsed.digest.refreshed, true);
  assert.equal(parsed.navigation_cache.reusable, true);
});

test("digest summaries require JSON and reject incompatible modes before writing", async (t) => {
  const { projectRoot } = await fixture(t, "previous cache\n");
  for (const options of [[], ["--json", "--details"], ["--json", "--full"], ["--json", "--diagnose"]]) {
    const result = run(["--project-root", projectRoot, "--digest", "--summary", ...options]);
    assert.equal(result.status, 2, result.stderr);
  }
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), "previous cache\n");
});

test("digest and projection prefer the last linked session for the operation in the complete artifact list", async (t) => {
  const { setupRoot, projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.paths.sessions = "./custom/notes/";
  const note = "custom/notes/2026-01-18T090000Z-002_structure.md";
  const last = `reports/${"x".repeat(125)}/${"y".repeat(125)}.md`;
  const artifacts = [
    ...Array.from({ length: 8 }, (_, i) => `reports/old-${i}.md`),
    "custom/notes/2026-01-19T090000Z_structure.md",
    note,
    "custom/notes/2026-01-20T090000Z_prose.md",
    "reports/2026-01-21T090000Z_structure.md",
    last,
  ];
  for (const artifact of artifacts) {
    const file = path.join(projectRoot, artifact);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "Recorded evidence\n");
  }
  const pending = manifest.pending_action;
  pending.artifacts = artifacts.slice(0, 8);
  pending.artifact_index = ".author-toolkit/pending-artifacts.json";
  const index = {
    schema_version: "1.0.0", operation: pending.operation, scope_id: pending.scope_id,
    updated_at: pending.updated_at, artifacts,
  };
  const indexPath = path.join(projectRoot, pending.artifact_index);
  await writeFile(manifestPath, JSON.stringify(manifest));
  await writeFile(indexPath, JSON.stringify(index));

  const check = path.join(setupRoot, "scripts/check.mjs");
  const result = run(["--project-root", projectRoot, "--digest", "--json"], check);
  assert.equal(result.status, 0, result.stderr);
  const projection = JSON.parse(result.stdout).projection.pending_action;
  const shortened = `${last.slice(0, 239)}…`;
  assert.deepEqual(projection.artifacts, [note, shortened]);
  assert.equal(projection.artifact_count, artifacts.length);
  const cache = await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8");
  assert.ok(cache.includes(`- Pending artifacts: \`${note}\`, \`${shortened}\`, + 11 more; see \`${pending.artifact_index}\``));
  assert.equal(await readFile(indexPath, "utf8"), JSON.stringify(index));
  assert.equal(await readFile(manifestPath, "utf8"), JSON.stringify(manifest));

  await writeFile(indexPath, JSON.stringify({ ...index, operation: "prose" }));
  const failed = run(["--project-root", projectRoot, "--diagnose", "--json"], check);
  assert.equal(failed.status, 1, failed.stderr);
  const diagnostic = JSON.parse(failed.stdout).diagnosis.projection.pending_action;
  assert.deepEqual(diagnostic.artifacts, pending.artifacts.slice(0, 2));
  assert.equal(diagnostic.artifact_count, artifacts.length);
});

test("preflight checks every requested sibling before refreshing the digest", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  const result = run([
    "--project-root", projectRoot,
    "--require-sibling", "author-project",
    "--require-sibling", "revise-fiction",
    "--require-sibling", "revise-draft",
    "--digest",
    "--json",
  ], path.join(setupRoot, "scripts", "preflight.mjs"));
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.setup.installation, "passed");
  assert.deepEqual(parsed.payload.siblings, [
    { name: "author-project", files: 7 },
    { name: "revise-fiction", files: 2 },
    { name: "revise-draft", files: 5 },
  ]);
  assert.deepEqual(parsed.payload.sibling_failures, []);
  assert.equal(parsed.digest.refreshed, true);
});

test("preflight sibling failures fail installation and preserve the cache in digest and diagnose modes", async (t) => {
  for (const mode of ["--digest", "--diagnose"]) {
    const { temporary, setupRoot, projectRoot } = await fixture(t, "previous cache\n");
    await rm(path.join(temporary, "revise-fiction", "references", "state-and-findings.md"));
    const args = [
      "--project-root", projectRoot,
      "--require-sibling", "author-project",
      "--require-sibling", "revise-fiction",
      mode,
      "--json",
    ];
    const result = run(args, path.join(setupRoot, "scripts", "preflight.mjs"));
    assert.equal(result.status, 1, `${mode}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.valid, false, mode);
    assert.equal(parsed.payload.valid, false, mode);
    assert.equal(parsed.setup.installation, "failed", mode);
    assert.equal(parsed.setup.project_state, "passed", mode);
    assert.deepEqual(parsed.payload.siblings, [
      { name: "author-project", files: 7 },
      { name: "revise-fiction", files: 2 },
    ]);
    assert.deepEqual(parsed.payload.sibling_failures.map((failure) => failure.path), [
      "sibling:revise-fiction/references/state-and-findings.md",
    ]);
    assert.equal(parsed.digest, null, mode);
    assert.equal(parsed.projection, null, mode);
    assert.equal(parsed.navigation_cache.next_action, "withheld", mode);
    assert.ok(parsed.navigation_cache.issues.includes("required sibling installation check failed"), mode);
    if (mode === "--diagnose") assert.notEqual(parsed.diagnosis, null);
    assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), "previous cache\n");
  }
});

test("preflight marks legacy caches stale without reproducing their recorded routes", async (t) => {
  const legacy = "# Project State\n\n- Pending reason: 恢复 current-draft revision convergence。\n- Next action: `revise-request`\n";
  const { projectRoot } = await fixture(t, legacy);
  const result = run(["--project-root", projectRoot, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.navigation_cache.state, "stale");
  assert.equal(parsed.navigation_cache.format_valid, false);
  assert.equal(parsed.navigation_cache.next_action, "withheld");
  assert.ok(parsed.navigation_cache.issues.includes("missing or invalid UTC Generated at field"));
  assert.ok(parsed.navigation_cache.issues.includes("missing or invalid execution-evidence field"));
  assert.doesNotMatch(result.stdout, /revise-request/);
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), legacy);

  const text = run(["--project-root", projectRoot]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Navigation cache: stale .*recorded next action withheld/);
  assert.doesNotMatch(text.stdout, /revise-request/);
});

test("preflight rejects unsafe next-action fields and reports unreadable caches without reading their contents", async (t) => {
  const unsafe = "# Project State\n- Generated at: `2026-11-11T00:00:00.000Z`\n- Validation at generation: passed (project validation only; not an execution gate or current-draft revision convergence claim).\n- Freshness: generation-time snapshot only; rerun preflight before reuse.\n- Execution evidence: 0/0 verified; 0 unverified in scope `scope-example-revision`\n- Next action: `revise-request`\n";
  const { projectRoot } = await fixture(t, unsafe);
  const result = run(["--project-root", projectRoot, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).navigation_cache.state, "stale");
  assert.ok(JSON.parse(result.stdout).navigation_cache.issues.includes("missing or unsafe next-action field"));
  assert.doesNotMatch(result.stdout, /revise-request/);
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), unsafe);

  await rm(path.join(projectRoot, "PROJECT_STATE.md"));
  await mkdir(path.join(projectRoot, "PROJECT_STATE.md"));
  const unreadable = run(["--project-root", projectRoot, "--json"]);
  assert.equal(unreadable.status, 0, unreadable.stderr);
  const cache = JSON.parse(unreadable.stdout).navigation_cache;
  assert.equal(cache.state, "stale");
  assert.deepEqual(cache.issues, ["cache is unreadable"]);
});

test("preflight inspects project state but fails and preserves the cache for entry-file repair", async (t) => {
  const { projectRoot } = await fixture(t, "previous cache\n");
  await writeFile(path.join(projectRoot, "AGENTS.md"), "custom\n");
  const result = run(["--project-root", projectRoot, "--json"]);
  assert.equal(result.status, 1, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.payload.valid, false);
  assert.equal(parsed.setup.installation, "failed");
  assert.equal(parsed.setup.project_state, "passed");
  assert.equal(parsed.setup.host_visibility, undefined);
  assert.deepEqual(parsed.payload.payload_failures, []);
  assert.deepEqual(parsed.payload.entry_failures, parsed.payload.failures);
  assert.deepEqual(parsed.payload.failures.map((failure) => failure.path), ["project:AGENTS.md"]);
  assert.equal(parsed.validation.valid, true);
  assert.equal(parsed.status.scope.scope_id, scopeId);
  assert.equal(parsed.digest, null);
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), "previous cache\n");

  const digest = run(["--project-root", projectRoot, "--digest"]);
  assert.equal(digest.status, 1, digest.stderr);
  assert.match(digest.stdout, /Entry files: fail/);
  assert.match(digest.stdout, /Blocking project validation: 5 checks, 0 failures/);
  assert.match(digest.stdout, /Navigation cache: stale .*recorded next action withheld/);
  assert.match(digest.stdout, /Navigation cache refresh: not refreshed; earlier checks failed/);
  assert.match(digest.stdout, /Preflight: failed/);
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), "previous cache\n");
});

test("preflight reports only project-entry mismatches as repairable setup failures", async (t) => {
  const { projectRoot } = await fixture(t);
  await rm(path.join(projectRoot, "CLAUDE.md"));
  const result = run(["--project-root", projectRoot]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /Payload failures: 0/);
  assert.match(result.stdout, /Entry files: fail/);
  assert.match(result.stdout, /Blocking entry-file error: project:CLAUDE\.md: missing or unreadable/);
  assert.match(result.stdout, /Preflight: failed/);

  const json = run(["--project-root", projectRoot, "--json"]);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.payload.clis, 28);
  assert.equal(parsed.payload.project.agents, "ok");
});

test("check is a strict-mode-compatible preflight alias", async (t) => {
  const { projectRoot } = await fixture(t);
  const ordinary = run(["--project-root", projectRoot]);
  const alias = run(["--project-root", projectRoot], path.join(root, "scripts", "check.mjs"));
  assert.equal(alias.status, ordinary.status, alias.stderr);
  assert.equal(alias.stdout, ordinary.stdout);
  const help = run(["--help"], path.join(root, "scripts", "check.mjs"));
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage:\n  node scripts\/check\.mjs /);
  assert.match(help.stdout, /--require-execution/);
  const directHelp = run(["--help"]);
  assert.equal(directHelp.status, 0, directHelp.stderr);
  assert.match(directHelp.stdout, /Usage:\n  node scripts\/preflight\.mjs /);
});

test("preflight rejects an incomplete installed payload before reading project state", async (t) => {
  const { setupRoot, projectRoot } = await fixture(t);
  await writeFile(path.join(setupRoot, "assets", "references", "terminology.md"), "drift\n");
  const result = run(
    ["--project-root", projectRoot, "--json"],
    path.join(setupRoot, "scripts", "preflight.mjs"),
  );
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.payload.valid, false);
  assert.equal(parsed.payload.payload_failures.length, 1);
  assert.deepEqual(parsed.payload.entry_failures, []);
  assert.equal(parsed.payload.failures[0].path, "assets/references/terminology.md");
  assert.deepEqual(parsed.setup, {
    installation: "failed",
    project_state: "not_checked",
    strategy_gate: "not_requested",
  });
  assert.equal(parsed.validation, null);
  assert.equal(parsed.status, null);
});

test("preflight strict execution is explicit and does not change ordinary inspection", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t, "previous cache\n");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|",
      `| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |\n| EDIT-094 | edit | prose | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |`,
    ),
  );

  const ordinary = run(["--project-root", projectRoot, "--json"]);
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.equal(JSON.parse(ordinary.stdout).status.execution.unverified_count, 2);
  const ordinaryText = run(["--project-root", projectRoot]);
  assert.equal(ordinaryText.status, 0, ordinaryText.stderr);
  assert.match(ordinaryText.stdout, /Installation: passed\nProject state: passed\nStrategy gate: not requested/);
  assert.match(ordinaryText.stdout, /Non-blocking unverified approvals: 2; 0\/2 execution receipts verified/);
  assert.match(ordinaryText.stdout, /Ordinary status: non-blocking; strict execution gate: not requested/);

  const strict = run([
    "--project-root",
    projectRoot,
    "--scope-id",
    scopeId,
    "--require-execution",
    "--json",
  ]);
  assert.equal(strict.status, 1);
  const parsed = JSON.parse(strict.stdout);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.validation.valid, true);
  assert.equal(parsed.setup.installation, "passed");
  assert.equal(parsed.setup.project_state, "passed");
  assert.equal(parsed.setup.strategy_gate, "failed");
  assert.deepEqual(parsed.execution_gate, { scope_id: scopeId, unverified_count: 2, valid: false });
  assert.equal(parsed.status.execution.unverified, undefined);
  assert.deepEqual(parsed.status.execution.unverified_by_operation, [
    { operation: "chapter-revision", count: 1, first: "EDIT-001", last: "EDIT-001" },
    { operation: "prose", count: 1, first: "EDIT-094", last: "EDIT-094" },
  ]);
  assert.equal(parsed.navigation_cache.state, "stale");
  assert.ok(parsed.navigation_cache.issues.includes("strict execution gate failed"));
  assert.equal(parsed.navigation_cache.next_action, "withheld");

  const detailed = run([
    "--project-root",
    projectRoot,
    "--scope-id",
    scopeId,
    "--require-execution",
    "--json",
    "--details",
  ]);
  assert.equal(detailed.status, 1, detailed.stderr);
  assert.equal(JSON.parse(detailed.stdout).status.execution.unverified.length, 2);
  assert.equal(JSON.parse(detailed.stdout).status.execution.unverified_by_operation, undefined);

  const diagnosed = run([
    "--project-root",
    projectRoot,
    "--scope-id",
    scopeId,
    "--require-execution",
    "--diagnose",
    "--json",
  ]);
  assert.equal(diagnosed.status, 1, diagnosed.stderr);
  const recovery = JSON.parse(diagnosed.stdout).diagnosis.execution_recovery;
  assert.equal(recovery.read_only, true);
  assert.equal(recovery.unverified_count, 2);
  assert.equal(recovery.reconcilable_count, 0);
  assert.equal(recovery.unsupported_count, 2);
  assert.equal(recovery.evidence_file_count, 0);
  assert.equal(recovery.current_draft_revision_convergence, "not_established");
  assert.equal(recovery.next_action, "author_decision_required");
  const diagnosisText = run(["--project-root", projectRoot, "--scope-id", scopeId, "--diagnose"]);
  assert.match(diagnosisText.stdout, /Execution recovery: 0 reconcilable; 2 of 2 unverified approvals lack usable evidence/);
  assert.match(diagnosisText.stdout, /stop repeating reconciliation; ask the author to locate new evidence or end recovery without establishing current-draft revision convergence/);

  const digest = run([
    "--project-root",
    projectRoot,
    "--scope-id",
    scopeId,
    "--require-execution",
    "--digest",
  ]);
  assert.equal(digest.status, 1);
  assert.match(digest.stdout, /Unverified by operation \(first\/last approval IDs\):/);
  assert.match(digest.stdout, /- chapter-revision: 1 \(EDIT-001 … EDIT-001\)/);
  assert.match(digest.stdout, /- prose: 1 \(EDIT-094 … EDIT-094\)/);
  assert.match(digest.stdout, /Navigation cache refresh: not refreshed; earlier checks failed/);
  const failed = run(["--project-root", projectRoot, "--scope-id", scopeId, "--require-execution",
    "--digest", "--json", "--summary"]);
  assert.equal(failed.status, 1, failed.stderr);
  assert.deepEqual(JSON.parse(failed.stdout), parsed);
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), "previous cache\n");

  const implicit = run(["--project-root", projectRoot, "--require-execution"]);
  assert.equal(implicit.status, 2);
  assert.match(implicit.stderr, /--require-execution requires --scope-id ID/);
});

test("preflight diagnosis discovers usable evidence without writing receipts", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const approvalTable = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";
  const rows = [
    `| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |`,
    `| EDIT-002 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-02.md\` | approved | Exact test batch. | ${timestamp} |`,
    "| EDIT-003 | edit | prose | scope-historical | `manuscript/chapter-03.md` | approved | Historical test batch. | 2026-11-09T00:00:00Z |",
  ];
  await writeFile(trackerPath, (await readFile(trackerPath, "utf8")).replace(approvalTable, `${approvalTable}\n${rows.join("\n")}`));
  const inputHash = manifest.current_scope.files[0].sha256;
  const indexPath = path.join(projectRoot, manifest.paths.backups, "index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  delete index.executions;
  index.backups.push({ backup_id: "backup-edit-001", approval_id: "EDIT-001", input_hashes: { "manuscript/chapter-01.md": inputHash } });
  await writeFile(indexPath, JSON.stringify(index));
  await mkdir(path.join(projectRoot, "evidence"), { recursive: true });
  const evidencePath = path.join(projectRoot, "evidence", "edit-001.json");
  await writeFile(evidencePath, JSON.stringify({
    schema_version: "1.0.0",
    approval_id: "EDIT-001",
    operation: "chapter-revision",
    scope_id: scopeId,
    backup_ids: ["backup-edit-001"],
    files: [{ path: "manuscript/chapter-01.md", action: "modify", input_sha256: inputHash, output_sha256: "b".repeat(64) }],
    completed_at: timestamp,
  }));
  const before = await readFile(indexPath, "utf8");

  const result = run(["--project-root", projectRoot, "--scope-id", scopeId, "--diagnose", "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const recovery = JSON.parse(result.stdout).diagnosis.execution_recovery;
  assert.equal(recovery.reconcilable_count, 1);
  assert.equal(recovery.unsupported_count, 1);
  assert.equal(recovery.evidence_file_count, 1);
  assert.equal(recovery.candidate_file_count, 1);
  assert.deepEqual(recovery.candidates, [{ path: "evidence/edit-001.json", approval_id: "EDIT-001", status: "reconcilable" }]);
  assert.equal(recovery.next_action, "preview_reconciliation_then_rerun_strict_gate");
  assert.equal(recovery.current_draft_revision_convergence, "not_established");
  assert.equal(await readFile(indexPath, "utf8"), before);

  const historical = run(["--project-root", projectRoot, "--scope-id", "scope-historical", "--diagnose", "--json"]);
  assert.equal(historical.status, 0, historical.stderr);
  const historicalRecovery = JSON.parse(historical.stdout).diagnosis.execution_recovery;
  assert.equal(historicalRecovery.unverified_count, 1);
  assert.equal(historicalRecovery.reconcilable_count, 0);
  assert.equal(historicalRecovery.unsupported_count, 1);
  assert.equal(historicalRecovery.candidate_file_count, 0);
});

test("preflight stops before status or digest when project validation fails", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t, "previous cache\n");
  const previous = await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.current_scope.files[0].sha256 = "0".repeat(64);
  await writeFile(manifestPath, JSON.stringify(manifest));

  const result = run(["--project-root", projectRoot, "--digest", "--json"]);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.validation.valid, false);
  assert.deepEqual(parsed.setup, {
    installation: "passed",
    project_state: "failed",
    strategy_gate: "not_requested",
  });
  assert.equal(parsed.validation.checks.find((check) => check.path === "scope").valid, false);
  assert.equal(parsed.status, null);
  assert.equal(parsed.digest, null);
  assert.equal(parsed.projection, null);
  assert.ok(parsed.navigation_cache.issues.includes("current project validation failed"));
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), previous);
});

test("preflight diagnose returns recorded projection and backup-index differences without repairing state", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t, "previous cache\n");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  await writeFile(
    trackerPath,
    tracker.replace(
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|",
      `| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|\n| PLAN-001 | plan | revision-plan | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |`,
    ),
  );
  const indexPath = path.join(projectRoot, manifest.paths.backups, "index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.backups.push({
    backup_id: "backup-plan-001",
    approval_id: "PLAN-001",
    operation: "draft-baseline",
    scope_id: scopeId,
    input_hashes: { "manuscript/chapter-01.md": manifest.current_scope.files[0].sha256 },
    manifest_path: "backups/backup-plan-001/manifest.json",
  });
  await writeFile(indexPath, JSON.stringify(index));
  manifest.pending_action.artifacts = Array.from({ length: 115 }, (_, position) => `reports/structure/pending-${position}.md`);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const before = await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8");

  const ordinary = run(["--project-root", projectRoot, "--json"]);
  assert.equal(ordinary.status, 1);
  assert.equal(JSON.parse(ordinary.stdout).diagnosis, null);
  const ordinaryExecutions = JSON.parse(ordinary.stdout).validation.checks.find((check) => check.path === "executions");
  assert.ok(ordinaryExecutions.errors.length > 0);
  assert.equal(ordinaryExecutions.omitted_error_count, undefined);
  assert.equal(ordinaryExecutions.summary.unverified, undefined);

  const detailed = run(["--project-root", projectRoot, "--json", "--details"]);
  assert.equal(detailed.status, 1, detailed.stderr);
  assert.deepEqual(JSON.parse(detailed.stdout).validation.checks.find((check) => check.path === "executions").summary.unverified, []);

  const ordinaryText = run(["--project-root", projectRoot]);
  assert.equal(ordinaryText.status, 1, ordinaryText.stderr);
  assert.equal(ordinaryText.stderr, "");
  assert.match(ordinaryText.stdout, /Installation: passed\nProject state: failed/);
  assert.match(ordinaryText.stdout, /Setup diagnosis: toolkit installed; project-state evidence requires attention/);
  assert.match(ordinaryText.stdout, /Blocking error: executions: \/backups\/0\/operation backup operation does not match its approval/);
  assert.match(ordinaryText.stdout, /Non-blocking unverified approvals: 0; 0\/0 execution receipts verified/);
  assert.match(ordinaryText.stdout, /Navigation cache: stale .*recorded next action withheld/);
  assert.match(ordinaryText.stdout, /Preflight: failed/);
  assert.doesNotMatch(ordinaryText.stdout, /Cannot read properties of undefined/);

  const result = run(["--project-root", projectRoot, "--diagnose", "--json"]);
  assert.equal(result.status, 1, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.validation.valid, false);
  assert.equal(parsed.status, null);
  assert.equal(parsed.digest, null);
  assert.equal(parsed.diagnosis.read_only, true);
  assert.equal(parsed.diagnosis.projection.verification, "recorded_unverified");
  assert.deepEqual(parsed.diagnosis.current_hashes, {
    verified: true,
    matched: manifest.current_scope.files.length,
    total: manifest.current_scope.files.length,
  });
  assert.equal(parsed.diagnosis.projection.current_scope.scope_id, scopeId);
  assert.equal(parsed.diagnosis.projection.current_scope.files[0].sha256, manifest.current_scope.files[0].sha256);
  assert.equal(parsed.diagnosis.projection.pending_action.artifacts.length, 2);
  assert.equal(parsed.diagnosis.projection.pending_action.artifact_count, 115);
  assert.deepEqual(parsed.diagnosis.backup_index.records[0].differences, [
    { field: "operation", backup: "draft-baseline", approval: "revision-plan" },
  ]);
  assert.equal(parsed.diagnosis.backup_index.records[0].diagnosis.code, "non_write_approval");
  assert.match(parsed.diagnosis.backup_index.next_actions.join("\n"), /separately recorded edit approval/);
  assert.equal(await readFile(path.join(projectRoot, "PROJECT_STATE.md"), "utf8"), before);
  assert.equal(JSON.parse(await readFile(indexPath, "utf8")).backups.at(-1).operation, "draft-baseline");

  const text = run(["--project-root", projectRoot, "--diagnose"]);
  assert.equal(text.status, 1, text.stderr);
  assert.match(text.stdout, /Recorded projection: recorded only; overall project validation failed/);
  assert.match(text.stdout, new RegExp(`Current hashes: independently verified; ${manifest.current_scope.files.length}/${manifest.current_scope.files.length} current files match the recorded hashes`));
  for (const file of manifest.current_scope.files) {
    assert.match(text.stdout, new RegExp(`- ${file.path.replaceAll(".", "\\.")}: ${file.sha256}`));
  }
  assert.match(text.stdout, /Pending artifacts: 115; 2 bounded pointers shown in --json/);
  assert.match(text.stdout, /backups\[0\] backup-plan-001 \/ PLAN-001: operation: backup=draft-baseline, approval=revision-plan/);
  assert.match(text.stdout, /Diagnosis: current hashes verified; remaining projection recorded only; no repairs or writes performed/);
  assert.doesNotMatch(text.stdout, /pending-2\.md/);
  assert.ok(text.stdout.trimEnd().split("\n").length <= 29);

  const incompatible = run(["--project-root", projectRoot, "--diagnose", "--digest"]);
  assert.equal(incompatible.status, 2);
  assert.match(incompatible.stderr, /--diagnose cannot be combined with --digest/);
});

test("preflight diagnose bounds repeated errors and reports an unreadable pending artifact index", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const approvalTable = "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|";
  const rows = Array.from({ length: 94 }, (_, position) =>
    `| EDIT-${String(position + 1).padStart(3, "0")} | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |`,
  );
  rows.push(`| EDIT-095 | edit | prose | scope-historical | \`manuscript/chapter-02.md\` | approved | Historical batch. | ${timestamp} |`);
  await writeFile(trackerPath, (await readFile(trackerPath, "utf8")).replace(approvalTable, `${approvalTable}\n${rows.join("\n")}`));
  const indexPath = path.join(projectRoot, manifest.paths.backups, "index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.backups = Array.from({ length: 14 }, (_, position) => ({
    backup_id: `backup-${position}`,
    approval_id: `MISSING-${String(position + 1).padStart(3, "0")}`,
    operation: "chapter-revision",
    scope_id: scopeId,
    input_hashes: {},
    manifest_path: `backups/backup-${position}/manifest.json`,
  }));
  await writeFile(indexPath, JSON.stringify(index));
  manifest.pending_action.artifacts = ["reports/structure/2026-01-17_structure.md"];
  manifest.pending_action.artifact_index = ".author-toolkit/pending-artifacts.json";
  await writeFile(manifestPath, JSON.stringify(manifest));
  await writeFile(path.join(projectRoot, ".author-toolkit", "pending-artifacts.json"), "{ invalid\n");

  const result = run(["--project-root", projectRoot, "--diagnose", "--json"]);
  assert.equal(result.status, 1, result.stderr);
  const parsed = JSON.parse(result.stdout);
  const executions = parsed.validation.checks.find((check) => check.path === "executions");
  assert.equal(executions.errors.length, 12, "diagnostic JSON bounds displayed failure diagnostics");
  assert.equal(executions.omitted_error_count, 16);
  assert.equal(executions.summary.unverified_count, 94);
  assert.equal(executions.summary.unverified, undefined);
  const diagnosis = parsed.diagnosis;
  assert.equal(diagnosis.projection.pending_action.artifact_count, null);
  assert.match(diagnosis.projection.pending_action.artifact_count_error, /JSON|position|Unexpected/);
  assert.equal(diagnosis.projection.pending_action.artifacts.length, 1);
  assert.equal(diagnosis.backup_index.records.length, 12);
  assert.equal(diagnosis.backup_index.omitted_record_count, 2);
  assert.equal(diagnosis.execution_recovery.status, "unavailable");
  assert.equal(diagnosis.execution_recovery.unsupported_count, null);

  const strict = run(["--project-root", projectRoot, "--scope-id", scopeId, "--require-execution", "--json"]);
  const strictExecutions = JSON.parse(strict.stdout).validation.checks.find((check) => check.path === "executions");
  assert.equal(strict.status, 1, strict.stderr);
  assert.equal(strictExecutions.errors.length, 12);
  assert.equal(strictExecutions.omitted_error_count, 16);
  assert.equal(strictExecutions.summary.unverified, undefined);
  assert.deepEqual(strictExecutions.summary.unverified_by_operation, [
    { operation: "chapter-revision", count: 94, first: "EDIT-001", last: "EDIT-094" },
  ]);

  const detailed = run(["--project-root", projectRoot, "--scope-id", scopeId, "--require-execution", "--json", "--details"]);
  const detailedExecutions = JSON.parse(detailed.stdout).validation.checks.find((check) => check.path === "executions");
  assert.equal(detailed.status, 1, detailed.stderr);
  assert.equal(detailedExecutions.errors.length, 28);
  assert.equal(detailedExecutions.summary.unverified.length, 94);
  assert.equal(detailedExecutions.summary.unverified_by_operation, undefined);

  const text = run(["--project-root", projectRoot, "--diagnose"]);
  assert.equal(text.status, 1, text.stderr);
  assert.match(text.stdout, /Non-blocking unverified approvals: 94; 0\/94 execution receipts verified/);
  assert.match(text.stdout, /Ordinary status: non-blocking; strict execution gate: failed/);
  assert.match(text.stdout, /\.\.\. 16 more errors/);
  assert.match(text.stdout, /Pending artifacts: unavailable; 1 bounded pointers shown in --json/);
  assert.match(text.stdout, /2 more conflicting records/);
  assert.ok(text.stdout.trimEnd().split("\n").length <= 45);
});

test("preflight diagnose bounds displayed scope hashes", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.current_scope.files = Array.from({ length: 14 }, (_, position) => ({
    path: `manuscript/chapter-${String(position + 1).padStart(2, "0")}.md`,
    sha256: position.toString(16).repeat(64),
  }));
  await writeFile(manifestPath, JSON.stringify(manifest));

  const result = run(["--project-root", projectRoot, "--diagnose"]);
  assert.equal(result.status, 1, result.stderr);
  const json = run(["--project-root", projectRoot, "--diagnose", "--json"]);
  assert.equal(json.status, 1, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).diagnosis.current_hashes, { verified: false });
  assert.match(result.stdout, /14 recorded file hashes/);
  assert.match(result.stdout, new RegExp(`- manuscript/chapter-12\\.md: ${"b".repeat(64)}`));
  assert.match(result.stdout, /2 more recorded file hashes; use --json for the bounded structured projection/);
  assert.doesNotMatch(result.stdout, /chapter-13\.md/);
  assert.doesNotMatch(result.stdout, /chapter-14\.md/);
  assert.equal(result.stdout.trimEnd().split("\n").filter((line) => /^- manuscript\//.test(line)).length, 12);
});

test("preflight reports malformed manifests and argument errors", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);
  await writeFile(manifestPath, "{ invalid\n");
  const result = run(["--project-root", projectRoot, "--json"]);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.validation.checks.length, 1);
  assert.equal(parsed.validation.checks[0].path, "manifest");
  assert.equal(parsed.status, null);

  const help = run(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--digest/);
  assert.match(help.stdout, /--require-sibling NAME/);
  for (const args of [
    [],
    ["--unknown"],
    ["--project-root"],
    ["--project-root", projectRoot, "extra"],
    ["--project-root", projectRoot, "--require-sibling"],
    ["--project-root", projectRoot, "--require-sibling", "author-review"],
  ]) {
    const invalid = run(args);
    assert.equal(invalid.status, 2);
    assert.match(invalid.stdout, /Usage:/);
  }
});

test("preflight reports an installed toolkit separately from blocked evidence-dependent operations", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  await writeFile(
    trackerPath,
    (await readFile(trackerPath, "utf8")).replace(
      "| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|",
      `| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |\n|---|---|---|---|---|---|---|---|\n| EDIT-001 | edit | chapter-revision | ${scopeId} | \`manuscript/chapter-01.md\` | approved | Exact test batch. | ${timestamp} |`,
    ),
  );

  const result = run(["--project-root", projectRoot, "--scope-id", scopeId, "--require-execution"]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /Payload failures: 0\nEntry files: pass/);
  assert.match(result.stdout, /Installation: passed\nProject state: passed\nStrategy gate: failed/);
  assert.match(result.stdout, /Setup diagnosis: toolkit installed; evidence-dependent operations are blocked/);
  assert.match(result.stdout, /Execution gate: failed/);

  const parsed = JSON.parse(run(["--project-root", projectRoot, "--scope-id", scopeId, "--require-execution", "--json"]).stdout);
  assert.deepEqual(parsed.setup, {
    installation: "passed",
    project_state: "passed",
    strategy_gate: "failed",
  });
});

test("preflight diagnose reports leftover .author-toolkit/.tmp files without failing validate or check", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);

  const cleanJson = run(["--project-root", projectRoot, "--diagnose", "--json"]);
  assert.equal(cleanJson.status, 0, cleanJson.stderr);
  assert.deepEqual(JSON.parse(cleanJson.stdout).diagnosis.temp_files, {
    read_only: true,
    directory: ".author-toolkit/.tmp",
    count: 0,
    paths: [],
  });
  const cleanText = run(["--project-root", projectRoot, "--diagnose"]);
  assert.equal(cleanText.status, 0, cleanText.stderr);
  assert.doesNotMatch(cleanText.stdout, /residual temp files/i);

  const tmpDir = path.join(projectRoot, ".author-toolkit", ".tmp");
  await mkdir(path.join(tmpDir, "nested"), { recursive: true });
  for (let index = 1; index <= 13; index += 1) {
    await writeFile(path.join(tmpDir, `item-${String(index).padStart(2, "0")}.tmp`), "residual\n");
  }
  await writeFile(path.join(tmpDir, "nested", "item-14.tmp"), "residual\n");
  await symlink(path.join(projectRoot, "AGENTS.md"), path.join(tmpDir, "ignored-link.tmp"));

  const validated = spawnSync(
    process.execPath,
    [path.join(root, "scripts", "validate.mjs"), "--project-root", projectRoot],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(validated.status, 0, validated.stderr || validated.stdout);

  const ordinary = run(["--project-root", projectRoot, "--json"], path.join(root, "scripts", "check.mjs"));
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.equal(JSON.parse(ordinary.stdout).valid, true);
  assert.equal(JSON.parse(ordinary.stdout).diagnosis, null);

  const diagnosedJson = run(["--project-root", projectRoot, "--diagnose", "--json"], path.join(root, "scripts", "check.mjs"));
  assert.equal(diagnosedJson.status, 0, diagnosedJson.stderr);
  const parsed = JSON.parse(diagnosedJson.stdout);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.diagnosis.temp_files.read_only, true);
  assert.equal(parsed.diagnosis.temp_files.directory, ".author-toolkit/.tmp");
  assert.equal(parsed.diagnosis.temp_files.count, 14);
  assert.equal(parsed.diagnosis.temp_files.paths.length, 12);
  assert.equal(parsed.diagnosis.temp_files.omitted_count, 2);
  assert.equal(parsed.diagnosis.temp_files.paths[0], ".author-toolkit/.tmp/item-01.tmp");
  assert.equal(parsed.diagnosis.temp_files.paths[11], ".author-toolkit/.tmp/item-12.tmp");
  assert.equal(await readFile(path.join(tmpDir, "nested", "item-14.tmp"), "utf8"), "residual\n");

  const diagnosedText = run(["--project-root", projectRoot, "--diagnose"], path.join(root, "scripts", "check.mjs"));
  assert.equal(diagnosedText.status, 0, diagnosedText.stderr);
  assert.match(diagnosedText.stdout, /Non-blocking residual temp files: 14 regular files in \.author-toolkit\/\.tmp; read-only diagnostic notice/);
  assert.match(diagnosedText.stdout, /- \.author-toolkit\/\.tmp\/item-01\.tmp/);
  assert.match(diagnosedText.stdout, /- \.author-toolkit\/\.tmp\/item-12\.tmp/);
  assert.doesNotMatch(diagnosedText.stdout, /item-13\.tmp/);
  assert.match(diagnosedText.stdout, /- \.\.\. 2 more residual temp files; use --json for bounded structured diagnostics/);
  assert.match(diagnosedText.stdout, /Preflight: passed/);

  await rm(tmpDir, { recursive: true, force: true });
  await mkdir(tmpDir, { recursive: true });
  await writeFile(path.join(tmpDir, "leftover.tmp"), "residual\n");

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.current_scope.files[0].sha256 = "0".repeat(64);
  await writeFile(manifestPath, JSON.stringify(manifest));

  const invalidJson = run(["--project-root", projectRoot, "--diagnose", "--json"]);
  assert.equal(invalidJson.status, 1, invalidJson.stderr);
  const invalidParsed = JSON.parse(invalidJson.stdout);
  assert.equal(invalidParsed.validation.valid, false);
  assert.deepEqual(invalidParsed.diagnosis.temp_files, {
    read_only: true,
    directory: ".author-toolkit/.tmp",
    count: 1,
    paths: [".author-toolkit/.tmp/leftover.tmp"],
  });

  const invalidText = run(["--project-root", projectRoot, "--diagnose"]);
  assert.equal(invalidText.status, 1, invalidText.stderr);
  assert.match(invalidText.stdout, /Non-blocking residual temp files: 1 regular file in \.author-toolkit\/\.tmp; read-only diagnostic notice/);
  assert.match(invalidText.stdout, /- \.author-toolkit\/\.tmp\/leftover\.tmp/);

  await writeFile(manifestPath, "{ invalid\n");
  const malformedJson = run(["--project-root", projectRoot, "--diagnose", "--json"]);
  assert.equal(malformedJson.status, 1, malformedJson.stderr);
  const malformedParsed = JSON.parse(malformedJson.stdout);
  assert.equal(malformedParsed.validation.valid, false);
  assert.deepEqual(malformedParsed.diagnosis.temp_files, {
    read_only: true,
    directory: ".author-toolkit/.tmp",
    count: 1,
    paths: [".author-toolkit/.tmp/leftover.tmp"],
  });
});

test("preflight surfaces non-blocking state drift warnings and tracker-stale navigation caches without failing exit 0", async (t) => {
  const { projectRoot, manifestPath } = await fixture(t);

  const cleanText = run(["--project-root", projectRoot]);
  assert.equal(cleanText.status, 0, cleanText.stderr);
  assert.doesNotMatch(cleanText.stdout, /Non-blocking state drift warnings/);

  const initialDigest = run(["--project-root", projectRoot, "--digest", "--json"]);
  assert.equal(initialDigest.status, 0, initialDigest.stderr);
  const digestPath = path.join(projectRoot, "PROJECT_STATE.md");
  const baseDigest = await readFile(digestPath, "utf8");
  await writeFile(
    digestPath,
    baseDigest.replace(/^- Generated at: `[^`]+`$/m, "- Generated at: `2026-01-18T10:00:00.000Z`"),
    "utf8",
  );
  const newerIso = "2026-01-19T10:00:00Z";

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const trackerPath = path.join(projectRoot, manifest.paths.audit_tracker);
  const tracker = await readFile(trackerPath, "utf8");
  const updatedTracker = tracker
    .replace(
      "\n\n## Audit runs",
      `\n| DIAG-001 | diagnostics | diagnostics | \`manuscript/chapter-01.md\`, chapter 1 | open | \`reports/structure/2026-01-17_structure.md\` | ${newerIso} | No author decision recorded. |\n\n## Audit runs`,
    )
    .replace(
      "\n\n## Approvals",
      `\n| diagnostics | ${scopeId} | \`reports/diagnostics/2026-12-13_diag.md\` | \`conversational\`, version \`unknown\`, degraded: false | full | ${newerIso} | operation_coverage=full; findings=1 |\n\n## Approvals`,
    );
  await writeFile(trackerPath, updatedTracker, "utf8");

  const jsonResult = run(["--project-root", projectRoot, "--json"]);
  assert.equal(jsonResult.status, 0, jsonResult.stderr);
  const parsed = JSON.parse(jsonResult.stdout);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.state_drift_warnings.map((warning) => warning.code), [
    "pending_action_drift",
    "coverage_index_drift",
  ]);
  assert.equal(parsed.navigation_cache.state, "stale");
  assert.equal(parsed.navigation_cache.reusable, false);
  assert.equal(parsed.navigation_cache.next_action, "withheld");
  assert.ok(parsed.navigation_cache.issues.includes("cache generated before latest tracker finding update"));
  assert.ok(parsed.navigation_cache.issues.includes("cache generated before latest tracker audit run"));
  assert.ok(parsed.navigation_cache.issues.includes("cache findings counts differ from current tracker"));

  const textResult = run(["--project-root", projectRoot]);
  assert.equal(textResult.status, 0, textResult.stderr);
  assert.match(textResult.stdout, /Non-blocking state drift warnings: 2/);
  assert.match(textResult.stdout, /- pending_action_drift \(\/pending_action\):/);
  assert.match(textResult.stdout, /- coverage_index_drift \(\/reports\/coverage-index\.json\):/);
  assert.match(textResult.stdout, /Navigation cache: stale \(.*cache findings counts differ from current tracker\); recorded next action withheld/);
  assert.match(textResult.stdout, /Preflight: passed/);

  const refreshed = run(["--project-root", projectRoot, "--digest", "--json"]);
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const refreshedParsed = JSON.parse(refreshed.stdout);
  assert.equal(refreshedParsed.valid, true);
  assert.equal(refreshedParsed.digest.refreshed, true);
  assert.equal(refreshedParsed.navigation_cache.reusable, true);
  assert.equal(refreshedParsed.state_drift_warnings.length, 2);
});
