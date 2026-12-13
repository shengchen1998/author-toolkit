import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { allocateApprovalIds } from "./approval-records.mjs";
import { isPlaceholderHistoryLine, validateDraftBaselineWithProject } from "./draft-baseline.mjs";
import { validateManifest } from "./manifest.mjs";
import { projectRootFromManifest, validateScopeCurrency } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { readJson, sha256 } from "./state-files.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";
import { parseApprovalsMarkdown } from "./tracker.mjs";

const APPROVAL_ID = /^[A-Z][A-Z0-9]*-[0-9]{3,}$/;
const CONFIRMATION_HISTORY = "Author confirmation and revision history";
const HEADER_FIELD_KEYS = new Map([
  ["Status", "status"],
  ["Scope ID", "scopeId"],
  ["Input versions", "inputVersions"],
  ["Updated at", "updatedAt"],
]);

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function details(errors) {
  return errors.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; ");
}

function requirePortableFilePath(value, flag) {
  if (typeof value !== "string" || !value || value.endsWith("/") || !validateRelativePath(value).valid) {
    throw argumentError(`${flag} must be a portable project-relative file path: ${JSON.stringify(value)}`);
  }
  const normalized = path.posix.normalize(value);
  if (!normalized || normalized === "." || normalized.endsWith("/") || !validateRelativePath(normalized).valid) {
    throw argumentError(`${flag} must be a portable project-relative file path: ${JSON.stringify(value)}`);
  }
  return normalized;
}

function pathsOverlap(first, second) {
  return first === second || first.startsWith(`${second}/`) || second.startsWith(`${first}/`);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pathTokenRegex(filePath) {
  return new RegExp(`(?<![\\p{L}\\p{N}_./\\\\~-])${escapeRegex(filePath)}(?![\\p{L}\\p{N}_./\\\\-])`, "gu");
}

function sha256TokenRegex(hash) {
  return new RegExp(`(?<![0-9a-fA-F])${escapeRegex(hash)}(?![0-9a-fA-F])`, "gi");
}

function approvalIdTokenRegex(approvalId) {
  return new RegExp(`(?<![A-Za-z0-9-])${escapeRegex(approvalId)}(?![A-Za-z0-9-])`, "i");
}

const ANY_HEX_HASH_TOKEN = /(?<![0-9a-fA-F])[0-9a-fA-F]{64,}(?![0-9a-fA-F])/;

function entryPairsScopeFile(entry, file, allScopePathRegexes) {
  const targetPathRegex = pathTokenRegex(file.path);
  const targetHashRegex = sha256TokenRegex(file.sha256);
  const hashMatches = [...entry.matchAll(targetHashRegex)];
  if (hashMatches.length === 0) return false;

  const allScopePathMatches = allScopePathRegexes.flatMap((regex) => [...entry.matchAll(regex)]);

  for (const pathMatch of entry.matchAll(targetPathRegex)) {
    const pathEnd = pathMatch.index + pathMatch[0].length;
    for (const hashMatch of hashMatches) {
      const hashStart = hashMatch.index;
      if (hashStart < pathEnd) continue;
      const between = entry.slice(pathEnd, hashStart);
      if (ANY_HEX_HASH_TOKEN.test(between)) continue;
      const hasInterveningPath = allScopePathMatches.some(
        (other) => other.index >= pathEnd && other.index < hashStart,
      );
      if (hasInterveningPath) continue;
      return true;
    }
  }
  return false;
}

export function prepareStageBaseline(selection) {
  if (selection.proposal === undefined) {
    throw argumentError("stage-baseline requires --proposal PATH");
  }
  const proposal = requirePortableFilePath(selection.proposal, "--proposal");

  if (selection.confirmation === undefined) {
    throw argumentError("stage-baseline requires --confirmation TEXT");
  }
  if (typeof selection.confirmation !== "string" || /[\r\n]/.test(selection.confirmation)) {
    throw argumentError("--confirmation must be a single-line string");
  }
  const confirmation = selection.confirmation.trim();
  if (!confirmation) {
    throw argumentError("--confirmation requires non-empty text");
  }

  const target = selection.target === undefined
    ? "draft-baseline.md"
    : requirePortableFilePath(selection.target, "--target");
  if (target === proposal) {
    throw argumentError(`--target must differ from --proposal: ${target}`);
  }

  let approvalId;
  if (selection.approvalId !== undefined) {
    if (typeof selection.approvalId !== "string" || !APPROVAL_ID.test(selection.approvalId)) {
      throw argumentError("--approval-id must be an uppercase prefix with at least three digits");
    }
    approvalId = selection.approvalId;
  }

  let updatedAt;
  if (selection.updatedAt === undefined) {
    updatedAt = new Date().toISOString();
  } else {
    if (typeof selection.updatedAt !== "string" || /[\r\n]/.test(selection.updatedAt)) {
      throw argumentError("--updated-at must be a valid timestamp");
    }
    const trimmed = selection.updatedAt.trim();
    if (!trimmed || !Number.isFinite(Date.parse(trimmed))) {
      throw argumentError("--updated-at must be a valid timestamp");
    }
    updatedAt = trimmed;
  }

  const contentOut = selection.contentOut === undefined
    ? undefined
    : requirePortableFilePath(selection.contentOut, "--content-out");
  const batchOut = selection.batchOut === undefined
    ? undefined
    : requirePortableFilePath(selection.batchOut, "--batch-out");
  if (contentOut !== undefined && pathsOverlap(contentOut, proposal)) {
    throw argumentError(`--content-out must not overwrite or overlap --proposal: ${contentOut}`);
  }
  if (batchOut !== undefined && pathsOverlap(batchOut, proposal)) {
    throw argumentError(`--batch-out must not overwrite or overlap --proposal: ${batchOut}`);
  }
  if (contentOut !== undefined && batchOut !== undefined && pathsOverlap(contentOut, batchOut)) {
    throw argumentError(`--content-out and --batch-out must be distinct non-overlapping paths: ${contentOut}`);
  }

  return {
    proposal,
    confirmation,
    target,
    approvalId,
    updatedAt,
    contentOut,
    batchOut,
  };
}

function cleanHeaderValue(value = "") {
  const trimmed = value.trim();
  const codeSpan = trimmed.match(/^`([^`]+)`$/);
  return codeSpan ? codeSpan[1].trim() : trimmed;
}

function headerFields(lines) {
  const firstHeading = lines.findIndex((line) => /^## /.test(line));
  const headerLines = firstHeading === -1 ? lines : lines.slice(0, firstHeading);
  const fields = {
    status: [],
    scopeId: [],
    inputVersions: [],
    updatedAt: [],
  };
  for (let index = 0; index < headerLines.length; index += 1) {
    const match = headerLines[index].match(/^- (Status|Scope ID|Input versions|Updated at):(.*)$/);
    if (!match) continue;
    const key = HEADER_FIELD_KEYS.get(match[1]);
    let value = cleanHeaderValue(match[2]);
    let entries = [];
    if (key === "inputVersions") {
      if (value) {
        entries = value.split(/[;；]/).map((segment) => segment.trim()).filter(Boolean);
      } else {
        for (let next = index + 1; next < headerLines.length; next += 1) {
          const line = headerLines[next];
          if (!/^[ \t]+/.test(line)) break;
          const item = line.trim().replace(/^[-*+]\s*/, "").trim();
          if (item) entries.push(item);
        }
        if (entries.length > 0) value = entries.join("; ");
      }
    }
    fields[key].push({ index, value, entries });
  }
  return fields;
}

function transformBaselineMarkdown(proposalMarkdown, { scopeId, scopeFiles, approvalId, confirmation, updatedAt }) {
  const eol = proposalMarkdown.includes("\r\n") ? "\r\n" : "\n";
  const body = proposalMarkdown.endsWith("\r\n")
    ? proposalMarkdown.slice(0, -2)
    : proposalMarkdown.endsWith("\n")
      ? proposalMarkdown.slice(0, -1)
      : proposalMarkdown;
  const lines = body.split(/\r?\n/);
  const header = headerFields(lines);

  if (header.status.length !== 1) {
    throw new Error(`proposal requires exactly one - Status: header; found ${header.status.length}`);
  }
  const status = header.status[0].value;
  if (status === "confirmed") {
    throw new Error("proposal header Status is already confirmed; expected proposed");
  }
  if (status !== "proposed") {
    throw new Error(`proposal header Status must be proposed; found ${status || "(empty)"}`);
  }

  if (header.scopeId.length !== 1 || !header.scopeId[0].value) {
    throw new Error("proposal requires a nonempty - Scope ID: header");
  }
  if (header.scopeId[0].value !== scopeId) {
    throw new Error(`proposal Scope ID ${header.scopeId[0].value} does not match current_scope.scope_id ${scopeId}`);
  }

  if (header.inputVersions.length !== 1 || !header.inputVersions[0].value || header.inputVersions[0].entries.length === 0) {
    throw new Error("proposal requires a nonempty - Input versions: header");
  }
  const inputEntries = header.inputVersions[0].entries;
  const allScopePathRegexes = scopeFiles.map((file) => pathTokenRegex(file.path));
  for (const file of scopeFiles) {
    const matched = inputEntries.some((entry) => entryPairsScopeFile(entry, file, allScopePathRegexes));
    if (!matched) {
      throw new Error(`proposal Input versions does not include current path and sha256 pair for ${file.path} (${file.sha256})`);
    }
  }

  if (header.updatedAt.length !== 1) {
    throw new Error(`proposal requires exactly one - Updated at: header; found ${header.updatedAt.length}`);
  }

  const historyHeading = `## ${CONFIRMATION_HISTORY}`;
  const historyStarts = lines.flatMap((line, index) => (line === historyHeading ? [index] : []));
  if (historyStarts.length !== 1) {
    throw new Error(`proposal requires exactly one ${historyHeading} heading; found ${historyStarts.length}`);
  }

  const nextLines = [...lines];
  nextLines[header.status[0].index] = "- Status: confirmed";
  nextLines[header.updatedAt[0].index] = `- Updated at: ${updatedAt}`;

  const historyStart = historyStarts[0];
  const nextHeadingIndex = nextLines.findIndex((line, index) => index > historyStart && /^## /.test(line));
  const historyEnd = nextHeadingIndex === -1 ? nextLines.length : nextHeadingIndex;
  const sectionLines = nextLines.slice(historyStart + 1, historyEnd);

  const filteredLines = sectionLines.filter(
    (line) => line.trim().length === 0 || !isPlaceholderHistoryLine(line),
  );
  const firstNonEmpty = filteredLines.findIndex((line) => line.trim().length > 0);
  let lastNonEmpty = -1;
  for (let index = filteredLines.length - 1; index >= 0; index -= 1) {
    if (filteredLines[index].trim().length > 0) {
      lastNonEmpty = index;
      break;
    }
  }

  const entryLine = `- ${updatedAt} (${approvalId}): ${confirmation}`;
  let replacementSection;
  if (firstNonEmpty === -1) {
    replacementSection = ["", entryLine];
  } else {
    const retained = [];
    for (const line of filteredLines.slice(firstNonEmpty, lastNonEmpty + 1)) {
      if (line.trim().length === 0 && retained.at(-1)?.trim().length === 0) continue;
      retained.push(line);
    }
    replacementSection = firstNonEmpty > 0
      ? ["", ...retained, entryLine]
      : [...retained, entryLine];
  }
  if (nextHeadingIndex !== -1) replacementSection.push("");

  nextLines.splice(historyStart + 1, historyEnd - (historyStart + 1), ...replacementSection);
  return `${nextLines.join(eol)}${eol}`;
}

async function readRegularProjectFile(projectRoot, projectReal, relativePath, label) {
  const segments = relativePath.split("/");
  let current = projectRoot;
  for (let index = 0; index < segments.length - 1; index += 1) {
    current = path.join(current, segments[index]);
    let stats;
    try {
      stats = await lstat(current);
    } catch (error) {
      if (error.code === "ENOENT") {
        throw new Error(`${label} does not exist: ${relativePath}`);
      }
      throw error;
    }
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new Error(`${label} parent path must be a real non-symlink directory: ${relativePath}`);
    }
    const dirReal = await realpath(current);
    if (!isInsideRoot(projectReal, dirReal)) {
      throw new Error(`${label} escapes the project root: ${relativePath}`);
    }
  }

  const fullPath = path.join(current, segments.at(-1));
  let stats;
  try {
    stats = await lstat(fullPath);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`${label} does not exist: ${relativePath}`);
    }
    throw error;
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new Error(`${label} must be a regular non-symlink file: ${relativePath}`);
  }
  const fileReal = await realpath(fullPath);
  if (!isInsideRoot(projectReal, fileReal)) {
    throw new Error(`${label} escapes the project root: ${relativePath}`);
  }

  const bytes = await readFile(fileReal);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${label} is not valid UTF-8: ${relativePath}`);
  }
  return { fileReal, bytes, text };
}

async function inspectTarget(projectRoot, projectReal, expectedTmpReal, proposalReal, targetRelative) {
  const candidate = path.resolve(projectReal, targetRelative);
  if (!isInsideRoot(projectReal, candidate)) {
    throw new Error(`--target escapes the project root: ${targetRelative}`);
  }
  if (candidate === expectedTmpReal || isInsideRoot(expectedTmpReal, candidate)) {
    throw new Error(`--target must not be inside .author-toolkit/.tmp/: ${targetRelative}`);
  }

  const segments = targetRelative.split("/");
  let current = projectRoot;
  let parentExists = true;
  for (let index = 0; index < segments.length - 1; index += 1) {
    current = path.join(current, segments[index]);
    let stats;
    try {
      stats = await lstat(current);
    } catch (error) {
      if (error.code === "ENOENT") {
        parentExists = false;
        break;
      }
      throw error;
    }
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new Error(`--target parent path must be a real non-symlink directory: ${targetRelative}`);
    }
    const dirReal = await realpath(current);
    if (!isInsideRoot(projectReal, dirReal)) {
      throw new Error(`--target escapes the project root: ${targetRelative}`);
    }
    if (dirReal === expectedTmpReal || isInsideRoot(expectedTmpReal, dirReal)) {
      throw new Error(`--target must not be inside .author-toolkit/.tmp/: ${targetRelative}`);
    }
  }

  if (!parentExists) {
    return { action: "create", inputSha256: null };
  }

  const fullPath = path.join(current, segments.at(-1));
  let stats;
  try {
    stats = await lstat(fullPath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return { action: "create", inputSha256: null };
    }
    throw error;
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new Error(`--target must be a regular non-symlink file: ${targetRelative}`);
  }
  const targetReal = await realpath(fullPath);
  if (!isInsideRoot(projectReal, targetReal)) {
    throw new Error(`--target escapes the project root: ${targetRelative}`);
  }
  if (targetReal === expectedTmpReal || isInsideRoot(expectedTmpReal, targetReal)) {
    throw new Error(`--target must not be inside .author-toolkit/.tmp/: ${targetRelative}`);
  }
  if (targetReal === proposalReal) {
    throw new Error(`--target must differ from --proposal: ${targetRelative}`);
  }
  const bytes = await readFile(targetReal);
  return { action: "modify", inputSha256: sha256(bytes) };
}

async function inspectTmpRoot(projectRoot, projectReal) {
  const toolkitDir = path.join(projectRoot, ".author-toolkit");
  const toolkitStats = await lstat(toolkitDir);
  if (toolkitStats.isSymbolicLink() || !toolkitStats.isDirectory()) {
    throw new Error(".author-toolkit must be a real non-symlink directory");
  }
  const toolkitReal = await realpath(toolkitDir);
  if (toolkitReal !== path.join(projectReal, ".author-toolkit")) {
    throw new Error(".author-toolkit escapes the project root");
  }

  const tmpPath = path.join(toolkitDir, ".tmp");
  const expectedTmpReal = path.join(projectReal, ".author-toolkit", ".tmp");
  let exists = false;
  try {
    const tmpStats = await lstat(tmpPath);
    if (tmpStats.isSymbolicLink() || !tmpStats.isDirectory()) {
      throw new Error(".author-toolkit/.tmp must be a real non-symlink directory");
    }
    const tmpReal = await realpath(tmpPath);
    if (tmpReal !== expectedTmpReal) {
      throw new Error(".author-toolkit/.tmp escapes the project root");
    }
    exists = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return { tmpPath, expectedTmpReal, exists };
}

async function validateStagedOutput(projectRoot, projectReal, tmpInfo, relativePath, label) {
  if (!validateRelativePath(relativePath).valid || relativePath.endsWith("/")) {
    throw new Error(`${label} must be a portable project-relative file path: ${relativePath}`);
  }
  const normalized = path.posix.normalize(relativePath);
  const candidate = path.resolve(projectReal, normalized);
  if (!isInsideRoot(tmpInfo.expectedTmpReal, candidate)) {
    throw new Error(`${label} must resolve strictly inside .author-toolkit/.tmp/: ${relativePath}`);
  }

  if (tmpInfo.exists) {
    const segments = path.relative(tmpInfo.expectedTmpReal, candidate).split(path.sep);
    let current = tmpInfo.tmpPath;
    let parentExists = true;
    for (let index = 0; index < segments.length - 1; index += 1) {
      current = path.join(current, segments[index]);
      let stats;
      try {
        stats = await lstat(current);
      } catch (error) {
        if (error.code === "ENOENT") {
          parentExists = false;
          break;
        }
        throw error;
      }
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new Error(`${label} parent path must be a real non-symlink directory inside .author-toolkit/.tmp/: ${relativePath}`);
      }
      const dirReal = await realpath(current);
      if (!isInsideRoot(tmpInfo.expectedTmpReal, dirReal)) {
        throw new Error(`${label} escapes .author-toolkit/.tmp/: ${relativePath}`);
      }
    }
    if (parentExists) {
      const targetPath = path.join(current, segments.at(-1));
      try {
        const stats = await lstat(targetPath);
        if (stats.isSymbolicLink() || !stats.isFile()) {
          throw new Error(`${label} must not target a symlink or directory: ${relativePath}`);
        }
        const fileReal = await realpath(targetPath);
        if (!isInsideRoot(tmpInfo.expectedTmpReal, fileReal)) {
          throw new Error(`${label} escapes .author-toolkit/.tmp/: ${relativePath}`);
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  }

  return {
    relative: normalized,
    absolute: path.resolve(projectRoot, normalized),
  };
}

async function writeTextAtomic(filePath, text) {
  const expectedHash = sha256(Buffer.from(text, "utf8"));
  const temporary = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  try {
    await writeFile(temporary, text, { encoding: "utf8", flag: "wx" });
    if (sha256(await readFile(temporary)) !== expectedHash) {
      throw new Error(`temporary staged file verification failed: ${path.basename(filePath)}`);
    }
    await rename(temporary, filePath);
    if (sha256(await readFile(filePath)) !== expectedHash) {
      throw new Error(`staged file verification failed: ${path.basename(filePath)}`);
    }
  } finally {
    await rm(temporary, { force: true });
  }
  return expectedHash;
}

export async function stageBaseline(selection) {
  const prepared = prepareStageBaseline(selection);
  if (typeof selection.manifest !== "string" || !selection.manifest) {
    throw argumentError("--manifest is required");
  }
  const manifestPath = path.resolve(selection.manifest);
  const projectRoot = projectRootFromManifest(manifestPath);
  const manifest = await readJson(manifestPath);
  if (!validateManifest(manifest).valid) {
    throw new Error("stage-baseline requires a valid v3.1 project manifest");
  }
  if (!manifest.current_scope || manifest.current_scope.status !== "confirmed") {
    throw new Error("stage-baseline requires a confirmed current_scope in the project manifest");
  }
  const scopeCurrency = await validateScopeCurrency(manifest, manifestPath);
  if (!scopeCurrency.valid) {
    throw new Error(`current scope is stale: ${details(scopeCurrency.errors)}`);
  }

  const scopeId = manifest.current_scope.scope_id;
  const projectReal = await realpath(projectRoot);
  const tmpInfo = await inspectTmpRoot(projectRoot, projectReal);

  const proposalFile = await readRegularProjectFile(projectRoot, projectReal, prepared.proposal, "proposal");
  const proposalValidation = await validateDraftBaselineWithProject(proposalFile.text, projectRoot);
  if (!proposalValidation.valid) {
    throw new Error(`proposal failed draft-baseline validation: ${details(proposalValidation.errors)}`);
  }

  const targetInfo = await inspectTarget(
    projectRoot,
    projectReal,
    tmpInfo.expectedTmpReal,
    proposalFile.fileReal,
    prepared.target,
  );

  const trackerPath = path.resolve(projectRoot, manifest.paths.audit_tracker);
  const trackerMarkdown = await readFile(trackerPath, "utf8");
  let approvalId;
  if (prepared.approvalId === undefined) {
    approvalId = allocateApprovalIds(trackerMarkdown, "EDIT", 1).next_id;
  } else {
    const parsedApprovals = parseApprovalsMarkdown(trackerMarkdown);
    if (!parsedApprovals.valid) {
      throw new Error(parsedApprovals.errors.map((error) => error.message).join("; "));
    }
    if (parsedApprovals.approvals.some((row) => row.id === prepared.approvalId)) {
      throw new Error(`approval ID already exists: ${prepared.approvalId}`);
    }
    approvalId = prepared.approvalId;
  }

  if (approvalIdTokenRegex(approvalId).test(prepared.confirmation)) {
    throw new Error(
      `--confirmation must not repeat the current approval ID (${approvalId}) because stage-baseline automatically prefixes "- <updated_at> (<approval_id>): "`,
    );
  }

  const stagedMarkdown = transformBaselineMarkdown(proposalFile.text, {
    scopeId,
    scopeFiles: manifest.current_scope.files,
    approvalId,
    confirmation: prepared.confirmation,
    updatedAt: prepared.updatedAt,
  });

  const confirmedValidation = await validateDraftBaselineWithProject(stagedMarkdown, projectRoot);
  if (!confirmedValidation.valid) {
    throw new Error(`staged confirmed draft baseline failed validation: ${details(confirmedValidation.errors)}`);
  }

  const defaultContentOut = `.author-toolkit/.tmp/${scopeId}-draft-baseline-publish.md`;
  const defaultBatchOut = `.author-toolkit/.tmp/${scopeId}-draft-baseline-batch.json`;
  const contentTarget = await validateStagedOutput(
    projectRoot,
    projectReal,
    tmpInfo,
    prepared.contentOut ?? defaultContentOut,
    "--content-out",
  );
  const batchTarget = await validateStagedOutput(
    projectRoot,
    projectReal,
    tmpInfo,
    prepared.batchOut ?? defaultBatchOut,
    "--batch-out",
  );
  const contentCandidate = path.resolve(projectReal, contentTarget.relative);
  const batchCandidate = path.resolve(projectReal, batchTarget.relative);
  for (const [staged, candidate, label] of [
    [contentTarget, contentCandidate, "--content-out"],
    [batchTarget, batchCandidate, "--batch-out"],
  ]) {
    if (
      pathsOverlap(staged.relative, prepared.proposal) ||
      candidate === proposalFile.fileReal ||
      isInsideRoot(proposalFile.fileReal, candidate) ||
      isInsideRoot(candidate, proposalFile.fileReal)
    ) {
      throw new Error(`${label} must not overwrite or overlap --proposal: ${staged.relative}`);
    }
  }
  if (
    pathsOverlap(contentTarget.relative, batchTarget.relative) ||
    contentCandidate === batchCandidate ||
    isInsideRoot(contentCandidate, batchCandidate) ||
    isInsideRoot(batchCandidate, contentCandidate)
  ) {
    throw new Error(`--content-out and --batch-out must be distinct non-overlapping paths: ${contentTarget.relative}, ${batchTarget.relative}`);
  }

  await mkdir(tmpInfo.tmpPath, { recursive: true });
  const verifiedTmpReal = await realpath(tmpInfo.tmpPath);
  if (verifiedTmpReal !== tmpInfo.expectedTmpReal) {
    throw new Error(".author-toolkit/.tmp escapes the project root");
  }

  for (const staged of [contentTarget, batchTarget]) {
    const parent = path.dirname(staged.absolute);
    await mkdir(parent, { recursive: true });
    const parentReal = await realpath(parent);
    if (parentReal !== tmpInfo.expectedTmpReal && !isInsideRoot(tmpInfo.expectedTmpReal, parentReal)) {
      throw new Error(`staged output parent escapes .author-toolkit/.tmp/: ${staged.relative}`);
    }
  }

  const outputSha256 = await writeTextAtomic(contentTarget.absolute, stagedMarkdown);
  const batch = {
    files: [
      {
        path: prepared.target,
        action: targetInfo.action,
        input_sha256: targetInfo.inputSha256,
        content_file: contentTarget.relative,
        output_sha256: outputSha256,
      },
    ],
  };
  await writeTextAtomic(batchTarget.absolute, `${JSON.stringify(batch, null, 2)}\n`);

  return {
    approval_id: approvalId,
    operation: "draft-baseline",
    scope_id: scopeId,
    proposal: prepared.proposal,
    target: prepared.target,
    action: targetInfo.action,
    input_sha256: targetInfo.inputSha256,
    output_sha256: outputSha256,
    updated_at: prepared.updatedAt,
    content_file: contentTarget.relative,
    batch_file: batchTarget.relative,
  };
}
