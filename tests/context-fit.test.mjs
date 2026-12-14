import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { root } from "./helpers.mjs";

function read(relativePath) {
  return readFile(path.join(root, relativePath), "utf8");
}

const referencePointer = "<setup-skill-root>/assets/references/context-fit.md";

test("context-fit checks judge complete proposals before author presentation", async () => {
  const reference = await read("references/context-fit.md");

  assert.match(reference, /# Context-fit check/);
  assert.match(reference, /before presenting an edit proposal or requesting manuscript-edit approval/i);
  for (const pattern of [
    /whole local scene/i,
    /fixed line window/i,
    /physical, sensory, and temporal claims/i,
    /history, familiarity, knowledge, clothing, possessions, and prior contact/i,
    /lexical repetition.*repeated action/is,
    /register.*POV.*character voice.*author's voice/is,
    /requested outcome.*finding's accepted intent/is,
    /Do not turn a request to plant or reinforce a setup into removing or weakening a reveal, or the reverse/i,
    /exact candidate.*surrounding sequence/is,
    /unavailable.*state the uncertainty.*never invent/is,
    /per-item proposal individually before presenting it/i,
    /repeat this check individually on every feedback-driven rewrite before re-presenting it/i,
    /partially or fully accepted edits are combined into one write batch.*combined replacement read.*before requesting exact edit approval/is,
  ]) {
    assert.match(reference, pattern);
  }
  assert.match(reference, /does not expand.*approved edit paths/i);
  assert.match(reference, /judgment/i);
  assert.doesNotMatch(reference, /±10/);
});

test("fiction workshop and revision gates load context-fit before proposing edits", async () => {
  const workshop = await read("skills/fiction-workshop/SKILL.md");
  assert.match(
    workshop,
    /3\. \*\*Check context fit:\*\* Load `references\/context-fit\.md` and complete it before presenting candidates/,
  );
  assert.match(workshop, /4\. \*\*Propose Changes:\*\*.*one active item at a time by default/i);
  assert.match(workshop, /accept, revise with feedback.*or reject\/defer/i);
  assert.match(workshop, /partial acceptance rather than bundled all-or-nothing approval; apply only the accepted edits/i);

  for (const file of [
    "skills/revise-draft/references/stage-gates.md",
    "skills/revise-fiction/references/stage-gates.md",
  ]) {
    const gates = await read(file);
    for (const heading of ["## 6. Chapter revision", "## 7. Prose", "## 8. AI cleanup"]) {
      const body = gates.split(heading)[1]?.split("\n## ")[0];
      assert.ok(body?.includes(referencePointer), `${file} ${heading}`);
      assert.match(body, /before presenting an edit proposal/i);
    }
  }

  for (const file of [
    "skills/revise-draft/SKILL.md",
    "skills/revise-request/SKILL.md",
    "skills/revise-fiction/SKILL.md",
    "skills/revise-increment/SKILL.md",
  ]) {
    const skill = await read(file);
    assert.ok(skill.includes(referencePointer), file);
    assert.match(skill, /before presenting an edit proposal/i);
  }
});

test("prose and AI rewrite callees use the same proposal-time check", async () => {
  const prose = await read("skills/prose-mechanics/SKILL.md");
  const adapter = await read("references/avoid-ai-writing-adapter.md");
  const reporting = await read("references/workflow-reporting.md");

  assert.ok(prose.includes(referencePointer));
  assert.match(prose, /before presenting fixes for author review/i);
  assert.match(prose, /context-fit check per proposal \(and on feedback-driven rewrites\)/i);
  assert.match(prose, /Present concrete fix proposals one active item at a time by default/i);
  assert.match(prose, /explicit accept, revise-with-feedback, or reject\/defer choices/i);
  assert.match(prose, /partial acceptance rather than bundled all-or-nothing approval; approve only the accepted fixes/i);

  assert.ok(adapter.includes(referencePointer));
  assert.match(adapter, /complete the context-fit check before presenting/i);
  assert.match(adapter, /When multiple spans or rewrite items are proposed, default to one active item at a time/i);
  assert.match(adapter, /explicit choices to accept, revise with feedback.*or reject\/defer/i);
  assert.match(adapter, /support partial acceptance without forcing all-or-nothing approval/i);
  assert.match(adapter, /combined replacement read when multiple accepted items share one write batch/i);
  assert.match(adapter, /approve only the accepted set/i);

  assert.ok(reporting.includes(referencePointer));
  assert.match(reporting, /context-fit check does not approve a manuscript edit/i);
});

test("setup entry template and docs align on per-item edit-proposal review and partial acceptance", async () => {
  const [agentsTemplate, architecture, readme, zhReadme] = await Promise.all([
    read("skills/setup-author-toolkit/assets/AGENTS.md"),
    read("docs/architecture.md"),
    read("README.md"),
    read("README.zh-CN.md"),
  ]);

  const explicitDecisions = agentsTemplate.split("## Keep author decisions explicit\n")[1];
  assert.ok(explicitDecisions);
  assert.match(explicitDecisions, /Present concrete edit proposals one item at a time by default/i);
  assert.match(explicitDecisions, /accept, revise with feedback, or reject\/defer/i);
  assert.match(explicitDecisions, /partial acceptance, not bundled all-or-nothing/i);

  assert.match(architecture, /per-item proposals and feedback-driven rewrites are checked individually/i);
  assert.match(architecture, /partially or fully accepted edits combined into one write batch undergo a combined replacement read before requesting exact edit approval/i);
  assert.match(architecture, /For concrete edit proposals.*defaults to one active item at a time/i);
  assert.match(architecture, /explicit three-way choices—accept, revise with feedback, or reject\/defer/i);
  assert.match(architecture, /supporting partial acceptance or batch splitting so exact `edit` approval covers only the accepted edits rather than bundled all-or-nothing approval/i);

  assert.match(readme, /Concrete edit proposals also default to one active item at a time/i);
  assert.match(readme, /explicit three-way choices—accept,\s+revise with feedback, or reject\/defer/i);
  assert.match(readme, /partial acceptance and batch splitting\s+rather than bundled all-or-nothing approval/i);
  assert.match(readme, /combined replacement read when multiple accepted\s+edits share one write batch/i);
  assert.match(readme, /exact `edit` approval covering only the accepted edits/i);

  assert.match(zhReadme, /具体修改提案同样默认逐项审阅/);
  assert.match(zhReadme, /三种选择: 接受,\s+提出修改意见要求重写, 或拒绝\/延后/);
  assert.match(zhReadme, /支持部分接受和拆分批次, 而不是把多条修改捆绑为全有或全无的统一批准/);
  assert.match(zhReadme, /合并替换复读/);
  assert.match(zhReadme, /独立的 `edit` 批准, 仅覆盖已接受的修改/);
});
