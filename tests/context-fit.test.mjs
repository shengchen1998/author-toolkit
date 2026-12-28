import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { readMarkdownRoute } from "../scripts/lib/markdown-sections.mjs";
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
    /each item, including in requested batches, on resume and after feedback/i,
    /short title.*passage and scope.*`issue` by ID from the verified current report.*problem and its effect in the author's language.*original and exact candidate.*context result.*tradeoff/i,
    /omit a separate recommendation when the change is clear; keep `recommendation` in the report/i,
    /before the decision.*conditional authorization in the accept option itself.*end with three choices: .*accept C1 and write it directly if checks pass.*revise with feedback.*reject\/defer/i,
    /pause or final check in that option and before writing.*exact candidate.*bound internally to the operation, scope, paths, actions, and input versions/i,
    /assemble only explicitly accepted text.*combined replacement read even for one item or a split batch/i,
    /combined read passes without conflicts.*inputs still match.*dependencies are current.*within authorization.*no pause or requested check is pending.*records exact `edit` approval.*without asking again/i,
    /legacy selections lacking write authorization for explicit review/i,
    /if nothing was accepted, write nothing/i,
  ]) {
    assert.match(reference, pattern);
  }
  assert.match(reference, /does not expand.*approved edit paths/i);
  assert.match(reference, /judgment/i);
  assert.doesNotMatch(reference, /±10/);
});

test("both draft diagnostics routes distinguish character inferences from editorial readings", async () => {
  const setupRoot = path.join(root, "skills/setup-author-toolkit");
  for (const route of ["revise-draft:diagnostics-cont", "revise-draft:diagnostics-new"]) {
    const text = await readMarkdownRoute({ route, setupRoot });
    assert.match(text, /textual facts.*character's inferences at the time.*editorial interpretation/i, route);
    assert.match(text, /contrary cues before and after the choice.*lasting belief.*present intent/i, route);
    assert.match(text, /what each judgment concerns.*difficulty.*coexist.*confidence/i, route);
    assert.match(text, /source and uncertainty of each inferred motive or cause into findings and recommendations/i, route);
  }
});

test("planning and both chapter routes carry author corrections into conditional checks", async () => {
  const setupRoot = path.join(root, "skills/setup-author-toolkit");
  const [plan, chapter, resume] = await Promise.all([
    "revision-plan-cont", "chapter-revision-cont", "chapter-revision-new",
  ].map((name) => readMarkdownRoute({ route: `revise-draft:${name}`, setupRoot })));
  assert.match(plan, /#findings-and-planning.*source and uncertainty.*`Planned action`.*`Intended changes`/);
  assert.match(plan, /repeated `--row`.*`expect`.*per affected row.*`--append-change`/);
  assert.match(resume, /On resume or before reuse.*latest explicit author corrections by finding ID and candidate.*session_note\.path#C<number>.*active plan.*session notes.*report body and manuscript/);
  assert.match(resume, /`Author decisions`.*new plan version.*historical reports.*leaves an `open` finding open and grants no write authorization/);
  for (const text of [chapter, resume]) {
    const gate = text.split("## Revision write gate\n")[1]?.split("\n## ")[0];
    assert.ok(gate);
    assert.match(gate, /Before drafting or resuming.*#findings-and-planning.*other items.*same explanation/);
    const [beforeDecision, decision] = gate.split("1. **Before the decision**");
    assert.ok(decision);
    assert.match(beforeDecision, /Before presentation.*read-only check.*only when.*new inferred motive.*action that drives the next event.*author corrected.*rewrites and resumed items.*Routine wording changes/);
    assert.match(beforeDecision, /independent reader in a fresh context when available.*original scene.*exact candidate.*explicit author decisions.*Withhold.*rationale.*diagnoses.*recommendations/);
    assert.match(beforeDecision, /Without a fresh context.*original first.*replacement.*before revisiting your rationale/);
    assert.match(beforeDecision, /In either case.*immediate goal from the original or explicit author decisions.*Preserve ambiguity if unclear/);
    assert.match(beforeDecision, /trigger.*character knows then.*next response.*action help achieve that goal from the character's perspective/);
    assert.match(beforeDecision, /works against the goal.*evidence explains the turn.*Cite the strongest counterevidence/);
    assert.match(beforeDecision, /Resolve objections before presentation.*plausible but unsupported.*overlooked cue.*remove the inference/);
    assert.match(beforeDecision, /Revise or drop.*unexplained reversal.*unsupported causal link.*Repeat the check.*before showing.*grants no approval/);
  }
});

test("character work and edit proposals check the scene before attributing intent", async () => {
  const character = await read("skills/fiction-workshop/references/character-work.md");
  assert.match(character, /immediate intent.*lasting belief.*text supports the link/i);
  assert.match(character, /comparing rewrites.*Character and object history.*\(context-fit\.md\).*original and each version/);
  const reference = await read("references/context-fit.md");
  assert.match(reference, /compare the last candidate with the original.*removing the added action/i);
  assert.match(reference, /what is being compared.*basis of comparison/i);
  assert.match(reference, /state of mind.*counterevidence.*revise or drop.*unsupported immediate intention/i);
  const history = reference.split("**Character and object history:**")[1]?.split("3. **Repetition:**")[0];
  assert.match(history, /trimming repetition.*wants or feels and how strongly.*established preference.*passing curiosity/);
  assert.match(history, /hesitation.*willingness or a decision.*deliberate choice.*involuntary reaction.*unintended shifts before presentation/);
  assert.match(reference, /preceding action or perception.*opening reaction.*ending.*next action.*deletion.*newly adjacent/i);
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
  assert.match(adapter, /explicit choices to accept this exact rewrite for direct writing if checks pass, revise with feedback.*or reject\/defer/i);
  assert.match(adapter, /support partial acceptance without forcing all-or-nothing approval/i);
  assert.match(adapter, /combined replacement read even for a single item or split batch/i);
  assert.match(adapter, /record exact `edit` approval for the accepted set/i);

  assert.ok(reporting.includes(referencePointer));
  assert.match(reporting, /context-fit check does not approve a manuscript edit/i);
  assert.match(reporting, /summarize results and material gaps once; give technical details on request or for recovery/i);
  assert.match(reporting, /state the write condition in each accept option.*bind decisions internally per `#revision-write-gate`/i);
  assert.match(reporting, /caller records exact `edit` approval from explicit acceptance without another prompt/i);
});

test("setup entry template distinguishes candidate acceptance from a scope change", async () => {
  const agentsTemplate = await read("skills/setup-author-toolkit/assets/AGENTS.md");
  const explicitDecisions = agentsTemplate.split("## Keep author decisions explicit\n")[1];
  assert.ok(explicitDecisions);
  assert.match(agentsTemplate, /End with results or the current choice.*Keep full records.*technical details on request or for recovery/);
  assert.match(explicitDecisions, /exact operation, scope, paths, actions, and input versions\. Bind these internally/);
  assert.match(explicitDecisions, /default to one item; allow partial acceptance/i);
  assert.match(explicitDecisions, /End with: accept this edit and write if checks pass, revise with feedback, or reject\/defer/i);
  assert.match(explicitDecisions, /Honor final checks.*`edit` approval only for explicitly accepted text after a clean combined read within authorization on unchanged inputs/);
  assert.match(explicitDecisions, /Authors confirm initial scope and membership, order or exclusion changes/);
  assert.match(explicitDecisions, /verified version-only update of the same scope/i);
});

test("revision guides explain conditional approval and verified version updates", async () => {
  const [architecture, readme, zhReadme] = await Promise.all([
    read("docs/architecture.md"),
    read("README.md"),
    read("README.zh-CN.md"),
  ]);

  assert.match(architecture, /per-item proposals and feedback-driven rewrites are checked individually/i);
  const revisionWrites = architecture.split("### Revision writes\n")[1]?.split("\n### ")[0];
  assert.ok(revisionWrites);
  assert.match(revisionWrites, /one active item by default.*each item in an author-requested batch.*on resume and after feedback/i);
  assert.match(revisionWrites, /`Current report`.*`issue` by ID.*short title.*problem and its effect.*author's language/i);
  assert.match(revisionWrites, /omit a separate recommendation.*original and exact proposed text.*context observation.*tradeoff/i);
  assert.match(revisionWrites, /end with three choices: accept C1 and write it directly if checks pass, revise with feedback, or reject\/defer/i);
  assert.match(revisionWrites, /before the decision.*accept option.*explicit acceptance.*conditionally authorizes/i);
  assert.match(revisionWrites, /internally bind.*candidate, operation, confirmed scope, paths, actions, input versions and limits/i);
  assert.match(revisionWrites, /partial acceptance and batch splitting.*combine only the accepted edits/i);
  assert.match(revisionWrites, /none were accepted.*without a write/i);
  assert.match(revisionWrites, /changed targets, actions or versions.*honor pauses.*final check.*combined result.*explicit approval before writing/i);
  assert.match(revisionWrites, /combine only the accepted edits.*combined replacement read/i);
  assert.match(revisionWrites, /without conflict.*inputs match.*authorization.*final check or pause.*record exact `edit` approval.*without asking again/i);
  assert.match(revisionWrites, /record-approval` before `record-backup`/);
  assert.match(revisionWrites, /legacy selection without write authorization requires explicit approval/i);
  assert.match(revisionWrites, /new wording for acceptance/i);
  assert.match(revisionWrites, /same scope ID, description, ordered paths and exclusions.*matching hashes/i);
  assert.match(revisionWrites, /initial scope.*require explicit author confirmation/i);
  assert.match(architecture, /end with the result.*current question or options.*append no queue, call summary/i);
  assert.match(architecture, /preserve the applicable scope, input versions, authorization, backups, receipts, coverage, evidence.*technical details on request.*exception/i);

  assert.match(readme, /Concrete edit proposals also default to one active item at a time/i);
  assert.match(readme, /request a batch.*decide on each item separately, including\s+partial acceptance and batch splitting/i);
  assert.match(readme, /`issue` by ID in the current\s+report.*problem and its effect.*your language/i);
  assert.match(readme, /skips a\s+separate recommendation when the fix is obvious/i);
  assert.match(readme, /records the exact operation, scope, paths, actions and input versions\s+internally/i);
  const example = readme.match(/^> \*\*C1 .*(?:\n>.*)*/m)?.[0];
  assert.ok(example);
  assert.match(example, /STRUCT-003.*\*\*Original:.*\*\*Proposed:.*\n> \*\*Accept C1 and write it directly if checks pass \/ Revise with feedback \/ Reject or defer\*\*$/s);
  assert.match(readme, /explicit acceptance of an exact candidate\s+conditionally authorizes writing it/i);
  assert.match(readme, /combined replacement read.*accept none/is);
  assert.match(readme, /records exact `edit` approval\s+for only the accepted edits without asking again/i);
  assert.match(readme, /automatically refreshes just the file versions/i);
  assert.match(readme, /you confirm the initial scope and\s+any change to its membership, reading order or exclusions/i);

  assert.match(zhReadme, /具体修改提案同样默认逐项审阅/);
  assert.match(zhReadme, /要求批量审阅，每一项都能单独决定，支持部分接受和拆分批次/);
  assert.match(zhReadme, /按 ID 读取当前报告中的 `issue`，用你的语言说明问题和影响.*改法直观时省去单列建议/);
  assert.match(zhReadme, /内部准确记录操作、范围、路径、动作和输入版本/);
  const zhExample = zhReadme.match(/^> \*\*C1 .*(?:\n>.*)*/m)?.[0];
  assert.ok(zhExample);
  assert.match(zhExample, /STRUCT-003.*\*\*原文.*\*\*改稿.*\n> \*\*接受 C1，检查通过后直接写入 \/ 按反馈修改 \/ 拒绝或推迟\*\*$/s);
  assert.match(zhReadme, /合并替换复读/);
  assert.match(zhReadme, /明确接受具体候选即有条件地授权写入/);
  assert.match(zhReadme, /直接记录准确的 `edit` 批准,\s+仅覆盖已接受的修改, 不再重复询问/);
  assert.match(zhReadme, /验证通过后自动更新对应文件版本/);
  assert.match(zhReadme, /首次范围以及成员、阅读顺序或排除项的变更仍由你确认/);

  for (const text of [architecture, readme, zhReadme]) {
    assert.match(text, /complete-write --verify --propose-scope --auto-confirm-scope/);
    assert.match(text, /`verification\.valid`.*`scope_proposal\.valid`.*`scope_proposal\.current_scope\.status`.*`confirmed`/is);
    assert.doesNotMatch(text, /before requesting exact edit approval|separately approve the exact write|另行批准准确写入|authorization details and\s+your choices come last|最后列出授权详情/i);
  }
});
