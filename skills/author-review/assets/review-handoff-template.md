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
- Logical reviewer (`reviewer`, use the job ID):
- Context source (`context_source`, isolated start or verified own reader-state with state ID and next sequence):
- Installed `stage-review.mjs` path:
- Reader-state path: fresh only
- Draft reader-state update path: fresh only
- Finding ID prefix:
- Allocated finding ID block (provisional):

Use the installed review-job and reader-state artifact contracts. This handoff records pointers and resume state, not their JSON fields or content.

## Permitted inputs

List only the inputs assigned to this perspective in `author-review/SKILL.md`.

- Intent: manuscript paths, Story Bible path (required for `final`, otherwise as applicable), current `draft-baseline.md` path when supplied, and `skills/author-review/references/checklists.md`. Supply the applicable current revision plan path or just the reason for omitting it (verified no-edit skip or expressly limited review without a plan).
- Standards: manuscript paths and `skills/author-review/references/checklists.md`, plus `skills/author-review/references/chinese-writing-standards.md` for Chinese work; no baselines, plans, or prior reports.
- Fresh: the next actual manuscript unit in reading order, target reader description, this reviewer's own reader-state path after the first unit, and `skills/author-review/references/checklists.md` only; no baselines, plans, prior reports, other reader-state, or author explanations.

For intent or standards synthesis only, use the caller's separately supplied `synthesis_input`. Include its `inputs` in the draft and never open the named reports. Report a gap if the projection is missing. Keep observations out of this handoff.

Delete the two lines that do not apply. State the fresh target reader inline in one concise metadata line without author explanation or plot summary. Keep all three perspectives isolated.

## Review task

1. Start a new isolated session. If you saw an earlier version, the caller's history or a prompt naming a suspected issue or fix, stop and report the exposure. A focused reread cannot supply independent coverage. For fresh continuation restore only the named reader-state verified for this job, version and next sequence. Begin the first unit without state.
2. Follow only the assigned reviewer task in `author-review`. Leave caller preparation, project inspection, reconciliation and collection to the caller.
3. Read `Perspective isolation` in `skills/author-review/references/chunked-review.md`, only the assigned checklist section, the Chinese standards reference when permitted, and the assigned inputs. Check the job, source hashes and next unit against the handoff. The caller verifies synthesis dependencies.
4. Review actual manuscript text within the context budget. Record only ranges you examined and name gaps from truncated or unavailable text. Use finding v2 with a provisional ID from the allocated block, the narrowest truthful location, a recommendation and judgment confidence. Link related cross-file findings without inventing one location. Keep the tracker, review brief and prior reports out of this session.
5. Stage only draft body and envelope inputs for the assigned chunk or synthesis. Use `node <setup-skill-root>/scripts/stage-review.mjs --project-root <project-root> --review-job PATH` with a single JSON draft on stdin per `--help`. Include `location.quote` for each cited line and verify suggested corrections against the assigned text before resubmitting. Leave `## Review reconciliation` to the CLI. Include `body` and `unit=<assigned-unit>` in the draft and its `engine.notes`, respectively. Include human-readable scope, `Language coverage`, `Review coverage`, the handoff's report stage and every `partial` or `skipped` unit and check. Put every observation in the original `findings` array with a unique provisional ID, including reservations and partially supported issues. Return `findings: []` explicitly if none. Record `reviewer=<job_id>` and `context_source=isolated` or `context_source=reader-state:<state_id>:<next_sequence>` for verified fresh continuation in `engine.notes`.
6. Use `engine.name: "conversational"` and record separate-session execution, version or `unknown`, and degradation. Include `scope_id=<actual-scope-id>`, `review_mode=<named mode>`, actual `operation_coverage=full|partial|skipped`, the single actual `subchecks=intent|standards|fresh` value, and a language coverage summary with the actual status, for example `Language coverage: full (zh-CN)` or `coverage=full`, in `engine.notes`.
7. For fresh, stage only your own reader-state update separately. Return draft paths, SHA-256 and original finding count in the unchanged CLI JSON, plus actual coverage, to the caller and stop. The caller reconciles provisional IDs before publication and ingestion, then updates the review job, reader-state links and next action. Keep manuscript, reports, findings and reader-state content out of the handoff.

## Resume command

Start `author-review` through the current host's skill command or skill picker, supplying `review_mode=<named mode>`, `perspective=<named perspective>`, `scope_id=<scope ID>`, and `handoff=<this path>`.
