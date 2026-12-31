import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { READING_ROUTES, readMarkdownRoute } from "../scripts/lib/markdown-sections.mjs";
import { applyReportPreset, scaffoldReport } from "../scripts/lib/report-scaffold.mjs";
import { validateFindingV2 } from "../scripts/lib/schemas.mjs";

const root = path.resolve(import.meta.dirname, "..");
const expectedSkills = [
  "ask-author",
  "setup-author-toolkit",
  "revise-fiction",
  "revise-draft",
  "revise-increment",
  "revise-request",
  "write-fiction",
  "author-project",
  "author-handoff",
  "author-review",
  "fiction-workshop",
  "character-archetypes",
  "story-structure",
  "narrative-nonfiction",
  "prose-mechanics",
  "avoid-ai-writing",
];
const userEntries = new Set([
  "ask-author",
  "setup-author-toolkit",
  "revise-fiction",
  "revise-draft",
  "revise-increment",
  "revise-request",
  "write-fiction",
]);

async function frontmatter(skill) {
  const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, `${skill} has YAML frontmatter`);
  return match[1];
}

for (const skill of expectedSkills) {
  test(`${skill} has the expected name, version, and invocation mode`, async () => {
    const metadata = await frontmatter(skill);
    assert.match(metadata, new RegExp(`^name: ${skill}$`, "m"));
    assert.match(metadata, /^description: .+$/m);
    const version = metadata.match(/^version: ([^\s]+)$/m)?.[1];
    assert.ok(version, `${skill} declares a version`);
    if (skill !== "avoid-ai-writing") {
      const packageManifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
      assert.equal(version, packageManifest.version);
    }
    const userOnly = /^disable-model-invocation: true$/m.test(metadata);
    assert.equal(userOnly, userEntries.has(skill));
  });
}

test("the inventory contains exactly 16 skills and seven user entries", async () => {
  const entries = await readdir(path.join(root, "skills"), { withFileTypes: true });
  const actual = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  assert.deepEqual(actual, [...expectedSkills].sort());
  assert.equal(expectedSkills.length, 16);
  assert.equal(userEntries.size, 7);
});

test("shared skills resolve setup from their installed directories", async () => {
  const siblingConsumers = [
    "ask-author",
    "revise-fiction",
    "revise-draft",
    "revise-increment",
    "revise-request",
    "write-fiction",
    "author-project",
    "author-handoff",
    "author-review",
  ];
  const [setup, instructions] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
  ]);

  assert.match(setup, /Toolkit skills from one installation are siblings\. For this skill, `<setup-skill-root>` is its own installed directory\./);
  assert.match(instructions, /For `setup-author-toolkit`, `<setup-skill-root>` is its own installed directory; from another toolkit skill, resolve it as `\.\.\/setup-author-toolkit` relative to that skill's installed directory/);
  for (const skill of siblingConsumers) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    assert.match(text, /Toolkit skills from one installation are siblings\./, skill);
    assert.match(text, /`<setup-skill-root>` as `\.\.\/setup-author-toolkit` relative to this skill's installed directory/, skill);
  }
});

test("setup assumes the five strategy entries are installed", async () => {
  const [setup, instructions, terminology, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "references/terminology.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);
  const setupStep = setup.match(/^4\. .+(?:\n {3}.+)*/m)?.[0];
  const readyRule = setup.match(/^Report setup as ready only when .+$/m)?.[0];
  assert.ok(setupStep);
  assert.ok(readyRule);

  assert.match(setupStep, /Assume these entries are installed; do not check their host visibility or ask the author to confirm it/);
  assert.match(setupStep, /`ask-author` as the optional "help me choose" routing entry/);
  assert.match(setupStep, /By default, briefly state readiness in the author's language and show only the applicable next entry for the project and goal/);
  assert.match(setupStep, /Compare all five only on request, distinguishing eligible and blocked entries\. Leave invocation to the author/);
  assert.match(setup, /reuse that command syntax for these entries/);
  assert.match(readyRule, /installation and project state pass, and all selected paths are registered\./);
  assert.match(readyRule, /Assume the five strategy entries are installed without checking or reporting their host visibility/);
  assert.match(readyRule, /Do not start .+ or another writing skill from setup/);
  for (const skill of ["write-fiction", "revise-fiction", "revise-draft", "revise-increment", "revise-request"]) {
    assert.match(setupStep, new RegExp(`\`${skill}\``));
    assert.match(readyRule, new RegExp(`\`${skill}\``));
  }
  assert.match(instructions, /Read each semantic skill's installed `SKILL\.md` and applicable references, then execute its procedure directly/);
  assert.match(instructions, /Deterministic shared-state transactions have one installed CLI implementation and no model-executed counterpart/);
  assert.match(instructions, /Assume .* are installed without checking visibility/);
  assert.match(instructions, /Only authors invoke these entries via the current host's skill command or skill picker/);
  assert.match(instructions, /#author-decision-loop` on entry and resume/);
  assert.match(instructions, /Honor pauses and limits; end analysis-only work with results/);
  assert.match(instructions, /never start a strategy automatically/);
  assert.doesNotMatch(terminology, /host command visibility|host_visibility/);
  assert.match(readme, /setup assumes the five\s+strategy entries are installed/);
  assert.match(zhReadme, /setup 始终假定五个策略入口已安装/);
  for (const text of [setup, instructions, readme, zhReadme]) {
    assert.doesNotMatch(text, /host_visibility|Host visibility|host command visibility|宿主命令可见性/);
  }
  assert.match(readme, /reuses that command syntax/);
  assert.match(readme, /registers a detected or explicitly supplied language directly/);
  assert.match(zhReadme, /沿用相同的命令语法/);
  assert.match(zhReadme, /无需单独确认语言/);
});

test("setup defers the bounded reporting preset until final rendering", async () => {
  const [setup, instructions] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
  ]);
  assert.match(setup, /`setup-report\.mjs begin` returns `terminology_preset: "setup-report"` without loading its contents/);
  assert.match(setup, /retain its `report_store`, `project_branch`, and `terminology_preset`/);
  assert.match(setup, /setup-report\.mjs begin --project-root <project-root> --json/);
  assert.match(setup, /In the same final report-and-routing phase, run `node <setup-skill-root>\/scripts\/terminology\.mjs --preset setup-report`/);
  assert.match(setup, /setup report interpretation and entry routing/);
  assert.match(setup, /--preset setup` for the complete setup selection/);
  assert.match(setup, /do not read the full terminology file/);
  assert.doesNotMatch(setup, /`terminology` returned by `setup-report\.mjs begin`/);
  assert.match(setup, /scripts\/terminology\.mjs --section "Operation identifiers"/);
  assert.match(setup, /pending action, group of unverified approvals, or backup-index difference/);
  assert.match(instructions, /`<setup-skill-root>\/assets\/references\/terminology\.md`/);
  assert.match(instructions, /Do not copy contracts into the writing project/);
});

test("new-project setup passes selected roots and optional titles explicitly", async () => {
  const newSetup = await readFile(
    path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"),
    "utf8",
  );
  assert.match(
    newSetup,
    /The project title is optional: use one already supplied by the author, or proceed directly with an empty title\./,
  );
  assert.match(newSetup, /--language <selected-language> --manuscript-root <selected-project-relative-path>/);
  assert.match(newSetup, /always passing the selected manuscript root explicitly, including the default `manuscript\/`/);
  assert.match(newSetup, /add `--title <project-title>` only when the author supplied a title/);
  assert.doesNotMatch(newSetup, /`--manuscript-root <selected-project-relative-path>` when supplied/);
  assert.match(newSetup, /Use the author's stated language for progress and summaries, defaulting to the selected language/);
  assert.match(newSetup, /preserve machine identifiers, enum values, and verbatim CLI output/);
  assert.match(newSetup, /if several plausible roots or manuscript paths exist, present the choices and let the author select one/);
  assert.match(newSetup, /Mention the language or manuscript root only when useful to check a selection/);
  assert.match(newSetup, /Once paths are clear, continue to scaffold without a progress recap or additional confirmation\.\n2\. Run .*--kind scaffold/);
  assert.doesNotMatch(newSetup, /dedicated author-visible progress message/);
});

test("deterministic initialization and semantic skills have one implementation each", async () => {
  const [setup, existingSetup, newSetup, project, operations, instructions, development] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "AGENTS.md"), "utf8"),
  ]);
  assert.match(existingSetup, /setup-report\.mjs capture --report-store <report-store> --kind initialize -- --project-root <project-root>/);
  assert.match(existingSetup, /only existing-project initialization implementation/);
  assert.match(existingSetup, /do not read `author-project`'s initialization references/);
  assert.match(newSetup, /setup-report\.mjs capture --report-store <report-store> --kind scaffold -- --project-root <project-root>/);
  assert.match(newSetup, /The CLI reads the four sibling templates/);
  assert.match(newSetup, /do not manually create state or repeat standalone validation after success/);
  assert.doesNotMatch(project, /\| `initialize` \|/);
  assert.doesNotMatch(project, /\| `scaffold-project` \|/);
  assert.match(project, /this skill has no `scaffold-project` or `initialize` operation/);
  assert.match(operations, /That CLI is the only new-project scaffolding implementation/);
  assert.match(operations, /That CLI is the only existing-project initialization implementation/);
  assert.match(development, /### Implementation and host independence/);
  assert.match(development, /one authoritative implementation/);
  assert.match(development, /remove the equivalent model-executed procedure and its skill-operation entry/);
  assert.match(development, /no host-specific tool invocation is part of the runtime contract/);
  assert.match(instructions, /Read each semantic skill's installed `SKILL\.md` and applicable references, then execute its procedure directly/);
  assert.match(instructions, /no model-executed counterpart/);
  for (const skill of ["write-fiction", "revise-fiction", "revise-increment", "revise-request"]) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    assert.match(text, /Read each needed callee's installed `SKILL\.md` and applicable references/, skill);
    assert.match(text, /Execute its procedure directly/, skill);
  }
  const draft = await readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8");
  assert.match(draft, /Then read each needed callee's installed `SKILL\.md` and applicable references/);
  assert.match(draft, /Execute its procedure directly/);
});

test("skill procedure bodies contain no host-specific tool invocation", async () => {
  for (const skill of expectedSkills.filter((name) => name !== "avoid-ai-writing")) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    assert.doesNotMatch(text, /Skill tool/i, skill);
    assert.doesNotMatch(text, /current skill listing|listed registered name|listed registered names/i, skill);
  }
});

test("author-facing entries use host-independent skill invocation", async () => {
  const [setup, instructions, ask, handoff, reviewHandoff, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-handoff/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-review/assets/review-handoff-template.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);
  const strategies = ["write-fiction", "revise-fiction", "revise-draft", "revise-increment", "revise-request"];
  for (const text of [setup, instructions, ask, handoff, reviewHandoff, readme, zhReadme]) {
    assert.doesNotMatch(text, /`\$[a-z]/);
  }
  for (const text of [setup, ask, handoff, readme, zhReadme]) {
    for (const skill of strategies) assert.match(text, new RegExp(`\\b${skill}\\b`), skill);
  }
  assert.match(setup, /current host's skill command or skill picker/);
  assert.match(setup, /Do not add a qualifier to these unqualified registered skill names/);
  assert.match(setup, /For the parallel table read, run `node <setup-skill-root>\/scripts\/markdown-sections\.mjs --file <setup-skill-root>\/\.\.\/ask-author\/SKILL\.md --section "Author-facing commands"`; use the \*\*Need\*\* labels from the five strategy rows as their descriptions, translating those \*\*Need\*\* labels into the author's language while preserving exact host commands and registered skill names in English\./);
  assert.match(ask, /\| Need \| Registered skill \|/);
  assert.match(instructions, /current host's skill command or skill picker/);
  assert.match(instructions, /`write-fiction`/);
  assert.match(handoff, /current host's skill command or skill picker/);
  assert.match(handoff, /`author-handoff`/);
  assert.match(reviewHandoff, /Start `author-review` through the current host's skill command or skill picker/);
  assert.doesNotMatch(reviewHandoff, /\$author-review\b/);
  for (const file of ["write-fiction", "revise-fiction", "revise-draft", "revise-increment", "revise-request"]) {
    const text = await readFile(path.join(root, "skills", file, "SKILL.md"), "utf8");
    assert.doesNotMatch(text, /\$setup-author-toolkit\b/, file);
    if (["write-fiction", "revise-fiction"].includes(file)) {
      assert.match(text, /display the host command for user-invoked `setup-author-toolkit` and stop/);
    } else {
      assert.match(text, /Use the same setup command forms as `revise-fiction`/);
    }
  }
});

test("ask-author checks the full project context and returns just the requested status or route", async () => {
  const ask = await readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8");
  assert.match(ask, /run its `read`, `validate`, and `status` procedures separately/);
  assert.match(ask, /Check internally:[\s\S]*current scope ID and confirmation, pending action[\s\S]*all stale or blocked evidence and reasons; approval, backup, commit, restore and missing-path errors/);
  assert.match(ask, /tracker, latest session, scope, inputs and evidence for the first unfinished authorized step/);
  assert.match(ask, /Summarize where work stands in plain language.*Separate project failures from blockers affecting only specific work; explain impact and recovery/);
  assert.match(ask, /technical details only on request or as needed to resolve a problem.*Skip progress recaps and artifact lists/);
  assert.match(ask, /End with the current question or options only when a choice is needed/);
  assert.match(ask, /Show only applicable routes.*give its command without a choice prompt/);
  assert.match(ask, /If missing, show only `setup-author-toolkit`.*then stop/);
  assert.doesNotMatch(ask, /Display:\s+- current scope ID/);
});

test("project instructions defer detailed routing and write procedures", async () => {
  const [instructions, ask, operations] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
  ]);

  assert.match(instructions, /Match the author's language/);
  assert.match(instructions, /When the route is unclear, show the `ask-author` host command or registered skill name and wait; `ask-author` owns strategy selection/);
  assert.doesNotMatch(instructions, /Read the installed `ask-author` skill's `SKILL\.md` before selecting/);
  assert.match(instructions, /Manuscript edits require explicit approval of the exact operation, scope, paths, actions, and input versions/);
  assert.match(instructions, /Restores require separate approval/);
  assert.match(instructions, /Follow the active strategy and `author-project` for complete write procedures/);
  assert.doesNotMatch(instructions, /\| Request \| Skill \||record-backup|range\.mjs|workflow-reporting\.md|Finish with the current operation/);

  assert.match(ask, /\| Request \| Skill \|/);
  for (const skill of ["fiction-workshop", "story-structure", "character-archetypes", "narrative-nonfiction", "prose-mechanics", "avoid-ai-writing"]) {
    assert.match(ask, new RegExp(`\\| \`${skill}\` \\|`), skill);
  }
  assert.match(ask, /no outline, ending, or whole-book structure audit is required/);
  assert.match(operations, /## Backup and creation commit/);
  assert.match(operations, /an unverified approval from another batch/);
  assert.match(operations, /## Complete write/);
  assert.match(operations, /complete-write --manifest/);
  assert.match(operations, /interrupted or historical work/);
  assert.match(operations, /## Restore/);
});

test("the upstream AI-writing skill has no local integration section", async () => {
  const text = await readFile(path.join(root, "skills/avoid-ai-writing/SKILL.md"), "utf8");
  assert.doesNotMatch(text, /Cross-listed as a prose-mechanics audit/);
  const adapter = await readFile(path.join(root, "references/avoid-ai-writing-adapter.md"), "utf8");
  assert.match(adapter, /P0 to `warning`, P1 to `suggestion`, P2 to `note`/);
});

test("backup and handoff writes resolve registered project paths", async () => {
  const operations = await readFile(
    path.join(root, "skills/author-project/references/operations.md"),
    "utf8",
  );
  const handoff = await readFile(path.join(root, "skills/author-handoff/SKILL.md"), "utf8");
  const review = await readFile(path.join(root, "skills/author-review/SKILL.md"), "utf8");

  assert.match(operations, /<paths\.backups>\/<backup-id>/);
  assert.match(operations, /<paths\.backups>\/index\.json/);
  assert.match(handoff, /paths\.handoffs/);
  assert.match(review, /paths\.handoffs/);
});

test("author-project operation rows expose the installed CLI argument contracts", async () => {
  const [project, operations] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
  ]);
  const commands = [
    "node <setup-skill-root>/scripts/status.mjs --manifest <project-root>/.author-toolkit/project.json",
    "node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --full [--scope-id <scope-id>]",
    "node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --summary",
    "node <setup-skill-root>/scripts/project-digest.mjs --project-root <project-root>",
  ];
  for (const command of commands) assert.ok(project.includes(command), command);
  assert.match(operations, /Both forms always emit JSON without a `--json` option/);
  assert.match(operations, /The command always emits JSON without a `--json` option/);
});

test("intake inventory counts guide required manuscript reads without redundant size probes", async () => {
  const operations = await readFile(
    path.join(root, "skills/author-project/references/operations.md"),
    "utf8",
  );

  assert.match(operations, /When the active operation requires manuscript content, use each file entry's `characters` count to decide between a full-file read and bounded reads/);
  assert.match(operations, /do not repeat byte-size or line-count probes solely for that decision/);
  assert.match(operations, /Measure bytes or lines separately only when the current operation specifically needs those values/);
});

test("shared session notes use one template and compatible UTC filenames", async () => {
  const [project, readOperations, sharedState, template, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/assets/session-note-template.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);

  assert.match(template, /`<paths\.sessions>\/<YYYY-MM-DDTHHMMSSZ>_<operation>\.md`/);
  const fields = [
    "Operation",
    "Active plan",
    "Work performed",
    "Author decisions",
    "Artifacts",
    "Open questions",
    "Stale propagation",
    "Next action",
  ];
  for (const field of fields) assert.match(template, new RegExp(`^- ${field}:`, "m"), field);
  assert.match(template, /^- Author decisions: none$/m);
  assert.match(sharedState, /Never predict the next candidate number/);
  assert.match(sharedState, /--session-note-json.*work_performed.*candidates.*--awaiting-candidate session_note\.path#C5.*awaiting_candidates/);
  assert.match(sharedState, /active_plan.*prior_edit/);
  assert.match(template, /^  - Reports:/m);
  assert.match(template, /^  - Backups:/m);
  assert.ok(project.includes("assets/session-note-template.md"));
  assert.ok(readOperations.includes("../assets/session-note-template.md"));
  assert.ok(sharedState.includes("../../author-project/assets/session-note-template.md"));
  assert.match(sharedState, /update each tracker table for which the operation supplies an applicable record/);
  assert.match(sharedState, /A proposed scope or pending author decision alone does not create a tracker row/);
  assert.match(sharedState, /leave the tracker unchanged when the operation supplies no other applicable record/);
  assert.match(sharedState, /The manifest stores the current scope and pending action, and the session note records the stopping point/);
  assert.ok(readme.includes("(skills/author-project/assets/session-note-template.md)"));
  assert.ok(zhReadme.includes("(skills/author-project/assets/session-note-template.md)"));

  for (const language of ["en", "zh"]) {
    const sessions = path.join(root, "examples", `fiction-revision-${language}`, "sessions");
    const files = await readdir(sessions);
    assert.ok(files.length > 0);
    for (const file of files) {
      assert.match(file, /^\d{4}-\d{2}-\d{2}T\d{6}Z_[a-z0-9-]+\.md$/, file);
      const note = await readFile(path.join(sessions, file), "utf8");
      for (const field of fields) assert.match(note, new RegExp(`^- ${field}:`, "m"), `${file}: ${field}`);
    }
  }
});

test("fiction-workshop separates standalone and shared session notes", async () => {
  const skill = await readFile(path.join(root, "skills/fiction-workshop/SKILL.md"), "utf8");
  assert.match(skill, /Without `\.author-toolkit\/project\.json`, write a brief note at `sessions\/YYYY-MM-DD_topic-slug\.md`/);
  assert.match(skill, /return the stopping point to the caller for its `author-project` session note/);
  assert.match(skill, /standalone work in a toolkit project leaves registered sessions unchanged/);
});

test("project digest is a generated navigation cache, not another source of truth", async () => {
  const [project, readOperations, existingSetup, startHere] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/START_HERE.md"), "utf8"),
  ]);
  assert.match(project, /`status --digest`/);
  assert.match(project, /`check --digest`/);
  assert.match(readOperations, /check\.mjs --project-root <project-root> --digest --json --summary/);
  assert.match(readOperations, /`projection` field returns the same validated bounded manifest projection as `read\.mjs`/);
  assert.match(readOperations, /project-digest\.mjs --project-root/);
  assert.match(readOperations, /PROJECT_STATE\.md/);
  assert.match(readOperations, /once after each logical shared-state operation/i);
  assert.match(readOperations, /targeted follow-up rather than additional routine startup checks/);
  assert.match(readOperations, /For that `read` follow-up, run the installed doctor first as \[Read and validate\]\(#read-and-validate\) requires for every `read`, then `node <setup-skill-root>\/scripts\/read\.mjs --project-root <project-root>`/);
  assert.match(readOperations, /it returns the bounded projection: an accurate pending-artifact count, at most two artifact pointers, and an optional index pointer, not the complete artifact list/);
  assert.match(readOperations, /navigation cache/i);
  assert.match(readOperations, /Generated at/);
  assert.match(readOperations, /Validation at generation: passed/);
  assert.match(readOperations, /rerunning preflight before reuse/);
  assert.match(readOperations, /not an execution gate or a current-draft revision convergence claim/);
  assert.match(readOperations, /current-scope execution evidence/);
  assert.match(readOperations, /withholds the recorded next action and shows `revise-draft`/);
  assert.match(readOperations, /compares `generated_at` with the valid manifest's `created_at` and `updated_at`/);
  assert.match(readOperations, /scope\/pending mismatch makes the cache `stale`/);
  assert.match(readOperations, /not proof of complete freshness or an execution gate/);
  assert.match(readOperations, /without reproducing it or rewriting the file/);
  assert.match(existingSetup, /After that check's captured JSON reports `navigation_cache\.reusable` as `true`, read `PROJECT_STATE\.md` for navigation only/);
  assert.match(existingSetup, /When the check reports an absent or stale cache, or does not check the cache, use the bounded command results instead of reading the cache/);
  assert.match(startHere, /JSON `navigation_cache\.reusable` is `true`/);

  const startupSiblings = {
    "write-fiction": ["author-project", "revise-fiction"],
    "revise-fiction": ["author-project", "revise-fiction"],
    "revise-draft": ["author-project", "revise-fiction"],
    "revise-increment": ["author-project", "revise-fiction", "revise-draft"],
    "revise-request": ["author-project", "revise-fiction", "revise-draft"],
  };
  for (const [skill, siblings] of Object.entries(startupSiblings)) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    const siblingArgs = siblings.map((sibling) => `--require-sibling ${sibling}`).join(" ");
    const command = `node <setup-skill-root>/scripts/check.mjs --project-root <project-root> --digest --json --summary ${siblingArgs}`;
    assert.ok(text.includes(`Run \`${command}\` once`), `${skill}: executable startup check`);
    assert.match(text, /single JSON result supplies the bounded projection/, skill);
    assert.doesNotMatch(text, /procedures separately with `read`, `validate`, and `status --digest`/, skill);
    assert.match(text, /Read `PROJECT_STATE\.md` first/, skill);
    assert.match(text, /needed for the requested work/i, skill);
  }
  assert.match(readOperations, /payload\.siblings/);
  assert.match(readOperations, /payload\.sibling_failures/);
  assert.match(readOperations, /prevents digest generation/);
});

test("new Story Bibles use a neutral heading and an optional title field", async () => {
  const [template, newSetup] = await Promise.all([
    readFile(path.join(root, "skills/author-project/assets/story-bible-template.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"), "utf8"),
  ]);

  assert.match(template, /^# Story Bible\n/);
  assert.match(template, /^- Title:$/m);
  assert.doesNotMatch(template, /PROJECT_TITLE/);
  assert.match(newSetup, /writes a supplied project title to the `Title` field and otherwise leaves that field empty/);
  assert.match(newSetup, /retaining the neutral `# Story Bible` heading/);
});

test("the draft baseline takes its title from the registered Story Bible", async () => {
  const stageGates = await readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8");

  assert.match(stageGates, /read it through `paths\.story_bible`/);
  assert.match(stageGates, /fill `PROJECT_TITLE` from its `- Title:` field/);
  assert.match(stageGates, /plain `# Draft Baseline` heading when the field is empty/);
  assert.match(stageGates, /manifest records no project title/);
});

test("draft baseline source fidelity produces an auditable review before publication", async () => {
  const [stageGates, validationRef, reviewerPrompt, template] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/draft-baseline-validation.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/draft-baseline-template.md"), "utf8"),
  ]);
  const baselineSection = stageGates.split("## 2. Draft baseline")[1]?.split("## Automatic baseline publication")[0];
  const baselineWork = baselineSection?.split("**Work:**")[1]?.split("### Authoring contract")[0];
  const authoringContract = baselineSection?.split("### Authoring contract")[1]?.split("### Source-fidelity review")[0];
  const sourceFidelityContract = baselineSection?.split("### Source-fidelity review")[1]?.split("**Gate:**")[0];
  const baselineGate = baselineSection?.split("**Gate:**")[1];

  assert.ok(baselineSection);
  assert.ok(baselineWork);
  assert.ok(authoringContract);
  assert.ok(sourceFidelityContract);
  assert.ok(baselineGate);
  assert.match(baselineWork, /Complete the `Source-fidelity review` contract below/);
  assert.match(baselineWork, /including its fresh-context pass after drafting and before publication/);
  assert.match(baselineWork, /apply every correction and move in the main drafting flow/);
  assert.doesNotMatch(baselineWork, /read-only subagent capability is available and authorized/);
  assert.doesNotMatch(baselineWork, /same-context review only when no fresh context can be obtained/);
  assert.match(baselineWork, /This section and the structural template are the complete authoring contract/);
  assert.match(baselineWork, /every current manuscript path and SHA-256 in reading order/);
  assert.match(baselineWork, /use its diagnostics to correct the proposal/);
  assert.match(baselineWork, /rerun it until it passes before publication/);
  assert.match(baselineWork, /Read CLI internals only when diagnosing a validator defect/);
  assert.match(baselineWork, /checks structure, the explicit citation forms in this authoring contract, and `revise` result consistency only where a parsed path-and-line citation identifies the assertion boundary/);
  assert.match(baselineWork, /does not check atomicity, semantic manuscript support, or result consistency for free-form citations/);
  assert.match(baselineGate, /For each `revise` row with that machine-readable boundary, the resulting statement matches the final Observed assertion/);
  assert.match(validationRef, /the validator makes this comparison only when a parsed citation and all following citation-support syntax identify the assertion boundary, applying the same cell cleanup to both sides/);
  assert.match(validationRef, /A free-form citation, text after a parsed citation, or another uncertain boundary skips the comparison and remains subject to semantic review/);
  assert.match(authoringContract, /one stable `O-NNN` ID to each atomic factual or temporal assertion/);
  assert.match(authoringContract, /Within each `###` subsection, every nonempty line must be one of these single-line assertion bullets/);
  assert.match(sourceFidelityContract, /every ID drafted under `Observed in the text` has one review row and one disposition/);
  assert.match(sourceFidelityContract, /`keep`: use `—` in cells 2, 3, and 5 \(drafted assertion, manuscript support, and result\)/);
  assert.match(sourceFidelityContract, /retain the ID in `Observed in the text` and preserve the reviewer's cell 3 rationale \(never strip it down to a bare path-and-line citation\)/);
  assert.match(sourceFidelityContract, /cell 5 holds the complete replacement assertion text without citations \(unchanged text for a citation-only revision\) and the main drafting flow appends\/updates the cell 3 citation on the final Observed bullet/);
  for (const example of [
    "``| O-002 | She returned at 17:00. | `manuscript/1.md:5` records 18:00. | revise | She returned at 18:00. |``",
    "``- [O-002] She returned at 18:00. (`manuscript/1.md:5`)``",
    "``| O-004 | She unlocks the door and sets her bag on the table. | `manuscript/1.md:4-5` supports both actions. | revise | She unlocks the door and sets her bag on the table. |``",
    "``- [O-004] She unlocks the door and sets her bag on the table. (`manuscript/1.md:4-5`)``",
  ]) {
    assert.ok(sourceFidelityContract.includes(example), `Missing revise handoff example: ${example}`);
  }
  assert.match(sourceFidelityContract, /trailing-citation or citation-only revisions/);
  for (const disposition of ["`keep`", "`revise`", "`move to Inferred from the text`", "`move to Unknown or unwritten`"]) {
    assert.ok(sourceFidelityContract.includes(disposition), `Missing source-fidelity disposition: ${disposition}`);
  }
  assert.match(sourceFidelityContract, /deleting an unsupported clause from a retained assertion is a `revise` \(no `split`\)/);
  assert.match(authoringContract, /Summarize at scene or event-beat granularity \(typically ~8–18 key assertions for a single short chapter rather than paragraph-by-paragraph restatement\)\./);
  assert.match(authoringContract, /Keep each `O-NNN` bullet concise—preferring 1–2 clauses on one cohesive beat so verification stays bounded, while consecutive directly supported actions on one cohesive beat remain atomic\./);
  assert.doesNotMatch(authoringContract, /split the independent Source-fidelity pass/);
  assert.match(authoringContract, /File counts, scope membership, and hashes are intake metadata/);
  assert.match(authoringContract, /`manuscript\/1\.md is the only manuscript file and has no chapter headings`/);
  assert.match(authoringContract, /to `manuscript\/1\.md has no chapter headings`/);
  assert.match(sourceFidelityContract, /place the same ID and resulting entry in the named destination table/);
  assert.match(authoringContract, /In both `Inferred from the text` and `Unknown or unwritten`, use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`, and use `—` for an entry drafted directly in that table rather than moved from `Observed in the text`/);
  assert.match(authoringContract, /`—` identifies a direct interpretation—even when it cites the same manuscript passage as an observed assertion—or a newly drafted unknown/);
  assert.match(sourceFidelityContract, /Distinguish similar events by their cited scenes.*Preserve uncertainty/);
  assert.match(sourceFidelityContract, /same character, object, event, or timeline across all three sections/);
  assert.match(sourceFidelityContract, /apply every correction and move before publication/);
  assert.match(sourceFidelityContract, /a summary claim does not replace the review rows/i);
  assert.match(sourceFidelityContract, /\[source-fidelity reviewer prompt\]\(\.\.\/assets\/source-fidelity-reviewer-prompt\.md\) \(the single authoritative per-ID review standard\)/);
  assert.match(sourceFidelityContract, /\[Draft-baseline validation reference\]\(draft-baseline-validation\.md\)/);
  assert.doesNotMatch(sourceFidelityContract, /She unlocks the door and feels trapped by her marriage/);
  assert.doesNotMatch(sourceFidelityContract, /她推开门走进房间，并决定明天辞职/);

  const freshContextPass = sourceFidelityContract
    .split("After drafting the complete proposal and before publication,")[1]
    ?.split("\nIn the main drafting flow,")[0];
  assert.ok(freshContextPass);
  assert.match(freshContextPass, /run a fresh-context Source-fidelity pass/);
  assert.match(freshContextPass, /Its only inputs are the confirmed-scope manuscript, the pre-review per-ID assertion, citation, and classification drafts, and \[source-fidelity reviewer prompt\]\(\.\.\/assets\/source-fidelity-reviewer-prompt\.md\)/);
  assert.match(freshContextPass, /The reviewer dispatch prompt must state that those named inputs are the reviewer's only inputs, and that toolkit skills, templates, validators, tests, and other project state \(Story Bible, reports, sessions, manifest\) are not inputs\./);
  assert.doesNotMatch(freshContextPass, /proposed baseline/);
  assert.match(freshContextPass, /When a scope exceeds ~8–10 assertions, split the independent Source-fidelity pass into ascending ID batches of ~8–10 assertions rather than a single oversized pass\./);
  assert.match(freshContextPass, /When read-only subagent capability is available and authorized, use one new, non-resume read-only subagent per batch \(in parallel when supported, or sequentially otherwise\) as the independent reviewer rather than same-context review/);
  assert.match(freshContextPass, /If that route is unavailable or fails, use another genuinely fresh context when one can be obtained/);
  assert.match(freshContextPass, /Perform the same pass in the current context only when no fresh context can be obtained—applying \[source-fidelity reviewer prompt\]\(\.\.\/assets\/source-fidelity-reviewer-prompt\.md\) directly—and tell the author why a fresh context was unavailable.*Record that limitation in the session note/);
  assert.doesNotMatch(freshContextPass, /a read-only subagent may perform this pass/);
  assert.match(freshContextPass, /Whenever the read-only subagent can read files directly, pass the confirmed-scope manuscript file paths rather than inlining full manuscript text and restrict it to reading only those listed manuscript paths; inline manuscript excerpts only when direct file reading is unavailable\./);
  assert.match(freshContextPass, /The independent reviewer returns only the per-ID review table data rows \(no Markdown header row and no `\| --- \|` separator row\)/);
  assert.match(freshContextPass, /one complete row per ID/);
  assert.match(freshContextPass, /independently chosen `keep`, `revise`, or applicable move disposition/);
  assert.match(freshContextPass, /every required cell completed/);
  assert.match(freshContextPass, /writes to neither the manuscript nor project state/);
  assert.match(sourceFidelityContract, /not an `author-review` operation or a separate evidence artifact/);

  assert.match(reviewerPrompt, /\*\*Atomicity:\*\* all supported=`keep`; else `revise` \(no `split`\)/);
  assert.match(reviewerPrompt, /\*\*Epistemic qualifiers:\*\* Preserve uncertainty, beliefs, plans, negation, completion/);
  assert.match(reviewerPrompt, /\*\*Sequence:\*\* Match event\/causal order.*Bind each time or duration to its stated event/);
  assert.match(reviewerPrompt, /`revise`: .*「八点入场，十点离场」→`演出八点到十点`/);
  const caller = sourceFidelityContract.split("In the main drafting flow,")[1].split("validate.mjs")[0];
  assert.match(caller, /Cross-check each event's timing.*cited manuscript lines.*across batches/);
  for (const heading of ["Premise and current conflict", "World facts and timeline constraints", "Chapter order and manuscript events"]) {
    assert.ok(template.includes(`### ${heading}\n`) && caller.includes(`\`${heading}\``), heading);
    assert.ok(!reviewerPrompt.includes(heading), heading);
  }
  assert.match(reviewerPrompt, /\*\*Line coverage:\*\* Missing a line supporting any clause requires a citation-only `revise`/);

  assert.match(sourceFidelityContract, /validate\.mjs --project-root <project-root> --draft-baseline \.author-toolkit\/proposals\/<scope-id>-draft-baseline\.md/);
  assert.match(sourceFidelityContract, /portable path-and-line citations \(such as `manuscript\/1\.md:3`\)/);
  assert.match(sourceFidelityContract, /enclose verbatim manuscript quotations exclusively in `「…」` \(not `"\.\.\."` or `“\.\.\.”`\)/);

  assert.match(validationRef, /Run the installed draft-baseline validator with `--project-root`/);
  assert.match(validationRef, /checks the required `Observed in the text` subsections/);
  assert.match(validationRef, /portable manuscript path with 1-based lines, comma-separated lines, or an inclusive range/);
  assert.match(validationRef, /`manuscript\/1\.md:3,5`, or `manuscript\/1\.md:23-31`/);
  assert.match(
    validationRef,
    /Reserve `「…」` exclusively for verbatim manuscript quotations; when mentioning non-verbatim draft wording or words absent from the manuscript \(for example, `未写` `` `自己` ``\), use backticks or plain prose without `「…」`\./,
  );
  assert.match(
    validationRef,
    /Place each path-and-line citation before its `「…」` quotation; within the same baseline bullet or table cell, any `「…」` direct quotations apply to the nearest preceding path-and-line citation in the same clause \(a quotation separated from a preceding citation by a clause boundary `;`, `；`, or `。` when a following citation appears in that clause does not bind backward across the boundary or reverse-bind forward\)\./,
  );
  assert.doesNotMatch(validationRef, /later on the same baseline line/);
  assert.match(validationRef, /nearest preceding path-and-line citation/);
  assert.match(validationRef, /verbatim within the union of the cited lines/);
  assert.match(validationRef, /`…` or `\.\.\.` separates nonempty fragments that must match in order/);
  assert.match(validationRef, /A path and lines without a quotation remain valid/);
  assert.match(validationRef, /does not establish assertion atomicity, support from free-form citations or paraphrases/);
  assert.match(baselineGate, /The source-fidelity review, including its required fresh-context pass or, only when no fresh context can be obtained, its same-context fallback with the concrete reason disclosed to the author and recorded in the session note, and installed draft-baseline validator pass before publication/);
  assert.match(baselineGate, /evaluates the baseline against the manuscript, rather than the manuscript against the baseline/);
  assert.match(baselineGate, /Every final assertion ID has exactly one review row/);
  assert.match(baselineGate, /every move ID occurs in its named destination/);
  assert.match(baselineGate, /cited manuscript path and line that directly supports it/);
  assert.match(baselineGate, /Relative-time and event-order expressions in the manuscript's language/);
  assert.match(baselineGate, /`yesterday`, `today`, `arrival`, `check-in`, and their equivalents/);
  assert.match(baselineGate, /Premise, timeline, and other observed statements do not contradict one another/);
  assert.match(baselineGate, /corrected or moved to `Inferred from the text` or `Unknown or unwritten` before publication/);
  assert.match(authoringContract, /Cite the supporting manuscript path and line for every assertion\./);
  assert.match(authoringContract, /Narrative-function judgments/);
  assert.match(authoringContract, /`first turning point`, `climax`, or character-arc trajectory/);
  assert.match(authoringContract, /can remain observed with a supporting citation/);
  assert.match(baselineGate, /at least one review row and an explicit `path:line` citation on every final Observed assertion/);
  assert.match(template, /^- Status: proposed$/m);
  assert.doesNotMatch(template, /Author confirmation and revision history/);

  assert.match(template, /\| Assertion ID \| Drafted observed assertion \|/);
  assert.match(template, /\| Moved assertion ID \| Interpretation \|/);
  assert.match(template, /\| Moved assertion ID \| Topic \|/);
  assert.match(template, /^## Source-fidelity review$/m);
  assert.doesNotMatch(template, /source paths where useful/);
  assert.match(template, /^### Chapter order and manuscript events$/m);
  assert.doesNotMatch(template, /^### Chapter order and current turning points$/m);
  for (const paragraphStart of [
    "Record only facts directly established by the current manuscript.",
    "In both `Inferred from the text` and `Unknown or unwritten`, use the original `O-NNN` as `Moved assertion ID` for an assertion moved from `Observed in the text`, and use `—` for an entry drafted directly in that table",
    "After drafting the complete proposal and before publication,",
    "File counts, scope membership, and hashes are intake metadata",
    "Directly established events and changes in a character's stated feelings",
  ]) {
    assert.ok(baselineSection.includes(paragraphStart), `Missing migrated authoring paragraph: ${paragraphStart}`);
    assert.ok(!template.includes(paragraphStart), `Template retains authoring prose: ${paragraphStart}`);
  }
  assert.ok(validationRef.includes("Run the installed draft-baseline validator with `--project-root`"));
  assert.ok(!template.includes("Run the installed draft-baseline validator with `--project-root`"));
  assert.doesNotMatch(template, /fresh-context|same-context|read-only subagent/);
});

test("setup and routine navigation keep operational history listings bounded", async () => {
  const [setup, existingSetup, newSetup, readOperations, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);

  const preflightSteps = [
    "node <setup-skill-root>/scripts/setup-report.mjs begin --project-root <project-root> --json",
    "node <setup-skill-root>/scripts/setup-report.mjs capture --report-store <report-store> --kind doctor -- --require-sibling author-project",
    "Select exactly one branch after this check using `project_branch`",
  ];
  let previousStep = -1;
  for (const step of preflightSteps) {
    const index = setup.indexOf(step);
    assert.ok(index > previousStep, `Setup preflight step missing or out of order: ${step}`);
    previousStep = index;
  }
  assert.match(setup, /Resolve `<setup-skill-root>` directly and use only this procedure's commands and linked files for installation-payload discovery, navigation, and verification; do not enumerate skill or payload directories\./);
  assert.match(existingSetup, /For an existing v3\.1 manifest, run `node <setup-skill-root>\/scripts\/setup-report\.mjs capture --report-store <report-store> --kind initialize -- --project-root <project-root>` for the bounded projection/);
  assert.match(setup, /Leave payload verification to doctor\/check and treat `assets\/payload-manifest\.json` as their machine-readable input\. Read the toolkit version from the captured doctor\/check JSON when needed\./);
  assert.doesNotMatch(setup, /print `payload-manifest\.json`/);
  assert.doesNotMatch(setup, /inspect-root\.mjs/);
  assert.match(newSetup, /at most 12 candidate manuscript paths with an omitted count/);
  assert.match(newSetup, /recursive historical regular-file counts without historical artifact paths/);
  assert.match(newSetup, /Run `node <setup-skill-root>\/scripts\/inspect-root\.mjs --project-root <project-root> --json`/);
  assert.match(newSetup, /adding `--language-sample` when the author has not supplied a language/);
  assert.match(newSetup, /Without `--language-sample`, discovery reads no file contents/);
  assert.match(newSetup, /Use its entry-file results directly rather than pre-reading those files/);
  assert.match(newSetup, /do not enumerate historical artifact trees/);
  assert.doesNotMatch(existingSetup, /inspect-root\.mjs/);

  const navigationRule = /For routine navigation, use `PROJECT_STATE\.md` pointers, targeted artifact reads, or aggregate counts rather than emitting complete file listings of the registered session or backup directories\./;
  assert.match(readOperations, navigationRule);
  assert.match(readOperations, /Cache generation may scan those directories internally without emitting the list/);
  assert.match(readme, /Routine navigation uses its\s+pointers, targeted artifact reads, or aggregate counts/);
  assert.match(readme, /complete\s+file listings of the registered session or backup directories/);
  assert.match(zhReadme, /常规导航使用缓存指针, 按需读取目标产物或计数/);
  assert.match(zhReadme, /不输出已登记会话或备份目录的完整文件清单/);

  for (const skill of ["write-fiction", "revise-fiction", "revise-draft", "revise-increment", "revise-request"]) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    assert.match(text, navigationRule, skill);
  }
});

test("existing-project setup uses bounded inspection references and a categorized summary", async () => {
  const [project, setup, existingSetup, readOperations, operations, state, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);

  assert.match(project, /For `validate`, read only \[Read and validate\]\(references\/read-operations\.md#read-and-validate\)/);
  assert.match(project, /For `read`, `status`, `check --full`, `check --digest`, `status --digest`, and `check-index`, read \[`references\/read-operations\.md`\]/);
  assert.match(project, /Setup owns new-project registration through `<setup-skill-root>\/scripts\/scaffold-project\.mjs`/);
  assert.match(project, /### Operation reference routes/);
  assert.doesNotMatch(project, /For every record or write operation, read \[`references\/operations\.md`\]/);
  assert.doesNotMatch(project, /For every operation, read \[`references\/operations\.md`\]/);
  assert.match(existingSetup, /Once initialization's manifest-schema check passes, perform step 3's entry-file replacement even if later project-state validation fails/);
  assert.match(existingSetup, /Initialization exits 3 for this schema-valid project-validation failure/);
  assert.match(existingSetup, /exit 3 does not make project validation successful/);
  assert.match(setup, /existing-project branch explicitly handles exit 3 after an accepted v3\.1 schema/);
  assert.match(existingSetup, /Report a validation failure as a project-state blocker and a requested execution-gate failure as a blocker for evidence-dependent operations/);
  assert.match(existingSetup, /neither changes a passing installation into an installation failure/);
  assert.match(existingSetup, /unsupported or schema-invalid manifest still stops before entry-file replacement/);
  assert.match(existingSetup, /perform step 3's entry-file replacement even if later project-state validation fails/);
  assert.match(existingSetup, /doctor`, initialize, entry-file repair, and one diagnostic check/);
  assert.match(setup, /final installation and project-state verification/);
  assert.doesNotMatch(setup, /then the final doctor|Rerun the same doctor command/);
  assert.match(setup, /setup-report\.mjs capture --report-store <report-store> --kind check -- --project-root <project-root> --diagnose/);
  assert.match(existingSetup, /without rerunning preflight/);
  assert.doesNotMatch(existingSetup, /run preflight again/);
  assert.match(existingSetup, /add `--scope-id <current-scope-id> --require-execution` to that same final diagnostic call/);
  assert.match(existingSetup, /otherwise retain the ordinary form/);
  assert.match(existingSetup, /final diagnostic check in step 2 has already requested the strict execution gate/);
  assert.match(setup, /adding the selected branch's strict-execution options to this same call when applicable/);
  assert.match(setup, /without repeating doctor or preflight/);
  assert.match(existingSetup, /standalone `validate\.mjs` only when a validation failure requires its complete diagnostics/);
  assert.match(existingSetup, /endpoints do not imply a contiguous ID range/);
  assert.match(existingSetup, /default ordinary status uses the current scope ID/);
  assert.match(existingSetup, /outside setup, prefer the text summary for status gates, add `--json` only for structured results, and add `--details` only when individual unverified approvals are needed\./);
  assert.match(readOperations, /Prefer the bounded text output for status gates; add `--json` for structured results and `--details` only when complete failed checks or individual unverified approvals are needed\./);
  for (const heading of ["Installation payload", "Project entry files", "Manuscript scope", "Execution evidence"]) {
    assert.match(setup, new RegExp(`\\*\\*${heading}\\*\\*`));
  }
  for (const status of ["Installation", "Project state", "Strategy gate"]) {
    assert.match(setup, new RegExp(`\\*\\*${status}\\*\\*`));
  }
  assert.match(setup, /A project-state or strategy-gate failure does not change that installation result/);
  assert.match(setup, /failed requested gates as blockers for evidence-dependent operations/);
  assert.match(setup, /Mechanical execution evidence remains distinct from operation completion and current-draft revision convergence/);
  assert.match(setup, /includes recorded scope hashes and validation/);
  assert.match(setup, /a reusable cache adds no detail and no recorded route/);
  assert.match(setup, /every non-reusable navigation-cache result/);
  assert.match(setup, /setup-report\.mjs render --report-store <report-store>/);
  const setupFinalCheck = setup.indexOf("node <setup-skill-root>/scripts/setup-report.mjs capture --report-store <report-store> --kind check -- --project-root <project-root> --diagnose --summary");
  const setupRender = setup.indexOf("node <setup-skill-root>/scripts/setup-report.mjs render --report-store <report-store>");
  assert.ok(setupFinalCheck >= 0 && setupFinalCheck < setupRender, "Setup renders after the diagnostic check");
  assert.match(setup, /Proceed directly to rendering once the final check is captured, even on a reported project or gate failure/);
  assert.match(setup, /Keep progress to material changes or delays.*cause, affected work and recovery step.*technical details only on request or as needed for recovery/);
  assert.match(setup, /End with the result or the current choice, without repeating progress or appending a command log/);
  assert.match(setup, /Keep the full rendered report as internal evidence in this session/);
  assert.match(setup, /Show the full report verbatim only on request, preserving its language, order, headings, fields, status values and explanations/);
  assert.match(setup, /If rendering fails, clean up the report store, report the error, and stop/);
  assert.doesNotMatch(setup, /author-visible progress message|author-facing response consists of the rendered report verbatim/);
  assert.match(readme, /full setup report includes\s+every non-reusable navigation-cache state/);
  assert.match(zhReadme, /完整的 setup 报告包含所有非可复用的导航缓存状态/);
  assert.match(readme, /full report\s+as internal evidence and shows it verbatim on request/);
  assert.match(zhReadme, /完整报告作为内部证据，按要求原样展示/);
  assert.match(readme, /By default, setup gives a\s+brief result and the applicable entry/);
  assert.match(zhReadme, /setup 默认简短说明结果和适用入口/);

  for (const command of ["--kind initialize", "doctor\\.mjs", "read\\.mjs --project-root", "preflight\\.mjs --project-root", "validate\\.mjs --manifest", "status\\.mjs --manifest", "writes\\.mjs check-index --manifest", "--explain", "--scope-id", "--require-execution", "--digest", "--diagnose", "project-digest\\.mjs --project-root"]) {
    assert.match(readOperations, new RegExp(command));
  }
  assert.match(readOperations, /operation-specific evidence, evidence reuse, and current-draft revision convergence/);
  assert.match(readOperations, /shares the validation and status implementation with the individual CLIs/);
  assert.match(readOperations, /A project-entry mismatch does not stop project inspection, but exits 1 and prevents digest generation/);
  assert.match(readOperations, /entry-file repair follows an accepted v3\.1 schema even when later project-state validation fails/);
  assert.match(readOperations, /Unsupported or schema-invalid manifests create nothing/);
  assert.match(readOperations, /ordinary preflight leaves unverified approvals nonblocking/);
  assert.match(readOperations, /restores missing registered directories/);
  assert.match(readOperations, /creates only a missing `<paths\.backups>\/index\.json`/);
  assert.doesNotMatch(readOperations, /## Backup and creation commit|## Record execution|## Restore/);
  assert.match(operations, /\[Digest\]\(read-operations\.md#digest\)/);
  assert.match(project, /\| `scaffold-report` \|/);
  assert.match(operations, /## Scaffold report/);
  assert.match(operations, /scaffold-report\.mjs --manifest/);
  assert.match(operations, /\[Report envelope\]\(\.\.\/\.\.\/revise-fiction\/references\/state-and-findings\.md#report-envelope\)/);
  assert.match(operations, /--preset <stage> --scope-id <scope-id>/);
  assert.match(state, /body file supplies human-readable context and its `Language coverage` section without fenced code blocks/);
  assert.match(state, /CLI appends exactly one fenced `json` block/);
  assert.match(state, /The CLI supplies `findings: \[\]` when that field is omitted/);
  assert.match(state, /additional non-scope `inputs`/);
  assert.match(project, /\| `coverage-index` \|/);
  assert.match(operations, /## Coverage index/);
  assert.match(operations, /coverage-index\.mjs --manifest/);
  assert.match(operations, /"operation": "prose"/);
  assert.match(project, /\| `review-brief` \|/);
  assert.match(operations, /## Review brief/);
  assert.match(operations, /review-brief\.mjs --project-root/);
  assert.match(operations, /The default `<paths\.reports>\/review_brief\.md` is not a navigation-cache input: the cache's latest-report selection excludes that path, and its finding counts come from the tracker\./);
  assert.match(operations, /Regenerating the brief at its default path therefore needs no additional Digest refresh; the single refresh after the logical shared-state operation that changed the tracker still applies\./);
  assert.match(operations, /reconcile-executions/);
  assert.match(operations, /including create-only batches/);
  assert.match(readOperations, /check\.mjs/);
  assert.match(readme, /installation payload, project entry files, manuscript scope, and execution\s+evidence/);
  assert.match(zhReadme, /安装载荷、项目入口文件、稿件范围、执行证据/);
  assert.match(readme, /Three independent `Installation`, `Project state`, and `Strategy gate` states/);
  assert.match(zhReadme, /`Installation`、`Project state`、`Strategy gate` 三项独立状态/);
});

test("author-project routes operations to targeted reference sections", async () => {
  const [project, operations, readOperations] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
  ]);
  const routes = project.split("### Operation reference routes")[1]?.split("## Invocation boundary")[0];
  assert.ok(routes);
  assert.match(routes, /read the \[opening project-operation rules\].*and the linked sections/);
  assert.match(routes, /--preamble.*repeated `--section`.*even when noncontiguous/);
  assert.match(routes, /Follow an active strategy's explicit bounded route/);
  assert.match(routes, /Do not read unrelated operation sections during bounded reads/);
  assert.match(routes, /\[Digest\]\(references\/read-operations\.md#digest\)/);
  assert.match(readOperations, /^### Digest$/m);

  const operationNames = [
    "next-finding-id",
    "review-matches",
    "record-findings",
    "decide",
    "decide-batch",
    "scaffold-report",
    "coverage-index",
    "evidence-retention",
    "review-brief",
    "set-pending",
    "record-scope",
    "record-approval",
    "record-backup",
    "complete-write",
    "record-execution",
    "reconcile-executions",
    "record-restore",
  ];
  for (const operation of operationNames) {
    assert.ok(routes.includes(`\`${operation}\``), `Missing reference route for ${operation}`);
  }

  const headings = new Set(
    [...operations.matchAll(/^#{1,6} (.+)$/gm)].map((match) =>
      match[1].toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")
    ),
  );
  for (const match of project.matchAll(/references\/operations\.md#([a-z0-9-]+)/g)) {
    assert.ok(headings.has(match[1]), `Missing operations.md heading for #${match[1]}`);
  }

  const completeWriteRoute = routes.split("\n").find((line) => line.startsWith("| `complete-write` |"));
  assert.ok(completeWriteRoute);
  for (const anchor of ["shared-scope-and-evidence", "tracker-and-approvals", "backup-and-creation-commit", "complete-write"]) {
    assert.ok(completeWriteRoute.includes(`#${anchor}`), `Complete write must read #${anchor}`);
  }

  const recordApprovalRoute = routes.split("\n").find((line) => line.startsWith("| `record-approval` |"));
  assert.ok(recordApprovalRoute);
  assert.match(recordApprovalRoute, /#paths-and-manifest-identity/);
  assert.match(recordApprovalRoute, /#tracker-and-approvals/);
  assert.match(project, /\| `record-approval` \|/);
  assert.match(project, /`writes\.mjs` for approval recording, backups, manuscript publication/);

  const findingAllocation = operations.split("## Finding allocation and ingestion\n")[1]?.split("\n## ")[0];
  const findingDecisions = operations.split("## Recording finding decisions\n")[1]?.split("\n## ")[0];
  const trackerAndApprovals = operations.split("## Tracker and approvals\n")[1]?.split("\n## ")[0];
  const completeWriteSection = operations.split("## Complete write\n")[1]?.split("\n## ")[0];
  const executionRecoverySection = operations.split("## Execution recovery and reconciliation\n")[1]?.split("\n## ")[0];
  assert.ok(findingAllocation);
  assert.ok(findingDecisions);
  assert.doesNotMatch(operations, /^## Finding records and audit runs$/m);
  assert.ok(trackerAndApprovals);
  assert.ok(completeWriteSection);
  assert.ok(executionRecoverySection);
  assert.match(findingAllocation, /next-finding-id/);
  assert.match(findingAllocation, /record-findings/);
  assert.match(findingAllocation, /Audit runs/);
  assert.doesNotMatch(findingAllocation, /findings\.mjs decide/);
  assert.match(findingDecisions, /findings\.mjs decide-batch .*--preview-stale.*--finding-id.*previous_reasons/);
  assert.match(operations, /review-matches .*--summary[\s\S]*?--source-id ID.*observed_issues/);
  assert.match(project, /\| `inspect` .*read-operations\.md#inspect-findings/);
  assert.match(readOperations, /## Inspect findings[\s\S]*findings\.mjs inspect .*--finding-id .*--finding-id[\s\S]*--status .*--stage .*--path/);
  assert.match(operations, /New IDs require .*omitted_count: 0.*comparisons.*compare_if_new/);
  assert.doesNotMatch(findingDecisions, /next-finding-id|record-findings/);
  assert.doesNotMatch(trackerAndApprovals, /next-finding-id|record-findings|Audit runs/);
  assert.match(trackerAndApprovals, /append one row to the `## Approvals` table in the tracker registered through `paths\.audit_tracker`/);
  assert.doesNotMatch(trackerAndApprovals, /there is no `record-approval` CLI/);
  assert.match(trackerAndApprovals, /writes\.mjs record-approval --manifest/);
  assert.match(trackerAndApprovals, /--supersede/);
  assert.match(trackerAndApprovals, /record the approved per-file `action` and `input_sha256` in `Reason` so they match the subsequent batch exactly/);
  assert.ok(trackerAndApprovals.includes("| EDIT-001 | edit | chapter-revision | scope-001 | `manuscript/1.md` | approved | Author approved the exact chapter edit; action=modify; input_sha256=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef. | 2026-12-09T00:00:00Z |"));
  assert.ok(trackerAndApprovals.includes("escape a literal `|` as `\\|`"));
  assert.match(trackerAndApprovals, /one more backtick than the path's longest backtick run/);
  assert.match(trackerAndApprovals, /When a path starts or ends with a backtick, pad both inner edges of the code span with one space\./);
  assert.match(trackerAndApprovals, /An edit approval remains `approved` after its batch runs\. Its post-write execution receipt proves completion/);
  assert.match(completeWriteSection, /`content_file` instead of `content` with an optional `output_sha256`/);
  assert.match(completeWriteSection, /\[--verify\]/);
  assert.match(completeWriteSection, /already verifies each published file's output SHA-256 on write, so no separate post-write `shasum` probe is needed/);
  assert.match(completeWriteSection, /\[Execution recovery and reconciliation\]\(#execution-recovery-and-reconciliation\)/);
  assert.doesNotMatch(completeWriteSection, /writes\.mjs record-execution|writes\.mjs reconcile-executions/);
  assert.match(executionRecoverySection, /writes\.mjs record-execution/);
  assert.match(executionRecoverySection, /writes\.mjs reconcile-executions/);
  const executionRecoveryRoute = routes.split("\n").find((line) => line.startsWith("| `record-execution`, `reconcile-executions` |"));
  assert.ok(executionRecoveryRoute);
  assert.match(executionRecoveryRoute, /#execution-recovery-and-reconciliation/);
  assert.doesNotMatch(executionRecoveryRoute, /#complete-write/);
  for (const operation of ["next-finding-id", "record-findings"]) {
    const route = routes.split("\n").find((line) => line.startsWith(`| \`${operation}\` |`));
    assert.ok(route);
    assert.match(route, /#finding-allocation-and-ingestion/);
    assert.doesNotMatch(route, /#tracker-and-approvals|#recording-finding-decisions/);
  }
  const decideRoute = routes.split("\n").find((line) => line.startsWith("| `decide`, `decide-batch` |"));
  assert.ok(decideRoute);
  assert.match(decideRoute, /#recording-finding-decisions/);
  assert.match(decideRoute, /#review-brief/);
  assert.doesNotMatch(decideRoute, /#finding-allocation-and-ingestion|#tracker-and-approvals/);
});

test("setup discloses only the selected project branch", async () => {
  const [setup, existingSetup, newSetup] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"), "utf8"),
  ]);
  const setupSteps = setup.match(/^\d+\. .+$/gm) ?? [];
  assert.equal(setupSteps.length, 4);
  assert.match(setup, /using `project_branch`: when it is `existing`, read only \[Existing project\]\(assets\/setup\/existing-project\.md\); when it is `new`, read only \[New project\]\(assets\/setup\/new-project\.md\)/);
  assert.doesNotMatch(setup, /author-project\/references\/operations\.md|read-operations\.md/);
  assert.doesNotMatch(existingSetup, /author-project\/SKILL\.md|author-project\/references\/|read-operations\.md/);
  assert.doesNotMatch(newSetup, /author-project\/SKILL\.md|author-project\/references\//);
  assert.doesNotMatch(newSetup, /--author-project-root/);
  assert.match(newSetup, /Register the detected or author-supplied language directly/);
  assert.match(newSetup, /only when exactly one unomitted candidate exists/);
  assert.match(newSetup, /lexicographically first direct manuscript file with strict UTF-8 decoding and at most 300 Unicode code points without reading the whole manuscript/);
  assert.match(newSetup, /A non-unique or empty candidate selection returns no text; invalid UTF-8 is an explicit file-path error/);
  assert.match(newSetup, /use `zh-Hans` for Simplified Chinese and `zh-Hant` for Traditional Chinese/);
  assert.match(newSetup, /use `zh` when Chinese is clear but no single script is established/);
  assert.match(newSetup, /Do not infer a regional tag such as `zh-CN` from a sample/);
  assert.match(newSetup, /Use `und` for mixed-language or otherwise inconclusive text/);
  assert.match(newSetup, /built-in project validation gates the new manifest and skeleton files before entry-file installation/);
  assert.match(newSetup, /That check deliberately repeats project validation/);
  assert.doesNotMatch(newSetup, /--skip-doctor/);
  assert.doesNotMatch(newSetup, /existing-project\.md/);
});

test("new-project setup defines every strategy-entry status", async () => {
  const [setup, newSetup] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"), "utf8"),
  ]);

  assert.match(setup, /for `write-fiction`, `revise-fiction`, `revise-request`, and `revise-increment`, apply the selected branch's routing rules for their required scopes and current-draft revision convergence/);
  assert.match(newSetup, /Do not infer a full-manuscript base scope for `write-fiction`, `revise-fiction`, or `revise-request`, or a previous scope for `revise-increment`/);
  assert.match(newSetup, /If the author requests a blocked entry, explain the missing base scope or previous scope/);
  assert.match(newSetup, /Only for a requested comparison of all five entries, include a status column and mark every row as follows/);
  assert.match(newSetup, /Mark `write-fiction`, `revise-fiction`, `revise-request`, and `revise-increment` as `not currently eligible`, keeping that status in each row rather than only in surrounding prose/);
  assert.match(newSetup, /When existing manuscript is registered, mark `revise-draft` as `available` to establish the initial full-manuscript revision scope and reach current-draft revision convergence; otherwise, mark it as `not currently eligible`/);
  assert.match(newSetup, /`available` describes entry routing only and does not satisfy any operation's evidence gates/);
  assert.match(newSetup, /Do not present `final-review` as currently eligible from new-project setup/);
  assert.match(newSetup, /offer `revise-draft` to establish the full-manuscript base scope and reach current-draft revision convergence/);
  assert.match(newSetup, /For a project without manuscript, explain that no shared strategy is currently eligible and offer standalone `fiction-workshop` for initial drafting/);
  assert.match(newSetup, /Manuscript file count alone establishes neither a full-manuscript scope nor current-draft revision convergence/);
});

test("convergence gates run strict execution checks without gating ordinary inspection", async () => {
  const [setup, existingSetup, project, readOperations, state, increment, request, handoff, readme, zhReadme] =
    await Promise.all([
      readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
      readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
      readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
      readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/revise-request/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/author-handoff/SKILL.md"), "utf8"),
      readFile(path.join(root, "README.md"), "utf8"),
      readFile(path.join(root, "README.zh-CN.md"), "utf8"),
    ]);

  assert.match(project, /add `--scope-id <target-scope-id> --require-execution` for a current-draft revision convergence or previous\/base-scope execution gate/);
  assert.match(existingSetup, /default ordinary status uses the current scope ID/);
  assert.match(existingSetup, /Before relying on a recorded current-draft revision convergence statement/);
  assert.match(existingSetup, /a project-validation failure prevents the later status and execution-gate stages/);
  assert.match(existingSetup, /Apply the other conditions in \[Current-draft revision convergence\]\(\.\.\/\.\.\/\.\.\/revise-fiction\/references\/state-and-findings\.md#current-draft-revision-convergence\)/);
  assert.match(existingSetup, /does not block ordinary setup, a current-scope review, or unrelated read-only work/);
  assert.match(existingSetup, /When project validation passes and the bounded projection returns a proposed current scope with no pending action or with a same-scope `intake` pending action/);
  assert.match(existingSetup, /mark `revise-draft` as `available` to complete or resume that recorded scope-confirmation gate/);
  assert.match(existingSetup, /a confirmed scope is not an entry precondition for this branch/);
  assert.match(existingSetup, /`available` describes entry routing only and does not satisfy any operation's evidence gates/);
  assert.match(existingSetup, /When project validation passes and the bounded projection returns a confirmed current scope with a pending action for that same scope ID whose operation is one of the `revise-draft` current-draft sequence operations/);
  assert.match(existingSetup, /mark `revise-draft` as `available` to recheck that work/);
  assert.match(existingSetup, /excludes creation operations and other scopes.*neither the strategy nor permission to proceed/);
  assert.match(existingSetup, /revalidates inputs, evidence and author decisions.*resumes the first unfinished authorized step/);
  assert.match(existingSetup, /legacy `draft-baseline` confirmation or publication prompts, routine finding queues and next-operation waits as historical pointers/);
  const draft = await readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8");
  const codeSpans = (text) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
  assert.deepEqual(
    codeSpans(existingSetup.match(/`revise-draft` current-draft sequence operations \(([^)]*)\)/)[1]),
    codeSpans(draft.match(/The current-draft sequence is ([^.]+)\./)[1]),
    "Setup's confirmed-scope route must enumerate the revise-draft current-draft sequence exactly",
  );
  assert.doesNotMatch(setup, /evidence-blocked|legacy-unverified/);

  for (const text of [readOperations, state]) {
    assert.match(text, /determines or claims (?:current-draft revision convergence|this state)/);
    assert.match(text, /`blocked`/);
    assert.match(text, /preserved post-write evidence/);
    assert.match(text, /execution_recovery|execution recovery audit/);
    assert.match(text, /reconcilable_count|Zero reconcilable approvals/);
    assert.match(text, /end recovery/);
    assert.doesNotMatch(text, /evidence-blocked|legacy-unverified/);
  }
  assert.match(state, /previous scope ID before entering `revise-increment`/);
  assert.match(state, /base scope ID before entering `write-fiction`, `revise-fiction`, or `revise-request`/);
  assert.match(state, /own approved changes may stale its verified previous or base scope/);
  for (const text of [increment, request]) {
    assert.match(text, /`--require-execution`/);
    assert.match(text, /recorded statement of that state does not replace this check/);
    assert.match(text, /Record the affected operation as `blocked`/i);
  }
  assert.match(handoff, /ordinary `status`, passing the current scope ID through `--scope-id`/);
  assert.match(handoff, /Treat recorded statements of current-draft revision convergence as historical/);
  assert.match(readme, /A recorded statement of that state or a\s+current-scope-review pending action does not replace that check/);
  assert.match(zhReadme, /已记录的该状态声明或 `current-scope-review` 待处理操作不能替代该检查/);
  assert.match(readme, /unsupported unverified approvals/);
  assert.match(zhReadme, /无可用证据的未核对批准数/);
});

test("creation and whole-book revision require a converged full-manuscript base scope", async () => {
  const [write, fiction, writeGates, fictionGates, ask, handoff, terminology] = await Promise.all([
    readFile(path.join(root, "skills/write-fiction/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/write-fiction/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-handoff/SKILL.md"), "utf8"),
    readFile(path.join(root, "references/terminology.md"), "utf8"),
  ]);

  for (const text of [write, fiction]) {
    assert.match(text, /inventory the complete manuscript and verify that the confirmed base scope is a full-manuscript scope that has reached/);
    assert.match(text, /Run `author-project status` with the base scope ID and `--require-execution`/);
    assert.match(text, /a recorded statement of that state does not replace this check/);
    assert.match(text, /Open findings, missing or stale required coverage, unverified approvals, and scope or hash mismatches prevent entry/);
    assert.match(text, /Show `revise-increment` when creation or import grew the scope; otherwise show `revise-draft`/);
    assert.match(text, /Treat its verified base scope as historical evidence/);
    assert.match(text, /without reopening the entry gate/);
    assert.match(text, /If no active .+ with a verified base scope can be established, apply the/);
  }
  assert.match(writeGates, /Another new creation batch must satisfy the full-manuscript base-scope entry gate again/);
  assert.match(writeGates, /an active batch retains its verified base scope as historical evidence/i);
  assert.match(fictionGates, /A new revision has satisfied the full-manuscript base-scope entry gate/);
  assert.match(fictionGates, /an active revision retains its verified base scope as historical evidence/i);
  assert.match(ask, /Apply the selected strategy's complete entry gate before recommending `write-fiction` for a new creation batch, `revise-fiction` for a new full-book revision, or `revise-request`/);
  assert.match(ask, /Use standalone `fiction-workshop` for initial drafting from scratch before a shared full-manuscript base scope exists/);
  assert.match(handoff, /when a handoff recommends `write-fiction`, `revise-fiction`, `revise-request`, or `revise-increment`/);
  assert.match(terminology, /For `write-fiction`, `revise-fiction`, and `revise-request`, the full-manuscript scope verified as having reached current-draft revision convergence/);
});

test("unrecoverable execution evidence ends at an author decision without waiving gates", async () => {
  const [draftGates, state, readOperations, operations, existingSetup] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/existing-project.md"), "utf8"),
  ]);
  for (const text of [draftGates, state]) {
    assert.match(text, /zero reconcilable approvals|it is zero and unverified approvals remain/i);
    assert.match(text, /end recovery/);
    assert.match(text, /not established/);
    assert.match(text, /new scope|A new scope/);
  }
  assert.match(readOperations, /never appends receipts, changes approvals, opens the backup gate, or writes files/);
  assert.match(operations, /do not loop reconciliation or bypass the backup gate/);
  assert.match(existingSetup, /not as a promise that rerunning revision will repair missing evidence/);
});

test("shared state references use task-based reading", async () => {
  const [state, reporting, instructions, review, ...strategies] = await Promise.all([
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "references/workflow-reporting.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "skills/author-review/SKILL.md"), "utf8"),
    ...["write-fiction", "revise-fiction", "revise-draft", "revise-increment", "revise-request"].map((skill) =>
      readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8")
    ),
  ]);

  assert.match(state, /^## Task-based reading$/m);
  for (const task of ["Writing a report", "Changing finding status", "Changing approval status", "Propagating stale evidence", "Recording a stopping point"]) {
    assert.ok(state.includes(`| ${task} |`), `Missing state-reading route for ${task}`);
  }
  assert.match(reporting, /follow the applicable `Task-based reading` route/);
  assert.match(instructions, /Follow the active strategy's startup check, bounded reading routes, and stable operation gates/);
  assert.doesNotMatch(instructions, /markdown-sections\.mjs/);
  assert.match(state, /--preamble.*repeated `--section`.*even when noncontiguous/);
  assert.match(state, /Follow an active strategy's explicit bounded route/);
  assert.match(review, /state-and-findings\.md#report-envelope/);
  assert.match(review, /state-and-findings\.md#finding-identity-across-reruns/);

  const markdownExamples = [...state.matchAll(/^ {0,3}```md\n([\s\S]*?)^ {0,3}```/gm)];
  assert.equal(markdownExamples.length, 1);
  assert.match(markdownExamples[0][1], /# Review Brief/);
  for (const example of markdownExamples) {
    assert.doesNotMatch(example[1], /^#{1,6} /m);
  }

  const headings = new Set(
    [...state.matchAll(/^#{1,6} (.+)$/gm)].map((match) =>
      match[1].toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")
    ),
  );
  for (const match of state.matchAll(/\]\(#([a-z0-9-]+)\)/g)) {
    assert.ok(headings.has(match[1]), `Missing state-and-findings.md heading for #${match[1]}`);
  }
  for (const strategy of strategies) {
    assert.match(strategy, /Follow \[Task-based reading\]\([^\n]*state-and-findings\.md#task-based-reading\)/);
    assert.doesNotMatch(strategy, /Before writing any report or changing finding or approval status/);
  }
  for (const match of [state, ...strategies, review].join("\n").matchAll(/state-and-findings\.md#([a-z0-9-]+)/g)) {
    assert.ok(headings.has(match[1]), `Missing state-and-findings.md heading for #${match[1]}`);
  }
});

test("report routes expose required finding fields and link separate valid scaffold examples", async () => {
  const setupRoot = path.join(root, "skills/setup-author-toolkit");
  const file = path.join(root, "skills/revise-fiction/references/report-examples.md");
  const schema = JSON.parse(await readFile(path.join(root, "references/finding-schema-v2.json"), "utf8"));
  for (const name of ["first-scope-after-cont", "first-scope-after-new", "diagnostics-new"]) {
    const route = await readMarkdownRoute({ route: `revise-draft:${name}`, setupRoot });
    const envelope = route.split("## Report envelope\n")[1]?.split("\n## ")[0];
    assert.ok(envelope?.includes(`[Report input examples](${file})`), name);
    assert.doesNotMatch(envelope, /```/);
    for (const field of schema.required) assert.ok(envelope.includes(`\`${field}\``), field);
  }
  const examples = await readFile(file, "utf8");
  const body = examples.match(/```md\n([\s\S]*?)```/)[1];
  const [input, finding] = [...examples.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
  const manifest = JSON.parse(await readFile(path.join(root, "examples/fiction-revision-en/.author-toolkit/project.json"), "utf8"));
  const envelope = applyReportPreset({ manifest, envelope: input, preset: "intake", scopeId: manifest.current_scope.scope_id });
  envelope.skill.version = (await frontmatter(input.skill.name)).match(/^version: (.+)$/m)[1];
  assert.deepEqual(scaffoldReport({ body, envelope }).envelope.findings, []);
  assert.equal(finding.id, "DIAG-001");
  assert.deepEqual(validateFindingV2(finding).errors, []);
});

test("workflow reporting pointers do not form a cycle", async () => {
  const reporting = await readFile(path.join(root, "references/workflow-reporting.md"), "utf8");
  const state = await readFile(
    path.join(root, "skills/revise-fiction/references/state-and-findings.md"),
    "utf8",
  );

  assert.match(reporting, /state-and-findings\.md/);
  assert.doesNotMatch(state, /workflow-reporting\.md/);
});

test("manuscript publication generates evidence and receipts in one transaction", async () => {
  const [project, operations, reporting, creation, ...strategies] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "references/workflow-reporting.md"), "utf8"),
    readFile(path.join(root, "skills/write-fiction/references/creation-state.md"), "utf8"),
    ...["revise-fiction", "revise-draft", "revise-increment", "revise-request"].map((skill) => readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8")),
  ]);
  assert.match(project, /`complete-write`/);
  assert.match(project, /`record-execution`.*interrupted or historical recovery/);
  assert.match(operations, /The writing skill supplies decided content but performs no manuscript-write counterpart/);
  assert.match(operations, /not one filesystem transaction/);
  assert.match(reporting, /the diagnostic skill does not write manuscript/);
  assert.match(reporting, /`complete-write` publishes the supplied content/);
  assert.match(creation, /Run `author-project` with `complete-write` and the journal path/);
  for (const text of strategies) {
    assert.match(text, /`complete-write`/);
    assert.doesNotMatch(text, /run `author-project` with `record-execution`/);
  }
});

test("revision strategies share one project and keep distinct evidence gates", async () => {
  const setup = await readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8");
  const fiction = await readFile(path.join(root, "skills/revise-fiction/SKILL.md"), "utf8");
  const draft = await readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8");
  const increment = await readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8");
  const draftGates = await readFile(
    path.join(root, "skills/revise-draft/references/stage-gates.md"),
    "utf8",
  );
  const fictionGates = await readFile(
    path.join(root, "skills/revise-fiction/references/stage-gates.md"),
    "utf8",
  );
  const state = await readFile(
    path.join(root, "skills/revise-fiction/references/state-and-findings.md"),
    "utf8",
  );
  const reporting = await readFile(path.join(root, "references/workflow-reporting.md"), "utf8");

  for (const text of [setup, fiction, draft, increment]) {
    assert.match(text, /\.author-toolkit\/project\.json/);
    assert.doesNotMatch(text, /\.author-toolkit\/revise-draft\//);
  }
  assert.match(
    fiction,
    /intake`, `story-bible`, `structure`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `final-review/,
  );
  for (const text of [draft, increment]) {
    assert.match(
      text,
      /intake`, `draft-baseline`, `diagnostics`, `characters`, `revision-plan`, `chapter-revision`, `prose`, `ai-cleanup`, and `current-scope-review/,
    );
  }
  assert.match(draftGates, /unknown future story is not a finding/i);
  const draftStartup = draft
    .split("3. Run `node <setup-skill-root>/scripts/check.mjs")[1]
    ?.split("4. On the first run for a new scope")[0];
  assert.ok(draftStartup);
  for (const field of ["schema_version", "language", "current_scope", "pending_action"]) {
    assert.ok(draftStartup.includes(`projection.${field}`), `Missing startup projection field: ${field}`);
  }
  assert.match(draftStartup, /satisfies step 1's schema-version check without rereading the manifest/);
  assert.match(draftStartup, /Use the author's stated language for subsequent author-visible progress and summaries, defaulting to `projection\.language` when no preference is stated/);
  assert.match(draftStartup, /preserve machine identifiers, enum values, and verbatim CLI output/);
  assert.match(draft, /Describe actual coverage by operation, distinguishing metadata inventory, language-only sampling, and semantic manuscript reading/);
  assert.match(draftStartup, /For a first new scope before confirmation, including an unchanged recorded confirmation gate, use this projection directly and skip `PROJECT_STATE\.md`/);
  assert.match(draftStartup, /Read `PROJECT_STATE\.md` first for every other branch/);
  assert.match(draftGates, /Unknown future turns and ending are valid entries/);
  assert.match(draftGates, /Reports list actual subchecks/);
  assert.match(fiction, /current-scope review does not satisfy final review/);

  for (const text of [fiction, draft, increment, fictionGates, draftGates]) {
    assert.match(text, /\[Author decision loop\]\(/);
  }
  assert.match(reporting, /caller follows the author decision loop.*#author-decision-loop/);
  assert.match(reporting, /#revalidating-stale-findings.*`stale` ID recurs or its history is unclear/);
  assert.match(state, /## Author decision loop/);
  assert.match(state, /creative choice, concrete manuscript candidate review, scope confirmation or change, or another explicit authorization/);
  assert.match(state, /ask one question with relevant evidence and tradeoffs/);
  assert.match(state, /discussion alone does not advance the queue or approve work/);
  assert.match(state, /explicitly request batch handling/);
  assert.match(state, /For batches, mention once before the options that the author can reply by ID with several decisions/);
  assert.match(state, /advance in the same turn.*Respect narrower requests and pauses.*End analysis-only work with results and gaps/);
  assert.match(draftGates, /independent drafts before publishing and ingesting findings/);
  assert.match(state, /Keep nonblocking unknowns labeled as unknown/);
  assert.match(state, /`pending_action\.reason`/);
  const draftGatesPreamble = draftGates.split("\n## Operation routing\n")[0];
  const firstScopeRoute = draftGates
    .split("## First scope before confirmation\n")[1]
    ?.split("\n## ")[0];
  const afterScopeConfirmation = draftGates
    .split("## First scope after confirmation\n")[1]
    ?.split("\n## ")[0];
  const firstScopePointer = draft.match(/^   - Before scope confirmation,.+$/m)?.[0];
  const afterScopeConfirmationPointer = draft.match(/^   - After explicit scope confirmation,.+$/m)?.[0];
  assert.ok(draftGatesPreamble);
  assert.match(draftGatesPreamble, /Bounded multi-section reading routes in this file take precedence over the shared reading tables/);
  assert.match(
    draftGatesPreamble,
    /`markdown-sections\.mjs --route` resolves source headers and relative cross-file Markdown links to installed paths; resolve any unlinked relative path from its block's `<!-- source: \.\.\. -->` directory\./,
  );
  assert.match(draftGatesPreamble, /markdown-sections\.mjs --route <route-name>/);
  assert.match(draftGatesPreamble, /--part list.*--part N.*truncation warnings/);
  assert.match(draftGatesPreamble, /markdown-sections\.mjs --file <resolved-path> \[--preamble\] \[--section <exact-heading>\]\.\.\./);
  assert.match(draftGatesPreamble, /Named routes omit `read-operations\.md#Digest` because stopping points create the session note, update `pending_action`, and refresh `PROJECT_STATE\.md` in one invocation via `set-pending\.mjs --session-note-stdin --digest` \(or `--session-note-file <path> \[--cleanup-inputs\] --digest`\)/);
  assert.match(draftGatesPreamble, /Within one `\/revise-draft` activation \(including same-chat author replies to `awaiting_author` gates\), a preamble or named section already read completely and still unchanged in context satisfies the same selection in a later bounded reading route/);
  assert.match(draftGatesPreamble, /an already-loaded branch route stays reusable across an in-branch approval reply without rerunning it/);
  assert.match(draftGatesPreamble, /Restarting `\/revise-draft`, resuming in a new session, or lacking those complete earlier reads in context is a new invocation and uses the branch's `-new` route/);
  assert.match(draftGatesPreamble, /This reuse does not cross invocations/);
  assert.match(draftGatesPreamble, /does not replace the startup `check`, current project-state inspection or `PROJECT_STATE\.md` navigation, proposal, scope, or input-hash verification, or runtime CLI validation/);
  assert.match(draft, /Defer callee loading until the startup check and branch selection below identify the applicable procedure\./);
  assert.match(draft, /Then read each needed callee's installed `SKILL\.md` and applicable references unless the selected procedure explicitly excludes an entry file\./);
  assert.match(draft, /Each first-scope route is the complete callee contract for its branch and excludes callee entry `SKILL\.md` files/);
  assert.ok(afterScopeConfirmationPointer);
  assert.match(afterScopeConfirmationPointer, /After explicit scope confirmation, in the same `\/revise-draft` activation \(including a same-chat author reply to the scope gate\) when the before-confirmation route remains complete and unchanged in context/);
  assert.match(afterScopeConfirmationPointer, /`node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:first-scope-after-cont`/);
  assert.match(afterScopeConfirmationPointer, /\[First scope same-invocation continuation\]\(references\/stage-gates\.md#first-scope-same-invocation-continuation\)/);
  assert.match(afterScopeConfirmationPointer, /Run that single-hop route command in the same turn; the call completes this step/);
  for (const [heading, anchor] of [
    ["Direct entry and skips", "direct-entry-and-skips"],
    ["Strategy switching and evidence reuse", "strategy-switching-and-evidence-reuse"],
    ["Unrecoverable execution evidence", "unrecoverable-execution-evidence"],
    ["Current-draft revision convergence and reports", "current-draft-revision-convergence-and-reports"],
  ]) {
    assert.ok(draft.includes(`[${heading}](references/stage-gates.md#${anchor})`), `Missing disclosed rule pointer: ${heading}`);
    assert.match(draftGates, new RegExp(`^## ${heading}$`, "m"));
  }
  assert.ok(firstScopeRoute);
  assert.ok(firstScopePointer);
  assert.match(firstScopePointer, /`node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:first-scope-before`/);
  assert.match(firstScopePointer, /\[First scope before confirmation\]\(references\/stage-gates\.md#first-scope-before-confirmation\)/);
  assert.match(firstScopePointer, /bounded reading route takes precedence over the shared reading tables/);
  assert.doesNotMatch(firstScopePointer, /operations\.md|state-and-findings\.md|1\. Intake/);
  const resumedScopeGate = draft
    .split("   - Resume an existing gate when")[1]
    ?.split("   - Before scope confirmation,")[0];
  assert.ok(resumedScopeGate);
  assert.match(resumedScopeGate, /`projection\.current_scope\.status` is `proposed`/);
  assert.match(resumedScopeGate, /operation `intake`, status `awaiting_author`, and the same `scope_id`/);
  assert.match(resumedScopeGate, /With no new author decision and no known missing session note, use the concise first scope prompt below for that exact record and stop after the successful startup check/);
  assert.match(resumedScopeGate, /do not rerun `intake-inventory`, `record-scope`, the session-note write, `set-pending`, or another navigation-cache refresh/);
  assert.match(resumedScopeGate, /When the author has just confirmed that exact record after restarting `\/revise-draft`, resuming in a new session, or otherwise lacking the complete before-confirmation route in context/);
  assert.match(resumedScopeGate, /`node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:first-scope-after-new`/);
  assert.match(resumedScopeGate, /\[First scope new invocation\]\(references\/stage-gates\.md#first-scope-new-invocation\)/);
  assert.match(resumedScopeGate, /Recover an interrupted proposal from its recorded state/);
  assert.match(resumedScopeGate, /complete only the missing session-note and `set-pending --digest` writes instead of repeating `intake-inventory` or `record-scope`/);
  assert.match(resumedScopeGate, /Use the prior stopping evidence to identify a missing session note/);
  assert.match(draftGatesPreamble, /without `--help`, directory listing, separate per-file extractions, heading searches, or line-range calculations/);
  assert.match(firstScopeRoute, /Apply the preamble's bounded reading route rules and run this single route command:/);
  assert.doesNotMatch(firstScopeRoute, /Within one invocation,|Pass each named section's exact target heading text|without `--help`, directory listing/);
  assert.doesNotMatch(firstScopeRoute, /#2-draft-baseline/);
  const deliveredFirstScopeCommands = [
    ...firstScopeRoute.matchAll(/^- `(node <setup-skill-root>\/scripts\/markdown-sections\.mjs [^`]+)`$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(deliveredFirstScopeCommands, [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:first-scope-before",
  ]);
  assert.match(firstScopeRoute, /Keep reads within the preambles and sections returned by this route/);
  assert.match(firstScopeRoute, /This route is the complete pre-confirmation reading procedure/);
  assert.match(firstScopeRoute, /`author-project` and `revise-fiction` supply only the shared reference sections returned by this route; their entry `SKILL\.md` files and other strategies are outside this procedure/);
  assert.doesNotMatch(firstScopeRoute, /once in full/);
  assert.ok(afterScopeConfirmation);
  const sameInvocationContinuation = afterScopeConfirmation
    .split("### First scope same-invocation continuation\n")[1]
    ?.split("\n### First scope new invocation\n")[0];
  const newInvocation = afterScopeConfirmation
    .split("### First scope new invocation\n")[1]
    ?.split("\n### Both routes\n")[0];
  const bothRoutes = afterScopeConfirmation.split("### Both routes\n")[1];
  assert.ok(sameInvocationContinuation);
  assert.ok(newInvocation);
  assert.ok(bothRoutes);
  assert.match(afterScopeConfirmation, /Apply the preamble's bounded reading route and same-invocation reuse rules\./);
  assert.doesNotMatch(afterScopeConfirmation, /Within one invocation,|Pass each named section's exact target heading text|without `--help`, directory listing/);
  assert.doesNotMatch(afterScopeConfirmation, /\[Tracker and approvals\]\(/);
  assert.match(bothRoutes, /Read the complete \[intake report template\]\(\.\.\/assets\/intake-report-template\.md\) and \[draft baseline template\]\(\.\.\/assets\/draft-baseline-template\.md\), including every template section; the bounded reference selections do not truncate either template\./);
  assert.match(bothRoutes, /Keep reads within the preambles and sections returned by the selected route/);
  assert.match(bothRoutes, /defer Diagnostics and unrelated operation sections to their own branches/);
  assert.match(bothRoutes, /explicit intake-only work, omit baseline preparation and stop after intake reporting/);
  assert.doesNotMatch(afterScopeConfirmation, /once in full/);
  assert.match(afterScopeConfirmation, /Same-invocation continuation requires that this `\/revise-draft` activation completed the before-confirmation route; otherwise follow \[First scope new invocation\]\(#first-scope-new-invocation\)\./);
  const deliveredSameInvocationCommands = [
    ...sameInvocationContinuation.matchAll(/^- `(node <setup-skill-root>\/scripts\/markdown-sections\.mjs [^`]+)`$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(deliveredSameInvocationCommands, [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:first-scope-after-cont",
  ]);
  assert.match(sameInvocationContinuation, /Run only this single incremental route command and reuse earlier complete, unchanged preambles and sections:/);
  assert.match(sameInvocationContinuation, /After this extraction, follow \[Both routes\]\(#both-routes\)\./);
  assert.doesNotMatch(sameInvocationContinuation, /--preamble|read-operations\.md/);
  const deliveredNewInvocationCommands = [
    ...newInvocation.matchAll(/^- `(node <setup-skill-root>\/scripts\/markdown-sections\.mjs [^`]+)`$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(deliveredNewInvocationCommands, [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:first-scope-after-new",
  ]);
  assert.match(newInvocation, /Run this single route command:/);
  assert.match(newInvocation, /After this extraction, follow \[Both routes\]\(#both-routes\)\./);

  const beforeScopeConfirmation = draft
    .split("   - Before asking for scope confirmation,")[1]
    ?.split("   - After explicit scope confirmation,")[0];
  assert.ok(beforeScopeConfirmation);
  assert.match(beforeScopeConfirmation, /record the proposed scope through `author-project` with `record-scope`/);
  assert.doesNotMatch(beforeScopeConfirmation, /baseline|draft-baseline/);
  assert.match(beforeScopeConfirmation, /Create the session note \(`Operation: intake`\), record the gate as `awaiting_author`, and refresh the navigation cache in one invocation through `set-pending` with `--operation intake`, `--session-note-stdin` \(or `--session-note-file <path> \[--cleanup-inputs\]`\), `--digest`/);
  assert.match(beforeScopeConfirmation, /Then stop for confirmation of the proposed scope/);
  assert.match(beforeScopeConfirmation, /Defer the intake-report template and all intake-report preparation, including the Report envelope, until after explicit scope confirmation/);
  assert.match(bothRoutes, /Confirm that exact unchanged record through `record-scope`/);
  assert.match(bothRoutes, /Follow the Writing a report route and Intake procedure with the complete intake report template, and publish and ingest the intake report \(including clean reports\) in one locked invocation through `scaffold-report --record-findings --cleanup-inputs --json` with disposable inputs so its Audit runs row is registered in the tracker \(use `findings\.mjs record-findings` for multi-report batches or standalone ingestion\)\./);
  assert.ok(
    bothRoutes.indexOf("scaffold-report --record-findings") >= 0 &&
      bothRoutes.indexOf("scaffold-report --record-findings") <
        bothRoutes.indexOf("persist the proposed `draft-baseline` artifact"),
    "Both routes must publish and ingest the intake report via scaffold-report --record-findings before persisting draft-baseline",
  );
  assert.match(bothRoutes, /persist the proposed `draft-baseline` artifact, and pass its installed `--draft-baseline` validation/);
  assert.match(bothRoutes, /revise-draft:baseline-pub-cont.*automatic publication and continuation into `diagnostics` in the same turn/);
  assert.match(bothRoutes, /explicit baseline-only request.*stop after saving/);
  assert.doesNotMatch(bothRoutes, /awaiting_author|stop for baseline corrections/);
  assert.match(draft, /\[Operation routing\]\(references\/stage-gates\.md#operation-routing\)/);
  assert.doesNotMatch(draft, /^\| `draft-baseline` \|/m);
  assert.match(draftGates, /^## Operation routing$/m);
  const draftBaselineRoute = draftGates.match(/^\| `draft-baseline` \| (.+) \|$/m)?.[1];
  assert.ok(draftBaselineRoute);
  assert.match(draftBaselineRoute, /^Execute the local \[Draft baseline\]\(#2-draft-baseline\) procedure with `assets\/draft-baseline-template\.md`/);
  assert.match(draftBaselineRoute, /optional editorial reference: \[developmental editing\]\(\.\.\/\.\.\/fiction-workshop\/references\/developmental-editing\.md\)/);
  assert.doesNotMatch(draftBaselineRoute, /`fiction-workshop`/);
  assert.match(draftGates, /\*\*Inputs:\*\* The confirmed current scope, manuscript, and any existing Story Bible or earlier baseline\./);
  assert.match(draftGates, /\.author-toolkit\/proposals\/<scope-id>-draft-baseline\.md/);
  assert.match(draftGates, /`pending_action\.artifacts`/);
  assert.match(draftGates, /internal working input only/);
  assert.match(draftGates, /Reuse a reviewed `proposed` input only when its review and versions still match/);
  assert.match(draft, /no author confirmation or publication approval/);
  assert.match(draft, /Once the updated scope is verified and confirmed, automatically refresh affected baseline evidence/);
});

test("revise-draft baseline publication uses bounded automatic evidence routes", async () => {
  const [draft, draftGates] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
  ]);
  const publicationRoute = draftGates
    .split("## Automatic baseline publication\n")[1]
    ?.split("\n## ")[0];
  assert.ok(publicationRoute);
  const sameInvocationContinuation = publicationRoute
    .split("### Baseline publication same-invocation continuation\n")[1]
    ?.split("\n### Baseline publication new invocation\n")[0];
  const newInvocation = publicationRoute
    .split("### Baseline publication new invocation\n")[1]
    ?.split("\n### Both publication routes\n")[0];
  const bothPublicationRoutes = publicationRoute.split("### Both publication routes\n")[1];
  assert.ok(sameInvocationContinuation);
  assert.ok(newInvocation);
  assert.ok(bothPublicationRoutes);
  assert.match(draft, /An author reply to a gate in the same chat stays in the same `\/revise-draft` activation: use a branch's `-cont` route when its preceding reading routes remain complete and unchanged in context \(and reuse an already-loaded branch route across an in-branch approval reply without rerunning it\); otherwise—a new session, a restarted `\/revise-draft`, or missing\/compacted earlier reads—use `-new`:/);
  assert.match(draft, /For `draft-baseline`, run `node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:baseline-pub-cont` \(see \[Baseline publication same-invocation continuation\]\(references\/stage-gates\.md#baseline-publication-same-invocation-continuation\)\)/);
  assert.match(draft, /or `node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:baseline-pub-new` \(see \[Baseline publication new invocation\]\(references\/stage-gates\.md#baseline-publication-new-invocation\)\)/);
  assert.doesNotMatch(draft, /references\/stage-gates\.md#baseline-publication-after-confirmation/);
  assert.match(draft, /recovery from a legacy baseline confirmation or publication prompt/);
  assert.doesNotMatch(bothPublicationRoutes, /stage-baseline|record-approval|record-backup|complete-write|--confirmation|--approval-id/);
  assert.match(publicationRoute, /apply the preamble's bounded reading route and same-invocation reuse rules\./);
  assert.doesNotMatch(publicationRoute, /Within one invocation,|Pass each named section's exact target heading text|without `--help`, directory listing/);
  assert.match(publicationRoute, /Same-invocation continuation requires that this `\/revise-draft` activation completed the preceding draft-baseline reading routes with those preambles and sections unchanged; otherwise follow \[Baseline publication new invocation\]\(#baseline-publication-new-invocation\)\./);
  assert.match(publicationRoute, /This route is the complete baseline-publication callee contract/);
  assert.match(publicationRoute, /excludes the `author-project` and `revise-fiction` entry `SKILL\.md` files/);
  assert.doesNotMatch(publicationRoute, /once in full|writes\.mjs (?:record-backup|complete-write)/);

  const deliveredSameInvocationCommands = [
    ...sameInvocationContinuation.matchAll(/^- `(node <setup-skill-root>\/scripts\/markdown-sections\.mjs [^`]+)`$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(deliveredSameInvocationCommands, [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:baseline-pub-cont",
  ]);
  assert.match(sameInvocationContinuation, /Run only this single incremental route command and reuse earlier complete, unchanged preambles and sections:/);
  assert.match(sameInvocationContinuation, /After this extraction, follow \[Both publication routes\]\(#both-publication-routes\)\./);
  assert.doesNotMatch(sameInvocationContinuation, /--preamble|read-operations\.md|Digest/);

  assert.match(newInvocation, /Run this single route command:/);
  assert.match(newInvocation, /After this extraction, follow \[Both publication routes\]\(#both-publication-routes\)\./);
  const deliveredCommands = [
    ...newInvocation.matchAll(/^- `(node <setup-skill-root>\/scripts\/markdown-sections\.mjs [^`]+)`$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(deliveredCommands, [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:baseline-pub-new",
  ]);

  const operations = await readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8");
  const operationSection = (heading) => {
    const section = operations.split(`## ${heading}\n`)[1]?.split("\n## ")[0];
    assert.ok(section, `Missing operations.md section: ${heading}`);
    return section;
  };
  const setPending = operationSection("Set pending");
  const completeWrite = operationSection("Complete write");
  const completeWriteLines = completeWrite.split("\n");
  for (const command of [
    "node <setup-skill-root>/scripts/validate.mjs --project-root <project-root>",
    "node <setup-skill-root>/scripts/status.mjs --manifest <project-root>/.author-toolkit/project.json --scope-id <scope-id> --require-execution --json --summary",
  ]) {
    assert.ok(completeWriteLines.includes(command), `Complete write must include: ${command}`);
  }
  assert.match(completeWrite, /The approval remains `approved`, while the receipt supplies execution evidence\./);
  for (const rule of [
    "Every `--artifact` must name a project input or evidence file that already exists when the pending action is updated.",
    "Before creation, keep a planned target in `reason` and the exact approved batch; register it as an artifact only after it exists.",
    "The CLI rejects missing artifact paths.",
  ]) {
    assert.ok(setPending.includes(rule), `Set pending must include: ${rule}`);
  }

  const stateReference = "../../revise-fiction/references/state-and-findings.md";
  const projectOperations = "../../author-project/references/operations.md";
  const expectedLinks = [
    ["Baseline publication new invocation", "stage-gates.md", "baseline-publication-new-invocation"],
    ["Both publication routes", "stage-gates.md", "both-publication-routes"],
    ["Both publication routes", "stage-gates.md", "both-publication-routes"],
    ["Task-based reading", stateReference, "task-based-reading"],
    ["Scope and input currency", stateReference, "scope-and-input-currency"],
    ["Execution recovery and reconciliation", projectOperations, "execution-recovery-and-reconciliation"],
    ["2. Draft baseline", "stage-gates.md", "2-draft-baseline"],
    ["Publish baseline", projectOperations, "publish-baseline"],
    ["Stale propagation", stateReference, "stale-propagation"],
    ["Evidence reuse across skills", stateReference, "evidence-reuse-across-skills"],
    ["Coverage units and synthesis", stateReference, "coverage-units-and-synthesis"],
    ["Set pending", projectOperations, "set-pending"],
    ["Pending actions and session writes", stateReference, "pending-actions-and-session-writes"],
    ["Revision loop", "stage-gates.md", "revision-loop"],
    ["Reports and stopping points", "../SKILL.md", "reports-and-stopping-points"],
  ];
  const publicationLinks = [...publicationRoute.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map((match) => {
    const target = match[2].match(/^(?:(.*\.md))?#([a-z0-9-]+)$/);
    assert.ok(target, `Baseline publication link must target an exact heading: ${match[2]}`);
    return [match[1], target[1] ?? "stage-gates.md", target[2]];
  });
  assert.deepEqual(publicationLinks, expectedLinks);

  const targets = new Map();
  for (const [label, file, anchor] of publicationLinks) {
    const targetPath = path.resolve(root, "skills/revise-draft/references", file);
    if (!targets.has(targetPath)) targets.set(targetPath, await readFile(targetPath, "utf8"));
    const headings = new Map(
      [...targets.get(targetPath).matchAll(/^ {0,3}#{1,6}[ \t]+(.+?)\r?$/gm)].map((heading) => [
        heading[1],
        heading[1].toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-"),
      ]),
    );
    assert.ok(headings.has(label), `Missing ${file} exact ATX heading for [${label}]`);
    assert.equal(headings.get(label), anchor, `${file} link [${label}] must target its exact ATX heading`);
  }

  assert.match(publicationRoute, /Require a confirmed current scope/);
  assert.match(publicationRoute, /legacy `draft-baseline` confirmation and publication prompts as interrupted work/);
  assert.match(publicationRoute, /cannot reconcile or clear unverified approvals/);
  assert.match(publicationRoute, /project-validated `derived` or legacy `confirmed` root baseline.*without republishing/);
  assert.match(publicationRoute, /Preserve custom-path files as history and rebuild at the canonical path/);
  assert.match(publicationRoute, /repeat source review for changed or unsupported assertions/);
  assert.match(publicationRoute, /if blocked, record `blocked`.*stop before diagnostics/);
  assert.match(publicationRoute, /After a refresh in default revision, including on resume, return to \[Revision loop\]\(#revision-loop\)/);
  assert.match(publicationRoute, /For another strategy or a limited request, resume only the caller's authorized work/);
  const publicationProcedure = publicationRoute.split("Follow [Task-based reading]")[1];
  assert.ok(publicationProcedure);
  let previousStep = -1;
  for (const step of [
    "Resume or refresh",
    "After the review and validation pass",
    "writes.mjs publish-baseline",
    "Apply [Stale propagation]",
    "with the saved path, version, reason and session note",
    "--operation diagnostics --status in_progress",
    "revise-draft:diagnostics-cont",
    "revise-draft:diagnostics-new",
  ]) {
    const index = publicationProcedure.indexOf(step);
    assert.ok(index > previousStep, `Baseline publication step missing or out of order: ${step}`);
    previousStep = index;
  }
});

test("revise-draft diagnostics bounds new invocations and same-invocation reuse", async () => {
  const [draft, draftGates] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
  ]);
  const laterRuns = draft
    .split("   On later runs,")[1]
    ?.split("\n5. Record the operation")[0];
  const diagnostics = draftGates.split("## 3. Diagnostics\n")[1]?.split("\n## ")[0];
  const diagnosticsRoute = draftGates.split("## Diagnostics reading route\n")[1]?.split("\n## ")[0];
  const routeIntroduction = diagnosticsRoute?.split("\n### Diagnostics same-invocation continuation")[0];
  const sameInvocation = diagnosticsRoute
    ?.split("### Diagnostics same-invocation continuation\n")[1]
    ?.split("\n### Diagnostics new invocation")[0];
  const newInvocation = diagnosticsRoute
    ?.split("### Diagnostics new invocation\n")[1]
    ?.split("\n### Both diagnostics routes")[0];
  const bothRoutes = diagnosticsRoute?.split("### Both diagnostics routes\n")[1];
  assert.ok(laterRuns);
  assert.ok(diagnostics);
  assert.ok(diagnosticsRoute);
  assert.ok(routeIntroduction);
  assert.ok(sameInvocation);
  assert.ok(newInvocation);
  assert.ok(bothRoutes);

  assert.match(draftGates, /^## Diagnostics reading route$/m);
  assert.doesNotMatch(diagnostics, /Diagnostics reading route/);
  assert.match(diagnostics, /`revise-draft`, `revise-increment` and `revise-request`.*carry current in-scope `open` findings into `revision-plan` automatically/);
  assert.match(diagnostics, /Finish `diagnostics` on evidence, without per-finding decisions/);
  assert.match(bothRoutes, /Persist full local coverage units with dependencies for independently covered chapters and any full-target synthesis/);
  assert.doesNotMatch(diagnostics, /Register the decided coverage/);

  const diagnosticsTrigger = laterRuns.indexOf("When you reach or resume `diagnostics`");
  const directContinuation = laterRuns.indexOf("[Diagnostics same-invocation continuation](references/stage-gates.md#diagnostics-same-invocation-continuation)");
  const directNewInvocation = laterRuns.indexOf("[Diagnostics new invocation](references/stage-gates.md#diagnostics-new-invocation)");
  const genericSectionRead = laterRuns.indexOf("read only the relevant section in the same gates");
  assert.ok(diagnosticsTrigger >= 0, "Missing Diagnostics transition or resume route");
  assert.ok(directContinuation > diagnosticsTrigger, "Diagnostics must point directly to its same-invocation continuation leaf section");
  assert.ok(directNewInvocation > directContinuation, "Diagnostics must point directly to its new-invocation leaf section");
  assert.ok(genericSectionRead > directNewInvocation, "Other operations must retain the generic relevant-section route");
  assert.doesNotMatch(laterRuns, /references\/stage-gates\.md#diagnostics-reading-route/);
  assert.doesNotMatch(laterRuns.slice(0, directContinuation), /read only the relevant section/);

  assert.match(routeIntroduction, /For `diagnostics`, apply the preamble's bounded reading route and same-invocation reuse rules\./);
  assert.doesNotMatch(routeIntroduction, /Within one invocation,|Pass each named section's exact target heading text|without `--help`, directory listing/);
  assert.match(routeIntroduction, /Same-invocation continuation requires that this `\/revise-draft` activation completed the before-confirmation, after-confirmation, and baseline-publication reading routes with every reused preamble and section unchanged; otherwise follow \[Diagnostics new invocation\]\(#diagnostics-new-invocation\)\./);
  assert.doesNotMatch(diagnostics, /once in full/);
  assert.doesNotMatch(diagnosticsRoute, /once in full/);

  const literalCommands = (text) => [
    ...text.matchAll(/^- `(node <setup-skill-root>\/scripts\/markdown-sections\.mjs [^`]+)`$/gm),
  ].map((match) => match[1]);
  assert.match(laterRuns, /`node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:diagnostics-cont`/);
  assert.match(laterRuns, /`node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route revise-draft:diagnostics-new`/);
  assert.match(laterRuns, /both routes already include `3\. Diagnostics`, the bounded `fiction-workshop\/SKILL\.md` extraction, and `workflow-reporting\.md` in one call\./);
  assert.match(newInvocation, /Run this single route command \(including the bounded `fiction-workshop\/SKILL\.md` extraction\):/);
  assert.doesNotMatch(newInvocation, /without `--help`, directory listing/);
  assert.match(newInvocation, /After this extraction, follow \[Both diagnostics routes\]\(#both-diagnostics-routes\)\./);
  assert.deepEqual(literalCommands(newInvocation), [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:diagnostics-new",
  ]);

  assert.match(sameInvocation, /Run only this single incremental route command \(including the bounded `fiction-workshop\/SKILL\.md` extraction\) and reuse earlier complete, unchanged preambles and sections:/);
  assert.match(sameInvocation, /After this extraction, follow \[Both diagnostics routes\]\(#both-diagnostics-routes\)/);
  assert.deepEqual(literalCommands(sameInvocation), [
    "node <setup-skill-root>/scripts/markdown-sections.mjs --route revise-draft:diagnostics-cont",
  ]);

  assert.match(bothRoutes, /Keep reads within the preambles and sections returned by the selected route/);
  assert.match(bothRoutes, /complete Diagnostics shared-state callee contract/);
  assert.match(bothRoutes, /excludes the `author-project` and `revise-fiction` entry `SKILL\.md` files/);
  assert.deepEqual(literalCommands(bothRoutes), []);
  assert.match(bothRoutes, /Both `revise-draft:diagnostics-cont` and `revise-draft:diagnostics-new` already bundle the Diagnostics editorial entry-file exception/);
  assert.match(bothRoutes, /only the preamble and two named sections `Editorial Personas` and `Finding Format` of \[fiction-workshop `SKILL\.md`\]\(\.\.\/\.\.\/fiction-workshop\/SKILL\.md\), not the complete entry file\) and `<setup-skill-root>\/assets\/references\/workflow-reporting\.md`, so neither a separate `fiction-workshop\/SKILL\.md` extraction call nor a separate `workflow-reporting\.md` read is needed/);
  assert.doesNotMatch(bothRoutes, /Session Continuity|Stopping Points/);
  assert.match(bothRoutes, /`stale` ID recurs or its history is unclear.*\[Revalidating stale findings\].*\[Recording finding decisions\].*on demand/);
  assert.match(bothRoutes, /explicit author decisions or stale reasons/);
  assert.doesNotMatch(bothRoutes, /read the complete \[fiction-workshop skill\]/);
  assert.match(bothRoutes, /Load the complete \[developmental editing reference\]\(\.\.\/\.\.\/fiction-workshop\/references\/developmental-editing\.md\) and `node <setup-skill-root>\/scripts\/terminology\.mjs --preset report-findings` in parallel/);
  assert.match(bothRoutes, /apply the current-draft scene and chapter limits above instead of its act-level, percentage-timing, or completed-ending checks/);
  assert.match(bothRoutes, /on demand only when claiming current-draft revision convergence \(not for ordinary operation reports\)/);
  assert.doesNotMatch(bothRoutes, /Register the decided local units/);
  let previousStep = -1;
  for (const step of [
    "to verify the confirmed current scope, current manuscript and baseline input hashes, and dependency state",
    "Follow the Writing a report route",
    "allocate the complete finding-ID block through [Finding allocation and ingestion](../../author-project/references/operations.md#finding-allocation-and-ingestion)",
    "Register them through [Coverage index](../../author-project/references/operations.md#coverage-index) without waiting for author finding decisions.",
    "Reconcile existing decisions",
    "[Recording finding decisions](../../author-project/references/operations.md#recording-finding-decisions)",
    "Load and apply [Current-draft revision convergence and reports](#current-draft-revision-convergence-and-reports) and [Current-draft revision convergence](../../revise-fiction/references/state-and-findings.md#current-draft-revision-convergence) on demand only when claiming current-draft revision convergence (not for ordinary operation reports).",
    "set-pending --operation characters --status in_progress --session-note-stdin --digest",
    "Operation: characters",
    "then load and execute [4. Characters]",
  ]) {
    const index = bothRoutes.indexOf(step);
    assert.ok(index > previousStep, `Diagnostics route step missing or out of order: ${step}`);
    previousStep = index;
  }

  const targets = new Map();
  for (const link of `${diagnostics}\n${diagnosticsRoute}`.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    const target = link[2].match(/^(?:(.*\.md))?#([a-z0-9-]+)$/);
    if (!target) continue;
    const file = target[1] ?? "stage-gates.md";
    const targetPath = path.resolve(root, "skills/revise-draft/references", file);
    if (!targets.has(targetPath)) targets.set(targetPath, await readFile(targetPath, "utf8"));
    const headings = new Map(
      [...targets.get(targetPath).matchAll(/^ {0,3}#{1,6}[ \t]+(.+?)\r?$/gm)].map((heading) => [
        heading[1],
        heading[1].toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-"),
      ]),
    );
    assert.ok(headings.has(link[1]), `Missing ${file} exact ATX heading for [${link[1]}]`);
    assert.equal(headings.get(link[1]), target[2], `${file} link [${link[1]}] must target its exact ATX heading`);
  }
});

test("revise-draft literal reading routes and exact-heading pointers execute through the CLI", async () => {
  const [setup, draft, draftGates] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
  ]);
  const setupRoot = path.join(root, "skills", "setup-author-toolkit");
  const markdownSections = path.join(setupRoot, "scripts", "markdown-sections.mjs");
  const fileCommands = (text) => [
    ...text.matchAll(/`(node <setup-skill-root>\/scripts\/markdown-sections\.mjs --file <setup-skill-root>\/\.\.[^`\n]+)`/g),
  ].map((match) => match[1]);
  const routeCommands = (text) => [
    ...text.matchAll(/`(node <setup-skill-root>\/scripts\/markdown-sections\.mjs --route [a-z0-9:-]+)`/g),
  ].map((match) => match[1]);
  const setupCommands = fileCommands(setup);
  const draftSkillRoutes = routeCommands(draft);
  const draftGateRoutes = routeCommands(draftGates);
  assert.equal(setupCommands.length, 1);
  const expectedRoutes = Object.keys(READING_ROUTES).map((name) =>
    `node <setup-skill-root>/scripts/markdown-sections.mjs --route ${name}`).sort();
  assert.deepEqual(draftSkillRoutes.sort(), expectedRoutes);
  assert.deepEqual(draftGateRoutes.sort(), expectedRoutes);

  for (const command of [...setupCommands, ...draftSkillRoutes]) {
    const tokens = [...command.matchAll(/"([^"]*)"|(\S+)/g)]
      .map((match) => match[1] ?? match[2]);
    assert.equal(tokens.shift(), "node");
    const args = tokens.map((token) => token.replaceAll("<setup-skill-root>", setupRoot));
    const result = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: "utf8",
      shell: false,
    });
    assert.equal(result.status, 0, `${command}\n${result.stderr}`);
    assert.ok(result.stdout.length > 0, `Empty reading route: ${command}`);
  }

  const readSection = (file, section, context) => {
    const result = spawnSync(process.execPath, [markdownSections, "--file", file, "--section", section], {
      cwd: root,
      encoding: "utf8",
      shell: false,
    });
    assert.equal(result.status, 0, `${context}: ${result.stderr}`);
    return result.stdout;
  };
  const stageGatesPath = path.join(root, "skills", "revise-draft", "references", "stage-gates.md");
  const internalLinks = [
    ...draft.matchAll(/\[([^\]]+)\]\(references\/stage-gates\.md#([a-z0-9-]+)\)/g),
    ...draftGates.matchAll(/\[([^\]]*invocation[^\]]*)\]\(#([a-z0-9-]+)\)/g),
  ];
  assert.ok(internalLinks.some((link) => link[1].toLowerCase().includes("same-invocation continuation")));
  assert.ok(internalLinks.some((link) => link[1].toLowerCase().includes("new invocation")));
  const checkedLinks = new Set();
  for (const link of internalLinks) {
    const key = `${link[1]}\0${link[2]}`;
    if (checkedLinks.has(key)) continue;
    checkedLinks.add(key);
    const expectedAnchor = link[1].toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-");
    assert.equal(link[2], expectedAnchor, `Exact-heading link has the wrong anchor: ${link[0]}`);
    readSection(stageGatesPath, link[1], link[0]);
  }

  for (const heading of [
    "First scope same-invocation continuation",
    "First scope new invocation",
    "Baseline publication same-invocation continuation",
    "Baseline publication new invocation",
    "Diagnostics same-invocation continuation",
    "Diagnostics new invocation",
  ]) {
    readSection(stageGatesPath, heading, heading);
  }

  const diagnostics = draftGates.split("## 3. Diagnostics\n")[1]?.split("\n## ")[0];
  const diagnosticsRoute = draftGates.split("## Diagnostics reading route\n")[1]?.split("\n## ")[0];
  assert.ok(diagnostics);
  assert.ok(diagnosticsRoute);

  const diagnosticsOutput = readSection(stageGatesPath, "3. Diagnostics", "3. Diagnostics");
  assert.doesNotMatch(diagnosticsOutput, /Diagnostics reading route/);
  assert.deepEqual(
    [...diagnosticsOutput.matchAll(/^## .+$/gm)].map((heading) => heading[0]),
    ["## 3. Diagnostics"],
  );
  const diagnosticsRouteOutput = readSection(
    stageGatesPath,
    "Diagnostics reading route",
    "Diagnostics reading route",
  );
  assert.deepEqual(
    [...diagnosticsRouteOutput.matchAll(/^#{2,3} .+$/gm)].map((heading) => heading[0]),
    [
      "## Diagnostics reading route",
      "### Diagnostics same-invocation continuation",
      "### Diagnostics new invocation",
      "### Both diagnostics routes",
    ],
  );
  assert.ok(diagnosticsRouteOutput.includes("--route revise-draft:diagnostics-cont"));
  assert.ok(diagnosticsRouteOutput.includes("--route revise-draft:diagnostics-new"));
  assert.doesNotMatch(diagnosticsRouteOutput, /^\*\*Inputs:\*\* Current manuscript, draft-baseline, and scope\.$/m);

  const workshop = path.join(root, "skills", "fiction-workshop");
  const personas = readSection(path.join(workshop, "SKILL.md"), "Editorial Personas", "Editorial Personas");
  const characters = readSection(stageGatesPath, "4. Characters", "4. Characters");
  for (const [role, file] of [["Character Consultant", "character-work.md"], ["Continuity Tracker", "continuity-tracking.md"]]) {
    assert.ok(personas.includes(`[${role}](references/${file})`), role);
    assert.ok(characters.includes(`[${role}](../../fiction-workshop/references/${file})`), role);
    assert.ok((await readFile(path.join(workshop, "references", file), "utf8")).trim(), file);
  }

  const operationsPath = path.join(root, "skills", "author-project", "references", "operations.md");
  const chapter = readSection(stageGatesPath, "6. Chapter revision", "6. Chapter revision");
  for (const heading of ["Tracker and approvals", "Backup and creation commit", "Complete write", "Revision scope after edits"]) {
    const anchor = heading.toLowerCase().replaceAll(" ", "-");
    const pointer = `[${heading}](../../author-project/references/operations.md#${anchor})`;
    assert.ok(chapter.includes(pointer), `Missing chapter write pointer: ${pointer}`);
    readSection(operationsPath, heading, pointer);
  }
  for (const [label, anchor] of [
    ["Coverage index", "coverage-index"],
    ["Review brief", "review-brief"],
  ]) {
    const pointer = `[${label}](../../author-project/references/operations.md#${anchor})`;
    assert.ok(`${diagnostics}\n${diagnosticsRoute}`.includes(pointer), `Missing Diagnostics pointer: ${pointer}`);
    const output = readSection(operationsPath, label, pointer);
    if (label === "Review brief") {
      assert.match(output, /review-brief\.mjs --project-root <project-root>/);
      assert.doesNotMatch(output, /review-brief\.mjs --manifest/);
    }
  }
});

test("revise-draft first scope separates mechanical scope proposal from semantic intake", async () => {
  const [draft, draftGates, operations, readme, zhReadme] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "README.md"), "utf8"),
    readFile(path.join(root, "README.zh-CN.md"), "utf8"),
  ]);
  const beforeScopeConfirmation = draft
    .split("   - Before asking for scope confirmation,")[1]
    ?.split("   - After explicit scope confirmation,")[0];
  const afterScopeConfirmation = draftGates
    .split("## First scope after confirmation\n")[1]
    ?.split("\n## ")[0];
  assert.ok(beforeScopeConfirmation);
  assert.ok(afterScopeConfirmation);
  assert.match(beforeScopeConfirmation, /Use only the inventory results, `projection\.language`, and author-supplied choices to propose scope membership, reading order, and exclusions/);
  assert.match(beforeScopeConfirmation, /defer manuscript-content reads and semantic intake fields until after explicit scope confirmation/);
  assert.doesNotMatch(beforeScopeConfirmation, /author-visible progress message|List every upcoming write|Sending this message/);
  assert.match(beforeScopeConfirmation, /record the gate as `awaiting_author`.*`pending_action.reason`.*Record actual inventory coverage and the scope ID in the session note/);
  assert.match(beforeScopeConfirmation, /first scope prompt and on resume.*one concise inventory result.*included files in reading order, exclusions and any gaps/);
  assert.match(beforeScopeConfirmation, /Resolve ambiguous or truncated paths against the recorded scope.*Keep hashes, internal statuses and command details in the records/);
  const inventory = beforeScopeConfirmation.indexOf("complete the read-only `intake` inventory");
  const record = beforeScopeConfirmation.indexOf("record the proposed scope through `author-project` with `record-scope`");
  const pending = beforeScopeConfirmation.indexOf("record the gate as `awaiting_author`");
  const prompt = beforeScopeConfirmation.indexOf("End by asking whether to confirm this scope or change it");
  assert.ok(inventory >= 0 && inventory < record && record < pending && pending < prompt, "Persist the proposal and pending decision before asking once");
  assert.match(afterScopeConfirmation, /read the confirmed-scope manuscript as needed to complete chapter identifiers, language coverage, and other semantic intake fields/);
  assert.match(draftGates, /For a first scope, pre-confirmation work is limited to the mechanical inventory and scope proposal/);
  assert.match(draftGates, /After scope confirmation, read the confirmed-scope manuscript as needed/);
  assert.match(operations, /When the active operation requires manuscript content, use each file entry's `characters` count/);
  assert.match(readme, /For a first scope, pre-confirmation work is limited to the\s+mechanical manuscript inventory/);
  assert.match(readme, /manuscript-content reading and semantic intake fields begin\s+after explicit scope confirmation/);
  assert.match(zhReadme, /首次范围确认前仅运行正文清单命令并拟议范围成员、阅读顺序、排除项和哈希/);
  assert.match(zhReadme, /正文内容阅读与语义\s+intake 字段在作者明确确认范围后开始/);
});

test("revise-draft intake uses a stable human-readable report template", async () => {
  const [gates, template] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/intake-report-template.md"), "utf8"),
  ]);

  assert.match(gates, /assets\/intake-report-template\.md` as the `--body` input/);
  assert.match(gates, /`scaffold-report` and `--preset intake`/);
  const intake = gates.split("## 1. Intake\n")[1]?.split("\n## ")[0];
  assert.ok(intake);
  assert.match(intake, /Current author goal.*unknown.*latest request.*--author-goal TEXT.*Author decisions.*execution receipts/);
  assert.match(gates, /Refresh .*#1-intake.*--fill-inventory --author-goal TEXT.*fresh template/);
  assert.match(
    intake,
    /For initial scopes or changed membership, order or exclusions, use `record-scope` with explicit author confirmation.*reuse a current confirmed scope after verified version-only updates.*do not add `scope` rows to `## Approvals`/,
  );
  for (const paragraph of [
    "Keep the inventory header and separator only. Add `--fill-inventory` for paths, Unicode code-point counts and SHA-256 in confirmed order.",
    "Record `full`, `partial`, or `skipped`, the BCP 47 language, actual inventory and readability coverage, and reasons for any gaps.",
  ]) {
    assert.ok(intake.includes(paragraph), `Missing intake guidance: ${paragraph}`);
    assert.equal(template.includes(paragraph), false);
  }
  assert.match(template, /\| Order \| Path \| Characters \| SHA-256 \|/);
  assert.match(template, /Reading order:/);
  assert.match(template, /Chapter identifiers:/);
  assert.match(template, /Exclusions:/);
  assert.match(template, /Language: BCP 47 tag/);
  assert.match(template, /Current author goal: unknown/);
  assert.equal((template.match(/^## Language coverage$/gm) ?? []).length, 1);
  assert.doesNotMatch(template, /```/);
});

test("shared and standalone prose advance verified audits with findings and stop for concrete fixes", async () => {
  const [prose, reporting, fictionGates, draftGates, increment, chineseRules, adapter] =
    await Promise.all([
      readFile(path.join(root, "skills/prose-mechanics/SKILL.md"), "utf8"),
      readFile(path.join(root, "references/workflow-reporting.md"), "utf8"),
      readFile(path.join(root, "skills/revise-fiction/references/stage-gates.md"), "utf8"),
      readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
      readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/prose-mechanics/references/chinese-rules.md"), "utf8"),
      readFile(path.join(root, "skills/prose-mechanics/references/avoid-ai-writing-adapter.md"), "utf8"),
    ]);
  const continuation = prose.split("### Shared audit continuation\n")[1]?.split("\n## Common Mistakes")[0];
  assert.ok(continuation, "shared prose has one audit continuation contract");

  for (const strategy of ["revise-fiction", "revise-draft", "revise-increment", "revise-request"]) {
    assert.match(continuation, new RegExp(`\`${strategy}\``));
    const entry = await readFile(path.join(root, `skills/${strategy}/SKILL.md`), "utf8");
    assert.match(entry, strategy === "revise-fiction" ? /\[operation gate\]\(references\/stage-gates\.md\) before each operation/ : /`prose-mechanics` audit continuation/);
    assert.doesNotMatch(entry, /clean-audit continuation/i);
  }
  for (const gates of [fictionGates, draftGates]) {
    assert.match(gates, /shared audit continuation/i);
  }

  assert.match(continuation, /selected audits 1-18/);
  assert.match(continuation, /does not apply to standalone audits, audit 19, or `ai-cleanup`/);
  assert.match(continuation, /every unit of the agreed scope/);
  assert.match(continuation, /before starting or drafting another audit/);
  assert.match(continuation, /`findings: \[\]`/);
  assert.match(continuation, /`operation_coverage=full`/);
  assert.match(continuation, /`engine\.degraded=false`/);
  assert.match(continuation, /language-inapplicable subchecks/);
  assert.match(continuation, /Advance with or without findings when `operation_coverage=full`.*language coverage is full.*`engine.degraded=false`/);
  assert.match(continuation, /--body FILE.*--envelope FILE.*Never interpolate report text into shell commands/);
  assert.match(continuation, /--preset prose --record-findings --accumulate prose --cleanup-inputs --json.*--audit NAME.*report `path` and `coverage\.path`/);
  assert.match(continuation, /--inspect prose.*--audit NAME.*first_needed/);
  assert.match(continuation, /coverage\.registration\.excluded.*coverage\.registration\.first_needed.*without another inspection.*split inputs.*--inspect prose/);
  assert.match(continuation, /audit: "prose".*derives `requested_audits=`.*`subchecks=`.*verified units/);
  assert.doesNotMatch(continuation, /--scaffold-unit|--subcheck /);
  assert.match(continuation, /Stop on failed writes.*partial, skipped, degraded or failed applicable coverage/);
  assert.match(continuation, /fixes are in scope and a concrete candidate is ready, stop for review/);
  assert.match(continuation, /Before drafting the next audit.*structural stability or override.*set-pending --operation prose --status in_progress.*--session-note-stdin --digest.*same turn/);
  assert.match(continuation, /legacy finding queues.*Resume the first unfinished step.*author limits and pauses/);
  assert.match(continuation, /Generate the complete full-target synthesis only after the selected queue finishes.*full target coverage is verified/);
  assert.match(continuation, /Return actual results and gaps to the caller.*next authorized operation `in_progress` and continues immediately/);

  assert.match(prose, /Report-only findings do not stop.*standalone work.*next selected audit in the same turn.*end diagnosis with results/);
  assert.match(prose, /For standalone writes obtain explicit approval.*back up affected files, recheck inputs and stop on mismatch/);
  assert.match(chineseRules, /即使有发现项，也按授权顺序自动继续.*具体修改候选须交作者审阅.*共享修订遵循作者决定循环.*无须重复询问.*独立使用时，写入另需精确批准/);
  assert.match(adapter, /Do not route through `prose-mechanics`/);
  assert.match(reporting, /continue authorized work in the same turn, with or without findings/);
  assert.match(increment, /retain every accumulated matching unit/);
});

test("revision strategies refresh manuscript evidence separately from approved creative profiles", async () => {
  const [increment, request, archetypes, review, handoff, checklist] = await Promise.all([
    "revise-increment/SKILL.md",
    "revise-request/SKILL.md",
    "character-archetypes/SKILL.md",
    "author-review/SKILL.md",
    "author-review/assets/review-handoff-template.md",
    "author-review/references/checklists.md",
  ].map((file) => readFile(path.join(root, "skills", file), "utf8")));
  for (const skill of [increment, request]) {
    assert.match(skill, /confirmed post-edit scope, auto-refresh via `revise-draft:baseline-pub-new`/);
  }
  assert.match(archetypes, /Story Bible records author-approved archetype pairings/);
  assert.match(archetypes, /`draft-baseline\.md` is derived manuscript evidence/);
  for (const input of [review, handoff, checklist]) {
    assert.match(input, /current `draft-baseline\.md`/);
    assert.doesNotMatch(input, /approved draft-baseline/);
  }
});

test("full-book, incremental and request routes plan open issues without silently skipping or accepting them", async () => {
  const [full, increment, request] = await Promise.all([
    "revise-fiction/references/stage-gates.md",
    "revise-increment/SKILL.md",
    "revise-request/SKILL.md",
  ].map((file) => readFile(path.join(root, "skills", file), "utf8")));
  assert.match(full, /Carry current `open` findings directly into `characters` and planning/);
  assert.match(full, /carry `open` findings into planning.*Story Bible changes through its confirmation and write gates/);
  assert.match(full, /complete required evidence and no eligible open finding or outstanding edit.*no-edit skip/);
  assert.match(full, /For plan-only work deliver the draft and end.*automatically adopt the verified plan and in-scope files/);
  assert.match(full, /concrete manuscript candidate for each planned edit, including a single `open` finding/);
  assert.match(full, /no open structural findings.*unstable character fact.*block `prose` unless the author explicitly approves a `prose-override`/);
  for (const entry of [increment, request]) {
    assert.match(entry, /legacy finding queues and next-operation waits.*first unfinished authorized step/);
    assert.match(entry, /After each verified operation or decision.*next authorized operation `in_progress`.*--session-note-stdin --digest.*same turn/);
    const planning = entry.match(/^\| `revision-plan` \| .+$/m)?.[0];
    assert.match(planning, /Automatically draft .*all relevant current in-scope `open` findings/);
    for (const stage of ["structure", "diagnostics", "characters"]) assert.ok(planning.includes(`\`${stage}\``));
    assert.match(planning, /Preserve IDs and decisions.*never implies acceptance or triggers `decide`/);
    assert.match(entry, /`chapter-revision` \| Automatically adopt the verified plan within the (authorized work set|confirmed request).*directly to candidate review.*#findings-and-planning.*apply only approved/);
    assert.doesNotMatch(entry, /explicit plan and file authorization before candidate review/);
    assert.match(entry, /no-edit skip.*only with current evidence, no relevant current `open` finding.*no required edit/);
  }
  assert.match(request, /automatically draft the request plan.*explicit confirmation of the request plan and review boundary before committing to revision/);
  assert.match(request, /analysis-only requests.*omit candidate review, manuscript edits and unrelated operations/);
});

test("revision plans separate decisions from exact write approvals", async () => {
  const [state, template, fictionGates, draftGates, operations] = await Promise.all([
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
  ]);
  assert.match(state, /Only `edit` and `restore` approvals authorize writes/);
  assert.match(state, /actual operation, exact paths, actions, and input versions/);
  assert.equal(template.match(/\| Batch \| Operation \| Files \| Intended changes \| Edit approval ID \| Backup ID \|/g)?.length, 2);
  assert.doesNotMatch(template, /Plan approval ID|Author approval ID|Plan changes after approval/);
  assert.match(template, /`proposed`.*directly to `in_progress` for candidate review.*`approved` for exact `edit` approval/);
  assert.match(template, /## Story Bible batches/);
  assert.match(template, /#revision-plan-transition/);
  assert.match(state, /"inputs":"unchanged".*revision-plan\.mjs refresh-inputs/);
  assert.match(state, /--batch ID.*split or indirect links/);
  assert.match(state, /revision-plan\.mjs patch .*--section 'Finding actions' --id STRUCT-001 --set/);
  assert.match(state, /reassess evidence and batches.*--refresh --save.*replace_pending.*patch --help.*returned `path` and `sha256`/);
  assert.match(state, /Before adoption, reuse or handoff for intent and consistency review.*revision-plan\.mjs verify.*historical or custom formats/);
  assert.match(state, /split boundaries and whether each intended change still describes the actual target/);
  assert.match(template, /automatic `draft-baseline` refreshes as dependencies outside these write batches/);
  assert.match(state, /Automatic `draft-baseline` updates create no approval rows/);
  assert.match(state, /Every report, coverage unit, synthesis, plan and review depending on the previous version/);
  assert.match(template, /never the plan's `revision-plan` operation or `plan` approval type/);
  for (const text of [fictionGates, draftGates]) {
    assert.match(text, /#findings-and-planning.*--operation chapter-revision --status in_progress.*first ready candidate in the same turn/);
    assert.match(text, /Inputs:\*\* Current revision plan/);
    assert.doesNotMatch(text, /approved (revision )?plan|explicit (approval of the )?plan and file scope/i);
  }
  assert.match(operations, /automatic adoption of a revision plan create no approvals/);
  assert.match(operations, /an `edit` approval ID for the write's actual operation/);
});

test("creation and revision strategies share state and stable switching gates", async () => {
  const [setup, instructions, ask, fiction, draft, increment, write, state] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/write-fiction/SKILL.md"), "utf8"),
    readFile(
      path.join(root, "skills/revise-fiction/references/state-and-findings.md"),
      "utf8",
    ),
  ]);

  for (const text of [fiction, draft, increment, write]) {
    assert.match(text, /\.author-toolkit\/project\.json/);
    assert.match(text, /stable operation gate/i);
  }
  for (const text of [setup, instructions, ask]) {
    assert.match(text, /write-fiction/);
    assert.match(text, /revise-increment/);
  }
  assert.match(ask, /standalone `fiction-workshop`/);
  assert.match(instructions, /Restores require separate approval/);
  assert.match(instructions, /stable operation gate/i);
  assert.match(state, /Creation evidence does not satisfy `chapter-revision`/);
});

test("incremental revision restores current-draft revision convergence for the target scope", async () => {
  const [increment, write, state, ask] = await Promise.all([
    readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/write-fiction/SKILL.md"), "utf8"),
    readFile(
      path.join(root, "skills/revise-fiction/references/state-and-findings.md"),
      "utf8",
    ),
    readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8"),
  ]);

  assert.match(
    increment,
    /On a new increment, establish the previous scope, the requested target scope, and the change set/,
  );
  assert.match(increment, /Verify that the previous scope has reached current-draft revision convergence/);
  assert.match(
    increment,
    /show the `revise-draft` command and stop rather than skipping unfinished work for the previous scope/,
  );
  assert.match(increment, /On resume, locate the active increment in the latest session and any current plan/);
  assert.match(increment, /own approved edits may stale that previous scope without reopening the entry gate/);
  assert.match(increment, /Rederive the current change set, work set, and current-draft revision convergence/);
  assert.match(increment, /Reconcile external manuscript changes and any interrupted write or commit/);
  assert.match(increment, /`create` action alone cannot prove that other chapters are unaffected/);
  assert.match(increment, /Missing reusable units add the affected old paths to the work set/);
  assert.match(increment, /The full-target current-scope review has the same scope/);
  assert.match(increment, /fresh reader must read the full target scope sequentially/);
  assert.match(increment, /accepted edit returns to `revision-plan` and `chapter-revision`/i);
  assert.match(increment, /another full-target current-scope review/);
  assert.match(
    increment,
    /adds no report v2 `stage` value, pending-action operation name, manifest field, or separate state tree/,
  );
  assert.match(
    write,
    /creation acceptance and publication do not establish current-draft revision convergence for the publication scope/,
  );
  assert.match(write, /Offer `revise-increment`/);
  assert.match(
    ask,
    /Revise added or affected chapters after the previous scope has reached current-draft revision convergence and the manuscript grows/,
  );
  assert.match(state, /## Current-draft revision convergence/);
  assert.match(state, /no open finding, stale required evidence, missing synthesis, or approved but unexecuted edit remains/);
  assert.match(state, /Recompute this state from current evidence at each resume/);
});

test("request-driven revision defaults to request review and preserves prior decisions", async () => {
  const [request, draft, increment, fiction, write, setup, ask, state, reporting, structure] =
    await Promise.all([
      readFile(path.join(root, "skills/revise-request/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/revise-fiction/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/write-fiction/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
      readFile(path.join(root, "skills/ask-author/SKILL.md"), "utf8"),
      readFile(
        path.join(root, "skills/revise-fiction/references/state-and-findings.md"),
        "utf8",
      ),
      readFile(path.join(root, "references/workflow-reporting.md"), "utf8"),
      readFile(path.join(root, "skills/story-structure/SKILL.md"), "utf8"),
    ]);

  assert.match(request, /confirmed base scope is a full-manuscript scope that has reached/);
  assert.match(request, /Show `revise-increment` when creation or import grew the scope/);
  assert.match(request, /otherwise show `revise-draft`/);
  assert.match(request, /entry's own approved edits are expected to stale that base scope/);
  assert.match(request, /request set[\s\S]*work set/);
  assert.match(request, /Requested macro structure[\s\S]*`story-structure` Audit/);
  assert.match(
    request,
    /Required coverage for current-draft revision convergence includes every applicable subcheck required by the base scope's current-draft revision convergence evidence plus newly requested checks/,
  );
  assert.match(request, /Propose `review_mode=request`/);
  assert.match(request, /explicitly requests a full-target current-scope review/);
  assert.match(request, /only the declared request-review units/);
  assert.match(request, /Do not silently turn them into full chapters/);
  assert.match(request, /once per logical round/);
  assert.match(request, /`review_mode=request` never satisfies the full-target current-scope review requirement/);
  assert.match(request, /convergence has not been reverified/);
  assert.match(request, /shared review-brief decision-reuse rules/);
  assert.match(state, /## Review brief and decision reuse/);
  assert.match(state, /<paths\.reports>\/review_brief\.md/);
  assert.match(state, /Keep a `resolved` or `dismissed` status and its original reason/);
  assert.match(state, /Reviewers, including the fresh reader, do not receive this brief/);
  assert.match(request, /Request completion alone does not establish current-draft revision convergence/);
  assert.match(
    request,
    /adds no report v2 `stage` value, pending-action operation name, manifest field, or separate state tree/,
  );

  for (const text of [draft, increment, fiction, write, setup, ask, state, reporting, structure]) {
    assert.match(text, /revise-request/);
  }
  assert.match(
    ask,
    /Revise existing content after the full-manuscript base scope has reached current-draft revision convergence/,
  );
  assert.match(state, /## Current-draft revision convergence/);
});

test("project operations register creation state and resumable publication", async () => {
  const [project, operations, templateText] = await Promise.all([
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/assets/project-template.json"), "utf8"),
  ]);
  const template = JSON.parse(templateText);

  assert.match(project, /write-fiction/);
  assert.doesNotMatch(`${project}\n${operations}`, /upgrade-v31|migrate-v3|3\.0\.0/);
  for (const operation of [
    "creation-baseline",
    "writing-plan",
    "chapter-creation",
    "chapter-review",
    "creation-commit",
    "creation-import",
    "milestone-review",
  ]) {
    assert.match(operations, new RegExp(`\`${operation}\``));
  }
  assert.match(operations, /3\.1\.0/);
  assert.match(operations, /paths\.creation/);
  assert.match(operations, /expected absent/i);
  assert.match(operations, /<paths\.creation>\/batches\/<commit-id>\.json/);
  assert.match(operations, /move created files into the safety backup/i);
  assert.equal(template.schema_version, "3.1.0");
  assert.equal(template.paths.creation, ".author-toolkit/creation/");
});

test("local coverage reuse never preserves stale whole-book synthesis", async () => {
  const [state, draftGates, fictionGates, reporting] = await Promise.all([
    readFile(
      path.join(root, "skills/revise-fiction/references/state-and-findings.md"),
      "utf8",
    ),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "references/workflow-reporting.md"), "utf8"),
  ]);

  for (const text of [state, draftGates, fictionGates]) {
    assert.match(text, /coverage unit/i);
    assert.match(text, /whole-book synthesis/i);
    assert.match(text, /write-fiction/);
  }
  assert.match(state, /coverage index[\s\S]*paths\.reports/i);
  assert.match(state, /creation operations remain outside report v2 `stage`/i);
  assert.match(reporting, /`write-fiction`/);
});

test("routing and both handoff directions recheck legacy waits while honoring real decisions and limits", async () => {
  const [ask, handoff, template] = await Promise.all([
    "ask-author/SKILL.md",
    "author-handoff/SKILL.md",
    "author-handoff/assets/handoff-template.md",
  ].map((file) => readFile(path.join(root, "skills", file), "utf8")));
  const shared = handoff.split("## Create\n")[0];
  assert.match(shared, /For both `create` and `restore`/);
  assert.match(shared, /Exclude them from open questions, required approvals and next actions/);
  assert.match(ask, /Omit the request/);
  for (const text of [ask, shared, template]) {
    assert.match(text, /legacy `draft-baseline` confirmation or publication approval prompts, routine finding queues and next-operation menus.*history only/i);
    assert.match(text, /legacy `revision-plan` prompts for plan, batch or file approval/);
    assert.match(text, /first unfinished/i);
    assert.match(text, /`revise-draft`.*source review and automatic saving/);
    assert.match(text, /explicit pauses and scope limits/i);
    assert.match(text, /unverified approvals.*recovery of interrupted approved writes/);
  }
  assert.match(ask, /status alone or a paused or completed request.*stop without a question/);
  assert.match(shared, /completed or paused work state the reason without inventing a question or next task/);
  assert.match(ask, /Do not start `setup-author-toolkit`/);
  assert.match(handoff, /Wait for the author to start it/);
  assert.match(template, /label obsolete prompts as historical/);
  assert.doesNotMatch(template, /Next action from tracker or latest session:/);
});

test("creation automatically derives evidence and reviews staging within the authorized batch", async () => {
  const [entry, gates] = await Promise.all([
    readFile(path.join(root, "skills/write-fiction/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/write-fiction/references/stage-gates.md"), "utf8"),
  ]);
  assert.match(entry, /Recheck authorization, inputs, fingerprints, staging, decisions and receipts.*legacy analysis queues or next-operation waits.*first unfinished authorized work/);
  assert.match(entry, /After each operation or real decision.*advance in the same turn/);
  assert.match(gates, /Automatically derive and validate chapter records and summaries from accepted text/);
  assert.match(gates, /planning alone return the draft.*Before staging.*approval of the plan and exact write batch.*authorizes staging only/);
  assert.match(gates, /Proceed directly to `chapter-review` within the authorized batch/);
  assert.match(gates, /For review alone return results.*explicit creation acceptance.*`edit` approval.*`scope` approval.*Record these separately.*proceed to `creation-commit`/);
  assert.match(gates, /An interruption records exact completed and pending actions and stops automatic publication/);
});

test("standalone editorial modes finish selected analysis without an extra continuation gate", async () => {
  for (const skill of ["fiction-workshop", "story-structure", "character-archetypes", "narrative-nonfiction"]) {
    const text = await readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    assert.match(text, /resume (?:at )?the first unfinished/i, skill);
    assert.match(text, /same turn, including after a decision.*End analysis/i, skill);
  }
});

test("creation handoffs and workshop output remain pointer based", async () => {
  const [handoff, template, workshop] = await Promise.all([
    readFile(path.join(root, "skills/author-handoff/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-handoff/assets/handoff-template.md"), "utf8"),
    readFile(path.join(root, "skills/fiction-workshop/SKILL.md"), "utf8"),
  ]);

  for (const term of [
    "creation batch",
    "staging",
    "chapter",
    "volume",
    "commit",
    "review job",
    "reader-state",
  ]) {
    assert.match(handoff + template, new RegExp(term, "i"));
  }
  assert.match(handoff, /fresh-reader state remains independent/i);
  assert.match(handoff, /Do not include chapter excerpts/);
  assert.match(workshop, /write-fiction/);
  assert.match(workshop, /staging\/<batch-id>\//);
  assert.match(workshop, /staged path, SHA-256 hash, and intended target path/i);
  assert.match(workshop, /Standalone behavior remains unchanged/);
});

test("review layers require real text, fresh isolation, and complete synthesis", async () => {
  const [state, review, protocol, handoff] = await Promise.all([
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/author-review/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-review/references/chunked-review.md"), "utf8"),
    readFile(
      path.join(root, "skills/author-review/assets/review-handoff-template.md"),
      "utf8",
    ),
  ]);

  const checks = await readFile(path.join(root, "skills/author-review/references/checklists.md"), "utf8");
  const intentInputs = checks.split("### Intent input checks (caller only)\n")[1]?.split("\n## ")[0];
  assert.match(intentInputs, /Before dispatch, resume or collection/);
  for (const text of [intentInputs, review, checks, handoff]) {
    assert.match(text, /current revision plan/);
    assert.doesNotMatch(text, /approved (revision )?plan/i);
  }
  assert.match(checks, /recorded author decisions in the plan.*undecided proposals as context only/);
  assert.match(intentInputs, /no-edit skip.*current evidence for every path, subcheck and synthesis.*no relevant `open` finding.*no outstanding edit/);
  assert.match(intentInputs, /expressly limited the review to checks that do not require a plan/);
  assert.match(intentInputs, /missing required plan blocks.*Never create a plan or seek approval solely to run a review/);
  assert.match(review, /Automatically advance through authorized units, synthesis and collection in the same turn/);
  assert.match(review, /Keep new findings `open` and prior decisions intact.*Return directly to the caller.*Review alone ends with results/);
  assert.match(review, /chunk -> volume\/phase -> book/);
  assert.match(protocol, /context budget/i);
  assert.match(protocol, /chapter or scene boundaries/i);
  assert.match(protocol, /intent` and `standards` chunk work may run in parallel/i);
  assert.match(protocol, /fresh` reading is strictly sequential/i);
  assert.match(protocol, /same logical reviewer/i);
  assert.match(protocol, /--advance-job JOB_SHA256.*job hash.*--synthesis-input-sha256 HASH.*review_job/);
  assert.match(protocol, /On failure or lost output, stop dependent calls.*Never republish/);
  assert.match(protocol, /--finalize DRAFT_PATH.*body_path.*envelope_path.*dispositions_path/);
  assert.match(protocol, /Pass the projection directly as JSON/);
  assert.match(protocol, /--next-synthesis-input[\s\S]*only child.*On resume/);
  assert.match(protocol, /--synthesis-input --child-sha256 'PATH=HASH' --json/);
  assert.match(protocol, /only `synthesis_input`.*Never open child reports in the reviewer context/);
  assert.match(protocol, /actual inputs sent.*synthesis_input_sha256.*Never give it to `fresh`/);
  assert.match(protocol, /volume and book syntheses add `--synthesis-input-sha256 HASH`/);
  assert.match(protocol, /session note.*`synthesis`.*`report_sha256`.*`synthesis_input_sha256`.*direct child paths and versions by reference/);
  assert.match(handoff, /separately supplied `synthesis_input`.*never open the named reports/);
  assert.match(protocol, /review-matches.*once.*--summary.*Before assigning a new ID.*omitted_count > 0.*--source-id ID.*provisional ID.*Read all matches.*observed_issues.*decision reasons/);
  assert.match(protocol, /Reuse the result.*inputs and decision history remain unchanged.*Replace provisional IDs/);
  assert.match(protocol, /At `collect`.*Skip `--synthesis-input`/);
  assert.match(protocol, /Omit final `findings`.*adjustment_reason.*severity.*confidence[\s\S]*--finalize DRAFT_PATH[\s\S]*--preview/);
  assert.match(protocol, /new ID.*`comparisons`.*`compare_if_new`.*reader effect.*prior decision.*`source_id`/);
  assert.match(protocol, /only its own reader-state/i);
  assert.match(protocol, /three perspectives remain isolated/i);
  assert.match(protocol, /final fresh[\s\S]*actual manuscript text/i);
  assert.match(protocol, /never substitutes summaries for the original manuscript/i);
  assert.match(protocol, /cross-file findings cite every real contributing location/i);
  assert.match(protocol, /chunk reports/i);
  assert.match(protocol, /synthesis report/i);
  assert.match(protocol, /every required unit and every applicable synthesis/i);
  assert.match(protocol, /partial` or `skipped/);
  assert.match(review, /resumable handoffs/i);
  assert.match(review, /collect` validates the review job and coverage/i);
  assert.match(handoff, /Review job path:/);
  for (const text of [review, protocol, handoff]) assert.match(text, /stage-review\.mjs/);
  for (const text of [protocol, handoff]) {
    assert.match(text, /stage-review\.mjs .*--review-job PATH/);
    assert.match(text, /location\.quote/);
  }
  assert.match(protocol, /narrative line reference.*assigned version/);
  assert.match(protocol, /recently edited passage.*earlier candidate and decision/);
  assert.match(protocol, /current observation in full.*unique provisional ID, current location and recommendation/);
  assert.match(protocol, /--review-draft-sha256 HASH --review-draft-count N.*`path`, `sha256` and `finding_count` unchanged/);
  assert.match(protocol, /original SHA-256 and count, final IDs and any exclusions/);
  assert.match(handoff, /Reader-state path:/);
  assert.match(handoff, /provisional ID[\s\S]*Stage only draft body and envelope inputs[\s\S]*Return draft paths/);
  assert.doesNotMatch(handoff, /scaffold-report|Write the assigned immutable/);
  assert.match(handoff, /new isolated session.*earlier version.*focused reread cannot supply independent coverage/);
  assert.match(handoff, /every observation in the original `findings` array.*`findings: \[\]`.*`reviewer=<job_id>`.*`context_source=isolated`/);
  assert.match(review, /scaffold-report --record-findings --review-draft FILE --review-dispositions FILE.*clean reports/);
  assert.match(protocol, /unedited envelope.*Never reconstruct originals from selected findings/);
  assert.match(protocol, /review-job\.mjs prepare --project-root DIR.*confirmed `scope_id`/);
  assert.match(protocol, /confirmed reading order.*Request review requires explicit passages.*full file lengths/);
  assert.match(protocol, /verified registered report.*review-job\.mjs advance.*--job-sha256 HASH.*--report-sha256 HASH.*completion conditions/);
  assert.match(protocol, /--review-job PATH.*review_unit\.inputs/);
  assert.match(protocol, /--preview.*--preview-sha256 HASH.*ID reuse alone/);
  assert.match(protocol, /recently edited passage.*reader effect.*optional polish/);
  assert.match(protocol, /single child.*separate draft.*child hash and report for each level/);
  assert.match(protocol, /--review-draft-count N --cleanup-inputs --json.*Omit `--cleanup-inputs` if consolidation or recovery/);
  assert.match(protocol, /one row per original ID.*source_id.*finding_id.*exclude_reason.*zero observations supply `\[\]`/);
  assert.match(protocol, /`current-scope`, `request` and `final` modes.*including clean reports/);
  assert.match(state, /partial recurrences.*ID suffix or passage cannot justify exclusion.*distinct remaining issue a new ID/);
  assert.match(review, /every chunk and synthesis[\s\S]*caller reconciles IDs and decisions[\s\S]*scaffold-report --record-findings/);
  assert.match(protocol, /isolated reviewer returns draft[\s\S]*caller applies \[Review brief and decision reuse\][\s\S]*Replace provisional IDs[\s\S]*caller publishes immutable[\s\S]*returned `sha256` for parent inputs/);
  const identity = state.split("## Finding identity across reruns\n")[1].split("\n## ")[0];
  assert.match(identity, /complete planned batch per prefix via `author-project next-finding-id`[\s\S]*disjoint provisional ranges[\s\S]*Recheck unused IDs/);
  assert.match(identity, /Within the same `stage` and finding `audit`[\s\S]*stable ID[\s\S]*original `technique` and `issue`/);
  assert.match(identity, /If `stage` or finding `audit` differs, use a new ID and link the prior ID and decision/);
  const completion = review.split("## Findings and completion\n")[1];
  assert.match(completion, /reruns in every review mode[\s\S]*new issues, repeats, decisions reused and material changes by ID/);
  assert.match(state, /before `scaffold-report` or ingestion[\s\S]*overlapping location or quotation[\s\S]*prior decision reason/);
  assert.match(state, /competing IDs.*name the relevant prior IDs.*textual difference or shared reader effect.*reuse or a new ID/);
  assert.match(state, /distinct issues new IDs even at the same location/);
  assert.match(state, /only for a material change[\s\S]*prior decision and concrete change[\s\S]*explicit reopening/);
});

test("persisted artifact-prose language, baseline fidelity, publication history, and single-file coverage contracts stay synchronized", async () => {
  const [instructions, reporting, draft, draftGates, validationRef, reviewerPrompt, operations] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
    readFile(path.join(root, "references/workflow-reporting.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/draft-baseline-validation.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
  ]);

  assert.match(
    instructions,
    /Write author-readable persisted artifact prose \(such as draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields\) in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers\./,
  );
  assert.match(
    reporting,
    /Write report bodies and finding `issue` and `recommendation` prose in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers\./,
  );
  assert.match(
    draft,
    /Apply the same language rule to author-readable persisted artifact prose \(such as draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields\), while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers\./,
  );

  const operationRouting = draftGates.split("## Operation routing\n")[1]?.split("\n## ")[0];
  const baselineSection = draftGates.split("## 2. Draft baseline\n")[1]?.split("\n## ")[0];
  const authoringContract = baselineSection?.split("### Authoring contract\n")[1]?.split("\n### Source-fidelity review\n")[0];
  const sourceFidelity = baselineSection?.split("### Source-fidelity review\n")[1]?.split("\n**Gate:**\n")[0];
  const publicationRoute = draftGates.split("## Automatic baseline publication\n")[1]?.split("\n## ")[0];
  const diagnosticsBothRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];
  const coverageIndexSection = operations.split("## Coverage index\n")[1]?.split("\n## ")[0];

  assert.ok(operationRouting);
  assert.ok(authoringContract);
  assert.ok(sourceFidelity);
  assert.ok(publicationRoute);
  assert.ok(diagnosticsBothRoutes);
  assert.ok(coverageIndexSection);

  assert.match(
    operationRouting,
    /Write author-readable persisted artifact prose \(including draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields\) in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers\./,
  );
  assert.match(
    authoringContract,
    /Focus assertions on key premise, conflict, character choices, stated feelings and observed shifts, world facts, timeline constraints, and chapter events rather than line-by-line paraphrasing of descriptive detail\./,
  );
  assert.match(
    authoringContract,
    /Follow the \[Operation routing\]\(#operation-routing\) language rule for all baseline prose and review explanations rather than translating the manuscript into another language \(keeping English contract headings, table headers, and dispositions\)\./,
  );
  assert.match(
    reviewerPrompt,
    /Decide each `O-NNN` once in ascending ID order\. An all-keep batch is a normal outcome for accurate drafts; emit the rows immediately after deciding the last ID\./,
  );
  assert.match(
    sourceFidelity,
    /enclose verbatim manuscript quotations exclusively in `「…」` \(not `"\.\.\."` or `“\.\.\.”`\)/,
  );
  assert.match(
    validationRef,
    /Enclose verbatim manuscript quotations in baseline assertions and review rows \(including those returned by the independent reviewer\) in `「…」` rather than ASCII `"\.\.\."` or typographic `“\.\.\.”`, so the installed validator verifies them verbatim\./,
  );
  assert.match(publicationRoute, /`output_sha256` of `draft-baseline\.md` \(`Status: derived`\)/);
  assert.match(
    coverageIndexSection,
    /In a single-file scope, the same full report may serve as both the `kind: "local"` full local coverage unit's `source_report` and the operation entry's `synthesis_report`\./,
  );
  assert.match(diagnosticsBothRoutes, /scope, reason and persistent evidence.*Operation: characters.*diagnostics results in `Work performed`/);
  assert.match(diagnosticsBothRoutes, /Reuse a matching existing note via `--artifact` on recovery/);
  assert.match(diagnosticsBothRoutes, /Record each explicit choice without prompting for remaining IDs/);
  assert.match(diagnosticsBothRoutes, /Automatic inclusion is neither acceptance nor deferral/);
});

test("operations, state, setup, architecture, and AGENTS docs stay synchronized with M63-M69 CLI additions", async () => {
  const [operations, readOperations, state, setup, architecture, agents, claudeLink] = await Promise.all([
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "docs/architecture.md"), "utf8"),
    readFile(path.join(root, "AGENTS.md"), "utf8"),
    import("node:fs/promises").then((fs) => fs.readlink(path.join(root, "CLAUDE.md"))),
  ]);
  assert.equal(claudeLink, "AGENTS.md");

  const trackerAndApprovals = operations.split("## Tracker and approvals\n")[1]?.split("\n## ")[0];
  const findingAllocation = operations.split("## Finding allocation and ingestion\n")[1]?.split("\n## ")[0];
  const intakeInventory = operations.split("## Intake inventory\n")[1]?.split("\n## ")[0];
  const scaffoldReport = operations.split("## Scaffold report\n")[1]?.split("\n## ")[0];
  const coverageIndex = operations.split("## Coverage index\n")[1]?.split("\n## ")[0];
  const setPending = operations.split("## Set pending\n")[1]?.split("\n## ")[0];
  const backupCommit = operations.split("## Backup and creation commit\n")[1]?.split("\n## ")[0];
  const completeWrite = operations.split("## Complete write\n")[1]?.split("\n## ")[0];
  const reportEnvelope = state.split("## Report envelope\n")[1]?.split("\n## ")[0];
  const pendingWrites = state.split("## Pending actions and session writes\n")[1]?.split("\n## ")[0];
  const digestSection = readOperations.split("### Digest\n")[1];
  assert.ok(trackerAndApprovals);
  assert.ok(findingAllocation);
  assert.ok(intakeInventory);
  assert.ok(scaffoldReport);
  assert.ok(coverageIndex);
  assert.ok(setPending);
  assert.ok(backupCommit);
  assert.ok(completeWrite);
  assert.ok(reportEnvelope);
  assert.ok(pendingWrites);
  assert.ok(digestSection);

  assert.match(findingAllocation, /findings\.mjs next-finding-id <PREFIX> --manifest/);
  assert.doesNotMatch(findingAllocation, /next-finding-id STANDARD/);
  for (const prefix of ["`DIAG`", "`STRUCT`", "`STANDARD`"]) {
    assert.ok(findingAllocation.includes(prefix), `Missing next-finding-id prefix example: ${prefix}`);
  }
  assert.match(trackerAndApprovals, /writes\.mjs next-approval-id <PREFIX> --manifest <project-root>\/\.author-toolkit\/project\.json \[--count <N>\]/);
  assert.match(trackerAndApprovals, /read-only \(without acquiring the write lock\)/);
  assert.match(intakeInventory, /`lines`/);
  assert.match(intakeInventory, /`paragraphs`/);
  assert.match(intakeInventory, /`quartiles: \{ p25_line, p50_line, p75_line \}`/);
  assert.match(backupCommit, /optional publication fields \(`content`, `content_file`, `output_sha256`\)/);
  assert.match(backupCommit, /ignores those publication fields during backup while still rejecting any unrecognized fields/);
  assert.match(completeWrite, /complete-write[^\n]*\[--cleanup-inputs\]/);
  assert.match(completeWrite, /--verify --propose-scope --auto-confirm-scope --cleanup-inputs --json/);
  assert.match(reportEnvelope, /complete reread.*all current text.*cached output/);
  assert.match(reportEnvelope, /changed and affected ranges.*reusable report or unit references.*missing coverage.*fresh body.*remains unchecked/);
  assert.match(completeWrite, /rejected on `record-backup` and all other `writes\.mjs` subcommands/);
  assert.match(scaffoldReport, /\(--output <project-relative-report-path> \| --output-dir <project-relative-report-dir>\)/);
  assert.match(scaffoldReport, /`envelope\.report_id` is optional when a valid `stage` or `--preset` is provided/);
  assert.match(scaffoldReport, /--cleanup-inputs/);
  assert.match(scaffoldReport, /strictly within `<project-root>\/\.author-toolkit\/\.tmp\/`/);
  assert.match(scaffoldReport, /removes nothing when validation or publication fails/);
  assert.match(coverageIndex, /"unit_id": "diagnostics-ch01"/);
  assert.match(coverageIndex, /coverage-index\.mjs[^\n]*\[--cleanup-inputs\]/);
  assert.match(coverageIndex, /cleaned_inputs/);
  assert.match(coverageIndex, /skip a separate preceding `validate\.mjs` call when running `check --full`/);
  assert.match(setPending, /set-pending\.mjs[^\n]*\[--digest\]/);
  assert.match(setPending, /--inherit-artifacts.*only additions.*complete list.*replace the list/);
  assert.match(pendingWrites, /all prior paths still apply.*--inherit-artifacts.*only additions/);
  assert.match(setPending, /Pass `--digest` to also refresh `PROJECT_STATE\.md`/);
  assert.match(setPending, /At other stopping points, run `set-pending\.mjs \.\.\. --session-note-stdin --digest` \(or `--session-note-file <path> \[--cleanup-inputs\] --digest`\)/);
  assert.match(digestSection, /at a stopping point, run `set-pending\.mjs \.\.\. --session-note-stdin --digest` \(or `--session-note-file <path> \[--cleanup-inputs\] --digest`\)/);
  assert.match(digestSection, /Use standalone `project-digest\.mjs`/);
  assert.match(pendingWrites, /then run `author-project` `set-pending --session-note-stdin --digest`[\s\S]*or `set-pending --session-note-file <file> \[--cleanup-inputs\] --digest` to create the timestamped session note \(`sessions\/<UTC>_<operation>\.md`\)/);
  assert.match(reportEnvelope, /auto-generates `<STAGE_UPPER>-<YYYYMMDDTHHMMSSZ>`/);
  assert.match(reportEnvelope, /Read the full `report-schema-v2\.json` \/ `finding-schema-v2\.json` files only when omitting `--preset` or diagnosing a schema validation error/);
  assert.match(reportEnvelope, /inferred motive or cause.*passage or explicit author decision.*source and uncertainty through synthesis, `issue` and `recommendation`/);
  assert.match(reportEnvelope, /reused IDs keep the original `issue`.*qualifications and corrections in the body by ID/);
  assert.match(setup, /^1\. Resolve `<setup-skill-root>` directly from this skill's installed directory and immediately run `setup-report\.mjs begin` as the first command/m);

  for (const token of [
    /## Audit runs/,
    /temp_files/,
    /markdown-sections\.mjs --route/,
    /READING_ROUTES/,
    /readMarkdownRoute/,
    /quartiles: \{ p25_line, p50_line, p75_line \}/,
    /tmp-cleanup\.mjs/,
    /cleanupTemporaryInputs/,
    /--output-dir/,
    /--cleanup-inputs/,
    /auto-generates `<STAGE_UPPER>-<YYYYMMDDTHHMMSSZ>`/,
    /--digest/,
    /next-approval-id/,
    /content_file/,
    /npm run preflight/,
    /trackerAuditRunReports/,
    /allocateApprovalIds/,
    /closest matches/,
    /available sections/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
  assert.match(agents, /docs\/architecture\.md/);
  assert.match(agents, /node scripts\/<cli>\.mjs --help/);
  assert.match(agents, /markdown-sections\.mjs --route/);
  assert.match(agents, /--cleanup-inputs/);
  assert.match(agents, /npm run preflight/);
});

test("skills, operations, state, and architecture docs stay synchronized with M70-M72 CLI and route additions", async () => {
  const [draftGates, operations, readOperations, state, architecture] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "docs/architecture.md"), "utf8"),
  ]);

  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const bothDiagnosticsRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];
  const charactersSection = draftGates.split("## 4. Characters\n")[1]?.split("\n## ")[0];
  const scaffoldReport = operations.split("## Scaffold report\n")[1]?.split("\n## ")[0];
  const coverageIndex = operations.split("## Coverage index\n")[1]?.split("\n## ")[0];
  const setPending = operations.split("## Set pending\n")[1]?.split("\n## ")[0];
  const readValidate = readOperations.split("## Read and validate\n")[1]?.split("\n## ")[0];
  const digestSection = readOperations.split("### Digest\n")[1];
  const pendingWrites = state.split("## Pending actions and session writes\n")[1]?.split("\n## ")[0];

  assert.ok(bothPublicationRoutes);
  assert.ok(bothDiagnosticsRoutes);
  assert.ok(charactersSection);
  assert.ok(scaffoldReport);
  assert.ok(coverageIndex);
  assert.ok(setPending);
  assert.ok(readValidate);
  assert.ok(digestSection);
  assert.ok(pendingWrites);

  assert.doesNotMatch(bothPublicationRoutes, /content_file|record-backup|complete-write/);
  assert.match(bothPublicationRoutes, /\[Stale propagation\][^\n]*every affected dependency/);
  assert.match(bothPublicationRoutes, /load \[Evidence reuse across skills\][^\n]*and \[Coverage units and synthesis\][^\n]*on demand/);

  assert.doesNotMatch(bothDiagnosticsRoutes, /Direct entry and skips/);
  assert.match(bothDiagnosticsRoutes, /conditional sections .*`Strategy switching and evidence reuse`.*`Current-draft revision convergence and reports`.*`Current-draft revision convergence`.*`Revalidating stale findings`.*`Recording finding decisions`.*omitted from default `revise-draft:diagnostics-cont` \/ `revise-draft:diagnostics-new`/);
  assert.match(bothDiagnosticsRoutes, /on demand via `markdown-sections\.mjs --file \.\.\. --section \.\.\.`/);
  assert.match(bothDiagnosticsRoutes, /--dependency draft-baseline\.md/);
  assert.match(bothDiagnosticsRoutes, /--no-baseline-dependency/);

  assert.match(charactersSection, /--dependency draft-baseline\.md/);
  assert.match(charactersSection, /--no-baseline-dependency/);

  assert.match(scaffoldReport, /\[--no-baseline-dependency\]/);
  assert.match(scaffoldReport, /--preset diagnostics` or `--preset characters`/);
  assert.match(scaffoldReport, /draft-baseline\.md` exists at the project root/);

  assert.match(coverageIndex, /coverage-index\.mjs[^\n]*--scaffold-unit/);
  assert.match(coverageIndex, /--source-report/);
  assert.match(coverageIndex, /--unit-id/);
  assert.match(coverageIndex, /--unit-out/);
  assert.match(coverageIndex, /--subcheck/);
  assert.match(coverageIndex, /--register/);
  assert.match(coverageIndex, /rolling back the unit file if registration fails/);

  assert.match(setPending, /set-pending\.mjs[^\n]*\[--session-note-file <path> \[--cleanup-inputs\] \| --session-note-stdin \| --session-note-json\]/);
  assert.match(setPending, /<paths\.sessions>\/<YYYY-MM-DDTHHMMSSZ>_<operation>\.md/);
  assert.match(setPending, /session_note: \{ path \}/);
  assert.match(setPending, /cleaned_inputs/);

  assert.match(readValidate, /summary: observed=\.\.\., review_rows=\.\.\. \(keep=\.\.\., revise=\.\.\., move_inferred=\.\.\., move_unknown=\.\.\.\)/);
  assert.match(digestSection, /--session-note-file <path> \[--cleanup-inputs\]/);
  assert.match(pendingWrites, /set-pending --session-note-file <file> \[--cleanup-inputs\] --digest/);

  for (const token of [
    /--no-baseline-dependency/,
    /draft-baseline\.md` exists at the project root/,
    /summary: observed=\.\.\., review_rows=\.\.\./,
    /--session-note-file/,
    /--scaffold-unit/,
    /scaffoldCoverageUnit/,
    /--register/,
    /trimmed `READING_ROUTES`/,
    /Evidence reuse across skills/,
    /Coverage units and synthesis/,
    /`diagnostics-cont` and `diagnostics-new` follow the same transition to `characters`/,
    /Strategy switching and evidence reuse/,
    /Current-draft revision convergence and reports/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("skills, operations, and architecture docs stay synchronized with M74-M76 CLI, route, and skill-rule updates", async () => {
  const [draft, draftGates, project, operations, setup, architecture] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "docs/architecture.md"), "utf8"),
  ]);

  const firstScopeBothRoutes = draftGates.split("### Both routes\n")[1]?.split("\n## ")[0];
  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const bothDiagnosticsRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];
  const completeWrite = operations.split("## Complete write\n")[1]?.split("\n## ")[0];

  assert.ok(firstScopeBothRoutes);
  assert.ok(bothPublicationRoutes);
  assert.ok(bothDiagnosticsRoutes);
  assert.ok(completeWrite);

  assert.match(
    draft,
    /\[Current-draft revision convergence and reports\]\(references\/stage-gates\.md#current-draft-revision-convergence-and-reports\) on demand only when claiming current-draft revision convergence \(not for ordinary operation reports\)\./,
  );
  assert.match(firstScopeBothRoutes, /Read `paths\.story_bible` \(when registered and present\) in the same first parallel read batch alongside the two templates\./);
  assert.match(
    draft,
    /Record internally the current operation and scope, actual coverage, stale evidence, artifact paths, approvals and backups, unknowns, current-draft revision convergence status and blockers, and the exact next action\./,
  );
  assert.match(bothDiagnosticsRoutes, /\[Pending actions and session writes\]\(\.\.\/\.\.\/revise-fiction\/references\/state-and-findings\.md#pending-actions-and-session-writes\)/);
  for (const section of [firstScopeBothRoutes, bothPublicationRoutes]) {
    assert.match(
      section,
      /return the result per \[Reports and stopping points\]\(\.\.\/SKILL\.md#reports-and-stopping-points\)/i,
    );
  }
  assert.match(bothPublicationRoutes, /No author confirmation or publication approval is required/);
  assert.match(bothPublicationRoutes, /--session-note-stdin --digest/);
  assert.match(bothDiagnosticsRoutes, /workflow-reporting\.md`, so neither a separate `fiction-workshop\/SKILL\.md` extraction call nor a separate `workflow-reporting\.md` read is needed/);
  assert.match(bothDiagnosticsRoutes, /claiming current-draft revision convergence or hitting strict execution failure/);
  assert.match(bothDiagnosticsRoutes, /on demand only when claiming current-draft revision convergence \(not for ordinary operation reports\)/);

  assert.match(project, /\| `next-finding-id` \|[^\n]*#finding-allocation-and-ingestion/);
  assert.match(project, /\| `record-findings` \|[^\n]*#finding-allocation-and-ingestion/);
  assert.match(project, /\| `decide`, `decide-batch` \|[^\n]*#recording-finding-decisions/);
  assert.match(completeWrite, /complete-write[^\n]*\[--verify\]/);
  assert.match(completeWrite, /Prefer `--verify` on `complete-write` \(rejected on all other `writes\.mjs` subcommands\)/);
  assert.match(completeWrite, /attaching `verification` to JSON output and exiting 1 on failure while still printing complete JSON/);

  assert.match(
    setup,
    /translating those \*\*Need\*\* labels into the author's language while preserving exact host commands and registered skill names in English\./,
  );

  for (const token of [
    /Optional `--verify`/,
    /\{ valid, validation, execution_gate \}/,
    /draft-baseline-warning/,
    /bare path-and-line citation\(s\) without explanatory rationale or verbatim quotation/,
    /Finding allocation and ingestion/,
    /Recording finding decisions/,
    /workflow-reporting\.md/,
    /Diagnostic boundary/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("revise-draft gates, reviewer dispatch prompt, and author-project operations enforce M79 contracts", async () => {
  const [draft, draftGates, reviewerPrompt, project, operations] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
  ]);

  assert.ok(
    reviewerPrompt.length > 0 && reviewerPrompt.length <= 2500,
    `source-fidelity-reviewer-prompt.md exceeded 2500 chars: actual ${reviewerPrompt.length}`,
  );
  assert.doesNotMatch(reviewerPrompt, /Skill tool|ReadFile|WriteFile|\bBash\b|\bGrep\b|\bGlob\b|Agent\(/i);
  assert.match(reviewerPrompt, /listed manuscript paths and pre-review per-ID drafts are your only inputs/i);
  assert.match(reviewerPrompt, /Never read toolkit skills, templates, validators, tests, or other project state/);
  assert.match(reviewerPrompt, /Decide each `O-NNN` once in ascending ID order\. An all-keep batch is a normal outcome for accurate drafts; emit the rows immediately after deciding the last ID\./);
  assert.doesNotMatch(reviewerPrompt, /without second-guessing earlier IDs/);
  assert.match(reviewerPrompt, /Keep-by-default:/);
  assert.match(reviewerPrompt, /Faithful compression or ordinary semantic summary = `keep`/);
  assert.match(reviewerPrompt, /truth-value change, epistemic\/qualifier shift, agent\/patient swap, sequence inversion, missing supporting line/);
  assert.match(reviewerPrompt, /broken `「…」` quote/);
  assert.match(reviewerPrompt, /Boundary examples:/);
  assert.match(reviewerPrompt, /faithful compression/);
  assert.match(reviewerPrompt, /原文「/);
  assert.match(reviewerPrompt, /agent\/patient swap/);
  assert.match(reviewerPrompt, /Atomicity/);
  assert.match(reviewerPrompt, /Epistemic qualifiers/);
  assert.match(reviewerPrompt, /Sequence/);
  assert.match(reviewerPrompt, /Missing a line supporting any clause requires a citation-only `revise` \(full citation \+ brief rationale in cell 3; unchanged assertion in cell 5, no citation\)/);
  assert.match(reviewerPrompt, /Enclose verbatim manuscript quotations exclusively in `「…」`/);
  assert.match(reviewerPrompt, /put path-and-line citation before its `「…」` quote \(bound to nearest preceding citation in same clause/);
  assert.match(reviewerPrompt, /use backticks\/plain prose for non-verbatim or discussed words/);
  for (const disposition of ["`keep`", "`revise`", "`move to Inferred from the text`", "`move to Unknown or unwritten`"]) {
    assert.ok(reviewerPrompt.includes(disposition), `Reviewer prompt missing disposition: ${disposition}`);
  }
  assert.match(reviewerPrompt, /Return only the Markdown review table data rows \(no header row and no `\| --- \|` separator row\)/);
  assert.match(reviewerPrompt, /`\| O-001 \| — \| — \| keep \| — \|`/);
  assert.match(reviewerPrompt, /``\| O-002 \| [^|]+ \| `manuscript\/1\.md:4-5` supports both\. \| revise \| [^|]+ \|``/);

  const firstScopeBothRoutes = draftGates.split("### Both routes\n")[1]?.split("\n## ")[0];
  const sourceFidelity = draftGates.split("### Source-fidelity review\n")[1]?.split("\n**Gate:**\n")[0];
  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const diagnosticsSection = draftGates.split("## 3. Diagnostics\n")[1]?.split("\n## ")[0];
  const bothDiagnosticsRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];
  const coverageIndex = operations.split("## Coverage index\n")[1]?.split("\n## ")[0];
  const reviewBrief = operations.split("## Review brief\n")[1]?.split("\n## ")[0];
  const backupCommit = operations.split("## Backup and creation commit\n")[1]?.split("\n## ")[0];
  const operationRoutes = project.split("### Operation reference routes")[1]?.split("## Invocation boundary")[0];

  assert.ok(firstScopeBothRoutes);
  assert.ok(sourceFidelity);
  assert.ok(bothPublicationRoutes);
  assert.ok(diagnosticsSection);
  assert.ok(bothDiagnosticsRoutes);
  assert.ok(coverageIndex);
  assert.ok(reviewBrief);
  assert.ok(backupCommit);
  assert.ok(operationRoutes);

  assert.match(sourceFidelity, /\(\.\.\/assets\/source-fidelity-reviewer-prompt\.md\)/);
  assert.match(firstScopeBothRoutes, /\(\.\.\/assets\/source-fidelity-reviewer-prompt\.md\)/);
  assert.match(
    firstScopeBothRoutes,
    /`<setup-skill-root>\/assets\/references\/workflow-reporting\.md` is reserved for diagnostic callees \(`diagnostics`, `characters`, `prose`, etc\.\) and is not read separately during `intake` or `draft-baseline`\./,
  );
  assert.match(
    diagnosticsSection,
    /Prioritize high-leverage scene and chapter structural, causal, information-release, and pacing issues rather than enumerating paragraph-by-paragraph non-defect detail\./,
  );
  assert.match(bothDiagnosticsRoutes, /Run `review-brief\.mjs` serially before `check\.mjs --full` \(never in parallel/);
  assert.match(bothDiagnosticsRoutes, /`not_applicable`/);
  assert.match(bothDiagnosticsRoutes, /`check --full` is read-only and incompatible with `--digest`/);
  assert.match(bothDiagnosticsRoutes, /`set-pending --digest`/);

  assert.match(coverageIndex, /run `review-brief\.mjs` serially before `check --full` \(never in parallel\)/);
  assert.match(coverageIndex, /cannot be combined with `--digest`/);
  assert.match(coverageIndex, /`set-pending --digest`/);
  assert.match(reviewBrief, /Run `review-brief\.mjs` serially before `check --full` \(never in parallel/);
  assert.match(reviewBrief, /`check --full` is read-only and cannot be combined with `--digest`/);
  assert.match(reviewBrief, /`set-pending --digest`/);

  const publishBaseline = operations.split("## Publish baseline\n")[1]?.split("\n## ")[0];
  assert.match(bothPublicationRoutes, /`writes\.mjs publish-baseline`/);
  assert.match(publishBaseline, /writes\.mjs publish-baseline --manifest <project-root>\/\.author-toolkit\/project\.json --proposal <path> \[--json\]/);
  assert.match(publishBaseline, /`target`, `scope_id`, `action`, `output_sha256`, and `updated_at`/);
  assert.match(publishBaseline, /\.author-toolkit\/baseline-history\/<sha256>\.md/);
  assert.doesNotMatch(backupCommit, /draft-baseline/);
  assert.doesNotMatch(project + operations + draftGates, /stage-baseline/);
  const publishRoute = operationRoutes.split("\n").find((line) => line.startsWith("| `publish-baseline` |"));
  assert.match(publishRoute, /#publish-baseline/);
  assert.doesNotMatch(publishRoute, /#backup-and-creation-commit|#tracker-and-approvals/);

  assert.match(draft, /<setup-skill-root>\/assets\/references\/terminology\.md/);
  assert.match(draft, /terminology\.mjs --preset report-findings/);
  assert.match(draft, /`--preset reporting`/);
  assert.match(draft, /no terminology read or `--help` probe is needed during pre-confirmation `intake`/);
});

test("new-project setup and architecture docs stay synchronized with M78-M80 contracts", async () => {
  const [newProject, architecture] = await Promise.all([
    readFile(path.join(root, "skills/setup-author-toolkit/assets/setup/new-project.md"), "utf8"),
    readFile(path.join(root, "docs/architecture.md"), "utf8"),
  ]);

  assert.match(
    newProject,
    /For this `new` branch, keep the ordinary `check --diagnose` call with no additional strict-execution options \(`--scope-id` \/ `--require-execution`\), because no current scope exists yet\./,
  );

  for (const token of [
    /`publish-baseline --manifest FILE --proposal PATH \[--json\]`/,
    /`scripts\/lib\/publish-baseline\.mjs`/,
    /`Status: derived`/,
    /\.author-toolkit\/baseline-history\/<sha256>\.md/,
    /`assets\/source-fidelity-reviewer-prompt\.md`/,
    /Run `review-brief\.mjs` serially before `check --full` \(never in parallel\)/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("operations, state, revise-draft gates, and architecture docs stay synchronized with M81-M83 contracts", async () => {
  const [operations, state, draftGates, architecture] = await Promise.all([
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "docs/architecture.md"), "utf8"),
  ]);

  const findingAllocation = operations.split("## Finding allocation and ingestion\n")[1]?.split("\n## ")[0];
  const scaffoldReport = operations.split("## Scaffold report\n")[1]?.split("\n## ")[0];
  const setPending = operations.split("## Set pending\n")[1]?.split("\n## ")[0];
  const reportEnvelope = state.split("## Report envelope\n")[1]?.split("\n## ")[0];
  const livingTracker = state.split("## Living tracker\n")[1]?.split("\n## ")[0];
  const pendingWrites = state.split("## Pending actions and session writes\n")[1]?.split("\n## ")[0];
  const firstScopeBothRoutes = draftGates.split("### Both routes\n")[1]?.split("\n## ")[0];
  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const bothDiagnosticsRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];

  assert.ok(findingAllocation);
  assert.ok(scaffoldReport);
  assert.ok(setPending);
  assert.ok(reportEnvelope);
  assert.ok(livingTracker);
  assert.ok(pendingWrites);
  assert.ok(firstScopeBothRoutes);
  assert.ok(bothPublicationRoutes);
  assert.ok(bothDiagnosticsRoutes);

  assert.match(findingAllocation, /--record-findings/);
  assert.match(scaffoldReport, /\[--record-findings\]/);
  assert.match(scaffoldReport, /`--record-findings --cleanup-inputs --json`.*Omit cleanup.*consolidation or recovery.*publishes and ingests the report into the tracker/);
  assert.match(scaffoldReport, /after ingestion when `--record-findings` is set/);
  assert.match(setPending, /--session-note-stdin/);
  assert.match(setPending, /strict non-empty UTF-8 stdin; incompatible with `--cleanup-inputs`/);

  assert.match(reportEnvelope, /--record-findings/);
  assert.match(livingTracker, /--record-findings/);
  assert.match(pendingWrites, /--session-note-stdin/);

  assert.match(firstScopeBothRoutes, /--record-findings/);
  assert.match(firstScopeBothRoutes, /--session-note-stdin/);
  assert.match(bothPublicationRoutes, /--session-note-stdin/);
  assert.match(bothDiagnosticsRoutes, /--record-findings/);
  assert.match(bothDiagnosticsRoutes, /--session-note-stdin/);

  for (const token of [
    /8-character `payload_digest` prefix/,
    /`digest <8-hex>`/,
    /`digest unavailable`/,
    /`scripts\/lib\/finding-recording\.mjs`/,
    /`finding-recording\.mjs` exports shared `recordFindings\(selection, manifest, \{ locked \}\)`/,
    /Optional `--record-findings`/,
    /surfacing any rollback deletion failure with the leftover report path/,
    /and finding ingestion when `--record-findings` is set/,
    /Optional `--session-note-stdin`/,
    /keep-by-default/,
    /~8–10 assertions/,
    /`Publish baseline`/,
    /`Stale propagation`/,
    /2-section `fiction-workshop\/SKILL\.md` extraction/,
    /and `Recording finding decisions`\./,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("skills, operations, state, and architecture docs stay synchronized with M87 contracts", async () => {
  const [draft, draftGates, project, operations, readOperations, state, architecture] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/read-operations.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "docs/architecture.md"), "utf8"),
  ]);

  const sourceFidelity = draftGates.split("### Source-fidelity review\n")[1]?.split("\n**Gate:**\n")[0];
  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const bothDiagnosticsRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];
  const setPending = operations.split("## Set pending\n")[1]?.split("\n## ")[0];
  const completeWrite = operations.split("## Complete write\n")[1]?.split("\n## ")[0];
  const executionRecovery = operations.split("## Execution recovery and reconciliation\n")[1]?.split("\n## ")[0];
  const digestSection = readOperations.split("### Digest\n")[1];
  const pendingWrites = state.split("## Pending actions and session writes\n")[1]?.split("\n## ")[0];

  assert.ok(sourceFidelity);
  assert.ok(bothPublicationRoutes);
  assert.ok(bothDiagnosticsRoutes);
  assert.ok(setPending);
  assert.ok(completeWrite);
  assert.ok(executionRecovery);
  assert.ok(digestSection);
  assert.ok(pendingWrites);

  const reviewerPrompt = await readFile(
    path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"),
    "utf8",
  );
  assert.match(reviewerPrompt, /full citation \+ brief rationale in cell 3; unchanged assertion in cell 5, no citation/);
  assert.match(sourceFidelity, /preserve the reviewer's cell 3 rationale \(never strip it down to a bare path-and-line citation\)/);
  assert.match(bothPublicationRoutes, /rechecks scope currency and exact input versions; do not run a redundant `intake-inventory\.mjs` or separate hash check beforehand/);
  assert.match(bothDiagnosticsRoutes, /publish and ingest a single report \(including clean reports\) in one locked invocation through \[Scaffold report\][^\n]*with `--record-findings --cleanup-inputs --json`/);
  assert.match(bothDiagnosticsRoutes, /or publish each report and record a multi-report batch together through `findings\.mjs record-findings`/);

  assert.doesNotMatch(draft, /Write the session note with `Operation: intake` first/);
  assert.doesNotMatch(draftGates, /Write the session note with `Operation: draft-baseline` first|Write the session note under \[Pending actions and session writes\][^\n]*first/);

  assert.match(setPending, /Each `--artifact` must also reference a persistent project file outside `\.author-toolkit\/\.tmp\/` \(keep temporary staging paths in `--reason`; the CLI rejects `\.author-toolkit\/\.tmp\/` paths\)\./);
  assert.match(completeWrite, /`complete-write` already verifies each published file's output SHA-256 on write, so no separate post-write `shasum` probe is needed\./);
  assert.match(completeWrite, /For interruption recovery, historical execution receipts, or legacy reconciliation, see \[Execution recovery and reconciliation\]\(#execution-recovery-and-reconciliation\)\./);
  assert.doesNotMatch(completeWrite, /writes\.mjs record-execution|writes\.mjs reconcile-executions/);
  assert.match(executionRecovery, /writes\.mjs record-execution/);
  assert.match(executionRecovery, /writes\.mjs reconcile-executions/);
  assert.match(project, /\| `record-execution`, `reconcile-executions` \|[^\n]*#execution-recovery-and-reconciliation/);
  assert.doesNotMatch(project, /\| `record-execution`, `reconcile-executions` \|[^\n]*#complete-write/);

  assert.match(digestSection, /set-pending\.mjs \.\.\. --session-note-stdin --digest/);
  assert.match(pendingWrites, /set-pending --session-note-stdin --digest/);

  for (const token of [
    /rejects ephemeral `\.author-toolkit\/\.tmp` and `\.author-toolkit\/\.tmp\/\.\.\.` paths/,
    /clause-bounded quotations separated by `;`, `；`, or `。`/,
    /requires data-rows-only output \(no Markdown header row and no `\| --- \|` separator row\)/,
    /stopping points default to single-invocation `set-pending\.mjs --session-note-stdin --digest`/,
    /default single-report publish\+ingest path/,
    /do not run a redundant `intake-inventory\.mjs` or separate hash check beforehand/,
    /no separate post-write `shasum` probe is needed/,
    /sibling `Execution recovery and reconciliation` section for `record-execution`\/`reconcile-executions` split out of `Complete write`/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("revise-draft stage-gates stopping checklists and reviewer prompt enforce M91 contracts", async () => {
  const [draftGates, reviewerPrompt] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"), "utf8"),
  ]);

  assert.doesNotMatch(reviewerPrompt, /Reread cited lines\./);
  assert.match(
    reviewerPrompt,
    /Read short manuscript files once in full or only cited line ranges once for long files; do not repeat per-ID reads on lines already in context\./,
  );

  const baselineSection = draftGates.split("## 2. Draft baseline\n")[1]?.split("\n## ")[0];
  const baselineWork = baselineSection?.split("**Work:**")[1]?.split("### Authoring contract")[0];
  const sourceFidelity = baselineSection?.split("### Source-fidelity review\n")[1]?.split("\n**Gate:**\n")[0];
  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const bothDiagnosticsRoutes = draftGates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];

  assert.ok(baselineWork);
  assert.ok(sourceFidelity);
  assert.ok(bothPublicationRoutes);
  assert.ok(bothDiagnosticsRoutes);

  assert.match(baselineWork, /Leave `- Updated at:` empty.*`publish-baseline` supplies the final UTC timestamp/);
  assert.match(
    sourceFidelity,
    /demonstrably unsupported or conflicting observations, including `keep`, rebuild and repeat source review only for affected IDs/,
  );
  assert.match(sourceFidelity, /Correct `Inferred from the text` and `Unknown or unwritten` in place without new review rows/);
  assert.match(
    sourceFidelity,
    /Freeze other `keep` items after one pass and record residual doubts under `Open questions and scope notes`/,
  );
  assert.match(baselineWork, /Omit confirmation history/);
  assert.match(bothPublicationRoutes, /baseline-only stop record `--operation draft-baseline --status awaiting_author` with that reason.*--session-note-stdin --digest/);
  assert.doesNotMatch(draftGates, /diagnosis-only/i);

  const checklistSteps = [
    "1. **Publish and ingest report (`scaffold-report --record-findings`):**",
    "2. **Register coverage (`coverage-index`):**",
    "3. **Verify:**",
    "`review-brief.mjs` serially before `check.mjs --full`",
    "Require success before step 4",
    "4. **Advance:**",
    "set-pending --operation characters --status in_progress --session-note-stdin --digest",
    "execute [4. Characters]",
  ];
  let previousStep = -1;
  for (const step of checklistSteps) {
    const index = bothDiagnosticsRoutes.indexOf(step);
    assert.ok(index > previousStep, `Diagnostics completion checklist step missing or out of order: ${step}`);
    previousStep = index;
  }
  assert.match(bothDiagnosticsRoutes, /Summarize current `open` findings in the session note.*same turn without a next-operation question/);
  assert.match(bothDiagnosticsRoutes, /already covered or outside the request, advance to the first unfinished authorized operation/);
  assert.doesNotMatch(bothDiagnosticsRoutes, /stop for the author's explicit next operation|Summarize and stop:/);
});

test("revise-draft resumes diagnostic queues at the next operation and plans undecided findings without accepting them", async () => {
  const [draft, gates, state, template] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8"),
  ]);
  const routes = gates.split("### Both diagnostics routes\n")[1]?.split("\n## ")[0];
  const characters = gates.split("## 4. Characters\n")[1]?.split("\n## ")[0];
  const plan = gates.split("## 5. Revision plan\n")[1]?.split("\n## ")[0];
  const skips = gates.split("## Direct entry and skips\n")[1]?.split("\n## ")[0];
  const chapter = gates.split("## 6. Chapter revision\n")[1]?.split("\n## ")[0];
  const loop = state.split("## Author decision loop\n")[1]?.split("\n## ")[0];
  const convergence = state.split("## Current-draft revision convergence\n")[1]?.split("\n## ")[0];

  assert.match(draft, /resume `diagnostics` .*legacy `awaiting_author` finding queue.*revise-draft:diagnostics-new/);
  assert.match(routes, /Resume incomplete work at the first missing step/);
  assert.match(routes, /Recheck the report, tracker, coverage, validation and session.*author's limits/);
  assert.match(routes, /With current, complete evidence, advance past legacy .*finding queues or next-operation waits without replaying prompts or republishing/);
  assert.match(routes, /\[Author decision loop\].*explicit decisions, limits and pauses/);
  assert.match(loop, /match tracker IDs to current reports or reusable coverage/);
  assert.match(loop, /every revision strategy, automatically include all relevant current in-scope `open` findings/);
  assert.match(loop, /open finding, missing required evidence or outstanding edit precludes a no-edit skip/);
  assert.match(loop, /Automatically adopt the verified revision plan.*batch order and file selection within the confirmed scope and authorized work/);
  assert.match(loop, /`Work performed` without requesting plan or file approval or creating a `plan` approval row/);
  assert.match(loop, /Adoption neither accepts findings nor authorizes edits.*`open` findings unchanged without `decide`/);
  assert.match(characters, /register coverage, refresh the review brief and verify with `check\.mjs --full` in order/);
  assert.match(characters, /Keep new findings `open`.*--operation revision-plan --status in_progress --session-note-stdin --digest.*when planning is in scope/);

  assert.match(plan, /Automatically draft the plan.*every relevant current in-scope `open` finding.*`structure`, `diagnostics` and `characters`/);
  assert.match(plan, /Match tracker IDs to current reports and reusable coverage.*inputs, subchecks and dependencies/);
  assert.match(plan, /exclude `deferred`, `dismissed`, `resolved` and `stale` findings from proposed edits/);
  assert.match(plan, /Recheck this set before reusing a plan or a no-edit skip/);
  assert.match(plan, /skipped only if required evidence is current, no accepted finding or confirmed request requires an edit and no relevant current `open` finding remains/);
  assert.match(skips, /analysis-only boundary deliver the results and end without proposing edits, adding operations or asking what to run next/);
  assert.match(skips, /no-edit skip.*\[5\. Revision plan\]\(#5-revision-plan\)/);
  assert.doesNotMatch(`${plan}\n${skips}`, /With no accepted edits, record|When no accepted finding requires edits,/);
  assert.match(plan, /Map every included ID to a batch or an explicit author deferral/);
  assert.match(template, /every revision strategy.*every relevant current in-scope `open` finding.*`Author decision`, enter `—` until the author explicitly decides/);
  assert.match(plan, /plan-only work deliver the draft with alternatives and end/);
  assert.match(draft, /legacy wait for plan or file approval.*#5-revision-plan/);
  assert.match(loop, /new or resumed `revision-plan` work.*#revision-plan-transition/);
  const transition = state.split("## Revision plan transition\n")[1]?.split("\n## ")[0];
  assert.match(transition, /legacy `revision-plan` wait.*as history.*explicit limits, pauses and decisions.*reuse a current plan or rebuild affected batches automatically.*first unfinished authorized item/);
  assert.match(transition, /set-pending --operation chapter-revision --status in_progress --session-note-stdin --digest.*first ready.*concrete edit proposal.*same turn/);
  assert.match(transition, /creative conflict or scope change only when it blocks the next item/);
  assert.match(chapter, /each planned `open` finding.*concrete manuscript candidate, including single-item batches/);
  assert.match(chapter, /Rejecting wording alone leaves the finding undecided/);
  assert.match(chapter, /Keep the finding `open` after candidate acceptance until the accepted fix is applied and verified by current evidence/);
  assert.match(convergence, /Every current finding has an author decision\..*no open finding/);
});

test("revise-draft revisits both audit gates after review and structural edits, rerunning only affected checks", async () => {
  const [draft, gates] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
  ]);
  const section = (name) => gates.split(`## ${name}\n`)[1]?.split("\n## ")[0];
  const loop = section("Revision loop");
  assert.match(draft, /After review or edits.*#revision-loop.*before resuming default revision/);
  assert.match(section("9. Current-scope review"), /review-only results.*#revision-loop.*after ingestion or on resume.*Other strategies retain their own review transitions/);
  assert.match(section("6. Chapter revision"), /#revision-loop.*before dependent batches or `prose`/);
  assert.match(section("7. Prose"), /verify stability.*#revision-loop.*before starting or resuming after edits/);
  assert.match(section("8. AI cleanup"), /second detection.*#revision-loop.*default `revise-draft`/);
  assert.match(section("4. Characters"), /On recheck.*#revision-loop.*choose the next operation/);
  assert.match(section("Diagnostics reading route"), /#revision-loop.*verify the `characters` gate even on reuse/);

  assert.match(loop, /Only for default authorized `revise-draft`.*#direct-entry-and-skips.*narrowed requested passes.*analysis-only and review-only.*pauses/);
  assert.match(loop, /On resume.*execution receipts before following `pending_action`/);
  assert.match(loop, /After `current-scope-review`, re-enter at step 1.*`open` findings.*or required upstream coverage is missing or stale.*Otherwise go to step 4/);
  assert.match(loop, /After structural `chapter-revision` edits, re-enter at step 1 before dependent batches or `prose`.*#stale-propagation.*every change/);
  assert.match(loop, /1\. Recheck the confirmed scope.*#automatic-baseline-publication.*missing or affected `draft-baseline`.*changed baseline hash invalidates all dependents/);
  assert.match(loop, /2\. .*`diagnostics` → `characters`.*both pass by reuse.*#strategy-switching-and-evidence-reuse.*#coverage-units-and-synthesis/);
  const switching = section("Strategy switching and evidence reuse");
  assert.match(switching, /End completed work with the result.*Route only when the author explicitly selects a next goal or requests a switch/);
  assert.match(switching, /reconcile interrupted writes or commits first.*At a stable operation gate, show only the matching strategy's exact command and await explicit invocation/);
  assert.match(switching, /expansion after creation to `revise-increment`.*current-draft revision convergence.*creation to `write-fiction`, full-book revision to `revise-fiction` and requested edits to `revise-request`/);
  assert.doesNotMatch(switching, /offer `(?:write-fiction|revise-)/i);
  assert.match(switching, /full local coverage units only when source-report identity, operation, paths and hashes, subchecks, and dependencies match/);
  assert.match(loop, /Run only missing or invalidated checks.*affected full-target synthesis.*update the coverage index.*without republishing/);
  assert.match(loop, /Continue independent unfinished work supported by current evidence first.*Record review gaps for step 4/);
  assert.match(loop, /3\. Reconcile IDs and author decisions.*#finding-identity-across-reruns.*#revalidating-stale-findings/);
  assert.match(loop, /`revision-plan` → `chapter-revision`.*every relevant current in-scope `open` finding from review and audits.*outstanding accepted or requested edits/);
  assert.match(loop, /Rebuild only affected unfinished work.*#revision-write-gate/);
  assert.match(loop, /With no such work, both gates passed.*no-edit skip.*#5-revision-plan.*`prose` → `ai-cleanup` → `current-scope-review`/);
  assert.match(loop, /Before dispatch, record the finding IDs or request.*changed input or dependency.*independent work.*Withhold these leads/);
  assert.match(loop, /4\. Require current coverage and full-target current-scope review after the latest edit.*recheck the triggers.*With no trigger.*#current-draft-revision-convergence-and-reports/);
  assert.match(section("Current-draft revision convergence and reports"), /#current-draft-revision-convergence.*--scope-id <target-scope-id> --require-execution/);
  assert.match(loop, /unchanged.*first unfinished step instead of cycling.*author gate.*concrete blocker as `blocked`/);
});

test("revise-draft resume verifies the final written fix and refreshes a stale plan even with no new findings", async () => {
  const gates = await readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8");
  const loop = gates.split("## Revision loop\n")[1]?.split("\n## ")[0];
  const [beforeBranch, branches] = loop.split("Choose by remaining work:");
  assert.match(beforeBranch, /3\. Reconcile IDs[\s\S]*written batches.*approvals.*backups.*execution receipts/);
  assert.match(beforeBranch, /accepted fixes against current text and evidence.*`decide --status resolved` only for verified fixes/);
  assert.match(beforeBranch, /even after the final batch.*stale plan.*scope.*baseline.*report.*batch results/i);
  assert.match(beforeBranch, /Preserve original batch versions.*never replay executed batches/);
  assert.match(branches, /With no such work.*current plan.*no-edit skip only for unedited work.*`prose`.*`current-scope-review`/);
});

test("stale IDs require evidence and decision history checks before reuse, skips or stability claims", async () => {
  const [state, operations, full] = await Promise.all([
    "revise-fiction/references/state-and-findings.md",
    "author-project/references/operations.md",
    "revise-fiction/references/stage-gates.md",
  ].map((file) => readFile(path.join(root, "skills", file), "utf8")));
  const stale = state.split("## Revalidating stale findings\n")[1]?.split("\n## ")[0];
  const record = operations.split("## Recording finding decisions\n")[1]?.split("\n## ")[0];
  assert.match(stale, /After ingestion or on resume.*before planning.*no-edit skip, stability checks or current-draft revision convergence/);
  assert.match(stale, /same ID and issue.*`stage`, finding `audit`.*target scope, paths, hashes, requested subchecks and dependencies/);
  assert.match(stale, /Check prior tracker reasons, linked reports and session history.*Reopening a decided finding requires an explicit author decision/);
  assert.match(stale, /provenance is uncertain.*block dependent work, skips, stability and current-draft revision convergence/);
  assert.match(stale, /Only for a verified recurrence on a previously undecided `stale` row.*decide-batch.*status: "open".*Omit the reason.*invalidation/);
  assert.match(stale, /`Work performed`, not `Author decisions`.*same ID in applicable planning.*remains undecided/);
  assert.match(record, /previously undecided rows to `open` only under \[Revalidating stale findings\]/);
  assert.match(record, /validate\.mjs --project-root.*refresh \[Review brief\].*refresh the navigation cache/);
  assert.match(full, /#revalidating-stale-findings.*before drafting, reusing a plan or recording a no-edit skip/);
  assert.match(full, /#revalidating-stale-findings.*blocks a stability claim.*override cannot resolve conflicting histories/);
});

test("revise-draft prompts, stage-gates, decision mapping, setup rules, and operations enforce M95 contracts", async () => {
  const [draft, draftGates, validationRef, reviewerPrompt, state, operations, setup, instructions] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/draft-baseline-validation.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/assets/AGENTS.md"), "utf8"),
  ]);

  const operationRouting = draftGates.split("## Operation routing\n")[1]?.split("\n## ")[0];
  const baselineSection = draftGates.split("## 2. Draft baseline\n")[1]?.split("\n## ")[0];
  const authoringContract = baselineSection?.split("### Authoring contract\n")[1]?.split("\n### Source-fidelity review\n")[0];
  const sourceFidelity = baselineSection?.split("### Source-fidelity review\n")[1]?.split("\n**Gate:**\n")[0];
  const baselineGate = baselineSection?.split("**Gate:**")[1];
  const charactersSection = draftGates.split("## 4. Characters\n")[1]?.split("\n## ")[0];
  const decisionLoop = state.split("## Author decision loop\n")[1]?.split("\n## ")[0];
  const backupCommit = operations.split("## Backup and creation commit\n")[1]?.split("\n## ")[0];

  assert.ok(operationRouting);
  assert.ok(authoringContract);
  assert.ok(sourceFidelity);
  assert.ok(baselineGate);
  assert.ok(charactersSection);
  assert.ok(decisionLoop);
  assert.ok(backupCommit);

  assert.doesNotMatch(authoringContract, /split the independent Source-fidelity pass/);
  assert.match(
    sourceFidelity,
    /When a scope exceeds ~8–10 assertions, split the independent Source-fidelity pass into ascending ID batches of ~8–10 assertions rather than a single oversized pass\. When read-only subagent capability is available and authorized, use one new, non-resume read-only subagent per batch \(in parallel when supported, or sequentially otherwise\) as the independent reviewer rather than same-context review\./,
  );
  assert.doesNotMatch(sourceFidelity, /use one new, non-resume read-only subagent as the independent reviewer/);

  assert.match(
    sourceFidelity,
    /For revisions with inline `path:line` \+ `「…」` verbatim quotation\(s\), cell 5 holds the complete final assertion including its inline citations and the main drafting flow uses cell 5 verbatim as the final Observed bullet without appending an extra trailing citation/,
  );
  assert.ok(
    sourceFidelity.includes(
      "``| O-005 | 她说明天一定联系。 | `manuscript/1.md:7` 原文为「可能明天联系」。 | revise | 她提到 `manuscript/1.md:7`「可能明天联系」。 |``",
    ),
  );
  assert.ok(
    sourceFidelity.includes("``- [O-005] 她提到 `manuscript/1.md:7`「可能明天联系」。``"),
  );
  assert.match(
    validationRef,
    /When an Observed bullet uses ASCII `"\.\.\."` or typographic `“\.\.\.”` around verbatim text from its cited lines, `validate\.mjs` emits a non-blocking warning\./,
  );
  assert.match(
    validationRef,
    /For a `revise` row, `validate\.mjs` compares the complete normalized cell 5 against the final Observed bullet when the bullet has parsed citation\(s\) and cell 5 has inline `path:line` \+ `「…」` \(or non-citation prose follows a parsed citation and cell 5 also has parsed citation\(s\)\)\.[\s\S]*For trailing citation-only bullets \(rejecting duplicated trailing citations without `「…」`\), the validator makes this comparison only when a parsed citation and all following citation-support syntax identify the assertion boundary, applying the same cell cleanup to both sides\./,
  );

  assert.match(reviewerPrompt, /<=10 assertions per batch/);
  assert.match(reviewerPrompt, /single-sentence rationale/);
  assert.match(reviewerPrompt, /complete final assertion with inline `path:line`\+`「…」` if inline/);
  assert.ok(
    reviewerPrompt.includes(
      "``| O-003 | 她说明天必来。 | `manuscript/1.md:7` 原文为「可能明天联系」。 | revise | 她提到 `manuscript/1.md:7`「可能明天联系」。 |``",
    ),
  );

  assert.match(authoringContract, /stated feelings and observed shifts/);
  assert.doesNotMatch(authoringContract, /arc trends/);
  assert.match(baselineGate, /principal characters, stated feelings and observed shifts/);
  assert.doesNotMatch(baselineGate, /current arc trends/);
  assert.match(operationRouting, /current arc trends/);
  assert.match(charactersSection, /arc trends/);

  const mappingRows = decisionLoop
    .split("\n")
    .filter((line) => /^\| .+ \| `(open|deferred|dismissed|resolved)` \|$/.test(line));
  assert.equal(mappingRows.length, 4);
  assert.match(decisionLoop, /\| Author decision on a finding \| `findings\.mjs decide --status` \|/);
  assert.match(decisionLoop, /\| Accept for later `revision-plan` \| `open` \|/);
  assert.match(decisionLoop, /\| Defer \| `deferred` \|/);
  assert.match(decisionLoop, /\| Reject \/ intentional \/ inapplicable \| `dismissed` \|/);
  assert.match(decisionLoop, /\| Fix applied and verified by current evidence \| `resolved` \|/);

  for (const text of [setup, instructions]) {
    assert.match(
      text,
      /reuse a literal command prefix \(such as `\/<name>` or `\$<name>`\) only when that exact syntax appeared in the author's message; otherwise display the exact unqualified registered skill name in backticks without guessing a prefix\./i,
    );
  }
  assert.match(setup, /reuse that command syntax for these entries/);

  assert.match(
    draft,
    /Run these dependent write commands \(`record-scope` followed by `set-pending --session-note-stdin --digest`\) serially \(for example, chained with `&&` or in sequential steps\), never as parallel concurrent write calls\./,
  );

  assert.match(backupCommit, /Before a manuscript or Story Bible edit/);
});

test("architecture docs stay synchronized with M94-M96 contracts", async () => {
  const architecture = await readFile(path.join(root, "docs/architecture.md"), "utf8");

  for (const token of [
    /canonical `Stated feelings and observed shifts` with `Current arc trends`(?: accepted as a)? legacy alias/,
    /cell 5 has inline `path:line` \+ `「…」`/,
    /non-citation prose follows a parsed citation and cell 5 also has parsed citation\(s\)/,
    /rejecting duplicated trailing citations without `「…」`/,
    /Observed bullet quotes verbatim text[^\n]*ASCII `"\.\.\."` or typographic `“\.\.\.”`/,
    /`<=10 assertions per batch`/,
    /colocates batch splitting in `### Source-fidelity review`/,
    /accept for later `revision-plan` -> `open`, defer -> `deferred`, reject\/intentional\/inapplicable -> `dismissed`, fix applied and verified by current evidence -> `resolved`/,
    /reuse a literal command prefix \(such as `\/<name>` or `\$<name>`\) only when that exact syntax appeared in the author's message/,
    /Run dependent shared-state writes \(`record-scope` followed by `set-pending --session-note-stdin --digest`\) serially/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("revise-draft disclosure, automatic transitions, setup deduplication and CLI docs stay synchronized", async () => {
  const [draft, draftGates, validationRef, reviewerPrompt, setup, operations] = await Promise.all([
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/draft-baseline-validation.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/assets/source-fidelity-reviewer-prompt.md"), "utf8"),
    readFile(path.join(root, "skills/setup-author-toolkit/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/author-project/references/operations.md"), "utf8"),
  ]);

  assert.match(draft, /after scope confirmation, finish `intake`, automatically derive and save `draft-baseline` and continue into `diagnostics` in the same turn/);
  assert.match(draft, /Advance automatically through `characters` into `revision-plan` with current in-scope `open` findings/);
  assert.match(draft, /After each verified operation or decision.*next authorized operation `in_progress`.*execute it in the same turn/);
  assert.match(draft, /`blocked` for actual blockers.*`awaiting_author` for real decisions or an end or pause.*reason and no question/);
  assert.ok(
    reviewerPrompt.length > 0 && reviewerPrompt.length <= 2450,
    `source-fidelity-reviewer-prompt.md should stay well under 2500 chars: actual ${reviewerPrompt.length}`,
  );
  assert.match(
    reviewerPrompt,
    /An all-keep batch is a normal outcome for accurate drafts; emit the rows immediately after deciding the last ID\./,
  );
  assert.doesNotMatch(reviewerPrompt, /without second-guessing earlier IDs/);

  assert.match(validationRef, /^# Draft-baseline validation reference$/m);
  assert.match(validationRef, /\[2\. Draft baseline\]\(stage-gates\.md#2-draft-baseline\)/);
  assert.match(validationRef, /\[source-fidelity reviewer prompt\]\(\.\.\/assets\/source-fidelity-reviewer-prompt\.md\)/);

  const setupStep1FirstLine = setup.match(/^1\. .+$/m)?.[0];
  assert.ok(setupStep1FirstLine);
  assert.doesNotMatch(setupStep1FirstLine, /rather than enumerating skill or payload directories/);

  const bothPublicationRoutes = draftGates.split("### Both publication routes\n")[1]?.split("\n## ")[0];
  const scaffoldReport = operations.split("## Scaffold report\n")[1]?.split("\n## ")[0];
  const coverageIndex = operations.split("## Coverage index\n")[1]?.split("\n## ")[0];
  const setPending = operations.split("## Set pending\n")[1]?.split("\n## ")[0];
  const backupCommit = operations.split("## Backup and creation commit\n")[1]?.split("\n## ")[0];

  assert.ok(bothPublicationRoutes);
  assert.ok(scaffoldReport);
  assert.ok(coverageIndex);
  assert.ok(setPending);
  assert.ok(backupCommit);

  assert.doesNotMatch(bothPublicationRoutes, /--approval-id|--updated-at|--confirmation/);
  assert.doesNotMatch(backupCommit, /--confirmation/);
  assert.match(setPending, /<<'EOF'/);
  assert.match(setPending, /without shell expansion/);
  assert.match(scaffoldReport, /create missing parent directories automatically \(no separate `mkdir -p` needed\)/);
  assert.match(coverageIndex, /create missing parent directories automatically \(no separate `mkdir -p` needed\)/);
});

test("architecture docs stay synchronized with M98-M100 contracts", async () => {
  const architecture = await readFile(path.join(root, "docs/architecture.md"), "utf8");

  for (const token of [
    /five required files including `references\/draft-baseline-validation\.md` and `assets\/source-fidelity-reviewer-prompt\.md`/,
    /5 for `revise-draft`, including `references\/draft-baseline-validation\.md` and `assets\/source-fidelity-reviewer-prompt\.md`/,
    /positively calibrates an all-`keep` batch as a normal outcome for accurate drafts/,
    /`skills\/revise-draft\/references\/draft-baseline-validation\.md` provides on-demand progressive disclosure/,
    /on a `proposed` draft baseline, leave `- Updated at:` empty or reuse a UTC timestamp already returned by a CLI in the same turn rather than running `date -u`/,
    /`check\.mjs --full`.*--operation characters --status in_progress.*advance to `revision-plan` in the same turn/,
    /single-quoted heredoc \(`<<'EOF'`\) without shell expansion/,
    /both `--output` and `--output-dir` create missing parent directories automatically with no separate `mkdir -p` needed/,
    /Both unit writes and index registration create missing parent directories automatically \(no separate `mkdir -p` needed\)/,
  ]) {
    assert.match(architecture, token, `docs/architecture.md missing ${token}`);
  }
});

test("four revision strategies derive exact write approval from informed candidate decisions after combined checks", async () => {
  const [state, fictionGates, draftGates, planTemplate, fiction, draft, increment, request] = await Promise.all([
    readFile(path.join(root, "skills/revise-fiction/references/state-and-findings.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/references/stage-gates.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8"),
    readFile(path.join(root, "skills/revise-fiction/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-draft/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-increment/SKILL.md"), "utf8"),
    readFile(path.join(root, "skills/revise-request/SKILL.md"), "utf8"),
  ]);

  const decisionLoop = state.split("## Author decision loop\n")[1]?.split("\n## ")[0];
  const concreteProposals = decisionLoop?.split("### Concrete edit proposals\n")[1];
  const authorApprovals = state.split("## Author approvals\n")[1]?.split("\n## ")[0];
  assert.ok(decisionLoop);
  assert.ok(concreteProposals);
  assert.ok(authorApprovals);

  assert.doesNotMatch(decisionLoop, /A coherent scope or edit batch is one decision/);
  assert.match(decisionLoop, /A coherent scope or single-item proposal is one decision/);
  assert.match(decisionLoop, /Use natural language.*only what the author needs to understand the result, decide or act.*material limits, risks and blockers/);
  assert.match(decisionLoop, /Keep full records of validation, scope, versions, approvals, backups, coverage, evidence and sessions; preserve machine output/);
  assert.match(decisionLoop, /technical details only on request or as needed to resolve an exception.*skip routine or repeated ones/);
  assert.match(decisionLoop, /End with the result when no action is needed.*current question or options.*no queue or invocation summary/);
  assert.match(concreteProposals, /context-fit\.md.*#revision-write-gate.*before presenting even one edit or resuming a selection/);
  assert.match(concreteProposals, /Default to one active item.*draft other candidates only as needed.*active item and queue internally in `pending_action\.reason` and the session note/);
  assert.match(concreteProposals, /single candidate.*each item in an author-requested batch.*on resume and after feedback.*present in order/);
  const steps = concreteProposals.match(/^\d+\. .+$/gm);
  assert.equal(steps?.length, 4);
  assert.match(steps[0], /Short title.*Locate the change.*candidate, finding or batch IDs when helpful/);
  assert.match(steps[1], /Issue first.*Read each linked finding's `issue` by ID.*`Current report`.*current evidence/);
  assert.match(steps[1], /body's qualifications and latest author corrections.*specific problem and its effect in the author's language.*Preserve supported cause and effect.*paraphrasing.*label uncertain interpretations/);
  assert.match(steps[1], /ID, edit action or benefit cannot replace.*Omit a separate recommendation when the fix is obvious.*retain `recommendation` in the report/);
  assert.match(steps[2], /verbatim original text and exact candidate.*concrete result.*context.*repetition, continuity or flow.*then the tradeoff/);
  assert.match(steps[3], /End with three choices:.*Accept C1.*write this exact change directly if the combined checks pass \/ Revise with feedback \/ Reject or defer.*conditional write notice before the decision/);
  assert.match(concreteProposals, /After feedback repeat the context-fit check and re-present.*Rejecting wording alone leaves the finding open/);
  assert.match(concreteProposals, /`dismissed` or `deferred` through `author-project` with `decide`; split off edit-only deferrals/);
  assert.match(concreteProposals, /partial acceptance and batch splitting.*Combine only the accepted edits.*dependency conflicts/);
  assert.match(concreteProposals, /If none are accepted, record the outcome without approval or write/);

  const gate = state.split("## Revision write gate\n")[1]?.split("\n## ")[0];
  assert.ok(gate);
  assert.match(gate, /Only for `chapter-revision`, `prose` and `ai-cleanup`.*including direct entries and narrowed requested passes/);
  assert.match(gate, /Before the decision.*#concrete-edit-proposals.*exact change and its scope recognizable.*affected paths and actions.*risk/);
  assert.match(gate, /conditional write authorization in the accept option itself.*接受 C1，检查通过后直接写入 \/ 按反馈修改 \/ 拒绝或推迟.*without a separate preamble/);
  assert.match(gate, /Adapt it for a requested final check or pause: writing must wait/);
  assert.match(gate, /Internally bind each candidate to its operation, confirmed scope, exact paths, actions and input versions before asking/);
  assert.match(gate, /Save the binding, notice, candidate ID, exact version shown, limits, pauses and requested checks in the session note.*link each explicit decision to that record.*durable, versioned reference/);
  assert.doesNotMatch(`${decisionLoop}\n${gate}`, /show the authorization details|Explain up front|List remaining items|After a verified text-only write I'll refresh/);
  assert.match(gate, /assemble only explicitly accepted edits.*combined context-fit replacement read even for a single item or split sub-batch/);
  assert.match(gate, /current versions and dependencies, no conflict or unresolved intent, no expansion.*no outstanding pause or requested final check/);
  assert.match(gate, /Honor a pause.*requested final check and obtain explicit approval/);
  assert.match(gate, /Resolve ambiguity, overlap, dependency conflicts, new intent or changed boundaries with the author/);
  assert.match(gate, /input drift, block and reconcile first.*re-present any new wording or changed candidate, paths, actions or versions for explicit acceptance/);
  assert.match(gate, /finding decision, plan, `continue`, silence or legacy selection without write authorization is insufficient/);
  assert.match(gate, /On resume, require evidence of the exact informed decisions or obtain fresh explicit approval/);
  assert.match(gate, /interrupted write.*#execution-recovery-and-reconciliation.*before any new approval or publication/);
  assert.match(gate, /one exact `edit` approval.*without a second prompt.*`record-approval`.*`record-backup`.*`complete-write`.*#revision-scope-after-edits/);
  assert.match(authorApprovals, /#revision-write-gate.*bind the `edit` approval only to the accepted sub-batch/);
  assert.match(authorApprovals, /creation acceptance requires manuscript `edit` and separate publication `scope` approvals/);
  assert.match(authorApprovals, /Story Bible changes require author confirmation and separate exact `story-bible` edit approval.*Restores require separate explicit approval and a safety backup/);

  for (const [label, gates] of [
    ["revise-fiction/references/stage-gates.md", fictionGates],
    ["revise-draft/references/stage-gates.md", draftGates],
  ]) {
    const plan = gates.split("## 5. Revision plan\n")[1]?.split("\n## ")[0];
    const chapter = gates.split("## 6. Chapter revision\n")[1]?.split("\n## ")[0];
    const prose = gates.split("## 7. Prose\n")[1]?.split("\n## ")[0];
    const aiCleanup = gates.split("## 8. AI cleanup\n")[1]?.split("\n## ")[0];
    assert.ok(plan, `${label}: 5. Revision plan`);
    assert.ok(chapter, `${label}: 6. Chapter revision`);
    assert.ok(prose, `${label}: 7. Prose`);
    assert.ok(aiCleanup, `${label}: 8. AI cleanup`);

    assert.match(plan, /cross-item dependencies so `chapter-revision` can review concrete rewrites one item at a time and split or partially accept a batch cleanly/, label);
    assert.match(plan, /automatically adopt the verified plan and in-scope files.*first ready candidate in the same turn/, label);

    for (const operation of [chapter, prose, aiCleanup]) {
      assert.match(operation, /#revision-write-gate.*through .*scope refresh/, label);
      assert.match(operation, /conditional accept option for each candidate.*record exact `edit` approval.*combined context-fit/i, label);
      assert.doesNotMatch(operation, /before requesting exact `edit` approval|obtain explicit confirmation of the updated scope|Explain conditional authorization before review/, label);
    }
    assert.match(chapter, /#concrete-edit-proposals.*partial acceptance and batch splitting/, label);
    assert.match(chapter, /Every planned batch \(or split sub-batch\) is completed for its accepted edits, split with rejected or deferred items explicitly recorded, or explicitly deferred/, label);
    assert.match(prose, /accepted fixes have exact `edit` approvals, backups, and execution receipts/, label);
    assert.match(aiCleanup, /second(?:-pass)? detection/, label);
    assert.match(aiCleanup, /accepted rewrite(?:s)? (?:has|have) exact `edit` approval/, label);
  }

  assert.match(planTemplate, /automatically adopt the verified batches within the authorized scope.*first ready candidate/);
  assert.match(planTemplate, /Concrete edit proposals and Revision write gate for each item, including in requested batches.*end each proposal with the three choices.*conditional write authorization in the accept option/);
  assert.match(planTemplate, /split deferred items into explicit sub-batches \(for example `B1a` \/ `B1b`\).*surface dependency conflicts, and combine only the accepted edits for the combined context-fit replacement read/);
  assert.match(planTemplate, /batch splits or partial rejections\/deferrals during `chapter-revision`/);

  for (const [label, skill] of [
    ["revise-fiction", fiction],
    ["revise-draft", draft],
    ["revise-increment", increment],
    ["revise-request", request],
  ]) {
    assert.match(skill, /#author-decision-loop/, label);
    assert.match(skill, /#concrete-edit-proposals.*one active item by default and each item in requested batches.*on resume or after feedback/, label);
    assert.match(skill, /Record internally.*scope.*coverage.*approvals and backups/i, label);
    assert.doesNotMatch(skill, /Finish each invocation with|report progress briefly|Explain up front|queuing remaining items as context/, label);
    assert.ok(gate.includes(`\`${label}\``), label);
    assert.match(skill, /`chapter-revision`, `prose` and `ai-cleanup`.*#revision-write-gate.*from first proposal through recovery/, label);
    assert.match(skill, /State conditional write authorization in each accept option/, label);
    assert.match(skill, /clean combined context-fit check.*record `edit` approval for only the accepted subset without asking again.*`record-backup` and `complete-write`/, label);
    assert.match(skill, /--verify --propose-scope --auto-confirm-scope.*#revision-scope-after-edits.*Honor requested final checks and pauses/, label);
    assert.doesNotMatch(skill, /Separate per-item content selection|explicit .*post-edit scope confirmation/, label);
  }
  assert.match(draftGates.split("## Direct entry and skips\n")[1]?.split("\n## ")[0], /#revision-write-gate.*direct fixes and rewrites/);
  assert.match(planTemplate, /clean, unchanged accepted subset within authorized bounds.*without another prompt.*link candidate IDs, paths, actions and input versions.*Return changed or conflicting candidates for review/);
  assert.match(fictionGates, /included chapters in order, exclusions and any changes.*explicit author confirmation before `--confirm`/);
  assert.match(increment, /explicit author confirmation.*obtain confirmation for new or expanded work.*included chapters in order, exclusions.*revision or rechecking/);
  assert.match(request, /included chapters in order and exclusions.*explicit author confirmation.*affected passages, review boundary.*explicit confirmation of the request plan and review boundary/);
  assert.doesNotMatch(draftGates, /Give one short progress update|finish the invocation summary|report progress briefly/);
});

test("revision scope refresh requires verified execution and leaves exceptional cases for recovery or confirmation", async () => {
  const [project, operations, session, ask, handoff, template, workshop, prose, lineEditing, chineseLineEditing] = await Promise.all([
    "author-project/SKILL.md",
    "author-project/references/operations.md",
    "author-project/assets/session-note-template.md",
    "ask-author/SKILL.md",
    "author-handoff/SKILL.md",
    "author-handoff/assets/handoff-template.md",
    "fiction-workshop/SKILL.md",
    "prose-mechanics/SKILL.md",
    "fiction-workshop/references/line-editing.md",
    "fiction-workshop/references/chinese-line-editing.md",
  ].map((file) => readFile(path.join(root, "skills", file), "utf8")));
  const complete = operations.split("## Complete write\n")[1]?.split("\n## ")[0];
  const scope = operations.split("## Revision scope after edits\n")[1]?.split("\n## ")[0];
  const recovery = operations.split("## Execution recovery and reconciliation\n")[1]?.split("\n## ")[0];
  assert.match(project, /--verify --propose-scope --auto-confirm-scope.*#revision-scope-after-edits/);
  assert.match(complete, /`chapter-revision`, `prose` or `ai-cleanup`.*only `modify`.*matching confirmed scope.*--verify --propose-scope --auto-confirm-scope.*without `--commit`/);
  assert.match(complete, /author-requested pause or check before scope confirmation, omit `--auto-confirm-scope`.*Ineligible batches omit both scope flags/);
  assert.match(scope, /Only after evidence, receipt and successful verification.*same ID, description, ordered paths and exclusions.*verified output hashes.*other hashes unchanged/);
  assert.match(scope, /exit 0, linked receipt, `verification.valid: true`, `scope_proposal.valid: true` and `scope_proposal.current_scope.status` of `confirmed`/);
  assert.match(scope, /`--verify --propose-scope` alone leaves a proposal.*Retries with evidence or a receipt are read-only for scope/);
  assert.match(scope, /failure, missing result or unexpected drift.*block dependent work.*Never republish to repair scope/);
  assert.match(scope, /missing proposal.*#record-scope.*membership, order or exclusion changes require a new ID.*`proposed`.*explicit author confirmation before `record-scope --confirm`/);
  assert.match(scope, /verified execution and confirmed scope.*stale propagation.*refresh required baseline evidence.*unless paused/);
  assert.match(recovery, /only with the same authorized batch.*#revision-write-gate.*before any remaining write.*#revision-scope-after-edits/);
  assert.match(session, /prior write notice.*exact version.*pause or requested check.*automatic version-only scope refresh under `Work performed`/);
  for (const route of [ask, handoff, template]) {
    assert.match(route, /missing candidate authorization to review and proposed post-edit scopes to inspection and explicit confirmation/);
  }
  for (const callee of [workshop, prose]) {
    assert.match(callee, /#revision-write-gate.*explicit acceptance conditionally authorizes the exact write/);
    assert.match(callee, /For standalone writes obtain explicit approval/);
  }
  assert.match(lineEditing, /conditional authorization from explicit acceptance.*standalone writes require separate approval/);
  assert.match(chineseLineEditing, /核对新措辞暗含的动作、人物关系和交际场合.*试删概括/);
  assert.match(chineseLineEditing, /共享修订遵循调用策略的作者决定循环.*独立使用时.*精确写入批准/);
});

test("revise-draft reading routes and core skill/instruction files stay within deterministic context budgets", async () => {
  const setupRoot = path.join(root, "skills", "setup-author-toolkit");
  const markdownSections = path.join(setupRoot, "scripts", "markdown-sections.mjs");

  const fileBudgets = {
    "skills/ask-author/SKILL.md": 7800,
    "skills/author-handoff/SKILL.md": 7200,
    "skills/author-project/SKILL.md": 15300,
    "skills/author-review/SKILL.md": 10600,
    "skills/character-archetypes/SKILL.md": 10100,
    "skills/fiction-workshop/SKILL.md": 19200,
    "skills/narrative-nonfiction/SKILL.md": 17200,
    "skills/prose-mechanics/SKILL.md": 19300,
    "skills/revise-draft/SKILL.md": 17300,
    "skills/revise-fiction/SKILL.md": 12000,
    "skills/revise-increment/SKILL.md": 13800,
    "skills/revise-request/SKILL.md": 16700,
    "skills/setup-author-toolkit/SKILL.md": 12800,
    "skills/story-structure/SKILL.md": 9000,
    "skills/write-fiction/SKILL.md": 10500,
    "skills/setup-author-toolkit/assets/AGENTS.md": 3100,
    "skills/author-project/references/operations.md": 35300,
    "skills/revise-draft/references/stage-gates.md": 63600,
  };
  for (const skill of expectedSkills.filter((name) => name !== "avoid-ai-writing")) {
    assert.ok(
      Object.hasOwn(fileBudgets, `skills/${skill}/SKILL.md`),
      `fileBudgets missing first-party skill: skills/${skill}/SKILL.md`,
    );
  }
  assert.ok(
    Object.hasOwn(fileBudgets, "skills/revise-draft/references/stage-gates.md"),
    "fileBudgets must cover skills/revise-draft/references/stage-gates.md",
  );
  for (const [relativePath, budget] of Object.entries(fileBudgets)) {
    const content = await readFile(path.join(root, relativePath), "utf8");
    assert.ok(
      content.length > 0 && content.length <= budget,
      `${relativePath} exceeded context budget: actual ${content.length} chars > budget ${budget} chars`,
    );
  }

  const skillsRoot = path.resolve(setupRoot, "..");
  const routeBudgets = {
    "revise-draft:first-scope-before": 24600,
    "revise-draft:first-scope-after-cont": 32000,
    "revise-draft:first-scope-after-new": 55900,
    "revise-draft:baseline-pub-cont": 19600,
    "revise-draft:baseline-pub-new": 43600,
    "revise-draft:diagnostics-cont": 28700,
    "revise-draft:diagnostics-new": 68200,
    "revise-draft:characters-cont": 7900,
    "revise-draft:revision-plan-cont": 10200,
    "revise-draft:chapter-revision-cont": 19700,
    "revise-draft:chapter-revision-new": 48800,
    "revise-draft:post-write-cont": 11100,
  };
  assert.deepEqual(Object.keys(routeBudgets), Object.keys(READING_ROUTES));
  for (const [route, budget] of Object.entries(routeBudgets)) {
    const result = spawnSync(process.execPath, [markdownSections, "--route", route], {
      cwd: root,
      encoding: "utf8",
      shell: false,
    });
    assert.equal(result.status, 0, `${route}: ${result.stderr}`);
    const normalized = result.stdout.replaceAll(skillsRoot, "<skills-root>");
    const actual = normalized.length;
    assert.ok(
      actual > 0 && actual <= budget,
      `route ${route} exceeded context budget: actual ${actual} chars > budget ${budget} chars`,
    );
  }
});
