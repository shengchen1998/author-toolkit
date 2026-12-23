---
name: author-handoff
description: Use when creating or restoring a concise author-toolkit session handoff for a new chat or another host without copying manuscript, Story Bible, creation state, draft-baseline, or fresh reader-state content.
version: 3.2.0
---

# Author Handoff

Create or restore a portable pointer to shared project state. Accept `create` or `restore`, a project root, and optionally a handoff path. Toolkit skills from one installation are siblings. Resolve `<setup-skill-root>` as `../setup-author-toolkit` relative to this skill's installed directory and use the controlled workflow terminology in `<setup-skill-root>/assets/references/terminology.md` for shared terms and exact contract values. If `author-project` reports an incomplete toolkit installation, stop creation or restoration and report the missing installed files; do not deploy contracts into the project.

For both `create` and `restore`, apply the [Author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop) to interpret recorded work. Check authorization, inputs, dependencies and actual results. Treat legacy `draft-baseline` confirmation or publication approval prompts, routine finding queues and next-operation menus as history only. Treat legacy `revision-plan` prompts for plan, batch or file approval the same way. Exclude them from open questions, required approvals and next actions. For pending revision, point to plan verification and the first unfinished authorized candidate. For pending baseline work in `revise-draft`, point to source review and automatic saving. Honor explicit pauses and scope limits; retain unverified approvals and prioritize recovery of interrupted approved writes. Identify the first unfinished authorized step, real decision or blocker. For completed or paused work state the reason without inventing a question or next task.

## Create

1. Read `../author-project/SKILL.md` and `../author-project/references/read-operations.md`, then run its `read`, `validate`, and ordinary `status` procedures separately. Pass the current scope ID through `--scope-id` when available. If the manifest is missing, display the host command for user-invoked `setup-author-toolkit` and stop. If its schema version is not `3.1.0`, report that it is unsupported and stop without changing it. Treat recorded statements of current-draft revision convergence as historical; when a handoff recommends `write-fiction`, `revise-fiction`, `revise-request`, or `revise-increment`, apply that strategy's entry gate for this state, including strict execution status, instead of forwarding the statement as verified.
2. Check the tracker, current plan, active creation batch, review job and recent sessions. Include only explicit author decisions. Carry proposals and `open` findings by ID or path; only list questions that require author input now.
3. Use [`assets/handoff-template.md`](assets/handoff-template.md). Record scope and confirmation status, pending action and status, limits, blockers and stale evidence with reasons, approvals, portable paths and the applicable next step or end reason.
4. Resolve creation pointers through `paths.creation`: batch ID and path, staging directory, chapter and volume/phase state paths, commit ID and journal path. Include coverage index, review job ID and path, and fresh reader-state path when present. Name the last explicitly invoked skill and, only for applicable work, the advisory host command. Preserve scope and pending action.
5. Resolve the manifest's `paths.handoffs` directory and write the handoff to `<paths.handoffs>/<UTC-stamp>_<scope-id-slug>.md` unless the author supplied another in-project path. The default for a new manifest is `.author-toolkit/handoffs/`; an existing custom directory takes precedence. Use a unique filename and leave prior handoffs unchanged.
6. Return the handoff path and the exact command for restoring it on the current host.

Keep manuscript, Story Bible, draft-baseline, creation batch, chapter or volume state, commit content, and full findings out of the handoff. Do not include chapter excerpts, character bios, plot summaries, prose rewrites, baseline text, or full audit findings. Fresh-reader state remains independent: include only its path and review job identity, never its observations or another perspective's state. Paths, finding IDs, approval IDs, batch and commit IDs, and concise approved decision summaries provide continuity.

## Restore

1. Read the supplied handoff and resolve its project root. Prefer a supplied local root, otherwise use the stored absolute root if it exists on this host. Ask only if the root cannot be established. Resolve relative paths against it.
2. Run `author-project` separately with `read`, `validate`, and ordinary `status`, passing the current scope ID through `--scope-id` when available, when a v3.1 manifest is available. Confirm the manifest creation timestamp and manuscript root recorded in the handoff, then reconcile it with newer shared state. Current manifest, tracker, approval, batch, commit, and evidence state wins; retain unresolved questions that still apply. Before recommending an entry that requires a previous or base scope to have reached current-draft revision convergence, apply that strategy's complete procedure for this state and its strict-execution gate. If strict status fails, report the execution blocker and show `revise-draft` rather than recommending the dependent entry.
3. If the manifest is missing, display the host command for `setup-author-toolkit` so the author can register the project. Do not start that user entry internally. If its schema version is not `3.1.0`, report that it is unsupported and stop without changing it.
4. Display scope, recorded pending action and status, blocked or stale evidence, creation and review pointers, decision references and the verified next step or end reason. If the author's goal calls for a strategy, show the applicable command. Wait for the author to start it. Restoration alone leaves shared state intact and resumes neither writes nor review jobs.

Switching among all five strategies at a stable operation gate preserves shared project state and does not change current scope. A fresh review resumes only through its own reader-state path and the layered-review procedure. For a new session on the same host, use the handoff path as restore input. For another host, copy the project and handoff, then run `author-handoff` with the local project root and handoff path. The receiving host needs the skill files used by the next action.

## Host commands

Start `author-handoff`, `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and `revise-request` through the current host's skill command or skill picker with unqualified registered skill names. Never present an internal skill call as an author-facing command.

Creation is complete when the file contains only approved handoff categories and every referenced path resolves or is marked missing. Restoration is complete when the author can see current shared state and the applicable action or end reason. Neither result implies operation completion.
