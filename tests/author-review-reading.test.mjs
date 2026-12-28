import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { root } from "./helpers.mjs";

const review = path.join(root, "skills/author-review");
const setup = path.join(root, "skills/setup-author-toolkit");
const inspection = "../author-project/references/read-operations.md";
const checklists = "references/checklists.md";
const protocol = "references/chunked-review.md";
const perspectives = ["Intent and consistency", "Writing standards", "Fresh reader"];

function run(script, ...args) {
  return execFileSync(process.execPath, [path.join(setup, "scripts", script), ...args], {
    cwd: review,
    encoding: "utf8",
  });
}

function select(entry, file, ...extraSections) {
  const prefix = `markdown-sections.mjs --file ${file} --preamble`;
  const command = entry.split("`").find((part) => part.startsWith(prefix));
  assert.ok(command, prefix);
  const sections = [...command.matchAll(/--section (?:"([^"]+)"|(\S+))/g)].map(([, quoted, bare]) => quoted ?? bare);
  const args = [...sections, ...extraSections].flatMap((heading) => ["--section", heading]);
  return run("markdown-sections.mjs", "--file", file, "--preamble", ...args);
}

test("review callers keep inspection, recovery and review contracts in the installed selections", async () => {
  const [entry, project, reads, terms, checks, layers] = await Promise.all([
    "SKILL.md", "../author-project/SKILL.md", inspection,
    "../setup-author-toolkit/assets/references/terminology.md", checklists, protocol,
  ].map((file) => readFile(path.join(review, file), "utf8")));
  const prepare = entry.split("## Prepare\n")[1].split("\n## ")[0];
  assert.match(project, /Only for `read` and `status` in \[author-review\]\(\.\.\/author-review\/SKILL.md#prepare\)/);
  assert.match(prepare, /Before planning, resuming or collecting, the caller/);
  assert.match(prepare, /Run `read` and `status` separately, with doctor before each/);
  assert.match(prepare, /For new or resumed review work follow .*chunked-review\.md\) in full/);
  assert.doesNotMatch(prepare, /--route|--preset report-findings/);

  const operations = select(prepare, inspection);
  assert.match(operations, /^## Paths and manifest identity$/m);
  assert.match(operations, /incomplete toolkit installation/);
  assert.match(operations, /doctor\.mjs[\s\S]*read\.mjs --project-root[\s\S]*status\.mjs --manifest .*--scope-id/);
  assert.match(operations, /--require-execution/);
  assert.match(operations, /execution_recovery/);
  assert.match(operations, /Reconcile receipts from preserved post-write evidence/);
  assert.doesNotMatch(operations, /^## Existing-project initialization$/m);

  assert.match(prepare, /terminology\.mjs --preset reporting/);
  const reporting = run("terminology.mjs", "--preset", "reporting");
  assert.match(reporting, /^## Writing rules$/m);
  for (const row of ["`reader-state`", "`review coverage`", "Review job `mode`", "Review `perspective`", "Review job `status`", "Review unit `status`"]) {
    assert.ok(reporting.includes(`| ${row} |`), row);
  }

  assert.match(prepare, /For `collect` alone run `markdown-sections\.mjs --file references\/chunked-review\.md/);
  const collect = select(prepare, protocol);
  assert.match(collect, /three perspectives remain isolated/);
  assert.match(collect, /On resume, apply the validation checks/);
  assert.match(collect, /validate\.mjs --review-job <job-path> --project-root <project-root>/);
  assert.match(collect, /new `fresh` job.*unused `reviewer_state_path`.*`next_sequence: 1`.*Withhold it from the first assignment/);
  assert.match(collect, /Recheck authorization and evidence/);
  assert.match(collect, /A synthesis is full only when all its required children and applicable checklist coverage are complete/);
  assert.match(collect, /without dispatch, publication or job updates.*parent-child links.*unbroken chain of its own reader-state/);
  assert.match(collect, /new context.*only the inputs permitted.*Never resume a prior-version conversation.*leading questions/);
  assert.match(collect, /focused reread.*no independent coverage or reader-state/);
  assert.match(collect, /`reviewer=<job_id>`.*`context_source=isolated`.*`context_source=reader-state:<state_id>:<next_sequence>`/);
  assert.match(collect, /same job, mode, scope, versions and order.*source ranges and hashes.*new job from the first unit/);
  assert.match(collect, /Compare `reviewer` and `context_source`.*actual dispatch or handoff records.*Missing, conflicting or contaminated evidence leaves a gap/);
  assert.doesNotMatch(collect, /^## Reports and findings|scaffold-report --record-findings/m);

  const all = select(entry, checklists, ...perspectives);
  assert.equal(all, checks);
  const before = reads.length + terms.length + checks.length + layers.length;
  const after = operations.length + reporting.length + all.length + layers.length;
  assert.ok(after < before * 0.85, `all perspectives: ${after} of ${before} characters`);
  assert.ok(collect.length < layers.length);
});

test("both revision gates delegate dispatch and fallback to the isolated review procedure", async () => {
  const dispatch = run("markdown-sections.mjs", "--file", "SKILL.md", "--section", "Run layered reviews");
  assert.match(dispatch, /isolated contexts.*dispatch each ready assignment directly.*without inherited history/);
  assert.match(dispatch, /in parallel when possible.*serially if capacity is limited.*`fresh` strictly sequential/);
  assert.match(dispatch, /only when the author requests one, isolation is unavailable or dispatch actually fails.*Record the specific reason and affected unit/);
  for (const strategy of ["revise-draft", "revise-fiction"]) {
    const gates = await readFile(path.join(review, "..", strategy, "references", "stage-gates.md"), "utf8");
    assert.match(gates, /author-review\/SKILL\.md#run-layered-reviews\) for dispatch and handoffs/);
    assert.doesNotMatch(gates, /separate-session handoffs/i);
  }
});

test("checklist selection keeps caller-only checks separate from each isolated perspective", async () => {
  const entry = await readFile(path.join(review, "SKILL.md"), "utf8");
  assert.match(entry, /markdown-sections\.mjs --file references\/checklists\.md --preamble --section "Review-mode applicability"/);
  assert.match(entry, /Give each reviewer only its own checklist/);
  for (const name of perspectives) {
    assert.ok(entry.includes(`--section "${name}"`));
    const caller = select(entry, checklists, name);
    assert.match(caller, /outside current scope.*outside request review/);
    assert.match(caller, /Intent input checks \(caller only\)[\s\S]*missing required plan blocks/);
    const reviewer = run("markdown-sections.mjs", "--file", checklists, "--section", name);
    assert.ok(caller.endsWith(reviewer));
    assert.doesNotMatch(reviewer, /caller only/);
    for (const other of perspectives) {
      assert.equal(caller.includes(`## ${other}\n`), other === name);
    }
  }
});
