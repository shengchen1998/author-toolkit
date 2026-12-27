---
name: prose-mechanics
description: "Use when auditing prose at the sentence level on stabilized drafts. Trigger on: 'audit prose', 'active voice', 'sentence variance', 'passive voice pass', 'parallel structure check', 'readability audit', 'prose mechanics', or sentence-level diagnostic work on fiction or nonfiction."
version: 3.2.0
---

# Prose Mechanics

Audit near-final fiction or nonfiction one sentence-level issue class at a time. Findings are evidence for recommendations. Continue selected checks automatically; changes to manuscript require author decisions.

## Session Continuity

- **At start or resume:** Check the request, current sources, tracker and reports. Preserve prior decisions and distinguish current from stale runs. Resume the first unfinished authorized step, including after a decision. Honor explicit pauses and narrower limits.
- **Standalone:** Use `audit-tracker.md` (create from `assets/audit-tracker-template.md` if absent), separate reports and brief `sessions/` notes with progress and backup references. Inside a shared project, keep standalone results separate from registered files and shared project state.
- **Workflow:** The caller owns shared records and writes. Return findings, evidence and any concrete candidates to that caller.

## When to Use

This skill is for:
- ✅ Sentence-level audits on finished or near-finished drafts (fiction or nonfiction)
- ✅ Final polish before submission, query, or publication
- ✅ Catching the mechanical failures that survive developmental editing
- ✅ Complementing `fiction-workshop` or `narrative-nonfiction` work after structural editing is done

## When NOT to Use

This skill is NOT for:
- ❌ Early drafting—audits are for revision, not generation
- ❌ Developmental editing tasks—use `fiction-workshop` or `narrative-nonfiction` instead
- ❌ Manuscripts that haven't stabilized structurally yet (you'll audit prose that's about to be cut)
- ❌ Single scenes or short passages where eyeballing is faster than running a pass
- ❌ Heavy stylistic departures (e.g., experimental prose) where the audits' assumptions don't hold

## Audit Passes

Run audits **one at a time, in the table order**. Earlier audits change what later audits flag. Frequency precedes Crutch Words so its results can inform the project configuration; semantic passes come last because they require prose that is unlikely to be reworked.

| # | Audit | Class | Invocation | Catches |
|---|-------|-------|------------|---------|
| 1 | Active/Passive | hybrid | "Run active/passive audit on..." | Unjustified passive, hidden agency |
| 2 | Parallel Structure | semantic | "Run parallel-structure audit on..." | Broken grammatical parallels |
| 3 | Sentence Variance (file: `sentence-length-variance.md`) | hybrid | "Run sentence-variance audit on..." | Flat rhythm, narrow length bands |
| 4 | Readability (file: `accessibility-audit.md`) | deterministic | "Run readability audit on..." | Grade-level spikes, paragraph bloat |
| 5 | Echoes | deterministic | "Run echoes audit on..." | Word repeated within 100 words |
| 6 | Frequency | deterministic | "Run frequency audit on..." | Chapter-scope word overuse |
| 7 | Crutch Words | deterministic | "Run crutch-words audit on..." | Author-specific overused words |
| 8 | Filter Words | deterministic | "Run filter-words audit on..." | felt/saw/heard/realized/noticed/watched |
| 9 | Adverb Audit | deterministic | "Run adverb audit on..." | -ly density, dialogue vs. narration |
| 10 | Dialogue Tags | hybrid | "Run dialogue-tags audit on..." | Said-bookisms, adverb-modified tags |
| 11 | Sticky Sentences | deterministic | "Run sticky-sentences audit on..." | Glue-word density |
| 12 | Sentence Starters | deterministic | "Run sentence-starters audit on..." | Repeated opener patterns |
| 13 | Tense Consistency | hybrid | "Run tense-consistency audit on..." | Unintentional tense flips |
| 14 | Invented-Term Consistency | deterministic | "Run invented-term-consistency audit on..." | Capitalization/spelling drift |
| 15 | Clichés | hybrid | "Run cliches audit on..." | Well-worn phrases |
| 16 | Pronoun Clarity | semantic | "Run pronoun-clarity audit on..." | Ambiguous antecedents |
| 17 | Show vs. Tell | semantic | "Run show-vs-tell audit on..." | Named vs. dramatized emotion |
| 18 | POV Consistency | semantic | "Run pov-consistency audit on..." | Head-hopping, knowledge violations |
| 19 | AI-Isms | hybrid | "Run ai-isms audit on..." | AI-associated patterns through the adapter |

Load only the reference file matching the currently invoked audit. Before a workflow or non-English audit, also load `references/language-support.md` and record full, partial, or skipped coverage. For Chinese, load `references/chinese-rules.md`; its procedures replace the language-specific rules in the individual audit references. For AI-Isms, load `references/avoid-ai-writing-adapter.md`, which supplies the local Chinese catalog and the standalone Chinese detection path.

## Finding Format

Standalone audits retain finding v1 from `references/finding-schema.json`, grouped by severity with optional exemplars resolved against `references/exemplars/<ref>.md`.

When `revise-fiction`, `revise-draft`, `revise-increment`, or `revise-request` supplies workflow report context and the resolved `<setup-skill-root>`, load `<setup-skill-root>/assets/references/workflow-reporting.md` and use report and finding v2. Every finding includes a recommendation, and the tracker stores stable finding IDs and their review statuses.

## Engine Hook

Before running any audit, check `command -v scriptorium` when shell discovery is available. For English, if it succeeds:
- **Deterministic audits:** run `scriptorium prose audit <name> <chapter>` and treat its JSON as the detection result within the engine's documented coverage.
- **Hybrid audits:** run `scriptorium prose prepare <name> <chapter>` to get code-detected candidates, judge each per that audit's reference file, then submit findings through the engine.
- **Semantic audits:** prepare the raw chapter, judge it per the embedded instructions, then submit findings.

Sentence Variance uses the hybrid path because the engine implements only detection pattern #1; apply patterns #2-5 as additional judgment. If `scriptorium` or shell discovery is unavailable, perform the audit conversationally using the reference file's complete detection rules.

For Chinese, apply `references/chinese-rules.md` through the conversational path. Use `scriptorium` only for subchecks whose installed version explicitly documents Chinese support; an English-only result is not Chinese coverage. A complete Chinese conversational run can be full and non-degraded. Workflow reports record the selected engine, segmentation method, actual subchecks, and coverage without claiming equivalent results across execution paths.

## Workflow

1. **Scope:** Use the selected audits, chapters or passages and current inputs. Ask only when the boundary is unclear or must change. Check structural stability or the caller's required explicit risk approval.
2. **Run one pass:** Apply its reference to every requested unit, one chapter at a time. Assess matches in context and explain possible stylistic exceptions.
3. **Report:** Give each finding's file, location, short excerpt, pattern, effect and recommended direction. Keep concrete rewrites out of diagnostic reports. Index each separate report, including clean runs. Preserve finding identity and prior decisions; leave new findings `open`.
4. **Continue:** Report-only findings do not stop the selected queue. In standalone work, handle any requested fixes below and run the next selected audit in the same turn; end diagnosis with results and coverage limits. In shared work follow Shared audit continuation below.

### Requested fixes

When the authorized work calls for fixes, prepare the active candidate without a preliminary vote on its finding. Before presenting fixes for author review, read `references/context-fit.md` in standalone mode or `<setup-skill-root>/assets/references/context-fit.md` in workflow mode and complete the context-fit check per proposal (and on feedback-driven rewrites).

Present concrete fix proposals one active item at a time by default unless the author requests batch review. For each item, including on resume and after feedback, recheck context. Use a short heading and locate the passage. Explain the problem and its effect in the author's language, using the current `issue` for any linked finding. Show the original and exact candidate together. Give a concrete context observation (e.g. repetition or rhythm on rereading) and the tradeoff. Skip a separate recommendation when the change is clear. End with explicit accept, revise-with-feedback, or reject/defer choices.

For shared revision, use the caller's [Revision write gate](../revise-fiction/references/state-and-findings.md#revision-write-gate) from the first proposal. Read each linked `issue` by ID from the current report. Explain in the accept option that explicit acceptance conditionally authorizes the exact write after checks. Standalone acceptance selects wording only. Support partial acceptance rather than bundled all-or-nothing approval; approve only the accepted fixes after the combined context-fit check. Rejecting wording alone leaves the finding undecided.

Read accepted edits together in context. In shared work return exact content and paths to the caller for the author decision loop and publication. In standalone work identify affected passages and file actions; resolve any version ambiguity first. For standalone writes obtain explicit approval for the exact change, paths, actions and input versions, back up affected files, recheck inputs and stop on mismatch. Verify the result, update the tracker and rerun affected checks. Resume authorized work after decisions and verification.

### Shared audit continuation

For selected audits 1-18 under `revise-fiction`, `revise-draft`, `revise-increment` or `revise-request`, the caller follows the [author decision loop](../revise-fiction/references/state-and-findings.md#author-decision-loop). This shared evidence procedure does not apply to standalone audits, audit 19, or `ai-cleanup`.

1. On entry and resume run `coverage-index.mjs --manifest FILE --inspect prose --json` (defaults to 1–18 and all scope paths). Repeat `--audit NAME` in selected order and `--path PATH` for narrower requests. Use the names from `--help`. Verify `usable` against the request and tracker. Resume `missing` at `first_needed`, rebuilding `invalid` evidence only where required. Finish the current audit over every unit of the agreed scope. Complete its separate immutable report, tracker, coverage and pending writes before starting or drafting another audit. Never prewrite reports for later audits.
2. Set report `audit` to the selected name. In an `und` project use `--preset prose` with `--input` for each selected file and set `envelope.language` to the actual `en` or `zh` family tag per source report. Keep `und` for a mixed synthesis and combine only the selected units' subchecks. In `engine.notes` set `subchecks=` to the Chinese rule's list or the English audit name. Preserve each existing finding's `audit`. Run `scaffold-report.mjs --record-findings --cleanup-inputs --json` to publish and index the run in the tracker before continuing. Use the returned immutable report `path`, never the cleaned body or envelope.
3. For each full local coverage unit run `coverage-index.mjs --scaffold-unit --source-report <path> --accumulate prose --json` with `--manifest FILE`, a fresh `--unit-id` and `--unit-out`, one `--subcheck` per actual check and applicable `--path` and `--dependency` selections. Successful registration can list stale or unverifiable prior units in `registration.excluded`. Check each reason, rerun `--inspect prose` for the selection and rebuild only remaining required gaps. Keep the newly registered unit if usable. Leave synthesis unset during accumulation.
4. Advance with or without findings when `operation_coverage=full`, applicable language coverage is full and `engine.degraded=false`. Only `findings: []` under these conditions is clean. Document language-inapplicable subchecks as `skipped` with reasons. Repair recoverable gaps automatically. Stop on failed writes or remaining partial, skipped, degraded or failed applicable coverage; report the blocker. Honor explicit pauses.
5. When fixes are in scope and a concrete candidate is ready, stop for review under Requested fixes above. The caller records only explicit decisions or required stale changes through `decide`. Apply the revision write gate for exact `edit` approval from informed acceptance, backups, hash checks, `complete-write`, execution receipts and [Revision scope after edits](../author-project/references/operations.md#revision-scope-after-edits). Propagate stale evidence. Rebuild affected evidence before relying on it. Carry current in-scope `open` findings into authorized planning automatically without implying acceptance.
6. Before drafting the next audit, recheck confirmed scope, hashes, dependencies, structural stability or override, and write or commit interruptions. Stop on mismatch. The caller saves the selected queue, completed audit, exact next audit and report/unit paths via `set-pending --operation prose --status in_progress --reason ... --artifact ... --session-note-stdin --digest`. Record the finding count and proceed in the same turn.
7. On resume recheck these conditions and evidence, including legacy finding queues and waits for permission to continue. Resume the first unfinished step, preserving genuine decisions, author limits and pauses. Follow [pending actions and session writes](../revise-fiction/references/state-and-findings.md#pending-actions-and-session-writes); match the session note operation to `--operation` and reuse an existing recovery note via `--artifact`.
8. Generate the complete full-target synthesis only after the selected queue finishes and full target coverage is verified. Use `audit: "prose"`, the selected manuscript inputs, `requested_audits=active-passive,parallel-structure` (replace with the actual selection) and `subchecks=` with the deduplicated union. Register via `--accumulate prose --synthesis-report PATH --synthesis-coverage full`. On recovery check `synthesis_errors` and rebuild affected syntheses. Return actual results and gaps to the caller, which records the next authorized operation `in_progress` and continues immediately, or records the requested endpoint. Use `awaiting_author` for real decisions or the explicit end/pause reason on the current operation, and `blocked` for a concrete blocker.

## Common Mistakes

| Mistake | Why It Happens | Fix |
|---------|---------------|-----|
| **Running all audits simultaneously** | Wanting to be thorough in one pass | Each audit has a different lens. Stacked, they produce a noise-flood the author can't act on. One pass at a time. |
| **Applying fixes mechanically** | Treating flags as instructions | Check the effect in context. A flagged passive may be the right passive. |
| **Treating audits as line edits** | Conflating diagnostics with revision | Report recommendations. Only propose exact changes when fixes are in scope. |
| **Auditing unstable drafts** | "Polish as I go" instinct | If chapters are still being cut or reordered, audited prose is wasted work. Wait for stability or record the author's explicit scoped risk approval when `revise-draft`, `revise-increment`, or `revise-request` permits the pass. |
| **Skipping the report step** | Wanting to be efficient by fixing in place | The report is the deliverable. It teaches the author to see the pattern themselves, which is the long-term value of the audit. |
| **Running audits out of order** | Convenience or user request | Each audit changes what the next will flag. If the user insists on a different order, note that downstream audits may need a re-run. |
| **Auditing during developmental work** | Mistaking line-mechanical issues for structural ones | Prose mechanics are downstream of structure. If the chapter's purpose isn't clear, the prose isn't the problem. Use the developmental skills first. |

## Self-Check: Is This Working?

Use these checkpoints to verify you're running audits correctly.

**Before starting an audit:**
- [ ] Has `revise-fiction` verified full-book structural stability, or has `revise-draft`, `revise-increment`, or `revise-request` addressed approved local edits and scoped rework risk?
- [ ] Have the developmental and character passes required by the calling orchestrator been completed?
- [ ] Is the audit scope clearly defined (which chapter, which passages)?

**During an audit:**
- [ ] Are you using only the patterns from the relevant reference file?
- [ ] Are you producing a flagged-issues report rather than applying fixes directly?
- [ ] Are you ignoring issues outside the audit's scope, even when you notice them?

**After producing the report:**
- [ ] Can the author act on each flag without re-reading the audit reference?
- [ ] Did you include a short excerpt and a suggested fix for each flag?
- [ ] Are the report, tracker and actual coverage recorded before the next selected check?

**After applying fixes:**
- [ ] Was the exact accepted batch approved, backed up and verified?
- [ ] Were affected evidence and finding statuses rechecked?

## Stopping Points

Deliver the requested report in full. For standalone replies, use plain language and include only what the author needs to understand the result, decide or act. Omit routine progress; give technical details only on request or to resolve a problem. End with the result or the current question or options. In shared work return the complete output to the caller for its author decision loop.

Pause for a required creative choice, concrete candidate, scope change or authorization. Preserve progress on interruption. If the draft loses structural stability, stop dependent work and report the affected checks. A deferred item alone does not pause other authorized work.

## Quick Reference Commands

| Need | Command |
|------|---------|
| Start audit sequence | "Run the prose-mechanics audits on [chapter]" |
| Active/passive only | "Run active/passive audit on [chapter]" |
| Parallel structure only | "Run parallel-structure audit on [chapter]" |
| Sentence variance only | "Run sentence-variance audit on [chapter]" |
| Readability only | "Run readability audit on [chapter]" |
| Check audit status | "What audits have run on [chapter]?" |

---

## Files

- `references/active-passive-audit.md` - Voice and agency at the sentence level
- `references/parallel-structure-audit.md` - Grammatical parallelism in lists, comparisons, series
- `references/sentence-length-variance.md` - Rhythm diagnostics for paragraphs
- `references/accessibility-audit.md` - Readability scoring and structural accessibility
- `references/language-support.md` - Language-specific coverage and degradation rules
- `references/chinese-rules.md` - Chinese procedures for all 19 audits
- `assets/audit-tracker-template.md` - Per-project tracker for audit runs and findings
