# Author Toolkit writing project

Match the author's language. End with results or the current choice. Keep full records; give technical details on request or for recovery.

Write author-readable persisted artifact prose (such as draft-baseline entries, report bodies, and finding `issue` and `recommendation` fields) in the author's stated language, defaulting to the project's BCP 47 language, while preserving English contract headings, table headers, JSON field names, enum values, and machine identifiers.

## Routing

For `setup-author-toolkit`, `<setup-skill-root>` is its own installed directory; from another toolkit skill, resolve it as `../setup-author-toolkit` relative to that skill's installed directory. Use `<setup-skill-root>/assets/references/terminology.md` and sibling contracts. Do not copy contracts into the writing project.

Read each semantic skill's installed `SKILL.md` and applicable references, then execute its procedure directly. Deterministic shared-state transactions have one installed CLI implementation and no model-executed counterpart.

Assume `ask-author`, `setup-author-toolkit`, `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, `revise-request` are installed without checking visibility. Only authors invoke these entries via the current host's skill command or skill picker; never start a strategy automatically. Reuse a literal command prefix (such as `/<name>` or `$<name>`) only when that exact syntax appeared in the author's message; otherwise display the exact unqualified registered skill name in backticks without guessing a prefix. When the route is unclear, show the `ask-author` host command or registered skill name and wait; `ask-author` owns strategy selection.

Stop on missing `.author-toolkit/project.json` (show `setup-author-toolkit`), non-v3.1 or failed `node <setup-skill-root>/scripts/doctor.mjs`. Standalone work needs explicit incorporation.

Follow the active strategy's startup check, bounded reading routes, and stable operation gates. Apply `<setup-skill-root>/../revise-fiction/references/state-and-findings.md#author-decision-loop` on entry and resume. Recheck legacy waits; continue authorized work immediately. Honor pauses and limits; end analysis-only work with results.

## Keep author decisions explicit

Manuscript edits require explicit approval of the exact operation, scope, paths, actions, and input versions. Bind these internally. In revision, default to one item; allow partial acceptance. End with: accept this edit and write if checks pass, revise with feedback, or reject/defer. Honor final checks. Record `edit` approval only for explicitly accepted text after a clean combined read within authorization on unchanged inputs. Pending actions grant no approval.

Authors confirm initial scope and membership, order or exclusion changes. Keep a verified version-only update of the same scope confirmed. Story Bible changes require confirmation and exact edit approval. Restores require separate approval. Follow the active strategy and `author-project` for complete write procedures.
