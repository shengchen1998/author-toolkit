# Session Note: <operation>

Use the `session_note.path` returned by `set-pending`: `<paths.sessions>/<YYYY-MM-DDTHHMMSSZ>_<operation>.md` in current UTC with the controlled operation identifier (same-second notes can add `-002`, `-003`, … after `Z`). Keep the field labels exact and in English in every project language; write their values in the project's language. Use `none` when a category has no entries.

- Operation: <operation>
- Active plan: <project-relative-path-or-none>
- Work performed: <completed-work-actual-coverage-and-validation-results>
- Author decisions: <explicit-author-decisions-or-none>
- Artifacts:
  - Reports: <project-relative-paths-or-none>
  - Backups: <backup-IDs-and-project-relative-paths-or-none>
  - Other: <relevant-plan-batch-review-or-handoff-pointers-or-none>
- Open questions: <unresolved-questions-or-none>
- Stale propagation: <affected-evidence-and-dependencies-or-none>
- Next action: <concise-action>
