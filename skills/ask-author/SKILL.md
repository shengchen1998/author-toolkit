---
name: ask-author
description: Show the right author-toolkit command and the current shared creation or revision state for a book project.
disable-model-invocation: true
version: 3.2.0
---

# Ask Author

Answer in the author's language with the requested result or applicable command. End with the current question or options only when a choice is needed. Toolkit skills from one installation are siblings. When using shared state, resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory. Use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values.

## Route

1. Use the stated goal, limits and available project evidence. Distinguish status alone, resuming authorized work, new shared creation or revision, and standalone work. Ask one focused question only if a missing author choice changes the route. For standalone requests go to step 5. For shared work locate the project root.
2. Look for `<project-root>/.author-toolkit/project.json`. If missing, show only `setup-author-toolkit` to register existing paths without moving files, then stop. If the manifest has any schema version other than `3.1.0`, report that it is unsupported and stop shared work. Do not route a missing or unsupported manifest directly into shared creation or revision work.
3. For a v3.1 manifest, read `../author-project/SKILL.md` and `../author-project/references/read-operations.md`, then run its `read`, `validate`, and `status` procedures separately. On incomplete toolkit installation, stop and identify missing files; do not deploy contracts into the project. Check internally:
   - current scope ID and confirmation, pending action or absence, its status, scope ID, reason and artifacts;
   - all stale or blocked evidence and reasons; approval, backup, commit, restore and missing-path errors;
   - tracker, latest session, scope, inputs and evidence for the first unfinished authorized step, actual decision, blocker or end reason.

   Summarize where work stands in plain language. Separate project failures from blockers affecting only specific work; explain impact and recovery. Give technical details only on request or as needed to resolve a problem. Skip progress recaps and artifact lists. For routing show the matching command, or `author-handoff` for a requested transfer.

   Use the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) to interpret recorded waits. Treat legacy `draft-baseline` confirmation or publication approval prompts, routine finding queues and next-operation menus as history only. Omit the request. For legacy `revision-plan` prompts for plan, batch or file approval, point to plan verification and the first unfinished authorized candidate. Check [Revision write gate](../revise-fiction/references/state-and-findings.md#revision-write-gate) evidence: route missing candidate authorization to review and proposed post-edit scopes to inspection and explicit confirmation. Preserve requested checks. After a verified version-only refresh, point to affected evidence without another confirmation prompt. For pending baseline work in `revise-draft`, point to source review and automatic saving. Keep relevant current `open` analysis findings as planning context, preserving decisions. Honor explicit pauses and scope limits. Preserve unverified approvals and prioritize recovery of interrupted approved writes. For status alone or a paused or completed request with no new goal, report the result and stop without a question.
4. Apply the selected strategy's complete entry gate before recommending `write-fiction` for a new creation batch, `revise-fiction` for a new full-book revision, or `revise-request` for existing content. Each requires a confirmed full-manuscript base scope that has reached current-draft revision convergence and a passing strict execution check; a recorded statement of that state does not replace verification. For `revise-increment` after creation or import, verify the previous scope's current-draft revision convergence including strict execution, the change set and reusable evidence; cover added or affected paths before a full-target current-scope review. For an active batch, revision, increment or request apply its resume rule to the verified historical base or previous scope. If a required gate fails, report the blocker; show `revise-draft` for applicable recovery. Recommend `revise-draft` to revise or review the available draft within a confirmed scope; no outline, ending, or whole-book structure audit is required. `revise-request` defaults to request review; a full-target current-scope review to reverify current-draft revision convergence requires an explicit request. All five are explicit author commands over the same project state and can switch at a stable operation gate without conversion; switching does not waive an entry gate.
5. Recommend the matching independent skill. Use standalone `fiction-workshop` for initial drafting from scratch before a shared full-manuscript base scope exists. Standalone work leaves shared project state unchanged unless the author explicitly requests incorporation. For Chinese AI-associated pattern detection or approved rewriting, route to the `prose-mechanics` AI-Isms audit.

| Request | Skill |
| --- | --- |
| Fiction drafting, editing, Story Bible, or brainstorming outside shared creation | `fiction-workshop` |
| Macro plot structure | `story-structure` |
| Character archetypes | `character-archetypes` |
| Narrative nonfiction | `narrative-nonfiction` |
| Sentence-level diagnostics or Chinese AI-associated writing patterns | `prose-mechanics` |
| English AI writing patterns through the upstream catalog | `avoid-ai-writing` |

Show only applicable routes. When the next step is clear, give its command without a choice prompt. Do not start `setup-author-toolkit`, `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, `revise-request`, or another routed entry internally. `author-project` is permitted only for reading and validating existing v3.1 state.

## Author-facing commands

Start user entries through the current host's skill command or skill picker with the exact unqualified registered skill name.

| Need | Registered skill |
|---|---|
| Set up or register a manuscript project | `setup-author-toolkit` |
| Start a new shared creation batch after the full-manuscript base scope has reached current-draft revision convergence, or resume an active batch | `write-fiction` |
| Start a new whole-book revision after the full-manuscript base scope has reached current-draft revision convergence, or resume an active revision | `revise-fiction` |
| Revise an unfinished draft within a confirmed scope | `revise-draft` |
| Revise added or affected chapters after the previous scope has reached current-draft revision convergence and the manuscript grows | `revise-increment` |
| Revise existing content after the full-manuscript base scope has reached current-draft revision convergence | `revise-request` |
| Create or restore a session handoff | `author-handoff` |
| Use standalone fiction writing or editing | `fiction-workshop` |
| Work on narrative nonfiction | `narrative-nonfiction` |
| Run sentence-level audits or Chinese AI-Isms detection | `prose-mechanics` |
| Run the upstream English AI-writing catalog | `avoid-ai-writing` |

Reuse a command prefix only if it appeared in the author's message; otherwise show the registered name in backticks.
