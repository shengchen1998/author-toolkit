# Audit Tracker: The Tide Archive

> **Fixture notice:** The seeded observations and structure report are handwritten and describe intentional manuscript defects. No entry is evidence of a model run, and no audit has author approval to alter the manuscript.

## Project

- Project root: `.`
- Manifest created at: `2026-01-10T09:00:00Z`
- Current scope: `scope-example-revision`
- Pending action: `structure` (`awaiting_author`)
- Next action: What should Ning risk losing at the midpoint to protect the recordings?

## Findings

Allowed statuses: `open`, `resolved`, `deferred`, `dismissed`, `stale`.

| Finding ID | Stage | Audit | Location | Status | Current report | Updated | Decision or stale reason |
|---|---|---|---|---|---|---|---|
| STRUCT-001 | structure | story-structure-audit | `manuscript/chapter-02.md`, chapter 2 | open | `reports/structure/2026-01-17_structure.md` | 2026-01-17T18:00:00Z | No author decision recorded. |
| STRUCT-002 | structure | story-structure-audit | `manuscript/chapter-03.md`, chapter 3 | open | `reports/structure/2026-01-17_structure.md` | 2026-01-17T18:00:00Z | No author decision recorded. |
| STRUCT-003 | structure | story-structure-audit | `manuscript/chapter-02.md`, chapter 2 passage | open | `reports/structure/2026-01-17_structure.md` | 2026-01-17T18:00:00Z | No author decision recorded. |
| STRUCT-004 | structure | story-structure-audit | `manuscript/chapter-01.md`, chapter 1 | open | `reports/structure/2026-01-17_structure.md` | 2026-01-17T18:00:00Z | No author decision recorded. |

## Audit runs

| Stage | Scope | Report | Engine and fallback | Language coverage | Run at | Result |
|---|---|---|---|---|---|---|
| structure | All three chapters and all landmark checks | `reports/structure/2026-01-17_structure.md` | `conversational`, `degraded: true`, no execution | full | 2026-01-17T18:00:00Z | Handwritten fixture; schema validation only; no model run. |

## Approvals

Allowed statuses: `approved`, `deferred`, `cancelled`, `superseded`.

| Approval ID | Type | Operation | Scope ID | Paths | Status | Reason | Updated |
|---|---|---|---|---|---|---|---|

## Open questions

These fixture leads have no corresponding report and are not formal tracker findings:

- `CHAR-001` lead: Tao shifts from practical reassurance to a cruel joke without an adequate trigger in Chapter 2. Run a character consult before assigning a formal finding.
- `CHAR-002` lead: Ning states that she can let go before Chapter 3 dramatizes a sufficiently difficult action. Check this in `characters` against the available text.
- `PROSE-001` lead: Repeated "There was" openings and flat declarative runs may flatten emphasis across Chapters 1-3. Run a sentence-variance audit after chapter revision.
- `PROSE-002` lead: Passive constructions in Chapter 2 may obscure who starts the generator and moves the reels. Run an active/passive audit later.
- `AI-001` lead: The abstract phrase "a testament to the enduring power of community" in Chapter 3 may explain a sentiment the scene has not earned. Run AI-writing detection independently.

## Approved decisions

| Decision ID | Approved at | Summary | Source |
|---|---|---|---|

## Current Handoff

The author requested midpoint and climax rework before line edits. Recheck the active request and sources. This handwritten `structure` report illustrates finding identity only. Ask about Ning's sacrifice when the creative choice is needed. After the decision, resume authorized work in the same turn. When revision includes `characters` and `revision-plan`, run the audit and draft the plan using current evidence and all relevant `open` findings. Preserve IDs and decisions; inclusion leaves acceptance to the author.

## Refusal Boundary

Audits produce findings. Explain before review that explicit acceptance conditionally authorizes writing the exact manuscript candidate. Honor requested pauses and final checks. Record exact `edit` approval without asking again only when the accepted edits pass the combined context-fit check without conflict on the same inputs within authorization. Obtain separate approval for Story Bible writes. Back up, verify inputs, publish and check the execution receipt.
