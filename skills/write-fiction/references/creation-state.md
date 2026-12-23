# Creation state and recovery

Load this reference for artifact writes, context fingerprints, commits, restores, imports, or damaged-state recovery.

## Registered layout

Resolve `paths.creation` against the project root. The default is `.author-toolkit/creation/`:

- `state/current.md`: living current summary and records;
- `state/chapters/`: living chapter records keyed to source hashes;
- `state/volumes/`: living volume or story-phase summaries keyed to child hashes;
- `batches/<batch-id>.json`: immutable accepted creation batches;
- `batches/<commit-id>.json`: recovery journals;
- `staging/<batch-id>/`: proposed, rejected, and superseded text outside the manuscript inventory.

Story state uses `story-state-schema.json`, batches use `creation-batch-schema.json`, and commits use `creation-commit-schema.json`. Validate the JSON envelope and human-readable story-state Markdown after every write. The registered creation root is operational and excluded from manuscript inventory.

## State identity

Accepted manuscript text establishes observed facts. Story Bible records author intent. Keep both visible when they conflict. Ask the author when proceeding requires a choice between them. Draft baseline remains revision evidence; creation state supports continuation.

Before the first accepted manuscript, `state/current.md` uses `scope_id: null` and may cite the Story Bible and approved planning artifacts as sources. Chapter and volume records require an actual scope ID. The first successful commit replaces the null current-state scope with the confirmed manuscript scope.

Each chapter record names its source path and SHA-256, summary, and fact, character, timeline, object, thread, and constraint records. Volume and current records reference child artifacts by path and hash. A changed child invalidates its ancestors until they are rebuilt. Structural validation proves identity and currency, not semantic extraction completeness; reread relevant original passages for consequential decisions.

Rejected staging text never enters story state or manuscript scope. Preserve it until the author explicitly requests cleanup. Keep one active batch per book.

## Context and dependency fingerprints

Use chapter categories, record text, open threads, adjacent chapters, and host text search to select context. Do not require a vector store or another service. Record the selected inputs in the batch plan.

Compute the fingerprint as SHA-256 over UTF-8 `JSON.stringify` of an object with keys `plan`, `context`, and `files` in that order:

- `plan` is the exact plan summary;
- `context` is the array of `{path, version, version_type}` objects with keys in that order, sorted by `path`, then `version_type`, then `version`;
- `files` is the array of `{path, action, input_sha256}` objects with keys in that order, sorted by `path`.

On resume, recompute the fingerprint from current dependencies. Unrelated manuscript membership changes require a refreshed, author-confirmed publication scope but do not invalidate the staged content. Automatically recheck affected context and staging. Renew plan authorization before further drafting when approved inputs or commitments change. Any changed accepted content, dependency, action or publication scope requires renewed creation acceptance and matching approvals before publication.

## Commit protocol

1. Read the manifest, current scope, accepted batch, and approvals immediately before publication. Require exact operation, paths, input versions, and acceptance. Resolve every earlier unverified edit or restore approval through its execution evidence before starting publication.
2. Recompute the dependency fingerprint and each existing target's hash. Require every create target to remain absent and every modify, delete, or reorder target to match its accepted input. Stop on any mismatch.
3. Run `author-project` once with `record-backup` for the complete accepted batch, including create targets with null input hashes. Its project-wide gate refuses publication while another unverified approval remains. New files record expected absence instead of an invented original backup.
4. Write `<paths.creation>/batches/<commit-id>.json` with `status: "in_progress"` and every planned file action, input/output hash, backup ID, and `pending` status. Write the batch and journal atomically before touching manuscript text.
5. Supply the exact accepted staged content, actions, and input and output hashes in one publication batch. Run `author-project` with `complete-write` and the journal path. It publishes each file through a verified temporary sibling and atomic rename, updates the journal after every written and verified transition, preserves execution evidence, and records the manuscript edit approval's execution receipt in the same invocation. A create-only batch has no backup IDs; an existing-file batch cites all of its backups.
6. Publish accepted story-state differences and use `author-project` with `record-scope` to record and confirm the exact accepted resulting scope. The author's acceptance supplies the exact ordered paths and hashes; actual output must match them. Validate manuscript inventory, state artifacts, tracker, and scope. The resulting scope approval is separate and is not an edit execution receipt.
7. Mark the journal `committed`, freeze the accepted batch with `status: "committed"`, update pending action and session state, and propagate evidence changes. Local units can be reused only through the coverage rules. Full-book synthesis from the old scope is no longer current for the expanded book.

Multiple files are coordinated by the journal, not claimed as a single filesystem transaction. If the process stops, compare each actual target with its accepted input and output hashes. Report completed, pending, and unexpected actions. Leave `status: "interrupted"` and retry only the exact accepted batch after reconciling target and journal state; a `written` but unverified entry or an unexpected output requires an explicit author decision to continue or restore. Never silently roll back.

## Restore and repair

A restore approval is distinct from creation and edit approvals. Name the commit and exact files. Preserve current content in a safety backup, including files created by the batch. Restore modified originals, move created files into that safety backup before removing them from the manuscript, reverse accepted state differences, and establish a newly confirmed scope. Record restorations in the backup index and batch history.

For missing, malformed, or stale story state, preserve recoverable history. Automatically rebuild only affected chapter records and ancestors from verified accepted text and immutable batches. Check source and child hashes, verify observations against original passages, and validate the results before use. Keep uncertain interpretations separate. Resolve a consequential intent conflict with the author; use `creation-import` for external changes and the commit protocol for interrupted publication.

## Evidence changes

New membership, deletion, or reading-order changes require a new scope. Text-only changes can retain the scope ID with new input hashes. Preserve historical reports and their original scope IDs. Use coverage units and the living coverage index under the registered reports path to compose current local coverage. Mark affected whole-book synthesis stale; recompute it when authorized by the requested work. Milestone and chapter summaries never substitute for final reading of actual manuscript text.
