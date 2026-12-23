# Independent Review Handoff

- Review ID:
- Review mode: `final`, `current-scope`, or `request`
- Perspective: `intent`, `standards`, or `fresh`
- Scope ID:
- Report stage: `final-review` or `current-scope-review`
- Created at:
- Project root:
- Manuscript scope in reading order, with SHA-256 hashes:
- Request-review units: request only; exact changed and affected line ranges with necessary local context
- Review job path:
- Next unfinished unit or synthesis:
- Draft body and envelope paths for the caller:
- Reader-state path: fresh only
- Draft reader-state update path: fresh only
- Finding ID prefix:
- Allocated finding ID block (provisional):

Use the installed review-job and reader-state artifact contracts. This handoff records pointers and resume state, not their JSON fields or content.

## Permitted inputs

List only the inputs assigned to this perspective in `author-review/SKILL.md`.

- Intent: manuscript paths, Story Bible path (required for `final`, otherwise as applicable), current `draft-baseline.md` path when supplied, and `skills/author-review/references/checklists.md`. Supply the applicable approved revision plan path or just the reason for omitting it (verified no-edit skip or expressly limited review without a plan).
- Standards: manuscript paths and `skills/author-review/references/checklists.md`, plus `skills/author-review/references/chinese-writing-standards.md` for Chinese work; no baselines, plans, or prior reports.
- Fresh: the next actual manuscript unit in reading order, target reader description, this reviewer's own reader-state path after the first unit, and `skills/author-review/references/checklists.md` only; no baselines, plans, prior reports, other reader-state, or author explanations.

Delete the two lines that do not apply. State the fresh target reader inline in one concise metadata line without author explanation or plot summary. Keep all three perspectives isolated.

## Review task

1. Start or resume a session with no earlier review or self-assessment context. For fresh, restore only the named reader-state so the same logical reviewer continues in strict manuscript order.
2. Start the `author-review` procedure with the named perspective, review mode, scope ID, and this handoff path.
3. Read `skills/author-review/references/chunked-review.md`, only the assigned checklist section, the Chinese standards reference when permitted, and the other permitted inputs. Validate the review job, source hashes, next unit, and applicable parent synthesis before reviewing.
4. Review actual manuscript text within the context budget. Use finding v2 with a provisional ID from the allocated block, the narrowest truthful location, a recommendation and judgment confidence. Link related cross-file findings without inventing one location. Keep the tracker, review brief and prior reports out of this session.
5. Stage only draft body and envelope inputs for the assigned chunk or synthesis at the supplied paths. Include human-readable scope, `Language coverage` and `Review coverage`; supply the handoff's report stage, provisional findings (empty for a clean report) and every `partial` or `skipped` unit and check.
6. Use `engine.name: "conversational"` and record separate-session execution, version or `unknown`, and degradation. Include `scope_id=<actual-scope-id>`, `review_mode=<named mode>`, actual `operation_coverage=full|partial|skipped`, the single actual `subchecks=intent|standards|fresh` value, and a language coverage summary with the actual status, for example `Language coverage: full (zh-CN)` or `coverage=full`, in `engine.notes`.
7. For fresh, stage only your own reader-state update separately. Return draft paths, actual coverage and finding count to the caller and stop. The caller reconciles provisional IDs before publication and ingestion, then updates the review job, reader-state links and next action. Keep manuscript, reports, findings and reader-state content out of the handoff.

## Resume command

Start `author-review` through the current host's skill command or skill picker, supplying `review_mode=<named mode>`, `perspective=<named perspective>`, `scope_id=<scope ID>`, and `handoff=<this path>`.
