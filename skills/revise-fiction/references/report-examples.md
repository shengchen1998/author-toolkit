# Report input examples

Supply the body and envelope separately to `scaffold-report.mjs`. Replace the sample text, identifiers, execution details and coverage with the actual evidence. See [Report envelope](state-and-findings.md#report-envelope) for required fields.

## Clean intake

For `revise-fiction` with `--preset intake --scope-id <id>` and full English coverage, a minimal body can read as follows. For `revise-draft` use its required [intake report template](../../revise-draft/assets/intake-report-template.md).

```md
# Intake

## Language coverage

full (en)
```

The corresponding envelope omits `findings`.

```json
{
  "audit": "intake",
  "skill": { "name": "revise-fiction" },
  "engine": {
    "name": "conversational",
    "version": "unknown",
    "degraded": false,
    "notes": "execution=interactive; fallback=none; context=current-scope; mode=shared; operation_coverage=full; coverage=full (en)"
  }
}
```

## Diagnostic finding

For a new `diagnostics` finding, distinguish the observed sequence from a possible motive in the report body and `findings` entry.

> DIAG-001 — The bell precedes the departure (manuscript/scene.md, lines 12–13). The timetable on the same page offers another explanation. Whether the bell prompted the departure remains uncertain.

```json
{
  "id": "DIAG-001",
  "audit": "diagnostics",
  "technique": "scene-causality",
  "severity": "suggestion",
  "location": {
    "file": "manuscript/scene.md",
    "scope": "passage",
    "line": 12,
    "end_line": 13,
    "quote": "The bell rang. Mira left."
  },
  "issue": "The sequence may suggest that Mira left because of the bell, obscuring the timetable as a possible cue.",
  "recommendation": "If the timetable should guide the reader, bring it closer to the departure.",
  "confidence": "judgment"
}
```
