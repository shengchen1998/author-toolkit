# Author Toolkit writing project

Match the author's language. Write author-readable persisted artifact prose (such as draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields) in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers. For `setup-author-toolkit`, `<setup-skill-root>` is its own installed directory; from another toolkit skill, resolve it as `../setup-author-toolkit` relative to that skill's installed directory. Use `<setup-skill-root>/assets/references/terminology.md` and sibling contracts. Do not copy contracts into the writing project.

## Resolve and route skills

Read each semantic skill's installed `SKILL.md` and applicable references, then execute its procedure directly. Deterministic shared-state transactions have one installed CLI implementation and no model-executed counterpart.

Assume `ask-author`, `setup-author-toolkit`, `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, `revise-request` are installed without checking visibility. Only authors invoke these entries via the current host's skill command or skill picker; never start a strategy automatically. Reuse a literal command prefix (such as `/<name>` or `$<name>`) only when that exact syntax appeared in the author's message; otherwise display the exact unqualified registered skill name in backticks without guessing a prefix. When the route is unclear, show the `ask-author` host command or registered skill name and wait; `ask-author` owns strategy selection.

Stop shared work: missing `.author-toolkit/project.json` (show `setup-author-toolkit`), non-v3.1 (no conversion), or `node <setup-skill-root>/scripts/doctor.mjs` failures (report them). Standalone work requires explicit incorporation to affect shared state.

## Run creation or revision from shared state

Follow the active strategy's startup check, bounded reading routes, and stable operation gates. Apply `<setup-skill-root>/../revise-fiction/references/state-and-findings.md#author-decision-loop` on entry and resume. Recheck legacy waits. Resume authorized work in the same turn. In revision, automatically adopt the verified `revision-plan` and present the first ready candidate. Honor pauses and limits; end analysis-only work with results.

## Keep author decisions explicit

Ask only for creative choices, edit candidates, scope confirmation or changes, and required authorizations. Present concrete edit proposals one item at a time by default (accept, revise with feedback, or reject/defer) with partial acceptance, not bundled all-or-nothing. Manuscript edits require explicit approval of the exact operation, scope, paths, actions, and input versions. A pending action grants no authorization.

In the four revision strategies, explain before review that explicit acceptance of an exact candidate conditionally authorizes its write. After a conflict-free combined replacement read within authorization on unchanged inputs, record `edit` approval for only the accepted text without asking again. Honor pauses and final checks. Resolve conflicts and review changed wording or missing authorization first. Carry confirmation forward only for a verified version-only update of the same scope. Initial scope and changes to membership, reading order or exclusions require author confirmation.

Story Bible changes require confirmation and exact edit approval. Restores require separate approval. Follow the active strategy and `author-project` for complete write procedures.
