# Report input examples

Supply the body and envelope separately to `scaffold-report.mjs`. Replace the sample text, identifiers, execution details and coverage with the actual evidence. See [Report envelope](state-and-findings.md#report-envelope) for required fields.

## Clean intake

For `revise-fiction` with `--preset intake --scope-id <id>` and full English coverage, a minimal body can read as follows. For `revise-draft` fill the semantic fields in its [intake report template](../../revise-draft/assets/intake-report-template.md). After scope confirmation, leave the table empty and `Current author goal` at `unknown`. Add `--fill-inventory --author-goal TEXT` with the latest request.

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

For a new `diagnostics` finding, distinguish the observed sequence from a possible motive in the report body and `findings` entry. This example describes the limits of a recheck in the report body.

> I reread lines 8–20 of manuscript/scene.md for the revised departure and its setup. The earlier report flagged the timetable. The file changed, so I used that report only to locate the passage. I have yet to check the rest of the scene for consequences. Operation coverage remains partial.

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

## Repeated review observation

A reviewer who relies on the contrast between two paragraphs can cite `` `manuscript/scene.md:12-15`「The bell rang…she missed the train」 `` in the body. Use the same text in the observation.

```json
{ "file": "manuscript/scene.md", "scope": "passage", "line": 12, "end_line": 15, "quote": "The bell rang…she missed the train" }
```

Suppose the caller confirms that provisional `STANDARD-016` is the same issue as `STANDARD-004`. Use `--reuse-finding-id STANDARD-004` and omit final `findings` to preserve the original observation's current judgments, location and recommendation. Another observation on that line keeps its unused ID. Since `review-matches` flags the prior decision on `STANDARD-004` with `compare_if_new`, explain the distinction in that observation's disposition.

```json
[
  { "source_id": "STANDARD-016", "finding_id": "STANDARD-004" },
  { "source_id": "STANDARD-017", "finding_id": "STANDARD-017",
    "comparisons": { "STANDARD-004": "The author kept the bell's timing uncertain. The unclear destination affects which train she missed." } }
]
```

For an editorial adjustment, supply the complete final array, omitting `technique` and `issue` on the repeat. If the first severity changes from `warning` to `suggestion`, add `"adjustment_reason": "The previous sentence identifies the speaker, leaving only a brief hesitation."` to its mapping. Check the changes with `--preview`. The original judgment remains in the report.
