# Author Toolkit

Incremental fiction creation and four fiction revision strategies sharing one
project evidence model, plus six independent writing skills for coding agents.

[Chinese quick start](README.zh-CN.md) | [Controlled terminology](references/terminology.md) |
[Validation status](docs/VALIDATION.md)

## What is included

Version 3.2.0 contains 16 skills in three groups. Every first-party skill declares
this toolkit version in its `SKILL.md`; vendored skills retain their independent
versions.

### User entry points

| Skill | Purpose |
| --- | --- |
| `ask-author` | Read project state and route the author to the appropriate user entry or independent skill. |
| `setup-author-toolkit` | Register an existing writing project and initialize the shared project state required by creation and revision. |
| `write-fiction` | Create a new reviewed batch from a full-manuscript base scope that has reached current-draft revision convergence, or resume its active batch. |
| `revise-fiction` | Start a whole-book revision from a full-manuscript base scope that has reached current-draft revision convergence, then work through its Story Bible, macro structure, character arcs, and final review. |
| `revise-draft` | Revise the current manuscript through a draft baseline, local narrative diagnostics, and current-scope review of the target scope. |
| `revise-increment` | Revise added or affected chapters after incremental creation while applying the evidence-reuse rules to unchanged chapters and completing a full-target current-scope review. |
| `revise-request` | Apply an author-defined revision to existing content from a full-manuscript base scope that has reached current-draft revision convergence, with request-only review by default and optional full-scope review. |

`write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and `revise-request` must all run the same
`setup-author-toolkit` first. Setup does not accept a workflow name or operation
argument. Setup and `ask-author` show how to invoke a strategy; you start it.

### When the agent asks you

You decide what the story should do and when that intent changes. Within the
scope you authorize, the agent runs checks, produces and verifies reports,
rebuilds stale evidence and drafts plans. It saves progress and continues in
the same turn, including after recording your decisions.

From setup and routing to writing, editing, review and handoff, first-party
skills use your language and focus on what you need to understand the result,
decide or act. You get useful updates without repeated progress reports. If
there's nothing for you to do, the reply ends with the result, including any
important gaps. When you need to decide, the question or options come last,
without a queue or tool recap.

Shared projects keep the full records: checks, scope, versions, approvals,
backups, execution receipts, coverage, evidence and session notes. Ask for
technical details at any time. If a problem needs your attention, the agent
explains what it affects and how to proceed.

For example, once you confirm `scope-1` for `revise-draft`, the agent finishes
`intake`, saves the checked `draft-baseline`, runs `diagnostics` and moves on to
`characters` and `revision-plan` when their prerequisites hold. You needn't
choose whether to continue, skip or hand off after a report. You can specify
where to stop, pause at any time or narrow the work.

Expect a question when a creative choice or conflict needs your judgment, when
you have actual edit candidates to review, or when the work needs authorization
such as confirming the initial scope or changing it. For instance, the agent
can flag an unearned ending and draft alternatives; you decide whether the
protagonist should pay a price to earn it.

In all four revision strategies, the [accept option](#what-accepting-an-edit-means)
tells you before you decide: **if you accept the exact edit and the combined
checks pass, the agent writes it without asking again**. You can ask to see
the final text before writing or to check the scope afterward.

See the [five strategy flows in Chinese](docs/five-entry-flows.png) or the
[shared author decision loop](skills/revise-fiction/references/state-and-findings.md#author-decision-loop).

### Shared orchestration skills

These skills support the user entries. They are not separate user workflows.

| Skill | Purpose |
| --- | --- |
| `author-project` | Read and update project registration, neutral evidence, current scope, pending actions, artifact paths, finding ID allocation and batch upsert, backups, and restores. |
| `author-handoff` | Preserve session context and support resume, rework, and switching between creation and revision user entries. |
| `author-review` | Run independent intent, craft, and fresh-reader reviews without editing the manuscript, including resumable chunked review for large books. |

### Independent writing skills

These six skills keep their existing names, triggers, direct invocation, and
standalone behavior. They can be used without a shared creation or revision
workflow.

| Skill | Purpose | Example request |
| --- | --- | --- |
| `fiction-workshop` | Draft or edit fiction with developmental, line-editing, character, continuity, and brainstorming perspectives. | "As developmental editor, analyze chapter 3." |
| `character-archetypes` | Identify archetype pairings and audit cliches, drift, and cast balance. | "What archetype is this character?" |
| `story-structure` | Map a new structure or audit landmark beats and signposts in an existing draft. | "Audit this manuscript's structure." |
| `narrative-nonfiction` | Develop narrative nonfiction, reader transformation, metaphors, exercises, reveals, and voice. | "Design the transformation arc for this book." |
| `prose-mechanics` | Run 19 focused sentence-level audits on stabilized drafts, including the local Chinese AI-Isms catalog. | "Run an echoes audit on chapter 7." |
| `avoid-ai-writing` | Run the vendored English AI-writing detection and rewrite catalog. | "Detect mode: flag AI patterns in this English chapter." |

`avoid-ai-writing` is vendored from
[conorbronsdon/avoid-ai-writing](https://github.com/conorbronsdon/avoid-ai-writing)
under MIT. See [ATTRIBUTION.md](ATTRIBUTION.md). Its standalone upstream behavior
remains English-specific. For standalone Chinese AI-associated pattern detection
or rewriting, invoke `prose-mechanics` with its AI-Isms audit; shared
`ai-cleanup` selects the English or local Chinese procedure by actual text span.

## Scope and language support

The shared v3.1 creation and revision workflows support single-book fiction
projects with Markdown or plain-text manuscripts. Every new `write-fiction`
creation batch and every new `revise-fiction` full-book revision requires a
confirmed full-manuscript base scope that has reached current-draft revision
convergence. An active batch or revision may resume with that verified base
scope as historical evidence. Creation still does not require a complete outline
or ending. `revise-draft` establishes the initial base scope and can work on an
unfinished manuscript; its diagnostics address the target scope rather than
judging the percentage of a future book or penalizing beats that do not yet
exist. Initial drafting before any manuscript exists uses standalone
`fiction-workshop`, not shared `write-fiction`. `revise-increment` applies the
same current-draft operation gates after scope growth, reusing only reusable
evidence for unchanged text and reviewing the full target scope.
`revise-request` starts from a full-manuscript base scope that has reached
current-draft revision convergence and applies an author-defined revision to
existing content. Its default request review covers only changed and affected
passages; an explicit full-scope review is required to reverify current-draft
revision convergence for the full-manuscript target scope.

Narrative nonfiction remains a direct `narrative-nonfiction` task. Multi-book
projects are outside the supported v3.1 workflows. Skill discovery and
author-facing invocation follow the selected host; setup assumes the five
strategy entries are installed.

English and Chinese are the core workflow languages. Chinese prose audits use
`skills/prose-mechanics/references/chinese-rules.md`, with Chinese sentence
boundaries, character-based measurement, declared segmentation, grammar rules,
and local word and phrase catalogs. Full Chinese language coverage means
completion of the requested Chinese subchecks; it never means that an English
metric or an English-only engine was treated as equivalent. Chinese
AI-associated findings describe textual patterns and do not establish AI
authorship.

Workflow reports and living trackers retain English headings, columns, and
status values as their machine-readable Markdown contract. Chinese explanations,
finding text, quotations, and manuscript paths remain supported as content.
JSON report fields and machine enums retain their versioned contracts. Other
languages use the documented fallback rules, and reduced rule coverage is
recorded as partial or skipped. Use the
[controlled workflow terminology](references/terminology.md) for shared natural
language and exact contract values.

## Installation

### Project or user installation

The generic installer requires Node.js >= 22.20. Install into the current
project and follow its host-selection prompts:

```bash
npx skills@latest add shengchen1998/author-toolkit
```

Add `-g` to install at user level instead:

```bash
npx skills@latest add shengchen1998/author-toolkit -g
```

Use your host's documented project or user skill location. Start user entries
through its skill command or skill picker with the exact unqualified registered
skill name.

The setup skill includes self-contained installation, bounded root inspection, entry-file installation, new-project scaffolding, existing-project initialization, preflight, manifest-projection, pending-action, report-scaffolding, validation, status, project-digest, finding-state, manuscript-write, character-range, terminology-section, and Markdown-section CLIs under
`setup-author-toolkit/scripts/`. Shared workflows resolve that installed skill
directory directly; no repository checkout or writing-project `npm install` is
required.

Run `node <setup-skill-root>/scripts/inspect-root.mjs --project-root <root> --json`
for new-project discovery. It returns entry-file and default component types, at
most 12 candidate manuscript paths with an omitted count, and recursive historical
regular-file counts without historical artifact paths. It follows no symlinks,
reads no file contents by default, and writes nothing. When the author has not
supplied a language, add `--language-sample`: only one unomitted candidate permits
a sample from its root file or lexicographically first direct manuscript file,
using strict UTF-8 and at most 300 Unicode code points without reading the whole
manuscript. Non-unique or empty selections return no sample; invalid UTF-8 is an
explicit file-path error. For Chinese samples, setup uses `zh-Hans` for Simplified
Chinese and `zh-Hant` for Traditional Chinese, or `zh` when no single script is
established. It does not infer regional tags such as `zh-CN` from samples;
mixed-language or otherwise inconclusive text uses `und`. Existing v3.1 projects use
`initialize.mjs` instead of repeating root discovery.

Run `node <setup-skill-root>/scripts/scaffold-project.mjs --project-root <root> --language <tag> --json`
as setup's sole new-project scaffolding implementation. It resolves the sibling
`author-project` templates automatically; `--author-project-root` overrides their
location for a nonstandard installation. Optional title and path
arguments register the selected metadata and locations while retaining template
defaults for omissions. The CLI creates only missing directories and skeleton
files, preserves existing manuscript and skeleton content, refuses an existing
manifest, applies one timestamp to the manifest and new tracker, and validates
the complete project before succeeding. Language detection remains a setup step
before this command; its result is registered directly and disclosed in the
final setup report.

Run `node <setup-skill-root>/scripts/doctor.mjs` for a bounded installation
summary and only the failed paths. It verifies the skill's regular payload files,
including internal CLI modules, against `assets/payload-manifest.json`. Add
`--require-sibling author-project` to verify the seven regular files setup needs from
that sibling skill; setup runs this check before either project branch. Repeat
`--require-sibling NAME` to check the declared startup files in `revise-fiction`
and `revise-draft` as well. Add
`--project-root <root>` to verify the writing project's `AGENTS.md` and relative
`CLAUDE.md -> AGENTS.md` link; project-state validation remains a separate check.
Its text and JSON output distinguish installed-payload,
required-sibling, and repairable project-entry failures, with an explicit exit reason.
JSON exposes the toolkit release as `version` and the normalized payload inventory's
SHA-256 identity as `payload_digest`; `check` and `preflight` expose them as
`payload.version` and `payload.payload_digest`. The digest identifies a payload
snapshot independently of manifest formatting and file order; it does not replace
validation, establish that the snapshot is current upstream, or verify sibling content.

Run `node <setup-skill-root>/scripts/install-entry-files.mjs --project-root <root> --json`
to repair the two project agent entry files after a successful payload check. It
checks both targets before writing, preserves correct entries, and atomically
replaces other regular files or symlinks. Directories and special files at those
targets are rejected without writing.

The same command maintains `START_HERE.md`. Its `start_here.status` result
explains what happened on this run.

| Status | Result |
| --- | --- |
| `created` | The path was missing. Setup installed the navigation template. |
| `unchanged` | The file already matched the installed template. Setup left it in place. |
| `replaced` | Setup atomically updated a regular file with a single hard link. The SHA-256 of its raw bytes matched a known older template. |
| `preserved` | Setup kept custom or unrecognized content, symlinks, files with multiple hard links, directories and other paths intact. |

For `preserved`, setup points you to `AGENTS.md#routing` for current guidance.
If your customized file still links to `AGENTS.md#run-creation-or-revision-from-shared-state`,
you can update just that link to `AGENTS.md#routing`.
The following `check --diagnose` verifies the installed payload and both agent
entries without a second doctor call. It does not require `START_HERE.md` to
exist or match the template.

Run `node <setup-skill-root>/scripts/initialize.mjs --project-root <root> --json`
as setup's sole existing-project initialization implementation. It restores
missing registered directories, creates only a missing backup index, and returns
the bounded projection, registered paths, current scope, pending action,
backup-index status, and validation result. Existing paths and history are
preserved; a file where a required directory belongs fails validation.
Schema-valid state failures return a `recorded_unverified` projection and
backup-index diagnosis without requiring ad hoc manifest parsing, and exit 3.
That distinct status permits setup's entry-file repair while retaining the
project-validation failure. Unsupported or schema-invalid manifests create
nothing and exit 1. Argument errors exit 2. Initialization does not replace
preflight or the later strict execution gate.

Run `node <setup-skill-root>/scripts/preflight.mjs --project-root <root>` to
combine the payload and entry-file check with project validation and ordinary
status. It shares their library implementation and prints a bounded summary.
`Payload failures` excludes project-entry failures; `Entry files: pass` confirms
both entries independently of project validation. An entry mismatch still
allows project inspection, but exits 1 and prevents digest generation. A requested
sibling failure likewise marks installation failed and prevents digest generation.
Three independent `Installation`, `Project state`, and `Strategy gate` states,
also available in JSON under `setup`, prevent an evidence failure from being
reported as an incomplete toolkit installation. The five strategy entries are
assumed to be installed; the CLI does not check their host visibility.
Unverified approvals are grouped by operation with counts and first/last approval
IDs; the endpoints do not imply contiguous ID ranges.
Text labels payload, entry-file, and project-validation errors as `Blocking
error`, while `Non-blocking unverified approvals` keeps ordinary execution
status distinct. Only an explicit strict execution gate makes those approvals
fail the command.
Prefer the text summary for status gates. Add `--json` for structured results;
add `--details` only when complete failed checks or individual unverified
approvals are needed.
JSON uses the same grouped approval summaries and bounded failed-check
diagnostics by default; add `--details` for complete failed checks and every
unverified approval.
The current scope is selected by default. Add `--require-execution` with an
explicit `--scope-id` only for an execution gate; add `--digest` only when the
navigation cache should be refreshed after successful read-only checks.
For one read-only selected-evidence and strict-execution check, add `--full` instead. It selects the
current scope when no explicit scope is supplied, applies strict execution,
validates the review brief, coverage index and its units, latest immutable
reports by stage and audit, reports linked by the index and latest review jobs,
the latest review job per mode and perspective, and the fresh reader-state.
It reports one exit status for project, evidence, and execution failures. Review
jobs are discovered under `.author-toolkit/reviews/` and the registered sessions
path; their reader-state paths remain authoritative. For the current scope,
`--full` also lists operations whose selected reports or indexed coverage units
record a different manuscript SHA-256 (`evidence.input_mismatches` in JSON).
These notices are non-blocking. `--full` writes nothing,
does not refresh the cache, and cannot be combined with `--digest`. It validates
artifacts and their references, not evidence currency, semantic evidence reuse,
operation completion, or current-draft revision convergence; the active strategy
still evaluates those gates. An absent review brief or coverage index and zero
selected review jobs are non-blocking `not_applicable` checks, not blocking
errors. Present invalid artifacts, missing linked artifacts, and a selected
scope with no immutable evidence report still fail. The check does not generate
missing artifacts.

For `revise-draft`, [bounded reading routes](docs/architecture.md#evidence-and-navigation-helpers)
cover characters, planning, chapter proposals, resume and post-write checks.
If a route is truncated, add `--part list` to `markdown-sections.mjs --route NAME`
and retrieve missing source blocks with `--part N`. Check both numbered markers
and any truncation warnings before continuing.
After a verified write and scope confirmation, use the receipt and mismatch
list to locate changed inputs. Inspect indexed coverage with
`coverage-index.mjs --manifest FILE --inspect OPERATION --audit NAME --json`.
Compare each `usable` unit’s `paths` and `subchecks` with the request.
Recheck affected text and dependencies even when the list is empty.

Preflight also checks the cache read-only. Legacy or incomplete caches, caches
generated before the manifest's `created_at` or `updated_at`, caches whose
scope/pending fields differ from the current manifest, and caches invalidated by
project-validation or requested strict-gate failures are marked stale; their
recorded next action is withheld rather than repeated.
`node <setup-skill-root>/scripts/check.mjs` is the stable local alias with the
same arguments and exit statuses. It reuses preflight rather than duplicating
doctor, validation, or strict execution logic.
After initialization and entry-file repair, Setup uses `setup-report.mjs` to
capture one final `check.mjs --project-root <root> --diagnose --json --summary`.
On success this groups stale findings by operation, keeping the total and the
selected scope's blocked pending action. Omit `--summary` for individual rows.
Failures retain their diagnostics. The strict execution gate remains separate. Setup reads `PROJECT_STATE.md` only
after that check reports a reusable snapshot. The full setup report includes
every non-reusable navigation-cache state. Absence before the first successful
`--digest` refresh is expected and does not fail installation or preflight. An absent, stale, or
unchecked cache is left unread in favor of the bounded command results.
`setup-report.mjs begin --project-root <root>` checks only whether the manifest
exists, returns the `new` or `existing` project branch and the `setup-report`
terminology preset name without loading its contents, and creates a private
temporary store outside the writing project. During final report rendering,
setup reads that preset in parallel with the rendered report and strategy-command
table. Setup's `capture` subcommand runs only the selected sibling doctor,
initialize-or-scaffold, entry-file, or check CLI, appends `--json`, and preserves
its output and exit status. `render` combines those four captured results into
the deterministic four-section setup report without repeating project inspection
and removes the store; `cleanup` handles early stops. Setup uses the full report
as internal evidence and shows it verbatim on request. The agent interprets the
results to identify applicable entries and their prerequisites.
When validation fails, add `--diagnose` without `--digest` for one bounded
read-only result containing the projection marked `recorded_unverified` and
backup-index conflict fields. Its text displays up to 12 scope paths with their
recorded hashes; the JSON projection retains every scope file. When the `scope`
check passes, a separate current-hash result confirms how many current files
match those recorded hashes; the command still exits 1 and never repairs state.
Do not repeat `check-index` for conflicts already explained by the diagnosis.
For unverified approvals, `--diagnose` also runs a read-only execution recovery
audit, even when project validation succeeds. It discovers project-local JSON
evidence, previews reconciliation without writing, and reports reconcilable and
unsupported unverified approvals separately. Zero reconcilable approvals means
the current evidence set cannot repair the strict execution gate. The active
strategy must ask the author to locate new evidence or end recovery with the
current-draft revision convergence not established, rather than presenting a revision rerun, new scope, or new
baseline as a substitute for execution evidence.

`read.mjs` bounds failed validation to failed checks, 12 errors per check, and
operation-grouped unverified-approval summaries. Add `--details` for complete
failed checks and approval details. For a backup-index inconsistency, run
`writes.mjs check-index --manifest <manifest> --explain` for read-only backup
index inspection; it reports exact record locations and backup/approval identity
differences without migrating history or selecting a repair value. When a backup
cites a plan or other non-write approval, the diagnosis identifies that category
and directs a check for a missing edit approval without inferring one.

Updates are manual. Check and apply them with:

```bash
npx skills check
npx skills update
```

No installation method in this document implies automatic updates. See the
[validation status](docs/VALIDATION.md) before relying on a specific host or
installation path.

## Set up a project and choose a strategy

Start these user entries through the current host's skill command or skill
picker after generic skill installation:

| Setup | Creation | Whole-book revision | Current-draft revision | Incremental revision | Request revision |
| --- | --- | --- | --- | --- | --- |
| `setup-author-toolkit` | `write-fiction` | `revise-fiction` | `revise-draft` | `revise-increment` | `revise-request` |

Start `ask-author` the same way. If you ask only for status, you get the
result. For help choosing, you see just the applicable entries. If your message
includes a literal skill command, setup reuses that command syntax. Otherwise
you see the registered name.

The five strategies are user entries. Setup assumes they are installed and does
not check or ask you to confirm their host visibility.

A quick run looks like this:

1. Identify the writing project directory. It may contain an existing Markdown
   or plain-text manuscript, or it may be the destination for a new novel.
2. Invoke `setup-author-toolkit` with that path. Answer the project registration
   questions only where the inputs leave a choice. Setup registers a detected or explicitly supplied language directly
   and includes its BCP 47 tag in the full report. Registration
   records paths; it does not move the manuscript into a new layout. Shared
   contracts remain in the setup skill's installed `assets/references/` payload
   and are read directly from that location; setup does not deploy them into the
   writing project. On every
   setup, it overwrites the project-root `AGENTS.md` with the installed template
   and replaces a regular `CLAUDE.md` or existing symlink with a relative
   `CLAUDE.md -> AGENTS.md` symlink. The template covers language,
   explicit-entry routing, author decisions and manuscript safety. Detailed strategy
   routing lives in `ask-author`; operational details remain in the installed
   skills and references. For an existing project, this repair occurs once the
   manifest-schema check accepts v3.1 even if later project-state validation
   fails; setup then reports the project-state blocker without repairing
   manuscript or history.
   Custom content in these two files is not preserved. Setup creates a missing
   `START_HERE.md` and updates recognized, unmodified older templates. It keeps
   custom navigation intact. For a new project, the scaffold CLI's
   built-in validation gates the new state before entry-file installation; the final diagnostic check
   then revalidates project state together with installation and status results.
   Do not pass a workflow name or operation argument. After a toolkit update, existing v3.1
   projects use the updated installed contracts without another deployment.
   Run `setup-author-toolkit` again to refresh the project-root files.
   Initial `author-project` read, validation, and status calls report missing
   installed contracts or scripts as an incomplete toolkit installation rather
   than relying on project-local reference copies. Existing projects use the
   installed initialization CLI and bounded inspection reference instead of loading the
   backup, restore, and creation-commit procedures. By default, setup gives a
   brief result and the applicable entry. If something is blocked, it explains
   what that affects and how to proceed. The full report separates the
   installation payload, project entry files, manuscript scope, and execution
   evidence. A passing installation remains distinct from blocked operations.
3. After setup validates the shared manifest, use `revise-draft` to establish a
   full-manuscript base scope at current-draft revision convergence when that
   prerequisite is missing. Choose `write-fiction` for a new creation batch,
   `revise-fiction` for a new whole-book revision, or `revise-request` to revise
   existing content only after that base scope reaches the required state. Choose
   `revise-increment` to bring added or affected chapters to current-draft
   revision convergence after scope growth. Initial drafting with no manuscript
   uses standalone `fiction-workshop`. Request review covers changed and affected
   passages by default; full-scope review is a separate explicit choice. The
   selected strategy establishes and confirms the initial target scope when one
   is needed.
4. Review evidence and proposals at the author gates. The agent presents one
   active decision at a time so you can discuss evidence and alternatives before
   deciding. With multiple findings, you can give several decisions by ID in one
   reply. At a stable operation gate you can pause, request a handoff or narrow
   the requested pass with the remaining gaps recorded.
   Concrete edit proposals also default to one active item at a time.
   If you request a batch, you can decide on each item separately, including
   partial acceptance and batch splitting. For example, “Show me three independent
   edits on this version. I’ll decide by ID. Combine only the ones I accept.”
   Each item still needs its own decision. The agent checks the accepted edits
   together before a single write and refreshes affected evidence afterward.
   Before presenting each concrete
   proposal or feedback-driven rewrite, the agent completes a context-fit check
   against the whole local scene and necessary history: references and continuity,
   character and object familiarity, repeated wording and actions, voice and
   collocation, request intent and setup/reveal dependencies, and the exact
   replacement in context. This editorial judgment cannot expand the edit or review scope.
   In Chinese line editing, the agent checks whether a new description implies an
   exchange or relationship the scene supports. If the action already conveys
   the attitude, the agent also tries removing the description.
   Even when cutting repetition, the agent checks whether the edit changes the
   nature or strength of a desire, turns willingness into a decision or alters who acts by choice.
   If a proposed motive is merely plausible, the agent preserves the original
   uncertainty unless the text or your decisions support that motive.

### From findings to a revision plan

All four revision strategies automatically include every relevant in-scope `open`
finding supported by current evidence in `revision-plan`, including findings from
`structure`, `diagnostics` and `characters` as applicable. The agent keeps finding
IDs and previous decisions. Within the confirmed scope and authorized work,
the agent chooses the files and batch order and adopts the plan automatically.
It shows the first ready candidate in the same turn, even when resuming an old
plan approval prompt. If you asked only for a plan, it delivers the plan and stops.

Before adopting, reusing or sharing a plan for intent and consistency review,
the agent checks its ID against the filename, the ordered manuscript versions
against the confirmed scope and the baselines it uses against current files.
It checks batches against recorded approvals, backups and execution receipts.
The agent preserves older or custom originals and rebuilds a new version from
verified evidence before reuse. Plans grant no write permission.

Planning leaves undecided findings open. Rejecting one wording leaves the
underlying issue open unless you decide otherwise.

### What accepting an edit means

In `chapter-revision`, `prose` and `ai-cleanup`, the accept option tells you
before you decide that explicit acceptance of an exact candidate
conditionally authorizes writing it. You can see what will change and where.
The agent records the exact operation, scope, paths, actions and input versions
internally. It shows details when needed to distinguish targets or explain risk.

The agent keeps inferences labeled across operations and checks your corrections.
Before showing an edit that introduces an inferred motive, changes why someone acts
or follows your correction of a motive, it runs a [read-only review](skills/revise-fiction/references/state-and-findings.md#revision-write-gate)
in an independent context when available, otherwise on its own.

For each linked finding, the agent reads the `issue` by ID in the current
report and explains the problem and its effect in your language. It skips a
separate recommendation when the fix is obvious. Each item in a requested
batch, resumed proposal or rewrite after feedback follows the same order.
Here's an example based on [The Tide Archive](examples/fiction-revision-en/reports/structure/2026-01-17_structure.md):

> **C1 · Chapter 2: Han leaves (STRUCT-003)**
>
> When the power fails, Mr. Ke shows up with the right key and knows how to
> get the generator running. With no hint that he's coming or that the key
> opens two cabinets, the rescue feels like luck.
>
> **Original:** Han left with the unsigned list.
>
> **Proposed:** Han took the unsigned list. On his way out he called back,
> “Ke's bringing C-7. Why's a filing cabinet key listed under Electrical?”
>
> Tao already asked for the key number. Han's question picks up that thread
> and still leaves Ke to explain what else the key opens. The rescue feels
> earned, though readers may now see it coming.
>
> **Accept C1 and write it directly if checks pass / Revise with feedback / Reject or defer**

Insertions, rewrites and merged alternatives get fresh numbers. If you reject
C5, the next proposal still gets C6. The agent records the exact text and
version in a session note and cites each accepted item in the approval. If an
old number is ambiguous, it checks the wording with you before writing.
If you select a superseded proposal, the agent compares the two versions
and asks only if your choice still conflicts with earlier feedback.

For literal replacements, `prepare-edit-batch.mjs --preview` checks file versions
and shows each change in context without writing files. A preview accepts the saved candidate JSON when its `scope_id` matches `--scope-id`. After your decision,
`--output` uses the session note paths and candidate numbers to assemble just
the accepted text in a temporary file for review.

Add `--repetitions` to a preview for up to three exact phrases that repeat
in the displayed text and touch the change. Compare the two counts before
attributing a repetition to the edit. The agent checks the action and decides
whether the echo serves the scene. On a failed match, a preview may point to
one differing character. Both modes still require a unique exact original.

If you accept two of three edits, the agent does a combined replacement read of
just those two in context. If you accept none, it records the outcome without writing.

If the edits fit together without conflict, the inputs still match and the
changes stay within your authorization, the agent records exact `edit` approval
for only the accepted edits without asking again. It backs up the files,
rechecks hashes, writes and verifies the result. A pause stops the write. If
you request a final check, the agent shows the combined text and waits for
your explicit approval before writing. It asks about conflicts, unclear choices,
new intent or changed boundaries. Changes to the wording, targets, actions or
versions require fresh acceptance. Selections from older sessions that lacked
write authorization still need your approval.

After verification, the agent automatically refreshes just the file versions
when the batch only modifies existing text in the same confirmed scope and
every change matches the approved output. You confirm the initial scope and
any change to its membership, reading order or exclusions. Unexpected changes
stop dependent work. Story Bible writes require separate `edit` approval for
`story-bible`. Creation acceptance, restores and standalone skills have their
own authorization rules.

### `write-fiction`: incremental creation

Start every new creation batch from a full-manuscript base scope that has reached
current-draft revision convergence. Verify the shared evidence and run strict
execution status with the base scope ID; a recorded statement does not replace
that check. Route scope growth to `revise-increment` and other gaps to
`revise-draft`. An active batch may resume with its verified base scope as
historical evidence when its own approved changes or publication stale that
scope. A later new batch must satisfy the entry gate again.

The creation operations are:

1. `creation-baseline`: Establish the minimum intent foundation and creation
   state. Future plot, total length, character outcomes, and the ending may
   remain unknown.
2. `writing-plan`: Plan one chapter by default, select versioned context, and
   define the exact target paths and file actions.
3. `chapter-creation`: Draft into staging with `fiction-workshop`, or stage
   author-supplied text.
4. `chapter-review`: Check plan execution, transitions, and continuity, then
   obtain creation acceptance or rejection of the complete batch.
5. `creation-commit`: Publish the accepted batch, update story state and
   publication scope, and preserve recovery records.
6. `creation-import`: Reconcile author-added, modified, deleted, or reordered
   manuscript files created outside the creation loop.
7. `milestone-review`: Summarize an author-selected volume or story phase and
   run requested local checks without calling it a final review.

The repeating loop is `writing-plan` -> `chapter-creation` -> `chapter-review`
-> `creation-commit`. AI-written, author-written, and mixed batches use the same
gates. Keep only one active creation batch per book.

The agent automatically rebuilds verifiable chapter records and summaries
from accepted, versioned manuscript text and drafts the plan. You confirm the
creative foundation, resolve conflicts with your intent and confirm external
imports. Before staging, approve both the chapter plan and the exact write batch,
including paths, actions, and input versions. The agent then stages and checks
the batch without an extra prompt between operations. One creation
acceptance covers the exact manuscript content, proposed story-state differences,
and resulting ordered publication scope; manuscript and scope approvals are
recorded separately. Acceptance allows `creation-commit` to proceed without
another author gate. Publication alone does not establish current-draft revision
convergence for the publication scope; continue with `revise-increment` when
that is the goal.

### `revise-fiction`: whole-book revision

Start every new full-book revision from a full-manuscript base scope that has
reached current-draft revision convergence. Verify the shared evidence and run
strict execution status with the base scope ID; a recorded statement does not
replace that check. Route scope growth to `revise-increment` and other gaps to
`revise-draft`. An active full-book revision may resume with its verified base
scope as historical evidence when its own approved edits stale that scope. Every
new current-draft revision convergence check for the target scope still uses
strict execution status.

The nine operations are:

1. `intake`: Clarify scope and use the registered project.
2. `story-bible`: Establish the story foundation and manuscript baseline.
3. `structure`: Review macro structure.
4. `characters`: Review complete character arcs and continuity.
5. `revision-plan`: Organize findings and author decisions into a revision plan.
6. `chapter-revision`: Apply approved chapter revisions with backups.
7. `prose`: Run sentence-level review and approved fixes.
8. `ai-cleanup`: Detect or revise AI writing patterns as requested.
9. `final-review`: Verify the whole-book result with three independent
   perspectives and report the findings. Prepare a handoff when needed.

### `revise-draft`: current-draft revision

The nine operations are listed in the order you first encounter them:

1. `intake`: Clarify the current scope and use the same registered project.
2. `draft-baseline`: Establish the available manuscript, its input versions, and
   the target scope without requiring a complete manuscript, outline, or ending.
3. `diagnostics`: Review local narrative problems in the available text. Do not
   score completion of an imagined whole book or flag missing future beats.
   The agent records the findings, leaves new `DIAG` findings `open` by
   default and proceeds directly to `characters` in a regular revision.
4. `characters`: Review current character arcs and continuity in the target scope.
5. `revision-plan`: Automatically organize findings, requests and previous decisions
   into batches and proceed directly to candidate review within the agreed scope.
6. `chapter-revision`: Review the candidate text. The agent follows the
   [accepted edits](#what-accepting-an-edit-means) through the combined check,
   `edit` approval, backup and verified write.
7. `prose`: Run sentence-level review and approved fixes.
8. `ai-cleanup`: Detect or revise AI writing patterns as requested.
9. `current-scope-review`: Review the target scope with three independent
   perspectives. Mark whole-book checks that do not apply as `skipped` with
   their scope rationale.

For a first scope, pre-confirmation work is limited to the mechanical manuscript inventory
and proposed scope membership, reading order, exclusions, and hashes;
manuscript-content reading and semantic intake fields begin after explicit scope confirmation.
You see which files are included, in what order and what's excluded. The
agent records the hashes internally. You can ask for them or see them when
needed to tell versions apart. The first-scope pending action and session
note both use operation `intake`.

Once you confirm the scope, `revise-draft` finishes intake, checks the draft
baseline against the manuscript and saves it automatically. You can skip reading
individual observations: the baseline requires neither author confirmation nor
`edit` approval. By default the agent continues straight into `diagnostics`
in the same invocation. You can request just the
baseline or pause at any time. A failed check blocks dependent work.

The baseline separates observations, inferences and unknowns. An independent
source-fidelity review checks the evidence for each observation and records a
keep, revise or reclassification decision by stable `O-NNN` ID. Moved entries
keep that ID in `Moved assertion ID`. The agent applies corrections and moves,
then validates the result against the confirmed scope and manuscript versions.
Once the edits are verified and the updated versions are confirmed, the agent
refreshes the baseline where required and returns to the requested work.

When you authorize revision with `revise-draft`, the default workflow revisits
`diagnostics` → `characters` at two points:

- **After `current-scope-review`**, if edits remain or earlier coverage is
  missing or stale, the agent rechecks the scope, refreshes `draft-baseline`
  as needed and visits both audits before `revision-plan`. The plan includes
  every relevant current `open` finding in scope from the review and specialist
  audits, preserving finding IDs and your decisions.
- **After structural changes in `chapter-revision`**, the agent rechecks both
  audits before `prose`. It returns to `revision-plan` if work remains on the
  chapters and proceeds to `prose` once the text is stable.

Between edits, the agent can continue independent work supported by current evidence.
It rechecks a historical finding before acting on it and records any review gaps.
A dependent edit waits for its own evidence.

On each visit, the agent [reuses matching full local coverage units](#coverage-units-and-chunked-review),
runs only missing or invalidated checks and rebuilds affected syntheses. Other
edits can also invalidate evidence. After edits, the agent restores affected
coverage and repeats the review on the latest text before assessing current-draft
revision convergence. It follows the same [write rules](#what-accepting-an-edit-means),
never repeats completed batches and reports what prevents further progress.

All four revision user entries share the character capability. The draft,
incremental, and request-driven paths require current arcs and continuity; the
whole-book gate requires additional subchecks for complete arcs and book-level
continuity. You can enter directly at `prose` or `ai-cleanup`. Analysis-only
and review-only requests end with results and gaps.
A no-edit skip for `revision-plan` and `chapter-revision` requires a recorded
reason, all required evidence, no relevant current `open` findings and no
outstanding accepted or requested edits. A direct entry or narrowed requested pass does not by itself
establish current-draft revision convergence, which requires every current finding
to have an author decision and none to remain `open`.

Within shared `prose`, selected audits 1–18 run one at a time on stable text.
With or without findings, the agent publishes and indexes each fully covered
report and its full local coverage unit together, then saves
progress before the next selected audit or authorized operation. It rechecks
changed inputs, addresses incomplete or degraded coverage and applies the
same [candidate review and write rules](#what-accepting-an-edit-means).

### `revise-increment`: revision after incremental creation

Use this entry when the previous scope has reached current-draft revision
convergence and creation or import adds or affects chapters. For example, five
chapters that have reached current-draft revision convergence plus a new sixth
chapter require new evidence for chapter 6 and any affected earlier text;
creation review does not establish revision completion.

The incremental pass uses the same nine current-draft operations and shared
state:

1. The agent verifies the previous scope and derives the change set and proposed
   work set. Confirm the target scope and work set.
2. The agent updates `draft-baseline` for the full target scope, then runs
   `diagnostics` and `characters` on the work set. Reuse unchanged full local
   coverage units only when their operation, source report, paths and hashes,
   subchecks, and dependencies match. Missing reusable units identify affected
   older paths for the work set. Confirm any expansion beyond the authorized work.
3. The agent drafts `revision-plan` automatically, applies only approved edits
   with backups and runs `prose` and `ai-cleanup` on stable text. It composes
   new operation coverage and full-target syntheses for the target scope.
4. Run a full-target current-scope review with all three perspectives. The fresh
   reader reads the full target scope sequentially; limiting edits does not limit
   review reading.
5. Process review findings and repeat affected operations and review after
   accepted edits. Claim current-draft revision convergence only when the shared
   evidence, finding, approval, coverage, and review conditions are all current.

### `revise-request`: request-driven revision after current-draft revision convergence

Use this entry when the full-manuscript base scope has reached current-draft
revision convergence from the `revise-draft` perspective and the author has any
type of revision request for existing content. Requests may concern plot, scenes,
characters, continuity, POV, prose, or AI cleanup. Requested macro-structure work
can additionally use `story-structure` Audit without adopting the
`revise-fiction` final-review gate.

1. Verify the full-manuscript base scope and its current-draft revision
   convergence evidence. Return to `revise-draft` when that base scope has not
   reached that state, or to `revise-increment` when creation or import has
   grown the scope.
2. The agent drafts the request plan. Confirm the outcome, constraints, request
   set, full-manuscript target scope, initial work set and review mode. Request
   review covers exact changed and affected passages plus necessary local context
   by default. Choose a full-target current-scope review explicitly if desired.
   The agent proceeds with the authorized analysis and planning in the same turn.
3. Apply only approved batches with backups. Recalculate the work set from actual
   text and dependency impact, confirming any expansion beyond the authorization.
   Rerun affected operations and compose new operation coverage and full-target
   syntheses while reusing matching unchanged full local coverage units.
4. Preserve every applicable subcheck required by the base scope's current-draft
   revision convergence evidence and add newly requested checks. A local request
   does not silently reduce the coverage required for current-draft revision
   convergence.
5. After a logical round of approved changes, run `review_mode=request` over only
   the declared changed and affected passages with all three perspectives. Adding
   newly affected passages to request review requires your confirmation. If full-scope
   review was explicitly selected, instead run a full-target current-scope review
   with a sequential fresh reader.
6. As in all shared reviews, the caller generates `reports/review_brief.md` through
   `author-project review-brief` after independent observations return. Before
   publishing each chunk or synthesis, compare the passage, issue and prior reason.
   Repeats within the same `stage` and finding `audit` keep their IDs and decisions;
   reconsider only material changes. Across operations or audits, link the prior ID
   and decision under a new ID. Distinct issues get separate IDs even on the same
   line. Reviewers never see the brief.
   Rerun summaries distinguish new issues, repeats and changed evidence by ID.
7. Report request completion separately from current-draft revision convergence.
   Request review never satisfies the full-target current-scope review requirement; after only
   request review, state that full-manuscript current-draft revision convergence has not been reverified.

The skill definitions contain the full gates and audit rules.

## Shared project files and evidence

All five strategies use the same neutral `.author-toolkit/project.json` and
artifact paths. Only schema 3.1.0 is supported; other manifest versions are
rejected and are not converted automatically.

`author-project read` uses `read.mjs` for a bounded validated projection with
resolved paths, complete current-scope hashes, and pending-artifact counts. Its
failure output is bounded by default; `--details` returns complete failed checks.
Use `START_HERE.md` for project navigation. Read `PROJECT_STATE.md` only after
a successful `--digest` refresh or when a later check reports a reusable snapshot.
Use `validate` for registered files
and current hashes, `status` for current scope, pending action, recorded blockers,
and execution receipts, and `status --digest` for navigation counts, latest
pointers, and next action. `--scope-id` filters unverified approvals and a blocked
pending action, but stale findings remain project-wide because tracker finding
rows have no scope ID. Add `--require-execution` to make unverified approvals in
the selected scope exit 1; this checks only execution evidence, not the other
current-draft revision convergence conditions. Without the flag, unverified approvals leave the command
successful. Status does not evaluate operation-specific evidence
completeness, evidence reuse, or current-draft revision convergence; the active
strategy retains those judgments at operation gates. It runs strict status whenever
it determines or claims current-draft revision convergence, before entering
`write-fiction`, `revise-fiction`, or `revise-request` with a base scope, and
before entering `revise-increment` with a previous scope.
For the same scope and unchanged state, reuse the strict execution result
from `check.mjs --full --json --summary` within this invocation. For status
alone, `status.mjs --json --summary` groups stale findings by operation and
shows up to 12 unverified approval groups. All approvals count toward the
gate. Omit `--summary` for individual records.
A recorded statement of that state or a
current-scope-review pending action does not replace that check. A failed strict
check records a `blocked` pending action; it does not alter approvals or manufacture
execution receipts.

For routine strategy start or resume, run the installed
`check.mjs --project-root <root> --digest --json --summary` once, adding the active strategy's
repeated `--require-sibling NAME` arguments. All five strategies request
`author-project` and `revise-fiction`; `revise-increment` and `revise-request` also
request `revise-draft`. The check combines payload, requested-sibling, and entry-file
inspection, project validation, and ordinary status; returns the validated bounded
manifest projection; and refreshes the navigation cache only when installation passes.
Successful startup groups stale findings by operation while keeping scope hashes,
execution counts, blockers and warnings. Omit `--summary` for individual findings.
Failures retain the usual diagnostics. `preflight.mjs` accepts the same arguments.
Without `--digest`, the combined
check writes nothing and leaves `projection` null, while the default text output
remains a bounded summary without the projection.
Its read-only cache check withholds routes from stale legacy or manifest-mismatched caches.
After a validation failure, `--diagnose` supplies the bounded
recorded-unverified projection, scope paths and hashes, current-hash verification
when the scope check passes, and index differences without repeating the other
inspection commands or printing the complete manifest.
Its execution recovery audit is read-only and never establishes current-draft
revision convergence by itself.
[`read.mjs` and other commands that return JSON by default](docs/architecture.md#cli-guide)
accept an explicit `--json` with the same result. For machine-readable
artifact checks use `validate.mjs --json`. Its default output is text.
For automated publication select `--json` on `scaffold-report.mjs` and
`writes.mjs`. Check the exit status. If the result cannot be parsed, check
the report and tracker or execution receipt before repeating a write.
Use standalone `read.mjs`, `validate.mjs`, and `status.mjs` for targeted
projections, independent artifact validation, strict execution gates, and
detailed diagnostics rather than repeating them after a successful combined
startup. Use `set-pending.mjs --help` for validated pending-action updates, and
`record-scope.mjs --help` for proposed-scope recording and exact-record confirmation.

- `project.json` records project registration, artifact locations, and optional
  `current_scope` and `pending_action`. It has no `workflow.name`,
  `current_stage`, or `stages` state.
- `START_HERE.md` points to the manifest, optional navigation cache and status
  check. Setup refreshes known older templates and preserves custom navigation.
  Neither preflight nor validation requires this file.
- New pending actions retain at most eight inline artifacts. Longer complete
  lists live in `.author-toolkit/pending-artifacts.json`, linked by
  `pending_action.artifact_index`; `set-pending.mjs` validates and writes the
  pair. Existing long inline lists without an index remain valid and are never
  migrated by setup or inspection. When every existing reference still applies,
  use `set-pending.mjs --inherit-artifacts` with only the new `--artifact` paths.
  It merges and deduplicates the complete list under the project write lock.
  Omit the flag to replace the list when the work changes.
  The validated projection and `PROJECT_STATE.md` show the last session note
  added for the pending operation and the last other path in the list.
  Without a matching session they show the first two paths.
- Keep only actual choices under `Author decisions`, using `none` between
  decisions. For new literal edits awaiting a decision, use `set-pending.mjs`
  with `--session-note-json --digest`. Supply `work_performed` and `candidates`
  keyed by candidate ID. The CLI checks the exact edits, any `active_plan` path
  and any `prior_edit` approval ID with its execution receipt. It creates the
  note and returns `awaiting_candidates`. For an existing note use
  `--awaiting-candidate NOTE#C5`. Neither the note nor a prior receipt grants
  approval for a new edit.
- `record-scope.mjs` records a proposed scope with ordered current manuscript
  hashes under the shared write lock. After explicit author confirmation,
  `--confirm` accepts only the exact unchanged proposed record; it never silently
  refreshes hashes. Exclusions name current non-manuscript inventory entries.
- Shared runtime contracts remain in the installed setup skill's
  `assets/references/` payload and are read directly from that location. They
  have no manifest field and are not copied into the writing project.
- `story-bible.md` records author intent. Accepted manuscript text establishes
  observed story facts; neither source silently overwrites the other when they
  conflict.
- `draft-baseline.md` at the project root is the only automatic destination for
  `draft-baseline`. `writes.mjs publish-baseline --manifest FILE --proposal PATH [--json]`
  validates the internal `.author-toolkit/proposals/<scope-id>-draft-baseline.md`
  and saves `Status: derived` with a UTC `Updated at`. Before replacement it
  preserves the previous baseline at `.author-toolkit/baseline-history/<sha256>.md`.
  Reports that use it, including `diagnostics` and `characters`, record
  `--dependency draft-baseline.md`. A changed hash invalidates dependent reports
  and coverage units and requires reevaluation of affected syntheses.
- `audit-tracker.md` records stable finding IDs, statuses, author decisions,
  shared approvals, and report pointers. Current scope and pending action live
  only in the manifest; new trackers do not duplicate them, and existing
  tracker summary lines remain untouched. `author-project next-finding-id` supplies
  unused consecutive ID blocks from tracker and report history. `record-findings`
  validates complete report batches and, under the shared write lock, atomically
  upserts finding rows and one Audit runs row per report, including clean reports.
  It preserves existing author decisions and timestamps and makes repeated report
  imports idempotent rather than requiring manually appended Markdown rows.
  `decide` records one explicit decision or invalidation. For undecided findings,
  [`findings.mjs decide-batch`](skills/author-project/references/operations.md#recording-finding-decisions)
  validates the whole batch under lock, replaces the tracker once and refreshes
  the review brief and navigation cache. Before invalidation use the read-only
  `decide-batch --manifest FILE --preview-stale [--finding-id ID]...`. Review
  `previous_reasons`, select affected undecided rows from `batch` and add a reason
  to each. Submission rechecks the report and timestamp for every selected row.
  Only this command restores `stale` to
  `open`. The agent first checks recurrence and decision history. The CLI verifies
  report identity and inputs and copies each row's own invalidation into its
  revalidation record. The caller records the results in the session note.
  `writes.mjs record-approval` validates and atomically
  appends one approval row to `## Approvals` under the same lock, with optional
  `--supersede` marking named prior rows `superseded` (updating only their
  `Status` and `Updated` cells).
- `PROJECT_STATE.md` is a generated navigation cache. Invoke `author-project`
  with `status --digest` to regenerate it after shared-state writes; routine
  strategy start or resume instead uses the combined `check --digest` operation.
  Generation requires the same complete project validation as preflight,
  including current manuscript hashes, the tracker, and backup-index execution
  evidence. Its UTC `Generated at` value and `Validation at generation: passed`
  line are a generation-time snapshot, not current health, an execution gate, or
  a current-draft revision convergence claim; rerun preflight before reusing the
  cache. It points to the current scope and hashes, pending action, finding
  counts, current-scope execution evidence, active plan, latest session and
  report, and next action. It also points to the recorded coverage index, each
  operation's synthesis report, and the selected current-scope review jobs by
  mode and perspective. These are recorded pointers rather than validated or
  current evidence; use `check --full` for selected-evidence validation. The
  50-line cache does not enumerate coverage units. Any unverified approvals in the current scope make
  the cache state that the strict execution gate would fail and replace the
  recorded next action with `revise-draft` for reconciliation; otherwise the
  recorded action is labeled as unevaluated by strategy gates. Zero unverified
  approvals alone does not establish current-draft revision convergence. The manifest,
  tracker, and current evidence remain authoritative; the cache grants no
  approval and does not replace evidence reading. Routine navigation uses its
  pointers, targeted artifact reads, or aggregate counts rather than emitting
  complete file listings of the registered session or backup directories. It
  reads current manuscript files and the backup index for validation without
  reproducing their contents, and does not read full reports. Use the
  [session note template](skills/author-project/assets/session-note-template.md)
  for the registered session path, UTC filename, and fixed navigation fields.
  A legacy tracker `Next action` remains a fallback. Latest-file
  selection prefers UTC filename timestamps and uses modification time for
  undated files. The report scan excludes the disposable `review_brief.md`
  decision summary. Its Targeted follow-up after routine `check --digest` section
  points to `author-project status` for recorded blockers and execution evidence,
  and to `validate` for current hashes and missing paths only when targeted
  follow-up is needed. It identifies unlinked registered reports and sessions as
  historical records for targeted reading, not obsolete artifacts; reports may
  remain reusable evidence. Status does not use the cache as a data source.
- `reports/` preserves diagnostic context and machine-readable results. A rerun
  creates a new report instead of rewriting a delivered report. Reusable
  coverage units and the living coverage index also belong under this
  registered path. `review_brief.md` is a disposable summary of resolved and
  dismissed tracker findings used for decision reuse, not reviewer input or an
  authoritative decision record. Validate it against the tracker with
  `node <setup-skill-root>/scripts/review-brief.mjs --project-root <root>`, or check
  an existing brief with `node <setup-skill-root>/scripts/validate.mjs --review-brief <path> --tracker <path>`.
- `sessions/` records completed work, open decisions, backup paths, and the
  stopping point so a later session can resume or handle rework.
- `backups/` preserves affected manuscript files before approved edits. Its index
  also stores post-write execution receipts for edit approvals and completed
  restoration records for restore approvals. `author-project status` reports
  scoped unverified approvals without reading manuscript content or comparing
  historical outputs with later text. A backup alone does not prove execution;
  `record-backup` refuses new edit batches while another approval is unverified,
  including create-only batches. `reconcile-executions` adds only receipts backed
  by preserved post-write evidence; unsupported approvals remain unverified.
  `complete-write` publishes exact approved content (either inline UTF-8 `content`
  with `output_sha256` or, for non-delete actions, a mutually exclusive
  project-relative `content_file` inside the project root with optional
  `output_sha256` and strict UTF-8 decoding preserving BOM), verifies each
  output, and generates preserved post-write evidence and its linked receipt in
  one invocation. For `chapter-revision`, `prose` or `ai-cleanup` batches that
  only `modify` manuscript files in the matching confirmed scope, use
  `complete-write --verify --propose-scope --auto-confirm-scope` unless you
  requested a pause or scope check. After verification, the CLI confirms the
  updated hashes only if the scope ID, description, ordered paths, exclusions
  and all other hashes match. Require exit 0, `verification.valid` and
  `scope_proposal.valid` both true, and `scope_proposal.current_scope.status`
  equal to `confirmed`. With `--verify --propose-scope` alone a new proposal
  stays `proposed`. Retries are read-only for scope. Inspect errors and missing
  or proposed records, recover as needed and run `record-scope.mjs --confirm`
  only after explicit author confirmation. Never repeat a write to repair scope.
  `record-execution` is reserved for interrupted or historical evidence recovery.
  `preflight --diagnose` audits their recoverability before reconciliation and
  exposes the author decision required when no usable evidence remains.
  `check-index --explain` provides read-only backup index inspection for identity
  mismatches without migrating historical records or adding execution receipts.
  It distinguishes non-write approval misuse from an ordinary edit-backup mismatch
  and does not guess the missing historical edit approval.
  Restoration also requires author approval and retains its separate safety path.
- `handoffs/` preserves pointers to the current evidence and next action.
- `paths.creation` registers creation state and defaults to
  `.author-toolkit/creation/`. It contains `state/current.md`,
  `state/chapters/`, `state/volumes/`, `batches/`, and `staging/`.

Chapter and volume story state is derived from accepted manuscript text and
versioned source artifacts. It supports continuation; it does not replace the
Story Bible's intent or the manuscript's facts. Rejected staging text does not
enter story state or manuscript scope.

The manifest records the actual paths, including custom locations. Switching
among `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, and
`revise-request` at a stable operation gate reuses these artifacts and requires
no second project tree or shared-state reset. It does not automatically resume a pending
write.

### Evidence reuse and pending actions

Evidence is reusable only when its `operation`, `scope_id`, input versions,
coverage, subchecks, and dependencies match the proposed work. A new scope
requires author confirmation. When an input or dependency changes, affected
evidence becomes `stale`; an old report's valid schema alone does not make it
current evidence.

A creation batch also records a dependency fingerprint for its plan, selected
context, and target inputs. On return to a staged draft, recompute that
fingerprint. Changed included dependencies require re-review or replanning;
unrelated manuscript growth requires a refreshed publication scope but does not
by itself invalidate the staged content.

`pending_action` records one operation. At each transition, the agent saves the
next authorized operation as `in_progress` with its reason, artifacts, a matching
session note and a refreshed navigation cache (`--digest`). `blocked` identifies a
concrete obstacle. `awaiting_author` names a decision you need to make. At an
explicit pause or the end of the requested work, v3.1 also uses `awaiting_author`
on the current operation with an explicit reason and no question. A pending action
never authorizes publication or resumption of a manuscript write.

### Creation staging, commits, and restores

AI drafts are written beneath `staging/<batch-id>/` before publication. Author
and mixed batches follow the same staging and acceptance rules. At commit time,
every new file must still be absent, every existing target must match its
accepted input hash, and every existing target must have a backup.

The commit journal is written before manuscript publication. `complete-write`
publishes each file through a verified temporary sibling and atomic rename,
updates the journal after each transition, and generates its evidence-linked
execution receipt. The journal coordinates a multi-file batch; it does not
claim that the filesystem provides one transaction across all files.
An interrupted commit records completed and pending actions and stops automatic
publication.

A restore requires separate explicit approval naming the commit or backup and
exact files. Current content receives a safety backup first. Files created by
the restored batch are moved into that safety backup before being removed from
the manuscript. Use `creation-import` to reconcile external manuscript changes
instead of silently refreshing hashes or story state.

### Coverage units and chunked review

A full local coverage unit can be reused only when its source-report identity,
operation, exact paths and hashes, requested subchecks, and dependencies match.
Its original scope remains bound to the source report; the composed index and new
synthesis use the target scope. Partial, skipped, or stale coverage units and
synthesis units cannot be reused. Unchanged local units can survive unrelated
edits, but every affected volume, phase, current-scope, or whole-book synthesis
must be reevaluated for current inputs.

Reports and session notes distinguish the current text actually examined,
the checks performed, any reused evidence and remaining gaps. Retrieving a
file or seeing excerpts alone cannot establish a complete reread. A changed
file or dependency invalidates the affected evidence.

For authorized reviews, [`author-review`](skills/author-review/SKILL.md#run-layered-reviews)
dispatches ready work directly in isolated contexts, serially if capacity is limited.
It records the reason for a separate-session handoff when you request one,
isolation is unavailable or an actual dispatch failure cannot be recovered.
For layered reviews, `author-review` reads actual manuscript chunks, then
synthesizes volume or story-phase results, and finally the book. With one
child covering the same text, the synthesis can be brief. It still records
a separate judgment and links the child report by hash. Intent and
standards reviewers may run in parallel. Fresh-reader review proceeds in reading
order through one logical reviewer carrying only that reviewer's isolated
reader-state. Start each new version in an isolated context. Continue only from
verified reader-state for that job and version. A reader who saw an earlier
version or received issue-specific prompts can provide a focused reread, which
counts separately from independent coverage. `collect` checks the logical
reviewer and context source for every unit and synthesis.
Summaries and extracted story state cannot replace reading the
manuscript. Request review instead reads only its declared changed and affected
line ranges in sequence and cannot establish a full-target reader chain. Report
`full` coverage only for the units required by the selected review mode, never as
a claim that unread target-scope text was covered.

At `next: "collect"` the job has no further synthesis. Only for an intent or
standards job with `next` set to `volume:<volume_id>` or `book`, use the next
`synthesis_input` and its digest from `review_job` or, on separate advancement,
`review-job.mjs advance --next-synthesis-input`
when the report just linked is the only direct child. On resume or when
these fields are absent, run
`validate.mjs --project-root DIR --review-job FILE --synthesis-input --child-sha256 'PATH=HASH' --json`
with each direct child's published hash. The reviewer receives only
`synthesis_input` from the job check alongside the permitted assignment inputs.
It carries manuscript and child versions, source ranges and this round's observations without ID mappings,
decision history or caller commentary. Pass this JSON directly to the reviewer. Advancing these syntheses
requires `--synthesis-input-sha256 HASH` from dispatch. It checks the digest against
the verified child reports. Save the returned `synthesis` reference with the actual
dispatch details in the session note. The linked report's `inputs` preserve the child
paths and hashes. A hash cannot prove what a reviewer saw.
See [Perspective isolation](skills/author-review/references/chunked-review.md#perspective-isolation).

### Finding, report, and creation artifact schemas

Finding schema v1 remains at `references/finding-schema.json` for repository
consumers and is mirrored into each independent skill's `references/` directory
for standalone use. Shared creation and revision diagnostics retain finding v2
and report v2, resolved at runtime from the installed setup skill's
`assets/references/` payload. Creation operations are not added to the closed
report v2 `stage` enumeration.

Creation batches, commit journals, story state, coverage units and indexes,
review jobs, and reader state use their own artifact contracts rather than
masquerading as revision reports. The canonical project registration schema is
`references/project-schema-v3.1.json`; it is mirrored with the other shared
contracts in the installed setup skill. Existing reports are not automatically
rewritten.

The shipped English and Chinese examples use v3.1 manifests and retain
handwritten reports and resume sessions as validation fixtures.

## Invoke an independent skill directly

Use your host's skill command or skill picker with the exact unqualified skill name.

For example, run `prose-mechanics`, then ask for one audit such as "Run a
frequency audit on chapter 4." Run prose audits one at a time and review the
findings before applying changes. The independent skills do not start shared
creation or revision orchestration.

## Resume, switch strategies, or request rework

Start `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`, or
`revise-request` in the registered project and describe whether you want to
resume, review a report, switch strategies, or rework a finding. All five use
the same manifest, tracker, Story Bible, reports, session notes, backups,
handoffs, and applicable creation state to recover context. They evaluate the
current scope, pending action, evidence, and dependencies instead of inferring
operation completion by moving or renaming files.

When you resume, the agent rechecks inputs, dependencies, evidence and prior
choices. If an older session queued findings or asked which operation to run
next, it picks up the first unfinished authorized step automatically. It respects
explicit pauses and narrower requests, and preserves any real decisions still
needed. When recovering an interrupted transition, it reuses the saved session
note if one exists.

If an older session stopped for baseline confirmation or write approval, resume
`revise-draft`. It checks the saved proposal against the confirmed scope and
manuscript versions, repeats source review when rebuilding an incompatible or
stale proposal, and saves automatically. A verified current `confirmed` baseline
at the project root can still be used. Older custom destinations stay as history;
the agent rebuilds the baseline at `draft-baseline.md`. Existing approvals and
receipts are preserved. Recover any interrupted approved write before refreshing
its target.

A staged draft may remain while another strategy is used. On return, its
dependency fingerprint and the current project state determine whether it can be
reviewed again or needs a new plan. Neither a strategy switch nor a pending
action publishes it.

Use backups to inspect or restore pre-edit manuscript content. Ask for
restoration explicitly; a resume, strategy switch, or report rerun does not
implicitly restore a backup.

## Development

The development package requires Node.js >= 22. The generic skills installer
requires Node.js >= 22.20. After changing validation
implementation, regenerate the checked-in setup runtime mirror:

```bash
npm run sync:setup-runtime
```

After installing dependencies, run the protocol tests and validation from the
repository root. The deployment test checks that the mirror is current and runs
the installed payload, validation, and project-state CLIs without external runtime packages:

```bash
npm test
npm run validate
```

Validate a project root, manifest, or report directly with the corresponding CLI
option. The validator also provides options for creation batches, commit journals, story
state, coverage artifacts, and review jobs; use the installed CLI as the source
for their exact names:

```bash
node scripts/validate.mjs --help
node scripts/doctor.mjs --project-root /path/to/writing-project
node scripts/preflight.mjs --project-root /path/to/writing-project
node scripts/validate.mjs --project-root /path/to/writing-project
node scripts/validate.mjs --manifest /path/to/.author-toolkit/project.json
node scripts/validate.mjs --report /path/to/report.md
node scripts/validate.mjs --project-root /path/to/writing-project --draft-baseline draft-baseline.md
node scripts/status.mjs --manifest /path/to/.author-toolkit/project.json --scope-id scope-001
node scripts/writes.mjs check-index --manifest /path/to/.author-toolkit/project.json --explain
node scripts/intake-inventory.mjs --project-root /path/to/writing-project
node scripts/range.mjs --project-root /path/to/writing-project "manuscript/1.md:1:56-71"
```

The caller uses `review-job.mjs prepare --project-root DIR` with a JSON reading
plan on stdin. One file that fits a single assignment needs no explicit chunks.
Request review always needs ranges. The CLI derives file versions and boundaries
from the confirmed scope and initializes separate reader-state for a fresh job.
See [Review job and units](skills/author-review/references/chunked-review.md#review-job-and-units).

`validate.mjs --review-job FILE` shows each valid job's declared progress and
next structural step. Before dispatch, add `--project-root DIR` to verify the
confirmed scope, file order, actual hashes and line counts and each fresh
job's linked reader-state. This also checks completed reports against their
assigned manuscript and child versions. With `--json`, `job_sha256` and any
next `review_unit` give the caller the checked job hash, assignment and inputs.
`check --full` verifies counts for selected jobs matching the confirmed scope.
For a ready intent or standards unit, check reading, isolation and coverage,
then use `scaffold-report.mjs --review-job PATH --advance-job JOB_SHA256` with
`--record-findings --json`. The CLI links only the report it just registered.
Use `review_job` for the updated job and next assignment. For fresh review,
publish separately, save reader-state and use `review-job.mjs advance`.
On failure verify the report, tracker and job before continuing. If registration
succeeded but the link is missing, recover with `advance` alone. See [Caller loop](skills/author-review/references/chunked-review.md#caller-loop) for recovery.
The caller checks evidence and continues authorized work
through volume and book synthesis and collection in the same turn. `collect`
alone evaluates existing evidence and returns gaps.

`revision-plan.mjs verify --summary` groups the verified plan's finding IDs by
tracker status, lists unmatched IDs and counts undecided rows and batches by
status. A finding missing from the next plan still needs evidence of resolution.
The project-wide count of stale findings cannot measure work left on this plan.
For a known batch, `verify --batch ID` checks the entire plan and shows matching
batch rows and finding actions, including decisions. Check split batches and
indirect links separately.
When replanning, the agent tracks unfinished work by finding ID or request
in `Plan changes`. It distinguishes returning issues from new observations
and checks the versions before attributing a problem to an edit. Ready work
normally stays ahead of independent new suggestions. Before repeating a review,
the agent records the affected finding IDs or request, missing evidence,
changed dependencies and why no independent work can proceed. One review on
the same inputs can support several rechecks. All required perspectives and
coverage on the latest text still apply.

`revision-plan.mjs patch --project-root DIR --plan PATH` prints a Markdown draft.
Repeat `--row` to update related findings and batches together. Optional `expect`
checks original cells and `--append-change` adds one bullet under `Plan changes`.
For same-scope replanning, `patch --refresh` reads explicit input versions,
report references and replacement rows for pending work from JSON on stdin.
For row edits on unchanged versions, supply `{"inputs":"unchanged"}`.
After version changes, `revision-plan.mjs refresh-inputs --project-root DIR --plan PATH`
returns the ordered manuscript versions and hashes of the baselines the plan uses.
Check these against the evidence before submitting the JSON. The patch
retains recorded decisions and completed batches and verifies the draft
before printing it. The caller checks which evidence and findings still apply.
Use `patch --refresh --save` to create `.author-toolkit/revision-plan/<new-id>.md`
under the project lock and return its path and SHA-256 as JSON. Existing plans
stay intact. Recheck input versions and run [`revision-plan.mjs verify`](docs/architecture.md#project-inspection-validation-and-writes).

`intake-inventory.mjs` returns read-only JSON with every manuscript path, Unicode
code-point count, raw-byte SHA-256 hash, and non-manuscript exclusion. Files must
be valid UTF-8. Its deterministic inventory order does not establish reading order
or scope confirmation; `record-scope` still computes fresh hashes under the shared
write lock.

Use automatic UTC timestamps for `scaffold-report.mjs --output-dir` and
`set-pending.mjs` session notes. Same-second filenames and generated report IDs
can add `-002`, `-003`, … after `Z`; use the returned paths and IDs. Explicit
timestamps fix the derived filenames and warn if over five minutes in the future.

`scaffold-report.mjs --help` describes the create-only shared report generator.
For every report, the caller supplies `skill.name`; the CLI fills `skill.version`
from that installed skill's `SKILL.md` declaration and rejects a conflicting
supplied version. Its optional stage preset fills deterministic envelope fields
and recorded current-scope hashes while the caller supplies semantic fields and
any non-scope input versions. Repeatable `--dependency PATH` (with or without
`--preset`) hashes non-scope regular files inside the project root and appends
them as `sha256` inputs, rejecting duplicates. It supplies `findings: []` when
that field is omitted outside reviews and validates the complete report before publication. With
`--preset intake` and `skill.name` set to `revise-draft`, it also requires every
bullet label and level-two heading from the installed intake report template, in
any order. This intake mode checks current scope currency and requires exactly
one accurate manuscript table row per scope file in reading order. With a
confirmed scope use `--fill-inventory` and leave only the table header and
separator. Pass `--author-goal TEXT` with the latest request, or `unknown` if
unspecified. This requires a single blank or `unknown` goal in the body. Keep
completed authorizations in the session and execution records. The CLI fills
the rows with current paths, Unicode code-point counts
and SHA-256 values. Omit the flag to validate a supplied table. Intake rejects
`--input` subsets while retaining additional non-scope `envelope.inputs` and
`--dependency` inputs. Before create-only publication, any finding with
`location.quote` whose `location.file` matches a current-hash `sha256` input is
verified against that file verbatim or as ordered ellipsis fragments (bounded to
`location.line` through optional `location.end_line` when `location.line` is
present). Review jobs supply the required inputs. The reviewer judges findings
and actual coverage. Other presets retain recorded-hash semantics.

Supply UTF-8 body and envelope files. For `diagnostics` and `characters` rechecks,
write current conclusions and revisit earlier questions. The CLI rejects text
appended to an entire retained report body for the same scope, stage and audit
when a shared input hash changed. Common headings and language coverage alone
are fine. The check cannot determine whether individual judgments still hold.

For each new `current-scope-review` (including request review) or `final-review`,
the reviewer runs `stage-review.mjs --project-root DIR --review-job PATH` with
the draft JSON on stdin. Omit the job for multi-perspective consolidation.
Include a short `location.quote` for every line finding. For connections across
paragraphs use the smallest accurate passage with both line numbers and ordered
fragments. In the body use a finding ID or `` `path:line`「quote」 `` (ranges
allowed). The CLI checks these citations against the assigned text and suggests
a correction only for a unique matching line in that assignment. The reviewer
checks and resubmits. The caller checks narrative references separately.
Leave the `## Review reconciliation` heading to the CLI. Staging and
publication reject that heading in the supplied body. Each attempt gets a
unique path and separate names for the final inputs.
After reconciliation the caller runs
`stage-review.mjs --project-root DIR --finalize DRAFT_PATH --review-draft-sha256 HASH --review-draft-count N`
with a UTF-8 JSON object containing `body`, `envelope` and `dispositions` on
stdin. Use the returned paths. The CLI never overwrites existing inputs.
With `--advance-job`, `--cleanup-inputs` waits for the job update.
Pass the returned `path`, `sha256` and `finding_count` to `scaffold-report.mjs`
as `--review-draft FILE --review-draft-sha256 HASH --review-draft-count N`.
Supply `--review-dispositions FILE` mapping every provisional ID to a final
finding or giving its exclusion reason. For zero observations use `findings: []`,
count `0` and dispositions `[]`. Publication checks the original bytes and count,
then records each complete observation, its current location and outcome under
`Review reconciliation`. A repeated ID preserves its historical `issue` in the
final envelope. Earlier reports remain readable. See [Scaffold report](skills/author-project/references/operations.md#scaffold-report).

To compare tracker entries and their observations, use the read-only
`findings.mjs inspect --manifest FILE --finding-id STANDARD-004 --finding-id STANDARD-017`.
For a list, replace the IDs with `--status open --status stale` and optionally
filter by `--stage` and `--path`. Follow `next_offset` with `--offset`.
The decision's `current_report` can differ from the observation's `report`.
Check current evidence and decision history separately.

For drafts with observations, the caller uses `findings.mjs review-matches`
with the manifest and the same draft path, hash and count to compare prior
observations and decisions. Reuse the results while inputs and decision
history remain unchanged.
Use `--summary` for up to three candidates per observation. Before assigning
a new ID where `omitted_count > 0`, replace `--summary` with `--source-id ID`
to read all matches and reasons. Repeat the flag for other provisional IDs
in the same call. Compare the original `issue` with any different reviewer
wording in `observed_issues`. Name competing IDs in the report and explain
the shared issue or distinction. A line match alone cannot establish identity.
Before revisiting a recent edit, check the earlier candidate and decision.
Explain what remains and any loss of an effect the author chose to keep.

When assigning a new ID, give a reason for each `compare_if_new` match in
that source's [disposition](skills/revise-fiction/references/report-examples.md).
The `comparisons` object maps prior IDs to reasons. Preview and publication
check the full set, including candidates omitted from the summary. The caller
judges whether the issues differ and explains how the earlier decision applies.

With one source per retained ID, omit final `findings` to keep the current judgments, locations and recommendations.
Supply the full final array for merges or corrections. Each mapping that changes
`severity` or `confidence` requires an `adjustment_reason`. Use
`scaffold-report.mjs --preview` to check the resulting findings and changed
fields without publishing or updating the tracker. Merges and changes to
severity or confidence require the returned `preview_sha256` as
`--preview-sha256 HASH` at publication. Preview again if the assignment, inputs,
mapping or final content changes. ID reuse alone needs no preview.

With a review preset, the CLI copies omitted identity fields from the original
draft and checks the hashes of omitted Markdown child reports declared there
under the registered reports path. The caller verifies reviewer isolation and
actual coverage. The JSON result includes `sha256` of the published report.

For disposable inputs under `.author-toolkit/.tmp/`, use
`scaffold-report.mjs --record-findings --cleanup-inputs --json` and add
`--cleanup-inputs` to `writes.mjs complete-write` for temporary revision batches.
Cleanup targets only the supplied inputs after successful registration or
receipt and any requested verification. Retain inputs needed for consolidation
or recovery.

After matching a repeat to the same issue, `stage` and finding `audit`, the
caller can run `scaffold-report.mjs --record-findings` with one
`--reuse-finding-id ID` per repeat. Omit both `technique` and `issue` for those IDs. The CLI
fills them from history under the write lock. Use current locations and
keep new evidence in the body by ID.

`review-brief.mjs --help` describes the deterministic review brief generator.
It copies every resolved and dismissed tracker location, decision reason, and
report path, validates the complete result, and atomically replaces the brief when needed.
Without an explicit timestamp, an unchanged generated brief keeps its original timestamp.

Use `check.mjs --full --json --summary` for routine revision checks. It keeps
mismatches, blockers and failures. On success `status.recorded_blockers` keeps
the project-wide `stale_finding_count`, groups it by `stale_by_operation` and
retains the selected scope's `blocked_pending_action`. Omit `--summary` to
inspect individual registrations and `stale_findings`.
Use `evidence.review_coverage` for the selected jobs' paths and input matches
by mode and perspective. The project can pass while a perspective still refers
to an earlier version. Even `jobs_complete: true` requires separate collection
and review of linked evidence. To compare reports together, run
`validate.mjs --project-root DIR --report FILE [--report FILE]... --json`.
Each passing report check includes its hash, declared coverage, finding IDs
and input comparisons. Add `--details` for unabridged lists.

For Chinese frequency audits, repeat `--literal TERM` in the prose skill’s `chinese-sentences.mjs` to count exact matches by line in the current file.
Read the `literals` array directly. For sentence lengths use `--summary` for the
whole file or add `--lines FIRST-LAST` to select sentences by starting line.
It returns the count, mean, median, minimum and maximum in one call. For
individual items, omit `--summary` and page `sentences.items` and `triples.items`
using the top-level `next_offset` until it is null.

`coverage-index.mjs --manifest FILE --inspect prose` checks the 18 standard audits
by source identity and manuscript path. Repeat `--audit NAME` and `--path PATH`
for a narrower request. Resume at `first_needed`. For each full local coverage unit,
use [`scaffold-report.mjs --preset prose --record-findings --accumulate prose`](skills/author-project/references/operations.md#scaffold-report).
It checks the declared subchecks, records the report and findings and returns
`coverage.registration.first_needed` for the selected inputs. Use that result
directly when the whole selection and dependencies are unchanged and nothing
was excluded. Inspect again after changes, split inputs, exclusions or interruption.
Use the same command
for the final synthesis with `audit: "prose"`. It derives source links and subchecks
from verified units. The expected selection defaults to all 18 audits on the
current scope. Repeat `--audit NAME` and `--input PATH` for a narrower selection.
A conflicting declaration fails before publication. Registration and `check --full`
verify the Chinese subchecks against the numbered rules and check each required
path and audit together. Input changes still surface as non-blocking mismatches
in `check --full` and prevent reuse.

For complete replacement, `--entry` supplies one operation's full local coverage units and synthesis pointer.
The CLI validates those references—including checking that every coverage unit's
`dependencies` `(path, sha256)` entry matches `source_report.inputs`
(`version_type: "sha256"`), a check shared with `preflight --full`—preserves
other operations, and atomically updates `<paths.reports>/coverage-index.json`
under the shared write lock. Semantic coverage, evidence reuse, and synthesis
decisions remain with the active writing skill.

`evidence-retention.mjs --help` describes optional bounded audit-evidence retention.
Default projects preserve historical evidence. Explicit `--enable --apply` migrates
finding identities into the tracker before deleting unreferenced superseded audit
artifacts; manuscript, backups, batches, and execution evidence are never candidates.

`range.mjs` resolves an author-supplied inline character range. Positions are
1-based and inclusive, and characters count Unicode code points.

`terminology.mjs --help` prints selected level-two sections or presets from the
installed controlled terminology without inspecting project state: `--preset setup`,
`--preset setup-report`, `--preset reporting`, and the lean
`--preset report-findings` for non-review diagnostic reports and finding-status
updates.

These commands cover repository-level contracts, not host-specific runtime
verification or creative quality. Host versions, completed checks, and current
limitations are tracked in [docs/VALIDATION.md](docs/VALIDATION.md).

## Attribution and license

Author Toolkit originated at
[rhavekost/author-toolkit](https://github.com/rhavekost/author-toolkit).
The original copyright notice and [MIT License](LICENSE) are preserved. The
current release repository is
[shengchen1998/author-toolkit](https://github.com/shengchen1998/author-toolkit).

Vendored third-party skills retain their original licenses. See
[ATTRIBUTION.md](ATTRIBUTION.md) for upstream sources and the local integration
adapter.
