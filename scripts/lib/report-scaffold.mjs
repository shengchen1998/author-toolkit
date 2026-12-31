import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { compactUtcTimestamp, nextArtifactSuffix } from "./artifact-time.mjs";
import { accumulateProseReport, prepareProsePublication } from "./coverage-index.mjs";
import { recordFindings as recordReportFindings } from "./finding-recording.mjs";
import { EVIDENCE_REPORT_STAGES, reportFindingIdentities, reuseFindingIdentities, validateFindingBatch } from "./findings.mjs";
import { validateManifest } from "./manifest.mjs";
import { selectMarkdownSections } from "./markdown-sections.mjs";
import {
  reportEvidenceValue,
  validateEvidenceReport,
  validateMarkdownReport,
} from "./markdown.mjs";
import { readIntakeInventory } from "./intake-inventory.mjs";
import { validateScopeCurrency } from "./project-files.mjs";
import { proseLanguageFamily } from "./prose-coverage.mjs";
import { assertRegularFile, quotationMatches, reportError, reportInputHashes, resolveReportDestination } from "./report-inputs.mjs";
import { stagedReviewPaths, verifyReviewDraft } from "./review-draft.mjs";
import { advanceReviewJobLocked } from "./review-job-advance.mjs";
import { checkReviewLocations, requireReviewQuote, reviewCitations } from "./review-locations.mjs";
import { checkReviewDecisions } from "./review-matches.mjs";
import {
  applyReviewDraftIdentity, deriveReviewFindings, inspectReviewDraft, reconcileReview, reviewChanges, reviewNotes,
} from "./review-reconciliation.mjs";
import { checkReviewPublication } from "./review-synthesis.mjs";
import { REPORT_STAGES, validateRelativePath } from "./schemas.mjs";
import { parseJson, portablePath, sha256 } from "./state-files.mjs";
import { injectTestFailure } from "./test-hooks.mjs";
import { cleanupTemporaryInputs, isInsideRoot } from "./tmp-cleanup.mjs";
import { splitTrackerRow, trackerAuditRunReports, validateTrackerFindingIds } from "./tracker.mjs";
import { codeSpan } from "./tracker-history.mjs";
import { withProjectWriteLock, withVerifiedProjectWriteLock } from "./write-lock.mjs";

const BASELINE_DEPENDENCY_PRESETS = new Set(["diagnostics", "characters"]);
const BASELINE_FILE = "draft-baseline.md";

export { resolveReportDestination };

function checkResult(result) {
  if (!result.valid) {
    const diagnostics = result.errors
      .map((error) => `${error.instancePath || "/"} ${error.message}`)
      .join("; ");
    throw reportError(`report validation failed: ${diagnostics}`);
  }
  return result;
}

export function scaffoldReport({ body, envelope, createdAt, reviewDraft, reviewDispositions, draftEvidence }) {
  if ("findings" in envelope && !Array.isArray(envelope.findings)) {
    throw reportError("envelope.findings must be an array");
  }
  const resolvedCreatedAt = createdAt ?? envelope.created_at ?? new Date().toISOString();
  const generatedReportId =
    envelope.report_id === undefined &&
    typeof envelope.stage === "string" &&
    REPORT_STAGES.includes(envelope.stage) &&
    typeof resolvedCreatedAt === "string" &&
    Number.isFinite(Date.parse(resolvedCreatedAt))
      ? `${envelope.stage.toUpperCase()}-${compactUtcTimestamp(resolvedCreatedAt, "created_at").replaceAll("-", "")}`
      : undefined;
  const resolved = {
    ...envelope,
    ...(generatedReportId !== undefined ? { report_id: generatedReportId } : {}),
    created_at: resolvedCreatedAt,
    findings: envelope.findings ?? (reviewDraft && Array.isArray(reviewDispositions)
      ? deriveReviewFindings(reviewDraft, reviewDispositions, []) : []),
  };
  const content = reconcileReview(body, resolved, reviewDraft, reviewDispositions, draftEvidence);
  const markdown = `${content.trimEnd()}\n\n\`\`\`json\n${JSON.stringify(resolved, null, 2)}\n\`\`\`\n`;
  const validation = checkResult(
    EVIDENCE_REPORT_STAGES.has(resolved.stage)
      ? validateEvidenceReport(markdown)
      : validateMarkdownReport(markdown),
  );
  return { markdown, envelope: validation.envelope };
}

export function applyReportPreset({ manifest, envelope, preset, scopeId, inputPaths = [] }) {
  const scope = manifest.current_scope;
  if (!scope) throw reportError("report preset requires a current scope in the manifest");
  if (scope.scope_id !== scopeId) {
    throw reportError("--scope-id must match the manifest's current scope");
  }

  const scopeFiles = new Map(scope.files.map((file) => [file.path, file]));
  const selectedPaths = inputPaths.length > 0 ? inputPaths : scope.files.map((file) => file.path);
  const seen = new Set();
  const scopeInputs = selectedPaths.map((inputPath) => {
    if (!validateRelativePath(inputPath).valid) {
      throw reportError("--input must be a portable project-relative path");
    }
    if (seen.has(inputPath)) throw reportError(`duplicate report input: ${inputPath}`);
    seen.add(inputPath);
    const file = scopeFiles.get(inputPath);
    if (!file) throw reportError(`--input is not in the current scope: ${inputPath}`);
    return { path: file.path, version: file.sha256, version_type: "sha256" };
  });

  const additionalInputs = envelope.inputs ?? [];
  if (!Array.isArray(additionalInputs)) {
    throw reportError("envelope.inputs must be an array of additional inputs with --preset");
  }
  for (const input of additionalInputs) {
    if (input && typeof input === "object" && typeof input.path === "string") {
      if (seen.has(input.path)) throw reportError(`duplicate report input: ${input.path}`);
      seen.add(input.path);
    }
  }

  const generated = {
    schema_version: "2.0.0",
    stage: preset,
    language: preset === "prose" && manifest.language.toLowerCase() === "und" && proseLanguageFamily(envelope.language)
      ? envelope.language : manifest.language,
  };
  for (const [field, value] of Object.entries(generated)) {
    if (field in envelope && envelope[field] !== value) {
      throw reportError(`envelope.${field} conflicts with --preset`);
    }
  }

  let engine = envelope.engine;
  if (engine && typeof engine === "object" && !Array.isArray(engine) && typeof engine.notes === "string") {
    const recordedScope = reportEvidenceValue(engine.notes, "scope_id");
    if (recordedScope && recordedScope !== scopeId) {
      throw reportError("envelope.engine.notes scope_id conflicts with --scope-id");
    }
    engine = {
      ...engine,
      notes: recordedScope ? engine.notes : `scope_id=${scopeId}; ${engine.notes}`,
    };
  }

  return {
    ...envelope,
    ...generated,
    inputs: [...scopeInputs, ...additionalInputs],
    ...(engine ? { engine } : {}),
  };
}

export function resolveReportOutputDir(projectRoot, manifest, outputDir) {
  if (typeof outputDir !== "string" || !validateRelativePath(outputDir).valid) {
    throw reportError("--output-dir must be a portable project-relative path");
  }
  const normalized = outputDir.replace(/\/+$/, "");
  if (!normalized || !validateRelativePath(normalized).valid) {
    throw reportError("--output-dir must be a portable project-relative path");
  }
  const reportsRoot = path.resolve(projectRoot, manifest.paths.reports);
  const dirTarget = path.resolve(projectRoot, normalized);
  if (dirTarget !== reportsRoot && !dirTarget.startsWith(`${reportsRoot}${path.sep}`)) {
    throw reportError("report destination must be beneath the registered reports path");
  }
  return { reportsRoot, normalizedDir: normalized, dirTarget };
}

async function assertAbsent(target) {
  try {
    await lstat(target);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw reportError(`report destination already exists: ${target}`);
}

async function checkReportDirectory(projectRoot, directory) {
  let current = projectRoot;
  for (const segment of path.relative(projectRoot, directory).split(path.sep)) {
    current = path.join(current, segment);
    try {
      if (!(await lstat(current)).isDirectory()) throw reportError(`expected a non-symlink report directory: ${current}`);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
  }
}

async function assertRegularInput(file) {
  let stats;
  try {
    stats = await lstat(file);
  } catch (error) {
    throw reportError(`input is missing or unreadable: ${file}: ${error.message}`);
  }
  if (!stats.isFile()) throw reportError(`input must be a regular file: ${file}`);
  return stats;
}

async function readReportText(file, name) {
  const bytes = await readFile(file);
  try {
    return new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw reportError(`${name} must be valid UTF-8`);
  }
}

async function readDispositions(file) {
  if (!file) return undefined;
  const bytes = await readFile(file);
  try {
    return parseJson(new TextDecoder("utf8", { fatal: true }).decode(bytes), "--review-dispositions");
  } catch (error) {
    throw reportError(`--review-dispositions must be valid UTF-8 JSON: ${error.message}`);
  }
}

async function resolveSkill(envelope, setupRoot) {
  const skill = envelope.skill;
  if (!skill || typeof skill !== "object" || Array.isArray(skill) || typeof skill.name !== "string") {
    throw reportError("envelope.skill.name must identify the executing skill");
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name)) {
    throw reportError("envelope.skill.name must be a lowercase hyphenated skill name");
  }
  const skillFile = path.join(setupRoot, "..", skill.name, "SKILL.md");
  let text;
  try {
    const stats = await lstat(skillFile);
    if (!stats.isFile()) throw new Error("not a regular file");
    text = await readFile(skillFile, "utf8");
  } catch (error) {
    throw reportError(`executing skill metadata is missing or unreadable: ${skill.name}: ${error.message}`);
  }
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---\n/);
  const version = frontmatter?.[1].match(/^version: ([^\s]+)$/m)?.[1];
  if (!version) {
    throw reportError(`executing skill must declare version in SKILL.md frontmatter: ${skill.name}`);
  }
  if ("version" in skill && skill.version !== version) {
    throw reportError(`envelope.skill.version conflicts with the installed ${skill.name} version ${version}`);
  }
  return { ...envelope, skill: { ...skill, version } };
}

async function prepareReviseDraftIntakeBody(body, setupRoot, authorGoal) {
  const templateFile = path.join(setupRoot, "..", "revise-draft", "assets", "intake-report-template.md");
  let template;
  try {
    const stats = await lstat(templateFile);
    if (!stats.isFile()) throw new Error("not a regular file");
    template = await readFile(templateFile, "utf8");
  } catch (error) {
    throw reportError(`revise-draft intake template is missing or unreadable: ${error.message}`);
  }

  const markers = template.split(/\r?\n/).flatMap((line) => {
    const label = line.match(/^- [^:]+:/)?.[0];
    return label ? [label] : /^## \S/.test(line) ? [line] : [];
  });
  if (markers.length === 0) {
    throw reportError("revise-draft intake template declares no body labels or level-two headings");
  }
  const bodyLines = body.split(/\r?\n/);
  const missing = markers.filter((marker) => !bodyLines.some((line) =>
    marker.startsWith("- ") ? line.startsWith(marker) : line.trimEnd() === marker));
  if (missing.length > 0) {
    throw reportError(`revise-draft intake body is missing required template markers: ${missing.join("; ")}`);
  }

  const templateParagraphs = template.replaceAll("\r\n", "\n").split("\n\n").map((paragraph) => paragraph.trim());
  const guidance = templateParagraphs.filter((paragraph) => paragraph && !/^(?:#|[-|])/.test(paragraph));
  const bodyParagraphs = new Set(
    body.replaceAll("\r\n", "\n").split("\n\n").map((paragraph) => paragraph.trim()),
  );
  const retained = guidance.filter((paragraph) => bodyParagraphs.has(paragraph));
  if (retained.length > 0) {
    throw reportError(`revise-draft intake body retains template author guidance: ${retained.join("; ")}`);
  }
  if (authorGoal === undefined) return body;
  if (typeof authorGoal !== "string" || !authorGoal.trim() || /[\r\n\u2028\u2029]/.test(authorGoal)) {
    throw reportError("--author-goal requires one nonblank line");
  }
  const goals = [...body.matchAll(/^[ \t]*[-*+][ \t]+Current author goal[ \t]*:.*/gm)];
  const [goal] = goals;
  if (goals.length !== 1 || !/^- Current author goal:[ \t]*(?:unknown[ \t]*)?$/.test(goal[0])) {
    throw reportError("--author-goal requires exactly one blank or unknown Current author goal field");
  }
  const rest = body.slice(goal.index + goal[0].length);
  const following = rest.split(/\r?\n/).find((line) => line.trim());
  if (following && !/^(?:- [^:]+:|#{1,6} \S)/.test(following)) {
    throw reportError("--author-goal requires a Current author goal field without continuation lines");
  }
  return `${body.slice(0, goal.index)}- Current author goal: ${authorGoal.trim()}${rest}`;
}

function intakeInventoryTable(body, files) {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trimEnd() === "## Manuscript inventory");
  if (files && lines.some((line, index) => index > start && line.trimEnd() === "## Manuscript inventory")) {
    throw reportError("--fill-inventory requires one Manuscript inventory section");
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^## \S/.test(lines[index])) {
      end = index;
      break;
    }
  }
  const section = lines.slice(start + 1, end);
  const expectedHeader = ["order", "path", "characters", "sha-256"];
  const headers = section.flatMap((line, index) => {
    const row = splitTrackerRow(line);
    return row?.map((cell) => cell.trim().toLowerCase()).join("|") === expectedHeader.join("|")
      ? [index]
      : [];
  });
  if (headers.length !== 1) {
    throw reportError("revise-draft intake body must contain exactly one manuscript inventory table");
  }
  const header = headers[0];
  const separator = splitTrackerRow(section[header + 1] ?? "");
  if (separator?.length !== 4 || !separator.every((cell) => /^:?-{3,}:?$/.test(cell.trim()))) {
    throw reportError("revise-draft intake manuscript inventory table has an invalid separator");
  }
  let data = section.slice(header + 2);
  if (files) {
    if (data.some((line) => line.trim())) {
      throw reportError("--fill-inventory requires an empty inventory table after the separator");
    }
    data = files.map((file, index) => {
      const cell = codeSpan(file.path.replaceAll("|", "\\|"));
      return `| ${index + 1} | ${cell} | ${file.characters} | ${file.sha256} |`;
    });
    const newline = body.includes("\r\n") ? "\r\n" : "\n";
    lines.splice(start + header + 3, 0, data.join(newline));
    body = lines.join(newline);
  }
  const rows = data.flatMap((line) => {
    const row = splitTrackerRow(line);
    if (!row) return [];
    if (row.length !== 4) {
      throw reportError("revise-draft intake manuscript inventory rows must have four cells");
    }
    return [row];
  });
  return { body, rows };
}

function intakeInventoryValue(cell, label) {
  const trimmed = cell.trim();
  const delimiter = trimmed.match(/^`+/)?.[0];
  if (!delimiter) return trimmed;
  if (!trimmed.endsWith(delimiter) || trimmed.length < delimiter.length * 2) {
    throw reportError(`revise-draft intake manuscript inventory has an unclosed ${label} code span`);
  }
  let value = trimmed.slice(delimiter.length, -delimiter.length);
  if (delimiter.length > 1 && value.startsWith(" ") && value.endsWith(" ")) {
    value = value.slice(1, -1);
  }
  return value;
}

function intakeInventoryPath(cell) {
  return intakeInventoryValue(cell, "path").replace(/\\\|/g, "|");
}

async function prepareReviseDraftIntakeInventory({
  body,
  projectRoot,
  manifestPath,
  manifest,
  inputPaths = [],
  fillInventory,
}) {
  if (inputPaths.length > 0) {
    throw reportError("revise-draft intake requires every current-scope file; omit --input");
  }
  const scope = manifest.current_scope;
  if (fillInventory && scope.status !== "confirmed") {
    throw reportError("--fill-inventory requires a confirmed current scope");
  }
  const currency = await validateScopeCurrency(manifest, manifestPath);
  if (!currency.valid) {
    throw reportError(`revise-draft intake current scope is stale: ${currency.errors.map((error) => error.message).join("; ")}`);
  }
  const inventory = await readIntakeInventory({ projectRoot, manifest });
  const currentFiles = new Map(inventory.files.map((file) => [file.path, file]));
  if (inventory.files.length !== scope.files.length || scope.files.some((file) => !currentFiles.has(file.path))) {
    throw reportError("revise-draft intake current scope does not match the current manuscript inventory");
  }
  for (const file of scope.files) {
    if (currentFiles.get(file.path).sha256 !== file.sha256) {
      throw reportError(`revise-draft intake manuscript changed during report scaffolding: ${file.path}`);
    }
  }

  const files = fillInventory ? scope.files.map((file) => currentFiles.get(file.path)) : undefined;
  const table = intakeInventoryTable(body, files);
  const { rows } = table;
  const seen = new Set();
  for (const row of rows) {
    const file = intakeInventoryPath(row[1]);
    if (seen.has(file)) throw reportError(`duplicate revise-draft intake manuscript row: ${file}`);
    seen.add(file);
  }
  if (rows.length !== scope.files.length) {
    throw reportError(`revise-draft intake manuscript row count does not match current scope: expected ${scope.files.length}, received ${rows.length}`);
  }
  for (const [index, row] of rows.entries()) {
    const expected = scope.files[index];
    const current = currentFiles.get(expected.path);
    const actualPath = intakeInventoryPath(row[1]);
    if (row[0].trim() !== `${index + 1}` || actualPath !== expected.path) {
      throw reportError(`revise-draft intake manuscript row ${index + 1} does not match current-scope reading order and path: ${expected.path}`);
    }
    if (intakeInventoryValue(row[2], "character count") !== `${current.characters}`) {
      throw reportError(`revise-draft intake table character count does not match current manuscript: ${expected.path}`);
    }
    if (intakeInventoryValue(row[3], "SHA-256") !== current.sha256) {
      throw reportError(`revise-draft intake table SHA-256 does not match current manuscript: ${expected.path}`);
    }
  }
  return table.body;
}

function missingReviewReports(manifest, draft, envelope, dependencyPaths) {
  const reports = path.posix.normalize(manifest.paths.reports).replace(/\/$/, "");
  const selected = new Set([
    ...manifest.current_scope.files.map((file) => file.path),
    ...envelope.inputs.map((input) => input?.path),
    ...dependencyPaths,
  ]);
  const missing = new Set();
  for (const input of Array.isArray(draft.inputs) ? draft.inputs : []) {
    const file = input?.path;
    if (input?.version_type === "sha256" && !selected.has(file) &&
        validateRelativePath(file).valid && file === path.posix.normalize(file) &&
        file.startsWith(`${reports}/`) && file.endsWith(".md")) {
      missing.add(file);
    }
  }
  return missing;
}

async function resolveDependencyInputs(projectRoot, dependencyPaths, implicitReports) {
  const rootReal = await realpath(projectRoot);
  const seen = new Set();
  const inputs = [];
  for (const dependencyPath of [...dependencyPaths, ...implicitReports]) {
    if (typeof dependencyPath !== "string" || !validateRelativePath(dependencyPath).valid) {
      throw reportError(`--dependency must be a portable project-relative path: ${dependencyPath}`);
    }
    if (seen.has(dependencyPath)) {
      throw reportError(`duplicate report input: ${dependencyPath}`);
    }
    seen.add(dependencyPath);
    const target = path.resolve(projectRoot, dependencyPath);
    let stats;
    try {
      stats = await lstat(target);
    } catch (error) {
      throw reportError(`dependency is missing or unreadable: ${dependencyPath}: ${error.message}`);
    }
    if (!stats.isFile()) {
      throw reportError(`dependency must be a regular file: ${dependencyPath}`);
    }
    const real = await realpath(target);
    if (!isInsideRoot(rootReal, real)) {
      throw reportError(`dependency escapes the project root: ${dependencyPath}`);
    }
    if (implicitReports.has(dependencyPath) && (stats.nlink !== 1 || real !== path.resolve(rootReal, dependencyPath))) {
      throw reportError(`review draft input must name the original report directly: ${dependencyPath}`);
    }
    const bytes = await readFile(real);
    inputs.push({ path: dependencyPath, version: sha256(bytes), version_type: "sha256" });
  }
  return inputs;
}

function appendDependencyInputs(envelope, dependencyInputs) {
  if (dependencyInputs.length === 0) return envelope;
  const existing = envelope.inputs ?? [];
  if (!Array.isArray(existing)) {
    throw reportError("envelope.inputs must be an array");
  }
  const seen = new Set();
  for (const input of existing) {
    if (input && typeof input === "object" && typeof input.path === "string") {
      if (seen.has(input.path)) throw reportError(`duplicate report input: ${input.path}`);
      seen.add(input.path);
    }
  }
  for (const dependency of dependencyInputs) {
    if (seen.has(dependency.path)) {
      throw reportError(`duplicate report input: ${dependency.path}`);
    }
    seen.add(dependency.path);
  }
  return {
    ...envelope,
    inputs: [...existing, ...dependencyInputs],
  };
}

function normalizeFileText(text) {
  const withoutBom = text.startsWith(String.fromCodePoint(0xfeff)) ? text.slice(1) : text;
  return withoutBom.replaceAll("\r\n", "\n");
}

function normalizedLines(normalizedText) {
  const lines = normalizedText.split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

async function readVerifiedSource(projectRoot, rootReal, relativePath) {
  const target = path.resolve(projectRoot, relativePath);
  let stats;
  try {
    stats = await lstat(target);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw reportError(`cannot inspect finding source file ${relativePath}: ${error.message}`);
  }
  if (!stats.isFile()) return null;
  const real = await realpath(target);
  if (!isInsideRoot(rootReal, real)) return null;
  const bytes = await readFile(real);
  const text = normalizeFileText(bytes.toString("utf8"));
  return {
    hash: sha256(bytes),
    text,
    lines: normalizedLines(text),
  };
}

async function verifyFindingQuotes(projectRoot, envelope, review = false) {
  const findings = Array.isArray(envelope?.findings) ? envelope.findings : [];
  if (findings.length === 0) return;

  const sha256Inputs = new Map();
  for (const input of Array.isArray(envelope?.inputs) ? envelope.inputs : []) {
    if (!input || typeof input !== "object" || input.version_type !== "sha256" || typeof input.path !== "string") {
      continue;
    }
    if (!sha256Inputs.has(input.path)) sha256Inputs.set(input.path, new Set());
    sha256Inputs.get(input.path).add(input.version);
  }
  if (!review && sha256Inputs.size === 0) return;

  let rootReal = null;
  const sources = new Map();
  for (const finding of findings) {
    const location = finding?.location;
    if (review) requireReviewQuote(finding);
    const quote = location?.quote;
    if (typeof quote !== "string" || quote.length === 0) continue;
    const file = location.file;
    const strict = review && location.line !== undefined;
    const recordedHashes = sha256Inputs.get(file);
    if (!recordedHashes || !validateRelativePath(file).valid) {
      if (strict) throw reportError(`finding ${finding.id} requires a SHA-256 input for ${file}`);
      continue;
    }

    if (!sources.has(file)) {
      if (rootReal === null) rootReal = await realpath(projectRoot);
      sources.set(file, await readVerifiedSource(projectRoot, rootReal, file));
    }
    const source = sources.get(file);
    if (!source || !recordedHashes.has(source.hash)) {
      if (strict) throw reportError(`stale review input: ${file}`);
      continue;
    }

    const normalizedQuote = quote.replaceAll("\r\n", "\n");
    if (Number.isInteger(location.line)) {
      const startLine = location.line;
      const endLine = Number.isInteger(location.end_line) ? location.end_line : startLine;
      if (startLine < 1 || endLine < startLine || endLine > source.lines.length) {
        const range = endLine !== startLine ? `${startLine}-${endLine}` : `${startLine}`;
        throw reportError(
          `finding ${finding.id} location line ${range} is outside ${file} (${source.lines.length} lines)`,
        );
      }
      const excerpt = source.lines.slice(startLine - 1, endLine).join("\n");
      if (!quotationMatches(excerpt, normalizedQuote)) {
        const range = endLine !== startLine ? `${startLine}-${endLine}` : `${startLine}`;
        throw reportError(
          `finding ${finding.id} location.quote does not match ${file}:${range} verbatim or as ordered ellipsis fragments`,
        );
      }
    } else if (!quotationMatches(source.text, normalizedQuote)) {
      throw reportError(
        `finding ${finding.id} location.quote does not match ${file} verbatim or as ordered ellipsis fragments`,
      );
    }
  }
}

async function assertBaselineDependency({ projectRoot, preset, resolvedEnvelope, noBaselineDependency }) {
  if (noBaselineDependency && !BASELINE_DEPENDENCY_PRESETS.has(preset)) {
    throw reportError("--no-baseline-dependency requires --preset diagnostics or --preset characters");
  }
  if (!BASELINE_DEPENDENCY_PRESETS.has(preset)) return;
  const hasBaselineInput = Array.isArray(resolvedEnvelope.inputs) &&
    resolvedEnvelope.inputs.some((input) => input && typeof input === "object" && input.path === BASELINE_FILE);
  if (noBaselineDependency) {
    if (hasBaselineInput) {
      throw reportError(`--no-baseline-dependency conflicts with ${BASELINE_FILE} already present in report inputs`);
    }
    return;
  }
  if (hasBaselineInput) return;
  let stats;
  try {
    stats = await lstat(path.join(projectRoot, BASELINE_FILE));
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  if (stats.isFile()) {
    throw reportError(
      `${BASELINE_FILE} exists at project root; pass --dependency ${BASELINE_FILE} (or --no-baseline-dependency if this ${preset} pass intentionally does not depend on ${BASELINE_FILE})`,
    );
  }
}

// Compare during the locked history scan. A recheck can accidentally append to
// any retained version, even when the preceding report was written correctly.
function reportAppendCheck(body, envelope) {
  if (!["diagnostics", "characters"].includes(envelope.stage) || !Array.isArray(envelope.inputs)) return;
  const scope = reportEvidenceValue(envelope.engine?.notes, "scope_id");
  if (!scope) return;
  const hashed = (input) => input?.version_type === "sha256" && /^[0-9a-f]{64}$/i.test(input.version);
  const versions = new Map(envelope.inputs.filter(hashed).map((input) => [input.path, input.version.toLowerCase()]));
  if (!versions.size) return;
  const current = normalizeFileText(body).trim();
  return ({ path, envelope: prior }, markdown) => {
    if (prior.stage !== envelope.stage || prior.audit !== envelope.audit ||
        reportEvidenceValue(prior.engine.notes, "scope_id") !== scope ||
        !prior.inputs.some((input) => hashed(input) && versions.has(input.path) &&
          versions.get(input.path) !== input.version.toLowerCase())) return;

    const text = normalizeFileText(markdown);
    const fence = text.indexOf("\n```json\n");
    if (fence < 0) return;
    const previous = text.slice(0, fence).trim();
    if (!current.startsWith(`${previous}\n`)) return;
    // A shared title and language coverage alone are normal template reuse.
    const [coverage] = selectMarkdownSections(previous, ["Language coverage"], { level: 2 });
    if (!coverage || !previous.replace(coverage, "").split("\n").some((line) => line.trim() && !/^ {0,3}#{1,6}\s/.test(line))) return;
    throw reportError(`${envelope.stage} body appends to an entire earlier report with changed inputs: ${path}. Write current conclusions and reassess earlier gaps.`);
  };
}

async function rollbackCreatedReport(target, resolvedDestination, originalError, removeFile = rm) {
  try {
    await removeFile(target, { force: true });
  } catch (rollbackError) {
    throw reportError(
      `${originalError.message}; rollback failed to remove newly created report ${resolvedDestination}: ${rollbackError.message}`,
    );
  }
}

function withProseSources(body, destination, sources) {
  const links = sources.map(({ audit, path: source }) => {
    const relative = path.posix.relative(path.posix.dirname(destination), source);
    const href = relative.split("/").map(encodeURIComponent).join("/");
    return `- [${audit}](<${href}>)`;
  });
  return `${body.trimEnd()}\n\n## Source reports\n\n${[...new Set(links)].join("\n")}`;
}

function reviewSummary({ body, reviewDraft, reviewDispositions, draftEvidence }, resolved, reuseFindingIds, unit) {
  const changes = reviewChanges(reviewDraft, reviewDispositions, resolved.findings, reuseFindingIds);
  const preview_sha256 = sha256(JSON.stringify({
    draft: draftEvidence, body, dispositions: reviewDispositions, envelope: resolved,
    reuse_finding_ids: reuseFindingIds.toSorted(), review_unit: unit,
  }));
  return { changes, preview_sha256 };
}

// A crash can leave a report on disk before registration or before the job
// update. Never allocate another report or assume an older one is this attempt.
function checkUnpublishedUnit(unit, history, tracker) {
  const prior = history.find(({ envelope }) => {
    if (envelope.stage !== unit.stage || envelope.audit !== unit.audit ||
        !envelope.engine?.notes?.includes(`reviewer=${unit.reviewer}`)) return false;
    const fields = reviewNotes(envelope.engine.notes, "report");
    return ["scope_id", "review_mode", "reviewer", "unit"].every((key) => fields.get(key) === unit[key]);
  });
  if (!prior) return;
  const registered = trackerAuditRunReports(tracker).reports.has(prior.path);
  const action = registered ? "verify registration and resume with review-job advance" : "reconcile missing Audit runs entry";
  throw reportError(`${unit.reviewer}/${unit.unit}: report already exists at ${prior.path}, ${action}`);
}

export async function writeScaffoldedReport({
  projectRoot,
  manifestPath,
  setupRoot,
  manifest,
  destination,
  outputDir,
  bodyFile,
  envelopeFile,
  reviewDraftFile,
  reviewJobFile,
  advanceJob,
  previewSha256,
  reviewDraftSha256,
  reviewDraftCount,
  reviewDispositionsFile,
  createdAt,
  preset,
  scopeId,
  inputPaths,
  fillInventory = false,
  authorGoal,
  dependencyPaths = [],
  noBaselineDependency = false,
  recordFindings = false,
  accumulate,
  audits = [],
  reuseFindingIds = [],
  cleanupInputs = false,
  preview = false,
  removeFile = rm,
}) {
  if (preview && (!reviewDraftFile || cleanupInputs || accumulate)) {
    throw reportError("--preview requires --review-draft and excludes --cleanup-inputs and --accumulate");
  }
  if (reviewJobFile !== undefined && !reviewDraftFile) throw reportError("--review-job requires --review-draft");
  if (advanceJob && (!recordFindings || preview || accumulate || !validateRelativePath(reviewJobFile).valid ||
      !/^[a-f0-9]{64}$/.test(advanceJob.jobSha256))) {
    throw reportError("--advance-job requires a job SHA-256, project-relative --review-job and --record-findings at publication");
  }
  if (previewSha256 !== undefined && (!reviewDraftFile || preview)) {
    throw reportError("--preview-sha256 requires --review-draft without --preview");
  }
  if ((accumulate && (accumulate !== "prose" || !recordFindings)) || ((accumulate || audits.length) && preset !== "prose")) {
    throw reportError("--accumulate prose requires --record-findings; --accumulate and --audit require --preset prose");
  }
  if (reuseFindingIds.length && !recordFindings && !preview) {
    throw reportError("--reuse-finding-id requires --record-findings");
  }
  if (destination && outputDir) {
    throw reportError("--output and --output-dir are mutually exclusive");
  }
  if (!destination && !outputDir && !preview) {
    throw reportError("either --output or --output-dir is required");
  }
  let resolvedDestination = destination;
  let reportsRoot;
  let target;
  let normalizedOutputDir;
  if (destination) {
    ({ reportsRoot, target } = resolveReportDestination(projectRoot, manifest, destination));
    resolvedDestination = path.posix.normalize(destination);
    await checkReportDirectory(projectRoot, path.dirname(target));
    await assertAbsent(target);
  } else if (outputDir) {
    ({ reportsRoot, normalizedDir: normalizedOutputDir } = resolveReportOutputDir(projectRoot, manifest, outputDir));
    await checkReportDirectory(projectRoot, path.resolve(projectRoot, normalizedOutputDir));
  }
  const inputFiles = [bodyFile, envelopeFile, ...[reviewDraftFile, reviewDispositionsFile].filter(Boolean)];
  const stats = await Promise.all(inputFiles.map(assertRegularInput));
  if (stats.length > 2 && new Set(stats.map(({ dev, ino }) => `${dev}:${ino}`)).size !== stats.length) {
    throw reportError("review draft, dispositions, body and final envelope must be separate files");
  }
  if (advanceJob) {
    const { paths } = await stagedReviewPaths(projectRoot, portablePath(projectRoot, reviewDraftFile));
    const expected = [paths.body_path, paths.envelope_path, paths.path, paths.dispositions_path];
    if (inputFiles.length !== expected.length || inputFiles.some((file, index) =>
      stats[index].nlink !== 1 || portablePath(projectRoot, file) !== expected[index])) {
      throw reportError("--advance-job requires the four unaliased inputs from the same stage-review attempt");
    }
  }
  if (!reviewDraftFile && (reviewDraftSha256 !== undefined || reviewDraftCount !== undefined)) {
    throw reportError("--review-draft-sha256 and --review-draft-count require --review-draft");
  }
  const [bodyText, envelopeText, draftBytes, reviewDispositions] = await Promise.all([
    readReportText(bodyFile, "--body"),
    readReportText(envelopeFile, "--envelope"),
    reviewDraftFile ? readFile(reviewDraftFile) : undefined,
    readDispositions(reviewDispositionsFile),
  ]);
  let body = bodyText;
  const { draft: reviewDraft, evidence: draftEvidence } = draftBytes
    ? verifyReviewDraft(draftBytes, reviewDraftSha256, reviewDraftCount)
    : {};
  if (advanceJob) inspectReviewDraft(reviewDraft);
  if (!body.trim()) throw reportError("report body must not be empty");
  if (/(^|\n) {0,3}```/.test(body)) {
    throw reportError("report body must not contain fenced code blocks; the CLI adds the report envelope");
  }
  let envelope;
  try {
    envelope = parseJson(envelopeText, "envelope");
  } catch (error) {
    throw reportError(`envelope must be valid JSON: ${error.message}`);
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw reportError("envelope must be one JSON object");
  }
  const versionedEnvelope = await resolveSkill(envelope, setupRoot);
  if ("created_at" in envelope && createdAt !== undefined && envelope.created_at !== createdAt) {
    throw reportError("--created-at conflicts with envelope.created_at");
  }
  let resolvedEnvelope = preset
    ? applyReportPreset({ manifest, envelope: versionedEnvelope, preset, scopeId, inputPaths })
    : versionedEnvelope;
  let implicitReports = new Set();
  if (reviewDraft && ["current-scope-review", "final-review"].includes(preset)) {
    resolvedEnvelope = applyReviewDraftIdentity(resolvedEnvelope, reviewDraft);
    implicitReports = missingReviewReports(manifest, reviewDraft, resolvedEnvelope, dependencyPaths);
  }
  if (reuseFindingIds.length && reviewDraft && Array.isArray(reviewDispositions) && !("findings" in resolvedEnvelope)) {
    resolvedEnvelope.findings = deriveReviewFindings(reviewDraft, reviewDispositions, reuseFindingIds);
  }
  if (dependencyPaths.length || implicitReports.size) {
    const dependencyInputs = await resolveDependencyInputs(projectRoot, dependencyPaths, implicitReports);
    resolvedEnvelope = appendDependencyInputs(resolvedEnvelope, dependencyInputs);
  }
  await assertBaselineDependency({
    projectRoot,
    preset,
    resolvedEnvelope,
    noBaselineDependency,
  });
  const draftIntake = preset === "intake" && versionedEnvelope.skill.name === "revise-draft";
  if (fillInventory && !draftIntake) throw reportError("--fill-inventory requires revise-draft with --preset intake");
  if (authorGoal !== undefined && !draftIntake) throw reportError("--author-goal requires revise-draft with --preset intake");
  if (draftIntake) {
    body = await prepareReviseDraftIntakeBody(body, setupRoot, authorGoal);
    body = await prepareReviseDraftIntakeInventory({
      body,
      projectRoot,
      manifestPath,
      manifest,
      inputPaths,
      fillInventory,
    });
  }
  const reportInputs = { body, reviewDraft, reviewDispositions, draftEvidence };
  const inspectPrior = reportAppendCheck(body, resolvedEnvelope);
  const checkReviewInputs = reviewDraft !== undefined &&
    (preview || recordFindings || previewSha256 !== undefined || reviewJobFile !== undefined);
  const checkHistory = reuseFindingIds.length > 0 || checkReviewInputs || reviewDraft?.findings?.length > 0;
  const autoFilename = outputDir && createdAt === undefined && envelope.created_at === undefined;
  const autoId = envelope.report_id === undefined;
  let summary;
  async function prepareReport(history = []) {
    let input = resolvedEnvelope;
    let tracker;
    const bounded = manifest.evidence_retention?.mode === "bounded";
    if (checkHistory) {
      const trackerFile = path.resolve(projectRoot, manifest.paths.audit_tracker);
      await assertRegularFile(projectRoot, trackerFile);
      tracker = await readFile(trackerFile, "utf8");
      checkResult(validateTrackerFindingIds(tracker));
      if (reuseFindingIds.length) {
        input = reuseFindingIdentities(input, reuseFindingIds, tracker, history, { bounded });
      }
    }
    const prepared = scaffoldReport({ ...reportInputs, envelope: input, createdAt });
    if (!autoId && history.some((record) => record.envelope.report_id === input.report_id)) {
      throw reportError(`duplicate report ID: ${input.report_id}`);
    }
    if (checkHistory && !reuseFindingIds.length) {
      checkResult(validateFindingBatch([{ path: null, envelope: prepared.envelope }], tracker, history, { bounded, requireHistory: true }));
    }
    if (!reviewDraft) await verifyFindingQuotes(projectRoot, prepared.envelope);
    else {
      if (reviewDraft.findings.length) {
        checkReviewDecisions(prepared.envelope.stage, reviewDraft.findings, reviewDispositions, tracker, history);
      }
      const citations = reviewCitations(body);
      const unit = await checkReviewPublication(projectRoot, manifest, prepared.envelope, reviewJobFile, prepared.markdown, citations, advanceJob);
      if (advanceJob) checkUnpublishedUnit(unit, history, tracker);
      if (!unit) {
        const findings = [...reviewDraft.findings, ...prepared.envelope.findings];
        await verifyFindingQuotes(projectRoot, { ...prepared.envelope, findings }, true);
        if (citations.length) {
          const sources = (manifest.current_scope?.files ?? []).filter((file) => prepared.envelope.inputs.some(
            (input) => input.path === file.path && input.version_type === "sha256" && input.version === file.sha256,
          ));
          await checkReviewLocations(projectRoot, citations, sources);
        }
      }
      // Automatic timestamps and IDs can change between calls. Bind all supplied
      // values and the resolved evidence, including fields taken from history.
      const resolved = { ...prepared.envelope, created_at: createdAt ?? envelope.created_at, report_id: envelope.report_id };
      summary = reviewSummary(reportInputs, resolved, reuseFindingIds, unit);
      const needsPreview = summary.changes.some((row) => row.merged ||
        row.changed_fields?.some((key) => key === "severity" || key === "confidence"));
      if (!preview && (needsPreview || previewSha256 !== undefined) && previewSha256 !== summary.preview_sha256) {
        throw reportError("run --preview for these review inputs and pass the matching --preview-sha256 at publication");
      }
      if (!unit && checkReviewInputs) {
        const hash = reportInputHashes(projectRoot);
        for (const item of resolved.inputs) {
          if (item.version_type === "sha256" && await hash(item.path) !== item.version.toLowerCase()) {
            throw reportError(`stale review input: ${item.path}`);
          }
        }
      }
    }
    return prepared;
  }
  if (preview) {
    const history = await reportFindingIdentities(projectRoot, manifest.paths.reports, reuseFindingIds);
    const prepared = await prepareReport(history);
    return { preview: true, review_draft: draftEvidence, findings: prepared.envelope.findings, ...summary };
  }
  let result;
  let publication;
  let coverage;
  let reviewJob;

  const writeAndVerifyReport = async (history = []) => {
    result = await prepareReport(history);
    const stamp = compactUtcTimestamp(result.envelope.created_at, "created_at");
    const suffix = await nextArtifactSuffix({
      directory: autoFilename ? path.resolve(projectRoot, normalizedOutputDir) : undefined,
      stamp,
      reportIds: autoId ? history.map((record) => record.envelope.report_id) : [],
      idBase: result.envelope.report_id,
    });
    if (autoId && suffix) {
      const reportId = `${result.envelope.report_id}${suffix}`;
      result = scaffoldReport({ ...reportInputs, envelope: { ...result.envelope, report_id: reportId } });
    }
    if (!destination) {
      const filename = `${stamp}${autoFilename ? suffix : ""}_${result.envelope.stage}.md`;
      resolvedDestination = path.posix.join(normalizedOutputDir, filename);
      ({ reportsRoot, target } = resolveReportDestination(projectRoot, manifest, resolvedDestination));
    }
    publication = await prepareProsePublication({
      projectRoot, manifest, report: result.envelope, accumulate, audits, inputPaths,
    });
    if (accumulate && publication.sources) {
      const { engine } = result.envelope;
      result = scaffoldReport({
        body: withProseSources(body, resolvedDestination, publication.sources),
        envelope: { ...result.envelope, engine: { ...engine, notes: publication.notes } },
      });
    }
    await assertAbsent(target);
    await mkdir(path.dirname(target), { recursive: true });
    await checkReportDirectory(projectRoot, path.dirname(target));
    const temporary = path.join(
      path.dirname(target),
      `.${path.basename(target)}.${process.pid}.${randomUUID()}.tmp`,
    );
    let created = false;
    let failed = false;
    try {
      await writeFile(temporary, result.markdown, { encoding: "utf8", flag: "wx" });
      if (await readFile(temporary, "utf8") !== result.markdown) {
        throw reportError("temporary report verification failed");
      }
      await copyFile(temporary, target, constants.COPYFILE_EXCL);
      created = true;
      if (await readFile(target, "utf8") !== result.markdown) {
        throw reportError("published report verification failed");
      }
    } catch (error) {
      failed = true;
      if (created) {
        await rollbackCreatedReport(target, resolvedDestination, error, removeFile);
      }
      throw error;
    } finally {
      if (failed) {
        await rm(temporary, { force: true }).catch(() => {});
      } else {
        await rm(temporary, { force: true });
      }
    }
  };

  let recordFindingsResult = null;
  if (recordFindings || reviewDraft || autoId || autoFilename || inspectPrior || resolvedEnvelope.stage === "prose") {
    const resolvedManifestPath = manifestPath ?? path.join(projectRoot, ".author-toolkit", "project.json");
    if (advanceJob && path.resolve(resolvedManifestPath) !== path.resolve(projectRoot, ".author-toolkit/project.json")) {
      throw reportError("--advance-job requires the project's .author-toolkit/project.json");
    }
    const lock = advanceJob
      ? (run) => withVerifiedProjectWriteLock(projectRoot, run)
      : (run) => withProjectWriteLock(resolvedManifestPath, manifest, run);
    recordFindingsResult = await lock(async (root) => {
      if (recordFindings || reviewDraft) {
        const recordedManifest = JSON.parse(await readFile(resolvedManifestPath, "utf8"));
        if (
          !validateManifest(recordedManifest).valid ||
          JSON.stringify(recordedManifest) !== JSON.stringify(manifest)
        ) {
          throw new Error("project manifest changed before finding recording; reread it before retrying");
        }
      }
      const lockedHistory = autoId || autoFilename || checkHistory || inspectPrior
        ? await reportFindingIdentities(projectRoot, manifest.paths.reports, reuseFindingIds, inspectPrior)
        : undefined;
      await writeAndVerifyReport(lockedHistory);
      if (!recordFindings) return null;
      let recorded;
      const ingest = async () => {
        recorded = await recordReportFindings(
          { manifest: resolvedManifestPath, reports: [target] }, manifest, { locked: true, lockedHistory },
        );
      };
      try {
        if (accumulate) {
          coverage = await accumulateProseReport({
            projectRoot, manifest, report: result.envelope, reportPath: resolvedDestination, publication, beforeRename: ingest,
          });
          if (coverage.registration.evidence_retention?.valid === false) throw reportError("evidence retention failed");
        } else {
          await ingest();
          if (advanceJob) {
            injectTestFailure("review-job-advance");
            reviewJob = await advanceReviewJobLocked(root, manifest, {
              jobPath: reviewJobFile, jobSha256: advanceJob.jobSha256,
              report: resolvedDestination, reportSha256: sha256(result.markdown),
              synthesisInputSha256: advanceJob.synthesisInputSha256, nextSynthesisInput: true,
            });
          }
        }
        return recorded;
      } catch (error) {
        if (error.code === "ERR_TRACKER_COMMITTED") {
          throw reportError(`report retained at ${resolvedDestination}: ${error.message}`);
        }
        if (recorded) {
          if (advanceJob) {
            throw reportError(`report recorded at ${resolvedDestination} (sha256 ${sha256(result.markdown)}), inspect ${reviewJobFile} and resume with review-job advance if unlinked: ${error.message}`);
          }
          throw reportError(`report recorded at ${resolvedDestination}; inspect coverage before resuming: ${error.message}`);
        }
        await rollbackCreatedReport(target, resolvedDestination, error, removeFile);
        throw error;
      }
    });
  } else {
    await writeAndVerifyReport();
  }

  const cleanedInputs = cleanupInputs
    ? await cleanupTemporaryInputs(projectRoot, inputFiles)
    : [];
  return {
    path: resolvedDestination,
    absolute_path: target,
    reports_root: reportsRoot,
    report_id: result.envelope.report_id,
    sha256: sha256(result.markdown),
    stage: result.envelope.stage,
    created_at: result.envelope.created_at,
    finding_count: result.envelope.findings.length,
    ...(draftEvidence ? { review_draft: draftEvidence, ...summary } : {}),
    ...(reviewJob ? { review_job: reviewJob } : {}),
    cleaned_inputs: cleanedInputs,
    ...(coverage ? { coverage } : {}),
    ...(recordFindingsResult ? { record_findings: recordFindingsResult } : {}),
  };
}
