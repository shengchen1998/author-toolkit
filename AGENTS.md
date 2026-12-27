# AGENTS.md

Coding-agent guide for the Author Toolkit repository. `CLAUDE.md` is a symbolic link to `AGENTS.md`; edit this file and preserve that link.

## Project overview

Author Toolkit 3.2.0 ships 16 writing skills (7 user entries, 3 shared orchestration capabilities, 6 independent skills) and Node.js CLIs for deterministic contracts. The host agent interprets `skills/*/SKILL.md` and selected references; Node.js handles validation, inventory, inspection, and shared-state transactions. Shared workflows support one single-book fiction project per v3.1 manifest (Markdown/plain text, English/Chinese); narrative nonfiction uses standalone `narrative-nonfiction`. Private native-ESM package on Node.js 22+ (22.20+ for `npx skills`) with `ajv`, `ajv-formats`, and `esbuild` (`package.json`); no build exists beyond the setup mirror.

## Repository map and pointers

- `skills/`: 16 skill packages (`SKILL.md` plus skill-local references, templates, and assets).
- `scripts/` & `scripts/lib/`: CLIs and shared modules (`scripts/lib/index.mjs`). Run `node scripts/<cli>.mjs --help` for exact argument contracts.
- `references/`: canonical JSON Schemas and workflow contracts (not an installed runtime dependency).
- `skills/setup-author-toolkit/`: installed runtime mirror (`assets/references/`, bundled `scripts/`, `assets/payload-manifest.json`).
- `skills/author-project/assets/project-template.json`: neutral v3.1 manifest template.
- `examples/fiction-revision-{en,zh}/`: handwritten v3.1 validation fixtures, not model-run evidence.
- `tests/`: `node:test` suites (`tests/helpers.mjs`).
- `docs/architecture.md`: **read before changing CLIs, `scripts/lib/`, shared project state, creation/evidence/review flows, or setup distribution.** Complete CLI guide, module boundaries, and workflow contracts.
- `references/terminology.md`: **read before changing shared workflow wording, statuses, or schema enums.** Register new shared terms here in the same change (`tests/terminology.test.mjs`).
- `GLOSSARY.md` & `docs/agents/`: **read before domain modeling, terminology updates, or GitHub issue work** (`domain.md`, `issue-tracker.md`, `triage-labels.md`; check `docs/adr/` if present).
- `docs/VALIDATION.md`: verification evidence and limits; update only after real host validation.

## Setup, generation, and verification

```bash
npm ci
npm run sync:setup-runtime
node scripts/sync-setup-runtime.mjs --check
npm test
npm run validate
npm run preflight
node --test tests/creation-manifest.test.mjs
node --test --test-name-pattern="schema" tests/manifest.test.mjs
```

After changing `scripts/` or any hashed asset under `skills/setup-author-toolkit/`, run `npm run sync:setup-runtime` before testing; only Node built-ins may stay external in bundled `schemas.mjs`. `npm run preflight` runs the full repository check sequence (`node scripts/sync-setup-runtime.mjs --check && npm test && npm run validate`). CI (`.github/workflows/validate.yml`) runs `npm ci`, `node scripts/sync-setup-runtime.mjs --check`, `npm test`, and `npm run validate` on Ubuntu / Node 22. No linter, formatter, or coverage threshold exists.

## Architecture invariants

### Implementation and host independence

Before changing author gates, planning or recovery, read the [Author decision loop](skills/revise-fiction/references/state-and-findings.md#author-decision-loop). The author owns creative intent and changes to it. Within the authorized scope, the agent automatically analyzes, verifies, rebuilds derived artifacts and drafts plans. Within authorized revision, adopt the verified `revision-plan` and proceed directly to concrete candidates. Record progress and continue in the same turn, including after a decision. Ask only for creative choices, concrete edit candidates, scope changes or required authorization.

Across first-party skills, use the author's language and give only what they need to understand the result, decide or act. Keep checks, evidence and records complete; disclose technical detail on request or to resolve an exception. Avoid repeated progress. End with the result or the current question or options, without a queue or tool recap. See [Author-facing replies](docs/architecture.md#author-facing-replies).

Give each capability one authoritative implementation. Semantic skills elicit and record author choices and own editorial judgment, manuscript reading and synthesis, and operation sequencing; installed CLIs own deterministic validation and shared-state transactions. When a CLI implements an operation, remove the equivalent model-executed procedure and its skill-operation entry; do not maintain a manual alternative. Skills compose CLIs rather than reimplementing them.

Skill documents define one procedure executed directly; no host-specific tool invocation is part of the runtime contract. Explicit user entries (`disable-model-invocation: true`) remain author-invoked via host commands or skill picker; routers display them rather than starting them internally. Update the skill, installed CLI, docs, schemas/examples, and tests together (`tests/skills.test.mjs` contract-tests this section). See `docs/architecture.md` for full CLI, module, and workflow details.

## Code style, mirrors, and conventions

- **ESM:** named imports, 2-space indent, double quotes, semicolons, `node:` built-in prefix. Keep CLIs thin; export cross-CLI logic via `scripts/lib/index.mjs`.
- **Schemas and contracts:** preserve closed JSON Schema v3.1 (`manifest.mjs` accepts 3.1.0 only) and `additionalProperties` rules. Machine identifiers, field names, report headings, tracker columns, and enums stay English and case-sensitive. Keep skill-relative links valid when installed.
- **Mirrors and vendored boundary:** keep `references/` byte-identical to `skills/setup-author-toolkit/assets/references/`; sync independent skills' finding v1 schemas, `prose-mechanics`'s AI-writing adapter, and `context-fit.md` across setup, `fiction-workshop`, and `prose-mechanics`. Installed skills never depend on repo-root `references/`. `skills/avoid-ai-writing/` is vendored upstream (`ATTRIBUTION.md`) and must not absorb local integration text; keep local adapters in `references/avoid-ai-writing-{adapter,zh-CN}.md` (standalone Chinese AI-Isms routes via `prose-mechanics`).
- **Sync and releases:** sync workflow changes across skills, `README.md`, `README.zh-CN.md`, `docs/architecture.md`, schemas, examples, and tests. On `package.json` version bumps, update every first-party skill version to match (vendored skills keep their own) and regenerate the payload manifest.

## Data integrity and security

- **Portable paths:** forward-slash project-relative paths only; reject absolute paths, `~`, URI schemes, backslashes, and `..`. Exclude normalized operational paths and their existing filesystem aliases, including the creation root, from manuscript inventory.
- **Draft baseline:** after independent source-fidelity review and validation against the confirmed current scope, use `writes.mjs publish-baseline` to save `draft-baseline.md` automatically. See `docs/architecture.md` for resume, refresh, and dependency rules.
- **Approvals, backups, and publication:** manuscript and Story Bible edits require explicit current approval for the exact operation, scope, paths, actions, and input versions. Back up affected existing files, rehash immediately before writing, stop on mismatch, and keep create targets absent (`input_sha256: null`). Publish approved batches via `complete-write` (verifies outputs, preserves post-write evidence, appends the linked execution receipt); keep the approval `approved` (missing receipt = unverified approval).
- **Four revision strategies:** follow [Concrete edit proposals](skills/revise-fiction/references/state-and-findings.md#concrete-edit-proposals) for each candidate. Make the change and scope clear; state in the accept option that explicit acceptance authorizes writing that exact edit if checks pass. Bind each exact version to its create-only session note and item. For literal `modify` edits use `prepare-edit-batch.mjs --preview` per session item, then `--output` with the accepted references for the combined read. After the combined context-fit check passes without conflicts, record `edit` approval for only the accepted edits on unchanged inputs within authorization. Honor pauses and final checks; return changed wording or unclear authorization to the author. For eligible `modify` batches use `complete-write --verify --propose-scope --auto-confirm-scope` to refresh only verified versions in the same confirmed scope. See [Revision writes](docs/architecture.md#revision-writes) for eligibility and recovery.
- **Evidence, cleanup, and navigation CLIs:** see `docs/architecture.md` and `node scripts/<cli>.mjs --help` for exact CLI flags, reading routes (`markdown-sections.mjs --route`), report/coverage/write `--cleanup-inputs` boundaries (strictly regular non-symlink files inside `.author-toolkit/.tmp/`), and validation/digest options.
- **Journals, restores, and imports:** write the creation commit journal before touching manuscript content and update it after each verified atomic file transition (not a multi-file filesystem transaction). Restores need separate approval plus a safety backup (moving created files into it before removal). Reconcile external edits via `creation-import`.
- **History and handoffs:** preserve historical findings, approvals, batches, journals, backups, and reports unless explicit bounded retention retires validated unreferenced audit artifacts. Handoffs hold only paths, IDs, approved decision summaries, and next actions—never manuscript excerpts, Story Bible, draft baselines, reader-state, or full findings. Setup leaves Git config and `.gitignore` untouched.

## Testing and verification limits

Tests use `node:test`, `node:assert/strict`, and `tests/helpers.mjs` with temp dirs under `.test-output/` and `t.after` cleanup (keep `.test-output/`, `node_modules/`, `tests/.tmp/` uncommitted). `tests/deployment.test.mjs` checks the self-contained CLI mirror; `tests/scale.test.mjs` uses a synthetic fixture for structure only. `npm test` and `npm run validate` verify repository contracts, not host discovery, full creative runs, or creative quality (`docs/VALIDATION.md`).
