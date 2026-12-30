# Session Note: <operation>

Use the `session_note.path` returned by `set-pending`: `<paths.sessions>/<YYYY-MM-DDTHHMMSSZ>_<operation>.md` in current UTC with the controlled operation identifier (same-second notes can add `-002`, `-003`, … after `Z`). Keep the field labels exact and in English in every project language; write their values in the project's language. Use `none` when a category has no entries.

Match the title and `Operation` to `--operation`. On automatic transitions this is the next authorized operation; name the completed operation and results in `Work performed`. In `Next action`, specify the first unfinished step, actual author decision or blocker, or the explicit end or pause reason. Record only explicit choices under `Author decisions`. Start each note with `none` there and replace it only for a new decision. Put an unanswered choice in `Next action` only once its item exists. For revision candidates, link each decision to the prior write notice in the acceptance option, candidate ID and exact version, operation, scope, paths, actions, input versions, and any pause or requested check. Follow the [Revision write gate](../../revise-fiction/references/state-and-findings.md#revision-write-gate) for `session_note.path#C<number>` references. Carry the highest assigned `C` number in `Work performed` even after rejection or a change of operation. Log the combined check, approval ID, backup, receipt, verification and any automatic version-only scope refresh under `Work performed`.

- Operation: <operation>
- Active plan: <project-relative-path-or-none>
- Work performed: <completed work, validation results, ranges read, checks performed, evidence reused by reference and remaining gaps>
  - Candidate C<number> <one-line JSON per prepare-edit-batch.mjs --help, exactly two leading spaces before the bullet, outside code fences, omit unless proposing a new literal modify item>
- Author decisions: none
- Artifacts:
  - Reports: <project-relative-paths-or-none>
  - Backups: <backup-IDs-and-project-relative-paths-or-none>
  - Other: <relevant-plan-batch-review-or-handoff-pointers-or-none>
- Open questions: <unresolved-questions-or-none>
- Stale propagation: <affected-evidence-and-dependencies-or-none>
- Next action: <concise-action>
