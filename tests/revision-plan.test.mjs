import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, link, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { patchRevisionPlan, verifyRevisionPlan as verify } from "../scripts/lib/index.mjs";
import { sha256 } from "../scripts/lib/state-files.mjs";
import { exampleRoot, readManifest, root } from "./helpers.mjs";

const template = await readFile(path.join(root, "skills/revise-fiction/assets/revision-plan-template.md"), "utf8");
const { current_scope: scope } = await readManifest();
const file = scope.files[0];
const finding = `| STRUCT-001 | warning | 复核 \\| 线索 | \`${file.path}\` | 无 | B3 | — |`;
const batch = `| B3 | chapter-revision | \`${file.path}\` | 修改 \`a|b\` 的提示 | — | — | proposed | — |`;
const dependent = `| B4 | chapter-revision | ${file.path} | 依赖 B3 | — | — | in_progress | — |`;
const story = "| B3 | story-bible | story-bible.md | Clarify motivation | — | — | deferred | — |";
const pairs = scope.files.map(({ path, sha256 }) => [path, sha256]);
const storyPair = JSON.stringify(["story-bible.md", sha256(await readFile(path.join(exampleRoot(), "story-bible.md")))]);
const cli = "skills/setup-author-toolkit/scripts/revision-plan.mjs";
const plan = template.replace("- Plan ID:", "- Plan ID: plan")
  .replace("- Created or revised at:", "- Created or revised at: 2026-01-18T00:00:00Z")
  .replace("- Scope ID and input versions:", `- Scope ID and input versions: ${scope.scope_id}; ${JSON.stringify(pairs)}`)
  .replace("- Story Bible version:", `- Story Bible version: ${storyPair}`)
  .replace("- Draft baseline version:", "- Draft baseline version: unused")
  .replace(/(## Finding actions[^]*?\|---[^\n]+)/, `$1\n${finding}`)
  .replace(/(## Chapter batches[^]*?\|---[^\n]+)/, `$1\n${batch}\n${dependent}`)
  .replace(/(## Story Bible batches[^]*?\|---[^\n]+)/, `$1\n${story}`);

function verifyRevisionPlan(project, markdown) {
  return verify(project, markdown, { plan: "plan.md" });
}

function patch(markdown, set, id = "B3", section = "Chapter batches") {
  return patchRevisionPlan(markdown, { section, id, set });
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const project = await mkdtemp(path.join(root, ".test-output/revision-plan-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await cp(exampleRoot(), project, { recursive: true });
  return project;
}

function run(script, args, status = 0, input) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], { encoding: "utf8", input });
  assert.equal(result.status, status, result.stderr);
  return result;
}

function refreshArgs(project) {
  return ["patch", "--project-root", project, "--plan", "plan.md", "--refresh", "--plan-id", "next",
    "--revised-at", "2026-01-20T00:00:00Z", "--append-change", "Reassessed findings."];
}

test("installed verify --summary separates plan decisions, tracker matches and verified batch counts", async (t) => {
  const project = await fixture(t);
  const tracker = path.join(project, "audit-tracker.md");
  const tracked = (await readFile(tracker, "utf8"))
    .replace(/(\| STRUCT-002 .*)\| open \|/, "$1| resolved |")
    .replace(/(\| STRUCT-003 .*)\| open \|/, "$1| stale |");
  await writeFile(tracker, tracked);
  const input = path.join(project, "plan.md");
  const current = plan.replace(finding, [
    finding.replace("STRUCT-001", "`STRUCT-003`").replace("—", "-"),
    finding.replace("—", "Accepted for later revision"),
    finding.replace("STRUCT-001", "STRUCT-002").replace("—", "Fixed"),
    finding.replace("STRUCT-001", "REQUEST-001"),
  ].join("\n"));
  await writeFile(input, current);
  const args = ["verify", "--project-root", project, "--plan", "plan.md"];
  const totals = { valid: true, batches: 3, findings: 4 };
  assert.deepEqual(JSON.parse(run(cli, args).stdout), totals);
  const result = JSON.parse(run(cli, [...args, "--summary", "--json"]).stdout);
  assert.deepEqual(result, {
    ...totals,
    summary: {
      findings_by_status: {
        open: { count: 1, ids: ["STRUCT-001"] },
        resolved: { count: 1, ids: ["STRUCT-002"] },
        deferred: { count: 0, ids: [] },
        dismissed: { count: 0, ids: [] },
        stale: { count: 1, ids: ["STRUCT-003"] },
        unmatched: { count: 1, ids: ["REQUEST-001"] },
      },
      undecided_rows: 2,
      batches_by_status: { proposed: 1, in_progress: 1, approved: 0, done: 0, deferred: 1 },
    },
  });
  assert.equal(await readFile(input, "utf8"), current);
  assert.equal(await readFile(tracker, "utf8"), tracked);
  assert.equal(run(cli, [...args, "--summary", "--historical"], 2).stdout, "");
  assert.equal(run(cli, ["patch", ...args.slice(1), "--summary", "--plan-id", "new"], 2).stdout, "");
  await writeFile(input, current.replace(file.sha256, "0".repeat(64)));
  const stale = run(cli, [...args, "--summary"], 1);
  assert.equal(stale.stdout, "");
  assert.match(stale.stderr, /manuscript input version/);
});

test("verify --batch selects exact links and decisions across tables only after checking the whole plan", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const selected = finding.replace("B3", "`B3`").replace("—", "保留");
  const unrelated = finding.replace("STRUCT-001", "STRUCT-002").replace("B3", "B30");
  const current = plan.replace(finding, `${selected}\n${unrelated}`);
  await writeFile(input, current);
  const args = ["verify", "--project-root", project, "--plan", "plan.md", "--batch", "B3"];
  const result = JSON.parse(run(cli, args).stdout);
  assert.equal(result.batches, 3);
  assert.equal(result.findings, 2);
  assert.equal(result.summary, undefined);
  assert.deepEqual(result.selection.batches.map(({ section, row }) => [section, row.Operation]), [
    ["Chapter batches", "chapter-revision"], ["Story Bible batches", "story-bible"],
  ]);
  assert.equal(result.selection.finding_actions.length, 1);
  assert.equal(result.selection.finding_actions[0]["Finding ID"], "STRUCT-001");
  assert.equal(result.selection.finding_actions[0]["Author decision"], "保留");
  assert.equal(JSON.parse(run(cli, [...args, "--summary"]).stdout).summary.undecided_rows, 1);
  assert.match(run(cli, args.with(-1, "missing"), 1).stderr, /unknown batch/);
  assert.equal(run(cli, [...args, "--historical"], 2).stdout, "");
  await writeFile(input, current.replace(dependent, dependent.replace("in_progress", "done")));
  assert.match(run(cli, args, 1).stderr, /B4.*approved edit/);
});

test("refresh-inputs snapshots only declared versions, preserving scope, path order and verification at save", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const old = plan.replace(file.sha256, sha256("old")).replace(storyPair, JSON.stringify(["story-bible.md", sha256("old")]));
  await writeFile(input, old);
  const args = ["refresh-inputs", "--project-root", project, "--plan", "plan.md", "--json"];
  const snapshot = run(cli, args).stdout;
  assert.deepEqual(JSON.parse(snapshot), { inputs: pairs, story_bible: JSON.parse(storyPair) });
  assert.equal(await readFile(input, "utf8"), old);
  const patch = [...refreshArgs(project), "--section", "Chapter batches", "--id", "B3", "--set", "Revision status=in_progress"];
  const unchanged = '{"inputs":"unchanged"}';
  assert.match(run(cli, patch, 1, "{}").stderr, /nonempty object.*"inputs":"unchanged"/);
  assert.match(run(cli, patch, 1, unchanged).stderr, /manuscript input version/);
  assert.ok(run(cli, patch, 0, snapshot).stdout.includes(batch.replace("proposed", "in_progress")));
  for (const invalid of [
    plan.replace(scope.scope_id, "different"), plan.replace(JSON.stringify(pairs), JSON.stringify(pairs.toReversed())),
    plan.replace(storyPair, '["story-bible.md","invalid"]'), plan.replace("Plan ID: plan", "Plan ID: other"),
  ]) {
    await writeFile(input, invalid);
    assert.equal(run(cli, args, 1).stdout, "");
  }
  await writeFile(path.join(project, "draft-baseline.md"), "Checked baseline");
  await writeFile(input, plan.replace("version: unused", `version: ["draft-baseline.md","${sha256("old")}"]`));
  const withDraft = run(cli, args).stdout;
  assert.deepEqual(JSON.parse(withDraft).draft_baseline, ["draft-baseline.md", sha256("Checked baseline")]);
  await writeFile(path.join(project, "draft-baseline.md"), "Intervening change");
  assert.match(run(cli, [...patch, "--save"], 1, withDraft).stderr, /Draft baseline version/);
  await writeFile(input, plan);
  const saved = JSON.parse(run(cli, [...patch, "--save"], 0, unchanged).stdout);
  assert.ok((await readFile(path.join(project, saved.path), "utf8")).includes(JSON.stringify(pairs)));
  await writeFile(path.join(project, file.path), "Unconfirmed change");
  assert.match(run(cli, args, 1).stderr, /invalid project/);
});

test("installed patch --refresh replaces only selected pending rows and verifies explicit inputs before printing", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const source = `\uFEFF${plan.replace(file.sha256, sha256("previous")).replace(storyPair, '["story-bible.md","old"]')}\n- Earlier decision\n`
    .replaceAll("\n", "\r\n");
  await writeFile(input, source);
  await writeFile(path.join(project, "draft-baseline.md"), "New draft");
  const draft = ["draft-baseline.md", sha256("New draft")];
  const refresh = {
    inputs: pairs, story_bible: JSON.parse(storyPair), draft_baseline: draft,
    source_reports: "reports/new.md", other_evidence: "Confirmed request, session C1.",
    replace_pending: {
      "Finding actions": [
        ["STRUCT-002", "warning", "复查 \\| 新线索", file.path, "无", "B5", "—"],
        ["STRUCT-003", "note", "Recheck `a|b`", file.path, "—", "B5", "—"],
      ],
      "Chapter batches": [["B5", "chapter-revision", file.path, "Review clues", "—", "—", "in_progress", "—"]],
      "Story Bible batches": [],
    },
  };
  const row = { section: "Finding actions", id: "STRUCT-001", set: { "Author decision": "推迟" } };
  const args = [...refreshArgs(project), "--row", JSON.stringify(row)];
  const { stdout } = run(cli, args, 0, JSON.stringify(refresh));
  const formatted = (values) => values.map((cells) => `| ${cells.join(" | ")} |`).join("\r\n");
  assert.equal(stdout, source.replace("Plan ID: plan", "Plan ID: next").replace("2026-01-18", "2026-01-20")
    .replace(sha256("previous"), file.sha256).replace('["story-bible.md","old"]', storyPair)
    .replace("Draft baseline version: unused", `Draft baseline version: ${JSON.stringify(draft)}`)
    .replace("character reports:", "character reports: reports/new.md")
    .replace("confirmed requests:", "confirmed requests: Confirmed request, session C1.")
    .replace(finding, `${finding.replace("—", "推迟")}\r\n${formatted(refresh.replace_pending["Finding actions"])}`)
    .replace(`${batch}\r\n${dependent}`, formatted(refresh.replace_pending["Chapter batches"]))
    .replace("- Earlier decision", "- Earlier decision\r\n- Reassessed findings."));
  assert.equal(await readFile(input, "utf8"), source);
  const relative = ".author-toolkit/revision-plan/next.md";
  const saved = run(cli, [...args, "--save", "--json"], 0, JSON.stringify(refresh));
  assert.deepEqual(JSON.parse(saved.stdout), { path: relative, sha256: sha256(stdout) });
  assert.equal(await readFile(path.join(project, relative), "utf8"), stdout);
  const verified = run(cli, ["verify", "--project-root", project, "--plan", relative]);
  assert.deepEqual(JSON.parse(verified.stdout), { valid: true, batches: 2, findings: 3 });
  const retry = run(cli, [...args, "--save"], 1, JSON.stringify({ ...refresh, other_evidence: "Other" }));
  assert.match(retry.stderr, /EEXIST/);
  assert.equal(retry.stdout, "");
  assert.equal(await readFile(path.join(project, relative), "utf8"), stdout);
  assert.equal(await readFile(input, "utf8"), source);
  assert.deepEqual(await readdir(path.dirname(path.join(project, relative))), ["next.md"]);
});

test("installed patch --save requires a verified refresh and the project lock", async (t) => {
  const project = await fixture(t);
  await writeFile(path.join(project, "plan.md"), plan);
  const args = [...refreshArgs(project), "--save"];
  const input = JSON.stringify({ inputs: pairs });
  assert.equal(run(cli, args.filter((arg) => arg !== "--refresh"), 2).stdout, "");
  assert.equal(run(cli, [...args, "--save"], 2, input).stdout, "");
  assert.equal(run(cli, [...refreshArgs(project), "--json"], 2, input).stdout, "");
  const stale = JSON.stringify({ inputs: pairs.with(0, [file.path, sha256("previous")]) });
  assert.match(run(cli, args, 1, stale).stderr, /manuscript input version/);
  assert.match(run(cli, args.with(args.indexOf("next"), "../escape"), 1, input).stderr, /filename stem/);
  const lock = path.join(project, "backups/.writes.lock");
  await writeFile(lock, "busy");
  assert.match(run(cli, args, 1, input).stderr, /another project write/);
  assert.equal(await readFile(lock, "utf8"), "busy");
  await assert.rejects(readdir(path.join(project, ".author-toolkit/revision-plan")), { code: "ENOENT" });
});

test("installed patch --refresh --save refuses source and destination aliases", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const directory = path.join(project, ".author-toolkit/revision-plan");
  const args = [...refreshArgs(project), "--save"];
  const save = () => run(cli, args, 1, JSON.stringify({ inputs: pairs }));
  await writeFile(input, plan);
  await symlink(project, directory);
  assert.match(save().stderr, /symlinks/);
  await assert.rejects(readFile(path.join(project, "next.md")), { code: "ENOENT" });
  await rm(directory);
  await mkdir(directory);
  await link(input, path.join(project, "alias.md"));
  assert.match(save().stderr, /multiple links/);
  await rm(path.join(project, "alias.md"));
  await symlink(input, path.join(directory, "next.md"));
  assert.match(save().stderr, /EEXIST/);
  assert.equal(await readFile(input, "utf8"), plan);
  assert.deepEqual(await readdir(directory), ["next.md"]);
});

test("installed patch --refresh rejects unsafe replacements and stale versions without partial output", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const decided = finding.replace("—", "作者推迟");
  const source = plan.replace(finding, decided);
  await writeFile(input, source);
  const args = refreshArgs(project);
  const pending = ["STRUCT-001", "note", "Review clues", file.path, "—", "B3", "—"];
  const replace = (row) => ({ replace_pending: { "Finding actions": [row] } });
  for (const [change, error] of [
    [null, /nonempty object/], [{}, /nonempty object/], [{ extra: "unknown" }, /unknown/],
    ['{"inputs":[],"inputs":[]}', /duplicate keys/], [{ inputs: pairs.toReversed() }, /ordered/],
    [{ inputs: pairs.with(0, [file.path, sha256("wrong")]) }, /input version/],
    [{ story_bible: ["story-bible.md", sha256("wrong")] }, /Story Bible version/],
    [{ source_reports: "line\n- Plan ID: extra" }, /one nonempty line/],
    [{ replace_pending: { "Chapter batch": [] } }, /template table/],
    [replace(pending), /duplicate ID/], [replace(pending.slice(1)), /7 single-line/],
    [replace(pending.with(1, "x|y")), /single Markdown cell/],
    [replace(pending.with(2, "new\nrow")), /single-line/],
    [replace(pending.with(6, "approved")), /only pending/],
    [{ replace_pending: { "Chapter batches": [["B5", "chapter-revision", "../a.md", "Check", "—", "—", "proposed", "—"]] } }, /invalid Files/],
  ]) {
    const result = run(cli, args, 1, typeof change === "string" ? change : JSON.stringify(change));
    assert.match(result.stderr, error);
    assert.equal(result.stdout, "");
  }
  const refresh = JSON.stringify({ replace_pending: { "Finding actions": [], "Chapter batches": [], "Story Bible batches": [] } });
  const retained = run(cli, args, 0, refresh).stdout;
  assert.ok(retained.includes(decided) && retained.includes(story) && !retained.includes(batch) && !retained.includes(dependent));
  for (const [section, id, set, error] of [
    ["Finding actions", "STRUCT-001", { "Author decision": "—" }, /protected row/],
    ["Story Bible batches", "B3", { "Revision status": "proposed" }, /protected row/],
    ["Chapter batches", "B3", { "Intended changes": "New" }, /discard a row edit/],
  ]) {
    const result = run(cli, [...args, "--row", JSON.stringify({ section, id, set })], 1, refresh);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, "");
  }
  assert.equal(run(cli, args.slice(0, -2), 2, refresh).stdout, "");
  assert.match(run(cli, args.with(args.indexOf("next"), "plan"), 1, refresh).stderr, /new --plan-id/);
  assert.equal(await readFile(input, "utf8"), source);
});

test("installed patch changes a finding decision without putting it into B4's approval or a fenced example", async (t) => {
  const project = await fixture(t);
  const source = `\uFEFF${plan.trimEnd().replaceAll("\n", "\r\n")}\n~~~\n## Finding actions\n${finding}\n~~~`;
  const input = path.join(project, "plan.md");
  await writeFile(input, source);
  const args = ["--project-root", project, "--plan", "plan.md"];
  const { stdout } = run(cli, ["patch", ...args, "--section", "Finding actions", "--id", "STRUCT-001", "--set", "Author decision=接受 C15",
    "--plan-id", "new", "--revised-at", "2026-01-19T12:00:00Z"]);
  assert.equal(stdout, source.replace(finding, finding.replace("—", "接受 C15"))
    .replace("Plan ID: plan", "Plan ID: new").replace("2026-01-18T00:00:00Z", "2026-01-19T12:00:00Z"));
  assert.equal(await readFile(input, "utf8"), source);
  await writeFile(path.join(project, "new.md"), stdout);
  const verified = run(cli, ["verify", "--project-root", project, "--plan", "new.md"]);
  assert.deepEqual(JSON.parse(verified.stdout), { valid: true, batches: 3, findings: 1 });
  assert.equal(run(cli, ["verify", "--project-root", project, "--plan", "new.md", "--json"]).stdout, verified.stdout);
  assert.equal(run(cli, ["patch", ...args, "--plan-id", "new", "--json"], 2).stdout, "");
  await writeFile(input, source.replaceAll("B3 | — |", "B3 | 接受 C15 |"));
  assert.match(run(cli, ["verify", ...args], 1).stderr, /Chapter batches line \d+ \(B4\).*Edit approval ID/);
  assert.equal(run(cli, ["patch", ...args, "--id", "B3", "--id", "B4", "--section", "Chapter batches", "--set", "Files=x"], 2).stdout, "");
});

test("installed patch updates linked rows and appends one change without rewriting history or input versions", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const source = `\uFEFF${plan}\n~~~md\n## Plan changes\n${batch}\n~~~\n\n- Earlier decision\n\n## Notes\nKeep this.`.replaceAll("\n", "\r\n");
  await writeFile(input, source);
  const rows = [
    { section: "Finding actions", id: "STRUCT-001", set: { "Author decision": "推迟" }, expect: { "Planned action": "复核 \\| 线索", "Author decision": "—" } },
    { section: "Chapter batches", id: "B3", set: { "Revision status": "deferred", "Result or follow-up": "复查 `a|b` = x" },
      expect: { Files: `\`${file.path}\``, "Revision status": " proposed " } },
    { section: "Chapter batches", id: "B4", set: { "Revision status": "deferred" } },
    { section: "Story Bible batches", id: "B3", set: { "Result or follow-up": "依赖 B4" } },
  ];
  const args = ["patch", "--project-root", project, "--plan", "plan.md", "--plan-id", "next", "--revised-at", "2026-01-20T00:00:00Z"];
  const { stdout } = run(cli, [...args, ...rows.flatMap((row) => ["--row", JSON.stringify(row)]), "--append-change", "推迟 B3 和 B4"]);
  assert.equal(stdout, source.replace("Plan ID: plan", "Plan ID: next").replace("2026-01-18", "2026-01-20")
    .replace(finding, finding.replace("—", "推迟"))
    .replace(batch, batch.replace("proposed | —", "deferred | 复查 `a|b` = x"))
    .replace(dependent, dependent.replace("in_progress", "deferred"))
    .replace(story, story.replace("deferred | —", "deferred | 依赖 B4"))
    .replace("- Earlier decision", "- Earlier decision\r\n- 推迟 B3 和 B4"));
  assert.equal(await readFile(input, "utf8"), source);
  await writeFile(path.join(project, "next.md"), stdout, { flag: "wx" });
  assert.equal(JSON.parse(run(cli, ["verify", "--project-root", project, "--plan", "next.md"]).stdout).valid, true);
});

test("installed patch rejects the entire draft on a missing, duplicate, ambiguous or stale target", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const row = { section: "Chapter batches", id: "B3", set: { "Revision status": "in_progress" } };
  const args = ["patch", "--project-root", project, "--plan", "plan.md", "--plan-id", "next", "--append-change", "Review",
    "--row", JSON.stringify(row)];
  const second = { ...row, id: "B4", set: { "Revision status": "deferred" } };
  await writeFile(input, plan);
  for (const [change, error] of [
    [row, /duplicate target/], [{ ...row, id: "B5" }, /no row B5/], [{ ...row, section: "Chapter" }, /no row/],
    [{ ...second, expect: { "Revision status": "proposed" } }, /B4.*mismatch.*Revision status/],
    [{ ...second, expect: { Files: `\`${file.path}\`` } }, /mismatch.*Files/],
    [{ ...second, expected: {} }, /optional expect/], [{ ...second, expect: [] }, /expect/],
    [{ ...second, set: {} }, /set/], [{ ...second, set: { Batch: "B5" } }, /non-ID column/],
    [{ ...second, set: { Files: "x|y" } }, /single Markdown cell/], [{ ...second, set: { Files: 4 } }, /string/],
    [{ ...second, set: { Files: "x\ny" } }, /one line/], [null, /--row/],
  ]) {
    const result = run(cli, [...args, "--row", JSON.stringify(change)], 1);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, "");
  }
  const duplicate = '{"section":"Chapter batches","id":"B3","id":"B4","set":{"Files":"x"}}';
  for (const text of [duplicate, JSON.stringify(second).replace('"deferred"', '"deferred","Revision status":"proposed"')]) {
    const result = run(cli, [...args, "--row", text], 1);
    assert.match(result.stderr, /duplicate keys/);
    assert.equal(result.stdout, "");
  }
  assert.equal(run(cli, [...args, "--row", "{"], 1).stdout, "");
  assert.equal(run(cli, [...args, "--section", "Chapter batches", "--id", "B4", "--set", "Files=x"], 2).stdout, "");
  assert.equal(run(cli, [...args, "--append-change", "extra"], 2).stdout, "");
  assert.equal(await readFile(input, "utf8"), plan);
  for (const [source, error] of [
    [plan.replace(batch, `${batch}\n${batch}`), /duplicate ID/], [`${plan}\n## Chapter batches`, /duplicate section/],
    [plan.replace("## Plan changes", "~~~\n## Plan changes\n~~~"), /missing ## Plan changes/],
    [`${plan}\n## Plan changes`, /duplicate section/], [`${plan}\n~~~`, /unclosed fence/],
  ]) {
    await writeFile(input, source);
    const result = run(cli, args, 1);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, "");
    assert.equal(await readFile(input, "utf8"), source);
  }
});

test("installed patch appends visible history after comments, fenced examples and indented headings", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const args = ["patch", "--project-root", project, "--plan", "plan.md", "--append-change", "New item"];
  const heading = plan.slice(0, plan.indexOf("## Plan changes")) + "   ## Plan changes\n\n- Earlier\n\n";
  for (const example of [
    "<!--\n## Notes\n-->",
    "<!-- one --> <!-- two\n## Notes\n-->",
    "   ~~~md\n    ~~~\n## Notes\n   ~~~",
    "    ## Notes",
    "   <!--\n~~~\n## Plan changes\n-->",
    "```md\n<!--\n## Notes\n```",
  ]) {
    const source = `${heading}${example}\n\n- Latest\n\n  ## Notes\nKeep this.`.replaceAll("\n", "\r\n");
    await writeFile(input, source);
    assert.equal(run(cli, args).stdout, source.replace("- Latest", "- Latest\r\n- New item"), example);
    assert.equal(await readFile(input, "utf8"), source);
  }
  for (const [example, error] of [
    ["<!--\n## Notes", /unclosed comment/],
    ["~~~\n    ~~~\n## Notes", /unclosed fence/],
    ["- Item <!--\n## Notes\n-->", /ambiguous inline comment/],
  ]) {
    await writeFile(input, heading + example);
    const result = run(cli, args, 1);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, "");
  }
});

test("installed patch compares a padded trailing backslash directly against the original cell", async (t) => {
  const project = await fixture(t);
  const input = path.join(project, "plan.md");
  const value = "Example \\";
  const original = batch.replace("proposed | — |", `proposed | ${value} |`);
  const source = plan.replace(batch, original);
  await writeFile(input, source);
  const args = ["patch", "--project-root", project, "--plan", "plan.md", "--row"];
  const row = (expected) => JSON.stringify({ section: "Chapter batches", id: "B3",
    set: { "Revision status": "in_progress" }, expect: { "Result or follow-up": expected } });
  assert.equal(run(cli, [...args, row(value)]).stdout, source.replace(original, original.replace("proposed", "in_progress")));
  const stale = run(cli, [...args, row(`Old ${value}`)], 1);
  assert.match(stale.stderr, /expected value mismatch for Result or follow-up/);
  assert.equal(stale.stdout, "");
  assert.equal(await readFile(input, "utf8"), source);
});

test("patch appends a single-line history item alone or with legacy row edits", () => {
  const empty = plan.slice(0, plan.indexOf("## Plan changes")) + "## Plan changes";
  assert.equal(patchRevisionPlan(empty, { appendChange: "First" }), `${empty}\n\n- First`);
  assert.equal(patchRevisionPlan(plan, { section: "Chapter batches", id: "B3", set: ["Revision status=in_progress"], appendChange: "Started" }),
    plan.replace(batch, batch.replace("proposed", "in_progress")) + "\n- Started\n");
  for (const appendChange of [" ", "line\nbreak", "item\r## Heading"]) {
    assert.throws(() => patchRevisionPlan(plan, { appendChange }), /--append-change/);
  }
});

test("installed verify separates legacy record checks from adoption and patch never refreshes stale inputs", async (t) => {
  const project = await fixture(t);
  const directory = ".author-toolkit/revision-plan";
  await mkdir(path.join(project, directory), { recursive: true });
  const name = `${directory}/scope-1-r2.md`;
  const input = path.join(project, name);
  const args = ["--project-root", project, "--plan", name];
  const old = sha256("previous input");
  const legacy = plan.replace("Plan ID: plan", "Plan ID: scope-1-r1")
    .replace(JSON.stringify(pairs), `${file.path} sha256:${old}`)
    .replace(/- Story Bible version: .*\n- Draft baseline version: unused/, `- Relevant Story Bible or draft-baseline versions: draft-baseline.md sha256:${old}`);
  await writeFile(input, legacy);
  assert.match(run(cli, ["verify", ...args], 1).stderr, /Plan ID.*filename/);
  const historical = JSON.parse(run(cli, ["verify", ...args, "--historical"]).stdout);
  assert.deepEqual(historical, { historical: true, records_valid: true, scope_id: scope.scope_id, batches: 3, findings: 1 });
  const { stdout } = run(cli, ["patch", ...args, "--plan-id", "scope-1-r3"]);
  assert.equal(stdout, legacy.replace("scope-1-r1", "scope-1-r3"));
  assert.equal(await readFile(input, "utf8"), legacy);
  await writeFile(path.join(project, directory, "scope-1-r3.md"), stdout);
  assert.match(run(cli, ["verify", "--project-root", project, "--plan", `${directory}/scope-1-r3.md`], 1).stderr, /JSON array.*historical/);
  const stale = plan.replace(file.sha256, old).replace("Plan ID: plan", "Plan ID: scope-1-r2");
  await writeFile(input, stale);
  assert.match(run(cli, ["verify", ...args], 1).stderr, /manuscript input version/);
  assert.equal(run(cli, ["patch", ...args, "--revised-at", "2026-02-01T00:00:00Z"]).stdout,
    stale.replace("2026-01-18", "2026-02-01"));
  for (const options of [[], ["--plan-id", "a", "--plan-id", "b"], ["--plan-id", "new", "--section", "Finding actions"]]) {
    assert.equal(run(cli, ["patch", ...args, ...options], 2).stdout, "");
  }
});

test("verification requires an unambiguous filename, scope and complete ordered input pairs", async (t) => {
  const project = await fixture(t);
  await assert.rejects(verify(project, plan), /Plan ID/);
  await assert.rejects(verifyRevisionPlan(project, plan.replace("Plan ID: plan", "Plan ID:")), /Plan ID/);
  await assert.rejects(verifyRevisionPlan(project, `- Plan ID: other\n${plan}`), /duplicate Plan ID/);
  for (const value of ["", "[]", "{}", "null", JSON.stringify(pairs) + " extra", JSON.stringify(pairs.slice(1)),
    JSON.stringify([...pairs, pairs[0]]), JSON.stringify(pairs.toReversed()), JSON.stringify(pairs.with(1, pairs[0])),
    JSON.stringify(pairs.with(0, [file.path])), JSON.stringify(pairs.with(0, [...pairs[0], 1])), JSON.stringify(pairs.with(0, ["other.md", file.sha256]))]) {
    await assert.rejects(verifyRevisionPlan(project, plan.replace(JSON.stringify(pairs), value)), /input version/);
  }
  const manifest = await readManifest();
  manifest.current_scope.scope_id = "scope-1.2_v3";
  const renamed = "manuscript/卷 一; part, 1.md";
  manifest.current_scope.files[1].path = renamed;
  await rename(path.join(project, pairs[1][0]), path.join(project, renamed));
  await writeFile(path.join(project, ".author-toolkit/project.json"), JSON.stringify(manifest));
  const updated = plan.replace(scope.scope_id, "scope-1.2_v3").replace(pairs[1][0], renamed);
  assert.equal((await verifyRevisionPlan(project, updated)).valid, true);
  assert.equal((await verify(project, plan, { historical: true })).scope_id, scope.scope_id);
  await writeFile(path.join(project, renamed), "Changed externally");
  await assert.rejects(verifyRevisionPlan(project, updated), /manuscript content changed/);
});

async function rejectMatchingPlan(t, manifest, expected) {
  const project = await fixture(t);
  const inputs = manifest.current_scope.files.map(({ path, sha256 }) => [path, sha256]);
  await writeFile(path.join(project, ".author-toolkit/project.json"), JSON.stringify(manifest));
  await writeFile(path.join(project, "plan.md"), plan.replace(JSON.stringify(pairs), JSON.stringify(inputs)));
  const args = ["verify", "--project-root", project, "--plan", "plan.md"];
  assert.match(run(cli, args, 1).stderr, expected);
  assert.equal(JSON.parse(run(cli, [...args, "--historical"]).stdout).records_valid, true);
}

test("installed verify checks manuscript hashes even when the manifest uses template timestamps", async (t) => {
  const manifest = await readManifest();
  manifest.language = "und";
  manifest.created_at = manifest.updated_at = "2000-01-01T00:00:00Z";
  manifest.current_scope.files[0].sha256 = "0".repeat(64);
  await rejectMatchingPlan(t, manifest, /manuscript content changed/);
});

test("installed verify rejects matching plan and manifest that count the Story Bible as manuscript", async (t) => {
  const manifest = await readManifest();
  const [path, sha256] = JSON.parse(storyPair);
  manifest.current_scope.files.push({ path, sha256 });
  await rejectMatchingPlan(t, manifest, /outside manuscript inventory: story-bible\.md/);
});

test("verification hashes only applicable baselines, including a registered Story Bible path", async (t) => {
  const project = await fixture(t);
  const draft = "draft-baseline.md";
  const version = JSON.stringify([draft, sha256("Draft\r\n")]);
  const both = plan.replace("Draft baseline version: unused", `Draft baseline version: ${version}`);
  await assert.rejects(verifyRevisionPlan(project, both), /draft-baseline.md/);
  await writeFile(path.join(project, draft), "Draft\r\n");
  assert.equal((await verifyRevisionPlan(project, both)).valid, true);
  const draftOnly = both.replace(storyPair, "unused");
  await assert.rejects(verifyRevisionPlan(project, draftOnly), /Story Bible version required/);
  assert.equal((await verifyRevisionPlan(project, draftOnly.replace(story, ""))).valid, true);
  for (const invalid of [plan.replace(story, "").replace(storyPair, "unused"), plan.replace(storyPair, ""),
    plan.replace("- Draft baseline version: unused", ""), `- Draft baseline version: unused\n${plan}`,
    both.replace(version, storyPair), `- Relevant Story Bible or draft-baseline versions: stale\n${both}`]) {
    await assert.rejects(verifyRevisionPlan(project, invalid), /version/);
  }
  const manifest = await readManifest();
  manifest.paths.story_bible = "Story Bible.md";
  await rename(path.join(project, "story-bible.md"), path.join(project, manifest.paths.story_bible));
  await writeFile(path.join(project, ".author-toolkit/project.json"), JSON.stringify(manifest));
  await assert.rejects(verifyRevisionPlan(project, both), /Story Bible version/);
  const registered = both.replaceAll("story-bible.md", manifest.paths.story_bible);
  assert.equal((await verifyRevisionPlan(project, registered)).valid, true);
  await writeFile(path.join(project, draft), "Draft\n");
  await assert.rejects(verifyRevisionPlan(project, registered), /Draft baseline version/);
  await rename(path.join(project, draft), path.join(project, "history.md"));
  await symlink("history.md", path.join(project, draft));
  await assert.rejects(verifyRevisionPlan(project, registered), /symlinks/);
  await writeFile(path.join(project, manifest.paths.story_bible), "Changed intent");
  await assert.rejects(verifyRevisionPlan(project, registered), /Story Bible version/);
});

test("patch addresses exact non-ID cells, retains whitespace and rejects ambiguous or unsafe changes", () => {
  for (const planId of ["", "../other", "dir/file", "x\ny", "—", "x\\y"]) {
    assert.throws(() => patchRevisionPlan(plan, { planId }), /Plan ID/);
  }
  for (const revisedAt of ["", "invalid", "2026-02-30T12:00:00Z", "2026-01-18T12:00:00Z\n- Plan ID: other"]) {
    assert.throws(() => patchRevisionPlan(plan, { revisedAt }), /UTC timestamp/);
  }
  assert.throws(() => patchRevisionPlan(plan.replace("- Plan ID: plan", ""), { planId: "new" }), /missing Plan ID/);
  const source = plan.replace(batch, batch.replace(" proposed | — |", "\tproposed  |  |  "));
  assert.equal(patch(source, ["Revision status=in_progress", "Result or follow-up=说明 `x|y` = z"]),
    source.replace("\tproposed  |  |  ", "\tin_progress  |  说明 `x|y` = z|  "));
  assert.equal(patch(plan, ["Revision status=proposed"], "B3", "Story Bible batches"), plan.replace(story, story.replace("deferred", "proposed")));
  assert.throws(() => patch(plan.replace(batch, `${batch}\n${batch}`), ["Files=x"]), /duplicate ID B3/);
  assert.throws(() => patch(plan.replace(finding, `${finding}\n${finding}`), ["Files=x"]), /duplicate ID STRUCT-001/);
  assert.throws(() => patch(`${plan}\n## Chapter batches`, ["Files=x"]), /duplicate section/);
  assert.throws(() => patch(plan.replace(batch, "| B3 | x |"), ["Files=x"]), /expected 8 columns/);
  assert.throws(() => patch(plan.replace("| Batch | Operation", "| ID | Operation"), ["Files=x"]), /template header/);
  assert.throws(() => patch(plan, ["Files=x"], "B"), /no row/);
  for (const set of [["Batch=B4"], ["Files=x", "Files=y"], ["Files=x\ny"], ["Files=x|y"], ["Files=`x"], ["Result or follow-up=`unfinished"], ["Unknown=x"]]) {
    assert.throws(() => patch(plan, set), /column|one line|single Markdown cell/);
  }
});

test("verify checks scope, targets, statuses, approval identity and operation without requiring approval of proposals", async (t) => {
  const project = await fixture(t);
  assert.equal((await verifyRevisionPlan(project, plan)).valid, true);
  const stale = plan.replace(scope.scope_id, "old");
  await assert.rejects(verifyRevisionPlan(project, stale), /scope ID/);
  await assert.rejects(verifyRevisionPlan(project, `~~~\n- Scope ID and input versions: ${scope.scope_id}\n~~~\n${stale}`), /scope ID/);
  await assert.rejects(verifyRevisionPlan(project, `- Scope ID and input versions: ${scope.scope_id}\n${stale}`), /duplicate Scope ID/);
  for (const set of [["Intended changes=—"], ["Operation=revision-plan"], ["Files=../x"], ["Backup ID=orphan"],
    ["Revision status=accepted"], ["Revision status=done"], ["Revision status=approved", "Edit approval ID=EDIT-001"]]) {
    await assert.rejects(verifyRevisionPlan(project, patch(plan, set)), /Chapter batches line \d+ \(B3\)/);
  }
  const approved = patch(plan, ["Revision status=approved", "Edit approval ID=EDIT-001"]);
  const tracker = path.join(project, "audit-tracker.md");
  const original = await readFile(tracker, "utf8");
  const row = `| EDIT-001 | edit | chapter-revision | ${scope.scope_id} | ${file.path} | approved | Test. | 2026-01-18T00:00:00Z |`;
  for (const invalid of [row.replace("edit", "plan"), row.replace("approved", "superseded"), row.replace("chapter-revision", "story-bible"),
    row.replace(scope.scope_id, "old"), row.replace(file.path, "other.md")]) {
    await writeFile(tracker, original.replace("\n\n## Open questions", `\n${invalid}\n\n## Open questions`));
    await assert.rejects(verifyRevisionPlan(project, approved), /expected approved edit/);
  }
});

test("verify distinguishes approval, pending backup, validated receipt and tampered evidence on a real write", async (t) => {
  const project = await fixture(t);
  const manifest = path.join(project, ".author-toolkit/project.json");
  const common = ["--manifest", manifest, "--operation", "chapter-revision", "--scope-id", scope.scope_id, "--approval-id", "EDIT-001"];
  const writes = "scripts/writes.mjs";
  run(writes, ["record-approval", ...common, "--type", "edit", "--path", file.path, "--reason", "Test approval."]);
  const approved = patch(plan, ["Revision status=approved", "Edit approval ID=EDIT-001"]);
  assert.equal((await verifyRevisionPlan(project, approved)).valid, true);
  await assert.rejects(verifyRevisionPlan(project, patch(approved, ["Revision status=approved", "Edit approval ID=EDIT-001"], "B4")), /duplicate Edit approval ID/);
  const content = "Synthetic revision\n";
  const batchPath = path.join(project, "batch.json");
  await writeFile(batchPath, JSON.stringify({ files: [{ path: file.path, action: "modify", input_sha256: file.sha256, content, output_sha256: sha256(content) }] }));
  const { backup_id: backup } = JSON.parse(run(writes, ["record-backup", ...common, "--batch", batchPath]).stdout);
  const pending = patch(approved, [`Backup ID=${backup}`]);
  assert.equal((await verifyRevisionPlan(project, pending)).valid, true);
  const tracker = path.join(project, "audit-tracker.md");
  const original = await readFile(tracker, "utf8");
  const other = scope.files[1].path;
  await writeFile(tracker, original.replace(/^(\| EDIT-001 \|.*)$/m, (row) => row.replace(file.path, other)));
  await assert.rejects(verifyRevisionPlan(project, patch(pending, [`Files=${other}`])), /backup source paths.*Files/);
  await writeFile(tracker, original);
  await assert.rejects(verifyRevisionPlan(project, patch(approved, ["Backup ID=other"])), /Backup ID/);
  const done = patch(pending, ["Revision status=done"]);
  await assert.rejects(verifyRevisionPlan(project, done), /missing execution receipt/);
  const source = path.join(project, "plan.md");
  await writeFile(source, plan);
  const finish = { section: "Chapter batches", id: "B3", set: {
    "Revision status": "done", "Backup ID": backup, "Edit approval ID": "EDIT-001",
  } };
  const refresh = (inputs) => JSON.stringify({ inputs, replace_pending: { "Chapter batches": [] } });
  const args = [...refreshArgs(project), "--row", JSON.stringify(finish)];
  const rejected = run(cli, args, 1, refresh(pairs));
  assert.equal(rejected.stdout, "");
  assert.match(rejected.stderr, /missing execution receipt/);
  await writeFile(source, pending);
  assert.ok(run(cli, refreshArgs(project), 0, refresh(pairs)).stdout.includes("EDIT-001"));
  const completeApproved = (set = {}) => [...refreshArgs(project), "--row", JSON.stringify({
    ...finish, set: { "Revision status": "done", "Result or follow-up": "Verified.", ...set },
  })];
  assert.match(run(cli, completeApproved(), 1, refresh(pairs)).stderr, /missing execution receipt/);
  await writeFile(source, plan);
  run(writes, ["complete-write", ...common, "--batch", batchPath, "--verify", "--propose-scope", "--auto-confirm-scope"]);
  await assert.rejects(verifyRevisionPlan(project, done), /manuscript input version/);
  assert.equal((await verify(project, done, { historical: true })).records_valid, true);
  const current = done.replace(file.sha256, sha256(content));
  assert.equal((await verifyRevisionPlan(project, current)).valid, true);
  const updated = refresh(pairs.with(0, [file.path, sha256(content)]));
  const refreshed = run(cli, args, 0, updated).stdout;
  assert.ok(refreshed.includes(`EDIT-001 | ${backup} | done`) && !refreshed.includes(dependent));
  const completed = refreshed.replace("done | — |", "done | Verified. |");
  await writeFile(source, approved);
  assert.equal(run(cli, completeApproved({ "Backup ID": backup }), 0, updated).stdout, completed);
  assert.match(run(cli, completeApproved({ "Backup ID": "other" }), 1, updated).stderr, /Backup ID must match/);
  await writeFile(source, pending);
  assert.equal(run(cli, completeApproved(), 0, updated).stdout, completed);
  for (const set of [
    { "Revision status": "proposed" }, { "Edit approval ID": "EDIT-002" }, { "Backup ID": "other" },
    { Files: other }, { Operation: "story-bible" }, { "Intended changes": "Another edit" },
  ]) {
    const result = run(cli, completeApproved(set), 1, updated);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /protected row/);
  }
  await writeFile(source, current);
  assert.equal(run(cli, refreshArgs(project), 0, updated).stdout, refreshed);
  assert.match(run(cli, args, 1, updated).stderr, /protected row/);
  await assert.rejects(verifyRevisionPlan(project, pending.replace(file.sha256, sha256(content))), /execution receipt exists/);
  await assert.rejects(verify(project, pending, { historical: true }), /execution receipt exists/);
  await assert.rejects(verifyRevisionPlan(project, patch(current, ["Backup ID=—"])), /Backup ID/);
  await assert.rejects(verify(project, patch(done, ["Backup ID=—"]), { historical: true }), /Backup ID/);
  const index = JSON.parse(await readFile(path.join(project, "backups/index.json"), "utf8"));
  await writeFile(path.join(project, index.executions[0].evidence.path), "{}");
  await assert.rejects(verifyRevisionPlan(project, done), /evidence hash/);
});

for (const [existing, create] of [[2, false], [0, true], [2, true]]) {
  test(`verify checks completed backups for ${existing} modified files (create=${create})`, async (t) => {
    const project = await fixture(t);
    const manifest = path.join(project, ".author-toolkit/project.json");
    const scopeArgs = ["--manifest", manifest, "--scope-id", create ? "expanded" : scope.scope_id];
    const common = [...scopeArgs, "--operation", "chapter-revision", "--approval-id", "EDIT-001"];
    const writes = "scripts/writes.mjs";
    const targets = scope.files.slice(0, existing);
    if (create) targets.push({ path: "manuscript/new.md", sha256: null });
    const files = targets.map(({ path, sha256: input_sha256 }) => {
      const content = `Synthetic revision of ${path}\n`;
      return { path, action: input_sha256 ? "modify" : "create", input_sha256, content, output_sha256: sha256(content) };
    });
    const paths = files.map((item) => item.path);
    run(writes, ["record-approval", ...common, "--type", "edit", ...paths.flatMap((file) => ["--path", file]), "--reason", "Test."]);
    const selected = create ? plan.replace(scope.scope_id, "expanded") : plan;
    const approved = patch(selected, ["Revision status=approved", "Edit approval ID=EDIT-001", `Files=${paths.join(", ")}`]);
    if (!create) assert.equal((await verifyRevisionPlan(project, approved)).valid, true);
    const batchPath = path.join(project, "batch.json");
    await writeFile(batchPath, JSON.stringify({ files }));
    const { backup_id: backup } = JSON.parse(run(writes, ["record-backup", ...common, "--batch", batchPath]).stdout);
    if (!create) assert.equal((await verifyRevisionPlan(project, patch(approved, [`Backup ID=${backup}`]))).valid, true);
    const flags = create ? [] : ["--verify", "--propose-scope", "--auto-confirm-scope"];
    run(writes, ["complete-write", ...common, "--batch", batchPath, ...flags]);
    if (create) {
      const ordered = [...scope.files.map((file) => file.path), "manuscript/new.md"];
      run("scripts/record-scope.mjs", [...scopeArgs, "--status", "proposed", "--description", "Include new chapter",
        ...ordered.flatMap((file) => ["--file", file])]);
      run("scripts/record-scope.mjs", [...scopeArgs, "--confirm"]);
    }
    const current = JSON.parse(await readFile(manifest, "utf8")).current_scope.files;
    const done = patch(approved, ["Revision status=done", `Backup ID=${existing ? backup : "—"}`])
      .replace(JSON.stringify(pairs), JSON.stringify(current.map(({ path, sha256 }) => [path, sha256])));
    assert.equal((await verifyRevisionPlan(project, done)).valid, true);
    if (!existing) return;
    const args = ["verify", "--project-root", project, "--plan", "plan.md"];
    await writeFile(path.join(project, "plan.md"), done);
    assert.equal(JSON.parse(run(cli, args).stdout).valid, true);
    const indexPath = path.join(project, "backups/index.json");
    const original = JSON.parse(await readFile(indexPath, "utf8"));
    for (const corrupt of [
      (record) => {
        const unrelated = { source_path: scope.files[2].path, backup_path: null };
        if (create) record.files[2] = unrelated;
        else record.files.push(unrelated);
      },
      ...(create ? [
        (record) => record.files.pop(),
        (record) => { record.files[2].backup_path = record.files[0].backup_path; },
      ] : []),
      (record) => record.files.push({ ...record.files[0] }),
      (record) => record.files.splice(1, 1),
      (record) => { record.files[1].backup_path = null; },
      (record) => { record.files[1].backup_path = record.files[0].backup_path; },
      (record) => { delete record.manifest_path; },
    ]) {
      const index = structuredClone(original);
      corrupt(index.backups[0]);
      await writeFile(indexPath, JSON.stringify(index));
      await assert.rejects(verifyRevisionPlan(project, done), /backup/i);
      const sources = index.backups[0].files.map((file) => file.source_path);
      if (sources.length !== files.length || !sources.includes(paths.at(-1))) {
        const error = run(cli, args, 1).stderr;
        assert.match(error, /B3.*backup source paths.*Files/);
        const missing = paths.find((file) => !sources.includes(file));
        if (missing) assert.ok(error.includes(missing));
      }
    }
  });
}
