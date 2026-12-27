---
name: fiction-workshop
description: "Use when writing or editing novels, short stories, or any fiction manuscript. Trigger on: 'write fiction', 'edit my novel', 'developmental edit', 'line edit', 'character voice', 'plot hole', 'brainstorm', or fiction writing tasks."
version: 3.2.0
---

# Fiction Workshop

Editorial workflow for collaborative fiction writing in three stages: Story Bible Building, Chapter Development, and Reader Testing.

## Session Continuity

Novel projects span weeks or months, and agent sessions do not reliably preserve context. The Story Bible records author intent. A shared `draft-baseline.md` describes versioned manuscript evidence. `.author-toolkit/project.json`, when present, locates shared project artifacts.

- **At session start:** Read the baseline named by the caller, or `story-bible.md` in a standalone project. Skim recent files in `sessions/` for unresolved threads.
- **At session end:** Without `.author-toolkit/project.json`, write a brief note at `sessions/YYYY-MM-DD_topic-slug.md` summarizing what was done, decisions made, backups created, and the stopping point. Two to five sentences is enough. In workflow work, return the stopping point to the caller for its `author-project` session note; standalone work in a toolkit project leaves registered sessions unchanged.
- **On resume:** Recheck scope, sources and previous decisions. Resume the first unfinished authorized step. Carry forward nonblocking questions as notes; honor explicit pauses.
- **When foundations shift:** Keep observed facts separate from proposed intent. Story Bible changes need an author decision and separate exact write approval. In workflow work, return proposals to the caller and manuscript observations for automatic `draft-baseline` refresh where applicable.

## When to Use

This skill is for:
- ✅ Long-form fiction (novels, novellas, short story collections)
- ✅ Multi-chapter manuscripts requiring character/plot consistency
- ✅ Fiction projects needing developmental or line editing
- ✅ Stories with complex worldbuilding or multiple POV characters

## When NOT to Use

This skill is NOT for:
- ❌ Flash fiction or single scenes (English guideline only: < 2,000 words) - too lightweight for the workflow
- ❌ Poetry or experimental prose - needs different editorial approach
- ❌ Screenplays or stage plays - different format conventions
- ❌ Technical writing, documentation, or academic papers
- ❌ Business writing or marketing copy

For Chinese work, judge fit by task complexity. When length matters, use an author-approved character count or another author-approved length unit. `wc -m` includes newlines, punctuation, and any Markdown markup, so treat its output as raw inventory metadata unless the author approves that exact counting unit for workflow-fit. Do not derive a Chinese threshold through a fixed English-word conversion.

For narrative nonfiction (memoir, self-help with story elements), use the `narrative-nonfiction` skill instead.

## Editorial Personas

Select each lens from the requested work. Run authorized passes separately and continue without asking the author to select a persona:

| Role | Invocation | Focus |
|------|------------|-------|
| **Developmental Editor** | "As developmental editor..." | Plot, pacing, structure, stakes, theme |
| **Line Editor** | "As line editor..." | Prose rhythm, word choice, "show don't tell" |
| **[Character Consultant](references/character-work.md)** | "As character consultant..." | Voice consistency, motivation, arc, relationships |
| **[Continuity Tracker](references/continuity-tracking.md)** | "As continuity tracker..." | Timeline, world facts, internal consistency |
| **Brainstorm Partner** | "Brainstorm mode..." | "What if" exploration, problem-solving, unsticking |

Load only the active persona's reference. On switching, replace it unless the task explicitly spans both.

Distinguish textual facts, the character's inferences at the time and your editorial interpretation. Test inferred intent against contrary cues before and after the choice. A lasting belief alone cannot establish present intent. Check what each judgment concerns. Underestimating difficulty can coexist with confidence in success.

---

## Stage 1: Story Bible Building

**Goal:** Identify the foundations needed for this request. Answer these prompts from existing inputs. Label inferences and gaps; ask only for a missing creative choice needed now.

### Initial Questions

1. Genre and target reader?
2. Core premise/logline?
3. Protagonist: who they are, what they want?
4. Central conflict?
5. Reader's intended emotional journey?
6. How much written vs. planned?

### Story Bible Components

**Plot:** Premise, three-act structure/beat sheet, major turns, ending (even if rough)

**Characters:** Protagonist (want/need/wound/arc), antagonist (motivation/threat), supporting cast (function/relationships), POV voice notes

**World:** Setting (time/place/rules), tech/magic systems, social structures, sensory palette

**Theme:** Central question, moral argument, recurring motifs

Review the available Story Bible. When foundation building is requested, draft the proposed entries using `assets/story-bible-template.md`.

**Example Story Bible entry (character):**
```
ALEX CHEN - Protagonist
Want: Expose the conspiracy and clear her name
Need: Learn to trust her instincts over institutional authority
Wound: Mentor betrayed her at previous agency, causing career setback
Arc: Lone wolf → realizes she needs allies → builds trust with team
Voice notes: Analytical, dry humor when stressed, avoids emotional language
Key relationship: Tension with Handler (wants to trust, can't fully)
```

**Exit condition:** Relevant foundations are stated, proposed or identified as unknown.

---

## Stage 2: Chapter Development

**Goal:** Draft or refine chapters through brainstorm → curate → draft → refine cycles.

**Drafting new?** → Creation workflow | **Editing existing?** → Editing workflow

### Creation Workflow

1. **Scene Planning**
   - What must happen (plot)? Whose POV?
   - Chapter's emotional arc?
   - What reader learns/feels by end?

2. **Brainstorm Beats** (5-15 options): Opening hooks, key moments, dialogue, sensory details, closing

   **Example (thriller scene):** Same car outside coffee shop three days running | Phone buzzing at 3am with blocked caller | Surveillance photo under door | Colleague mentions detail only surveillance would know | Camera lens reflection in window | Dead drop cleaned out | Safe house key doesn't fit | Contact misses first check-in

3. **Curate:** Compare options against the brief. Ask which to keep or combine only when drafting needs an unresolved creative choice. Follow an approved plan directly.

4. **Draft:** Produce the requested chapter candidate. Follow the caller's staging rules for `write-fiction`; use the Editing Workflow for manuscript changes.

5. **Refine:** Apply feedback to the candidate and check for unnecessary material. Finish when the request is met.

### Editing Workflow

1. **Read and Diagnose:** What chapter tries to do, where it succeeds, where it loses energy/clarity

2. **Invoke Persona:** Structure/pacing → Developmental | Prose → Line | Voice → Character | Facts → Continuity. Complete requested diagnostics and recommendations. Continue to proposals only when edits are in scope.

3. **Check context fit:** Load `references/context-fit.md` and complete it before presenting candidates for every concrete edit, including scene rewrites and cross-persona changes.

4. **Propose Changes:** Present one active item at a time by default unless the author requests batch review. For each item, including on resume and after feedback, recheck context. Use a short heading and identify the passage. Explain the problem and its effect in the author's language, using the current `issue` for any linked finding. Show the original and exact candidate together. Give a concrete context observation (e.g. repeated action or continuity on rereading) and the tradeoff. Skip a separate recommendation when the change is clear. End with choices to accept, revise with feedback, or reject/defer. Support partial acceptance rather than bundled all-or-nothing approval; apply only the accepted edits after the applicable approval and backup checks.

   For shared revision, use the caller's [Revision write gate](../revise-fiction/references/state-and-findings.md#revision-write-gate) from the first proposal. Read each linked `issue` by ID from the current report. Explain in the accept option that explicit acceptance conditionally authorizes the exact write after checks. For `write-fiction`, selection covers staging only. Standalone acceptance selects wording only.

5. **Implement:** Recheck the combined selection in context. In shared work return it to the caller for the applicable approval and publication steps. In standalone work identify affected passages and file actions; resolve any version ambiguity first. For standalone writes obtain explicit approval for the exact change, paths, actions and input versions, back up affected files and recheck inputs before writing. Stop on mismatch. Verify the result and link to the file.

### Role-Specific Guidance

When a specific editorial persona is invoked, load the corresponding reference file:

- Developmental editing → `references/developmental-editing.md`
- Line editing in English or other non-Chinese work → `references/line-editing.md`
- Chinese line editing (`language=zh*` or an actually Chinese manuscript) → `references/chinese-line-editing.md`
- Character work → `references/character-work.md`
- Continuity → `references/continuity-tracking.md`
- Brainstorming → `references/brainstorming.md`
- Thriller-specific craft → `references/thriller-craft.md`
- Sci-fi worldbuilding → `references/scifi-worldbuilding.md`

For Chinese work, follow the actual manuscript if its language differs from the label. The Chinese Line Editor must load `references/chinese-line-editing.md` instead of `references/line-editing.md`; do not transfer the English `said`, cut-`that`, `I`/`The` opening, or `-ly` rules to Chinese. Chinese developmental editing, character work, and continuity tracking keep their existing references and workflow.

---

## Stage 3: Reader Testing

**Goal:** Verify manuscript works without author context.

**Using a fresh reviewer without Story Bible context:**

Use a fresh sub-agent when the host provides one. Otherwise, write a handoff containing only the manuscript path, target reader, and review questions, then ask the author to open a new session. The reviewer receives no Story Bible, prior analysis, or revision discussion.

1. **Comprehension:** Can they summarize plot, understand motivations, identify stakes?
2. **Engagement:** Where did they lose interest, have questions, feel confused?
3. **Emotional:** Did key moments land? Ending satisfying? Theme clear?

**Common issues:** Unclear motivation | Pacing lags | Unearned moments | Confusion

**If struggles:** Report the gap. Return to Stage 2 and re-test only within an authorized revision cycle.

**Exit condition:** Reader understands and engages without author explanations.

---

## Self-Check: Is This Working?

Use these checkpoints to verify you're following the workflow correctly.

**After Story Bible building:**
- [ ] Can you describe the protagonist's want vs. need without re-reading notes?
- [ ] Can you predict how the antagonist would react to a new scenario?
- [ ] Do you understand the thematic question the book explores?
- [ ] Could you summarize the three-act structure in 2-3 sentences?

**After invoking a persona:**
- [ ] Did you select the persona that matches the request?
- [ ] Is the feedback focused on that persona's domain (developmental = structure, line = prose)?
- [ ] Did you avoid mixing feedback from multiple personas in one pass?

**After making edits:**
- [ ] Did you complete `references/context-fit.md` before presenting the proposal?
- [ ] Did you use targeted text edits for surgical changes, not reprinting entire sections?
- [ ] Can you articulate what changed and why it's better?
- [ ] Is the change consistent with the Story Bible (character voice, plot logic, world rules)?

**After brainstorming:**
- [ ] Did you generate 5+ options before selecting one?
- [ ] Did you compare the options against the brief and respect existing choices?
- [ ] Can you explain why the selected option is stronger than alternatives?

**Before claiming "done":**
- [ ] Has a fresh reviewer (without Story Bible context) read the manuscript?
- [ ] Did the fresh reader understand plot, character motivations, and stakes?
- [ ] Were any gaps or confusion points identified and addressed?

Apply only the checks relevant to the request. Correct gaps within scope and identify any remaining limits.

---

## Stopping Points

Complete each authorized pass, verify its results and draft any requested plans. Move to the next authorized pass in the same turn, including after a decision. End analysis, planning or brainstorming alone with results. A report is not permission to rewrite.

Deliver the requested work in full. For standalone replies, use plain language and include only what the author needs to understand the result, decide or act. Omit routine progress; give technical details only on request or to resolve a problem. End with the result or the current question or options. In shared work return the complete output to the caller for its author decision loop.

Honor pauses and scope limits. Ask only for a necessary creative choice, concrete candidate review, scope change or required authorization. For a blocker or context interruption, preserve the exact unfinished work under Session Continuity.

---

## Common Mistakes

| Mistake | Why It Happens | Fix |
|---------|---------------|-----|
| **Missing story context** | Relying on memory | Check available foundations and distinguish observations from intent. |
| **Generic feedback without persona** | Rushing, forgetting to select a lens | Choose the lens that addresses the request. |
| **Reprinting entire chapters** | Habit from other editing contexts | Use targeted text edits for surgical edits only. Reprinting burns context and makes changes hard to track. Link to file after edits. |
| **Jumping to line edits before structure** | Wanting to "fix" prose immediately | When both passes are requested, diagnose structure first. |
| **Skipping Reader Testing** | "I've read it so many times already" | You have author context. Reader Testing uses a fresh reviewer without the Story Bible to catch gaps readers will hit. |
| **Too many personas at once** | Trying to fix everything in one pass | Invoke one persona per pass. Developmental → Character → Line → Continuity. Focused feedback is actionable feedback. |
| **Brainstorming without curation** | Taking first idea that sounds good | Generate 5-15 options, then curate. First idea is rarely best idea. Quantity enables quality. |

### Example: Developmental vs. Line Editing

**Same passage, different lenses:**

> Sarah walked into the office. Her boss looked angry. "We need to talk," he said. She sat down nervously.

**Line Editor feedback (prose-level):**
- "Walked" is weak—try "strode" or "slipped"
- "Looked angry" tells rather than shows—describe furrowed brow, tight jaw
- "Nervously" is an adverb crutch—show the nervousness through action

**Developmental Editor feedback (structure/stakes):**
- What does Sarah want in this scene? What does her boss want?
- If this is the confrontation, we need setup—what's the conflict history?
- Stakes feel low—why does this conversation matter to the story?
- Pacing: Is this the right chapter for this confrontation, or should tension build longer?

**The difference:** Line edits polish sentences. Developmental edits ensure the scene earns its place in the story.

---

## Quick Reference Commands

| Need | Command |
|------|---------|
| Start new project | "Let's build a story bible for [project]" |
| Developmental pass | "As developmental editor, analyze [chapter/section]" |
| Line edit | "As line editor, polish [scene/passage]" |
| Character check | "As character consultant, is [character]'s [action] in character?" |
| Continuity audit | "As continuity tracker, check [chapters X-Y] for inconsistencies" |
| Get unstuck | "Brainstorm mode—I need to [solve problem]" |
| Test readability | "Run a fresh read on [chapter/section]" |

---

## Finding Format

Standalone developmental-editing critiques and continuity-tracking flags conform to `references/finding-schema.json`: `audit` = the mode name, `technique` = the named craft technique, `severity`, `location`, `issue`, `confidence: "judgment"`, and optional `exemplar`. Serialize findings as JSON, using one JSON code block when embedding them in Markdown; YAML does not satisfy this contract. Brainstorming and drafting proposals remain outside the finding contract.

When `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, or `revise-request` supplies workflow report context and the resolved `<setup-skill-root>`, load `<setup-skill-root>/assets/references/workflow-reporting.md` and use finding v2 for diagnostics. Return reports and proposals to the caller for continued work. For authorized planning, carry current in-scope `open` findings forward with IDs and decisions intact; inclusion is not acceptance. The caller owns pending state, exact edit approval, backup, publication and execution receipts.

When `write-fiction` invokes Chapter Development, follow the approved plan and context package. Write only beneath `<paths.creation>/staging/<batch-id>/`; never write the manuscript target, update story state or commit the batch. Return each staged path, SHA-256 hash, and intended target path with proposed story-state differences for automatic `chapter-review` by the caller. The caller owns creation acceptance, publication and scope updates. Standalone behavior remains unchanged by this route: leave shared project state untouched.

---

## Files

- `references/context-fit.md` - Proposal-time continuity, history, repetition, voice, intent, and replacement-read checks
- `references/developmental-editing.md` - Plot, structure, pacing analysis (see also the `story-structure` skill for landmark-beat percentages and signpost diagnostics)
- `references/line-editing.md` - English and other non-Chinese prose-level refinement
- `references/chinese-line-editing.md` - Chinese prose-level refinement with contextual language rules
- `references/character-work.md` - Voice, motivation, arc tracking (see also the `character-archetypes` skill for role/personality archetype analysis)
- `references/continuity-tracking.md` - Timeline and fact consistency
- `references/brainstorming.md` - Idea generation techniques
- `references/thriller-craft.md` - Genre-specific guidance for suspense
- `references/scifi-worldbuilding.md` - Technical accuracy, speculation rules
- `assets/story-bible-template.md` - Blank story bible structure
- `assets/scene-worksheet.md` - Scene-level analysis template
