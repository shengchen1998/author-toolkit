import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { publishBaseline, validateDraftBaseline, validateDraftBaselineWithProject } from "../scripts/lib/index.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const proposal = ".author-toolkit/proposals/scope-example-revision-draft-baseline.md";
const history = ".author-toolkit/baseline-history";
const target = "draft-baseline.md";
const historyHeading = "## Author confirmation and revision history";
const quote = "(`manuscript/chapter-01.md:3`，「At 23:10」)";
const assertion = `- [O-001] The log records 23:10. ${quote}`;
const review = "| O-001 | — | — | keep | — |";

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function run(script, args) {
  return spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], { cwd: root, encoding: "utf8" });
}

function baseline(scope, versions = scope.files.map((file) => `${file.path} sha256:${file.sha256}`).join("; ")) {
  return `# Draft Baseline

- Status: proposed
- Scope ID: ${scope.scope_id}
- Input versions: ${versions}
- Updated at:

## Observed in the text

### Premise and current conflict

${assertion}

### Principal characters and current choices

### Stated feelings and observed shifts

### World facts and timeline constraints

### Chapter order and manuscript events

## Inferred from the text

| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |
|---|---|---|---|---|

## Unknown or unwritten

| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |
|---|---|---|---|

## Source-fidelity review

| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |
|---|---|---|---|---|
${review}

## Open questions and scope notes
`;
}

async function fixture(t) {
  await mkdir(path.join(root, ".test-output"), { recursive: true });
  const directory = await mkdtemp(path.join(root, ".test-output", "publish-baseline-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = (relative) => path.join(directory, relative);
  await cp(exampleRoot(), directory, { recursive: true });
  const manifestPath = file(".author-toolkit/project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const scope = manifest.current_scope;
  const markdown = baseline(scope);
  await mkdir(path.dirname(file(proposal)), { recursive: true });
  await writeFile(file(proposal), markdown);
  const save = () => writeFile(manifestPath, JSON.stringify(manifest));
  const publish = (source = proposal) => publishBaseline({ manifest: manifestPath, proposal: source });
  const cli = (...args) => run("writes.mjs", ["publish-baseline", "--manifest", manifestPath, "--proposal", proposal, ...args]);
  const validate = () => run("validate.mjs", ["--project-root", directory, "--draft-baseline", target]);
  return { directory, file, manifestPath, manifest, scope, markdown, save, publish, cli, validate };
}

test("publish-baseline saves a reviewed proposal directly and refreshes after a confirmed manuscript change", async (t) => {
  const { file, manifest, scope, markdown, save, cli, validate } = await fixture(t);
  const preserved = [
    ".author-toolkit/project.json", proposal, manifest.paths.audit_tracker, manifest.paths.story_bible,
    `${manifest.paths.backups}/index.json`, ...scope.files.map((entry) => entry.path),
  ];
  const snapshot = () => Promise.all(preserved.map((name) => readFile(file(name))));
  const before = await snapshot();
  const creation = cli("--json");
  assert.equal(creation.status, 0, creation.stderr);
  const created = JSON.parse(creation.stdout);
  const first = await readFile(file(target));
  assert.deepEqual(created, {
    target, scope_id: scope.scope_id, action: "create", output_sha256: sha256(first), updated_at: created.updated_at,
  });
  assert.equal(new Date(created.updated_at).toISOString(), created.updated_at);
  assert.equal(first.toString(), markdown.replace("Status: proposed", "Status: derived").replace("Updated at:", `Updated at: ${created.updated_at}`));
  assert.deepEqual(await snapshot(), before);
  assert.equal(validate().status, 0);
  assert.deepEqual(await readdir(file(manifest.paths.backups)), ["index.json"]);
  const changed = scope.files[1];
  await writeFile(file(changed.path), "Revised chapter.\n");
  assert.equal(validate().status, 1);
  assert.match(cli().stderr, /manuscript content changed/);
  changed.sha256 = sha256("Revised chapter.\n");
  await save();
  const stale = validate();
  assert.equal(stale.status, 1);
  assert.match(stale.stdout + stale.stderr, /Input versions/);
  assert.match(cli().stderr, /Input versions/);
  assert.deepEqual(await readFile(file(target)), first);
  await writeFile(file(proposal), baseline(scope));
  const refresh = cli();
  assert.equal(refresh.status, 0, refresh.stderr);
  const refreshed = JSON.parse(refresh.stdout);
  assert.equal(refreshed.action, "modify");
  assert.equal(refreshed.output_sha256, sha256(await readFile(file(target))));
  assert.notEqual(refreshed.output_sha256, created.output_sha256);
  assert.deepEqual(await readFile(file(`${history}/${created.output_sha256}.md`)), first);
  assert.equal(validate().status, 0);
});

test("legacy proposals and confirmed baselines preserve previous bytes and historical decisions", async (t) => {
  const { file, scope, markdown, manifest, publish, validate, save } = await fixture(t);
  const source = "reports/proposal.md";
  const prior = "- 2026-01-16T01:00:00Z (EDIT-007): Legacy confirmation.";
  const legacy = markdown.replace("Status: proposed", "Status: confirmed")
    .replace("Updated at:", "Updated at: 2026-01-16T01:00:00Z") + `\n${historyHeading}\n\n${prior}\n`;
  assert.equal(validateDraftBaseline(legacy).valid, true);
  await writeFile(file(target), legacy);
  const archive = file(`${history}/${sha256(legacy)}.md`);
  await mkdir(file(history));
  await writeFile(archive, legacy);
  const versions = scope.files.map((entry) => `\n  - \`${entry.path}\`: \`sha256:${entry.sha256}\``).join("");
  const input = (baseline(scope, versions).replace("Status: proposed", "Status: `proposed`")
    .replace(`Scope ID: ${scope.scope_id}`, `Scope ID: \`${scope.scope_id}\``)
    + `\n${historyHeading}\n\n${prior}\n\n## Notes\n\nRetain the notes.\n`).replaceAll("\n", "\r\n");
  await writeFile(file(source), input);
  manifest.pending_action = { ...manifest.pending_action, operation: "draft-baseline", artifacts: [source] };
  await save();
  const result = await publish(source);
  assert.equal(result.action, "modify");
  assert.equal(await readFile(archive, "utf8"), legacy);
  assert.equal(await readFile(file(source), "utf8"), input);
  const output = await readFile(file(target), "utf8");
  assert.match(output, /- Status: derived\r\n/);
  assert.match(output, /## Notes\r\n\r\nRetain the notes/);
  assert.doesNotMatch(output, /Author confirmation|EDIT-007/);
  assert.equal(validate().status, 0);
});

test("derived checks require reviewed citations, current scope identity, ordered path/hash pairs and a timestamp", async (t) => {
  const { directory, file, scope, markdown, publish } = await fixture(t);
  const [one, two, three] = scope.files;
  const inputs = scope.files.map((entry) => `${entry.path} sha256:${entry.sha256}`);
  const badVersions = [
    inputs.slice(1).join("; "), [...inputs, inputs[0]].join("; "), inputs.toReversed().join("; "),
    `other/${inputs.join("; ")}`, inputs.join("; ").replace(one.path, `${one.path}.bak`),
    inputs.join("; ").replace(one.sha256, `a${one.sha256}`), inputs.join("; ").replace(one.sha256, `${one.sha256}0`),
    inputs.join("; ").replace(one.path, `${one.path}, ${two.path}`),
    `${one.path} ${two.sha256}, ${two.path} ${one.sha256}, ${three.path} ${three.sha256}`,
  ];
  for (const [input, message] of [
    ...badVersions.map((versions) => [baseline(scope, versions), /Input versions/]),
    [markdown.replace("- Updated at:", `  - ${inputs[0]}\n- Updated at:`), /Input versions/],
    [markdown.replace(scope.scope_id, "scope-other"), /Scope ID/],
    [markdown.replace("- Updated at:", ""), /Updated at/],
    [markdown.replace("- Status: proposed", "- Status: derived"), /proposed/],
    [markdown.replace("proposed", "confirmed"), /proposed/],
    [markdown.replace("proposed", "proposed\n- Status: proposed"), /Status/],
    [markdown.replace(quote, ""), /path:line/],
    [markdown.replace(":3`", ":999`"), /outside/],
    [markdown.replace(":3`", ":0`"), /1-based/],
    [markdown.replace(quote, "`story-bible.md:3`"), /not a current-scope manuscript/],
    [markdown.replace("At 23:10", "At 00:00"), /direct quotation/],
    [markdown.replace(review, ""), /missing review row/],
    [markdown.replace(assertion, "").replace(review, ""), /at least one source-fidelity review row/],
    [Buffer.from([0xff]), /valid UTF-8/],
  ]) {
    await writeFile(file(proposal), input);
    await assert.rejects(publish(), message);
    await assert.rejects(readFile(file(target)), { code: "ENOENT" });
  }
  for (const versions of [
    scope.files.map((entry) => `\`${entry.path}\` — SHA-256 \`${entry.sha256.toUpperCase()}\`（4,503 个 Unicode 码点）`).join("；"),
    scope.files.map((entry) => `\`${entry.path}\` (sha256:${entry.sha256}, 1,503 chars)`).join(", "),
  ]) {
    await writeFile(file(proposal), baseline(scope, versions));
    await publish();
  }
  const published = await readFile(file(target), "utf8");
  assert.equal(validateDraftBaseline(published.replace(/- Updated at: .*/, "- Updated at: invalid")).valid, false);
  assert.equal(validateDraftBaseline(`${published}\n${historyHeading}\n`).valid, true);
  assert.equal(validateDraftBaseline(`${published}\n${historyHeading}\n- Invented confirmation.\n`).valid, false);
  const wrongScope = await validateDraftBaselineWithProject(published.replace(scope.scope_id, "other"), directory);
  assert.equal(wrongScope.valid, false);
  assert.match(wrongScope.errors[0].message, /Scope ID/);
});

test("publish-baseline checks Observed assertions before the first subsection without treating instructional prose as evidence", async (t) => {
  const { file, markdown, cli, validate } = await fixture(t);
  const heading = "## Observed in the text";
  const introduction = "Use path:line citations such as `missing.md:99`.";
  const extra = "- [O-002] Unsupported `missing.md:99`";
  const input = markdown.replace(heading, `${heading}\n\n${introduction}\n\n${extra}`);
  await writeFile(file(proposal), input);
  const rejected = cli();
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /missing review row for O-002/);
  assert.match(rejected.stderr, /not a current-scope manuscript: missing\.md/);
  await assert.rejects(readFile(file(target)), { code: "ENOENT" });
  await writeFile(file(proposal), input.replace(extra, ""));
  const accepted = cli();
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(validate().status, 0);
});

test("publish-baseline accepts a ./ single-file manuscript root and rejects a symlink at that path", async (t) => {
  const { file, manifest, scope, save, cli, validate } = await fixture(t);
  scope.files = scope.files.slice(0, 1);
  const chapter = scope.files[0].path;
  manifest.manuscript_root = `./${chapter}`;
  await save();
  await writeFile(file(proposal), baseline(scope));
  const result = cli();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(validate().status, 0);
  const previous = await readFile(file(target));
  await cp(file(chapter), file("copy.md"));
  await rm(file(chapter));
  await symlink(file("copy.md"), file(chapter));
  const rejected = cli();
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /non-symlink/);
  assert.deepEqual(await readFile(file(target)), previous);
});

test("publication rejects stale inventory, missing or proposed scope, invalid manifest and a busy lock", async (t) => {
  const { file, manifest, scope, save, cli } = await fixture(t);
  const lock = file(`${manifest.paths.backups}/.writes.lock`);
  await writeFile(lock, "other writer");
  assert.match(cli().stderr, /another project write/);
  assert.equal(await readFile(lock, "utf8"), "other writer");
  await rm(lock);
  await writeFile(file("manuscript/extra.md"), "Unregistered.");
  assert.match(cli().stderr, /not registered/);
  await rm(file("manuscript/extra.md"));
  scope.status = "proposed";
  await save();
  assert.match(cli().stderr, /confirmed current_scope/);
  delete manifest.current_scope;
  await save();
  assert.match(cli().stderr, /confirmed current_scope/);
  manifest.schema_version = "3.0.0";
  await save();
  assert.match(cli().stderr, /valid v3\.1 project manifest/);
  await assert.rejects(readFile(file(target)), { code: "ENOENT" });
});

test("reserved baseline and history destinations protect registered paths and manuscript", async (t) => {
  const { file, scope, manifest, save, publish } = await fixture(t);
  const paths = { ...manifest.paths };
  for (const value of [target, "./DRAFT-BASELINE.md", `${history}/my-book.md`]) {
    manifest.paths.story_bible = value;
    await save();
    await assert.rejects(publish(), /conflicts with story_bible/);
  }
  manifest.paths = { ...paths, backups: `${target}/backups` };
  await save();
  await assert.rejects(publish(), /conflicts with backups/);
  manifest.paths = paths;
  scope.files[1].path = target;
  await save();
  await assert.rejects(publish(), /conflicts with current manuscript/);
  await assert.rejects(readFile(file(target)), { code: "ENOENT" });
});

test("unrelated targets, unsafe files and mismatched archives fail closed", async (t) => {
  const { file, manifest, markdown, publish } = await fixture(t);
  for (const content of ["My own notes.\n", "- Status: derived\n", markdown, markdown.replace("proposed", "confirmed")]) {
    await writeFile(file(target), content);
    await assert.rejects(publish(), /refusing to replace/);
    assert.equal(await readFile(file(target), "utf8"), content);
  }
  await rm(file(target));
  const bible = file(manifest.paths.story_bible);
  const original = await readFile(bible);
  for (const create of [() => symlink(bible, file(target)), () => link(bible, file(target)), () => mkdir(file(target))]) {
    await create();
    await assert.rejects(publish(), /non-symlink/);
    await rm(file(target), { recursive: true });
  }
  await symlink(file(proposal), file("linked.md"));
  await assert.rejects(publish("linked.md"), /non-symlink/);
  await symlink(path.dirname(file(proposal)), file("linked"));
  await assert.rejects(publish(`linked/${path.basename(proposal)}`), /non-symlink/);
  const result = await publish();
  const previous = await readFile(file(target));
  await symlink(file("reports"), file(history));
  await assert.rejects(publish(), /non-symlink/);
  await rm(file(history));
  await mkdir(file(history));
  const archive = file(`${history}/${result.output_sha256}.md`);
  await symlink(bible, archive);
  await assert.rejects(publish(), /non-symlink/);
  await rm(archive);
  await writeFile(archive, "Mismatched history.");
  await assert.rejects(publish(), /history does not match/);
  assert.equal(await readFile(archive, "utf8"), "Mismatched history.");
  assert.deepEqual(await readFile(file(target)), previous);
  assert.deepEqual(await readFile(bible), original);
});

test("unverified legacy writes retain their gate and only block publication when they affect the target", async (t) => {
  const { file, manifestPath, manifest, scope, cli } = await fixture(t);
  const approve = (id, operation, relative) => run("writes.mjs", [
    "record-approval", "--manifest", manifestPath, "--approval-id", id, "--operation", operation,
    "--type", "edit", "--scope-id", scope.scope_id, "--path", relative, "--reason", "Legacy batch.",
  ]);
  const tracker = file(manifest.paths.audit_tracker);
  const index = file(`${manifest.paths.backups}/index.json`);
  const before = await readFile(index);
  assert.equal(approve("EDIT-001", "chapter-revision", scope.files[0].path).status, 0);
  const first = await readFile(tracker);
  assert.equal(cli().status, 0);
  assert.deepEqual(await readFile(tracker), first);
  const previous = await readFile(file(target));
  assert.equal(approve("EDIT-002", "draft-baseline", target).status, 0);
  const second = await readFile(tracker);
  const blocked = cli();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /reconcile the unverified write/);
  assert.deepEqual(await readFile(tracker), second);
  assert.deepEqual(await readFile(file(target)), previous);
  assert.deepEqual(await readFile(index), before);
  await assert.rejects(readdir(file(history)), { code: "ENOENT" });
});

test("publish-baseline rejects obsolete and unrelated arguments before reading the project", () => {
  const args = ["publish-baseline", "--manifest", "missing/.author-toolkit/project.json"];
  const full = [...args, "--proposal", proposal];
  for (const selection of [
    args, ["stage-baseline", ...full.slice(1)], ["record-backup", ...full.slice(1)],
    ...["", "./", "../proposal.md", "/abs/proposal.md", "file:///proposal.md", "reports\\proposal.md", "~/proposal.md", target].map((name) => [...args, "--proposal", name]),
    ...["--target", "--confirmation", "--approval-id", "--operation", "--updated-at", "--batch", "--batch-out", "--content-out", "--path", "--scope-id"].map((flag) => [...full, flag, "value"]),
  ]) {
    const result = run("writes.mjs", selection);
    assert.equal(result.status, 2, `${selection}: ${result.stderr}`);
  }
});
