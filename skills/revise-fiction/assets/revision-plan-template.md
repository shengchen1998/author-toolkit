# Revision Plan: PROJECT_TITLE

- Plan ID:
- Created or revised at:
- Scope ID and input versions:
- Source structure, diagnostics and character reports:
- Other evidence and confirmed requests:
- Relevant Story Bible or draft-baseline versions:
- Manuscript scope and exclusions:

Start `Scope ID and input versions` with the exact scope ID followed by `;` and the versions. Keep the `Finding actions`, `Chapter batches` and `Story Bible batches` tables, even when empty. Use unique first-column IDs within each table and comma-separated project-relative paths in `Files` as in tracker approvals. Use `—` for absent IDs. Follow [Revision plan transition](../references/state-and-findings.md#revision-plan-transition) for row changes and verification.

## Finding actions

Draft automatically for every revision strategy. Include confirmed requests, accepted work and every relevant current in-scope `open` finding, including `structure`, `diagnostics` and `characters`. Link each ID to its evidence, proposed action and batch. In `Author decision`, enter `—` until the author explicitly decides that finding; preserve any recorded decision. For revision, automatically adopt the verified batches within the authorized scope and present the first ready candidate during `chapter-revision`.

| Finding ID | Severity | Planned action | Affected files | Baseline impact | Batch | Author decision |
|---|---|---|---|---|---|---|

## Chapter batches

| Batch | Operation | Files | Intended changes | Edit approval ID | Backup ID | Revision status | Result or follow-up |
|---|---|---|---|---|---|---|---|

## Story Bible batches

| Batch | Operation | Files | Intended changes | Edit approval ID | Backup ID | Revision status | Result or follow-up |
|---|---|---|---|---|---|---|---|

Order batches by dependency and impact. During `chapter-revision`, follow the shared Concrete edit proposals and Revision write gate for each item, including in requested batches. Keep this table as the plan; end each proposal with the three choices including conditional write authorization in the accept option. For partial acceptance or batch splitting, split deferred items into explicit sub-batches (for example `B1a` / `B1b`) or record rejected/deferred finding decisions in the tracker, surface dependency conflicts, and combine only the accepted edits for the combined context-fit replacement read. For a clean, unchanged accepted subset within authorized bounds, record its `chapter-revision` `edit` approval from those decisions without another prompt; link candidate IDs, paths, actions and input versions. Return changed or conflicting candidates for review. Story Bible changes require separate author confirmation and `story-bible` `edit` approval. Use the actual operation, never the plan's `revision-plan` operation or `plan` approval type. Record automatic `draft-baseline` refreshes as dependencies outside these write batches. Do not enter an edit approval or backup ID before it exists.

Start batches as `proposed` and move directly to `in_progress` for candidate review. Reserve `approved` for exact `edit` approval, `done` for verified completion and `deferred` for explicit deferrals. Finding and approval statuses remain in the shared audit tracker.

## Deferred and dismissed findings

| Finding ID | Status | Author reason | Downstream consequence |
|---|---|---|---|

## Open questions

## Plan changes

Record later changes—including batch splits or partial rejections/deferrals during `chapter-revision`—in a new revision of the plan (or updated sub-batch rows), propagate stale evidence by dependency and recheck affected batches. Confirm any expansion of authorized work with the author.
