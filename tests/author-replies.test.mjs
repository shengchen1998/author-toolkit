import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { root } from "./helpers.mjs";

function read(skill, file = "SKILL.md") {
  return readFile(path.join(root, "skills", skill, file), "utf8");
}

test("creation replies distinguish staging, publication and the recorded approvals", async () => {
  const [entry, gates, workshop] = await Promise.all([
    read("write-fiction"),
    read("write-fiction", "references/stage-gates.md"),
    read("fiction-workshop"),
  ]);
  assert.match(entry, /#author-decision-loop.*reply rules.*on resume/);
  assert.match(entry, /Before a decision.*affected files and actions, limits and risks.*Resolve any ambiguity or changed scope/);
  assert.match(entry, /Keep exact operation.*versions, paths, approvals, backups.*in project records/);
  assert.match(entry, /what was staged or published.*gaps or interruptions.*End with the result or the current decision/);
  assert.match(entry, /Offer `revise-increment` only when the author seeks/);
  assert.match(gates, /explicit acceptance of each such risk.*exact paths, actions, input hashes and context versions.*authorizes staging only/);
  assert.match(gates, /#concrete-edit-proposals.*each batch item and resumed proposal.*selection for staging only.*feedback-driven rewrites/);
  assert.match(workshop, /`write-fiction`, selection covers staging only/);
  assert.match(gates, /exact staged text, story-state differences and ordered publication scope.*version ambiguity.*`edit` approval.*`scope` approval.*Record these separately.*Candidate selection alone cannot authorize publication/);
});

test("project, handoff and review keep internal returns separate from author replies", async () => {
  const [project, reads, session, handoff, review] = await Promise.all([
    read("author-project"),
    read("author-project", "references/read-operations.md"),
    read("author-project", "assets/session-note-template.md"),
    read("author-handoff"),
    read("author-review"),
  ]);
  for (const entry of [project, handoff, review]) assert.match(entry, /#author-decision-loop/);
  assert.match(project, /validation result and missing inputs to the caller.*internal unless requested or needed.*result or the one required decision/);
  assert.match(reads, /Return the command, exit status and diagnostics to the caller/);
  assert.match(session, /write notice in the acceptance option.*exact version, operation, scope, paths, actions, input versions.*pause or requested check/);
  assert.match(handoff, /Return the handoff path and the exact command for restoring it/);
  assert.match(handoff, /affected scope and any blocker.*detailed pointers in the handoff.*result or the one verified action/);
  assert.match(review, /report paths, actual coverage and finding counts to the caller.*material changes by ID in the report/);
  assert.match(review, /Review alone ends with results.*effects on readers.*disagreements and gaps/);
  assert.doesNotMatch(`${project}\n${handoff}\n${review}`, /report the manifest path|Display scope, recorded pending action|reporting progress briefly/i);
});

test("standalone replies keep the deliverable and end on the result or active choice", async () => {
  for (const skill of ["fiction-workshop", "prose-mechanics", "narrative-nonfiction", "story-structure", "character-archetypes"]) {
    const entry = await read(skill);
    const stopping = entry.split("## Stopping Points\n")[1]?.split("\n## ")[0];
    assert.match(stopping, /Deliver the requested .* in full/, skill);
    assert.match(stopping, /standalone replies, use plain language.*Omit routine progress.*technical details only on request or to resolve a problem/, skill);
    assert.match(stopping, /End with the result or the current question or options/, skill);
    assert.doesNotMatch(entry, /briefly report (?:progress|the finding count)/i, skill);
    assert.match(entry, /references\/finding-schema\.json/, skill);
    if (skill !== "narrative-nonfiction") {
      assert.match(stopping, /return the complete output to the caller for its author decision loop/, skill);
    }
  }
});

test("candidate comparisons preserve separate standalone approval and informed shared acceptance", async () => {
  for (const skill of ["fiction-workshop", "prose-mechanics", "narrative-nonfiction"]) {
    const entry = await read(skill);
    const fixes = entry.split(/### (?:Editing Workflow|Requested fixes)\n/)[1]?.split("\n##")[0];
    assert.match(fixes, /batch review.*each item, including on resume and after feedback.*recheck.*short heading/i, skill);
    assert.match(fixes, /problem and its effect in the author's language.*`issue`.*original and exact candidate together.*concrete context observation.*tradeoff/, skill);
    assert.match(fixes, /Skip a separate recommendation when the change is clear.*End with .*accept, revise.*feedback, or reject\/defer/, skill);
    assert.match(fixes, /Standalone acceptance selects wording only[\s\S]*approval for the exact .*paths, actions and input versions.*back up affected files.*stop on mismatch/i, skill);
    if (skill !== "narrative-nonfiction") {
      assert.match(fixes, /#revision-write-gate.*linked `issue` by ID from the current report.*in the accept option.*conditionally authorizes the exact write after checks/, skill);
    }
  }
  const [line, chineseLine, chineseProse] = await Promise.all([
    read("fiction-workshop", "references/line-editing.md"),
    read("fiction-workshop", "references/chinese-line-editing.md"),
    read("prose-mechanics", "references/chinese-rules.md"),
  ]);
  assert.match(line, /in the accept option.*standalone writes require separate approval/);
  for (const reference of [chineseLine, chineseProse]) {
    assert.match(reference, /在接受选项中说明写入条件.*接受 C1，检查通过后直接写入.*独立使用时.*精确.*批准/);
  }
});
