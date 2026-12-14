# Author Toolkit writing project

Match the author's language. Write author-readable persisted artifact prose (such as draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields) in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers. For `setup-author-toolkit`, `<setup-skill-root>` is its own installed directory; from another toolkit skill, resolve it as `../setup-author-toolkit` relative to that skill's installed directory. Read shared contracts from `<setup-skill-root>/assets/references/terminology.md` and sibling reference files. Do not copy contracts into the writing project.

## Resolve and route skills

Read each semantic skill's installed `SKILL.md` and applicable references, then execute its procedure directly. Deterministic shared-state transactions have one installed CLI implementation and no model-executed counterpart. Assume the explicit author entry points below are installed; do not check their host visibility or infer availability from model-facing registry metadata.

Use the current host's skill command or skill picker for explicit author entry points (`ask-author`, `setup-author-toolkit`, `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, `revise-request`): display its exact host command, or its exact registered skill name when the host uses only a skill picker, and wait for the author; do not start it as an internal callee. Reuse a literal command prefix (such as `/<name>` or `$<name>`) only when that exact syntax appeared in the author's message; otherwise display the exact unqualified registered skill name in backticks without guessing a prefix. Setup and routing never start a strategy automatically. When the route is unclear, show the `ask-author` host command or registered skill name and wait; `ask-author` owns strategy selection.

Shared fiction requires `.author-toolkit/project.json`:
- Missing: show `setup-author-toolkit` and stop shared work.
- Non-v3.1: report unsupported schema version and stop without converting.
- Incomplete installation: stop shared work and report `node <setup-skill-root>/scripts/doctor.mjs` failures.

Standalone work leaves shared state unchanged unless explicitly incorporated.

## Run creation or revision from shared state

One manifest per book (`paths`). Follow the active strategy's startup check, bounded reading routes, and stable operation gates; a pending action never authorizes a write.

## Keep author decisions explicit

Present concrete edit proposals one item at a time by default (accept, revise with feedback, or reject/defer) with partial acceptance, not bundled all-or-nothing. Manuscript edits require explicit approval of the exact operation, scope, paths, actions, and input versions; accepting a finding is not approval. Restores require separate approval; Story Bible changes need confirmation. Follow the active strategy and `author-project` for complete write procedures, reports, and handoffs.
