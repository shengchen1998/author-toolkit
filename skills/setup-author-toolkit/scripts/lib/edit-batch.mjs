import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { revisionScope } from "./scope.mjs";
import { readJson, sha256 } from "./state-files.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";

function requireFields(value, fields) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || !fields.every((field) => Object.hasOwn(value, field))) {
    throw new Error(`expected exactly these fields: ${fields.join(", ")}`);
  }
}

function replaceEdits(original, { path: file, edits }) {
  const ranges = edits.map((edit, index) => {
    requireFields(edit, ["before", "after"]);
    const { before, after } = edit;
    const label = `${file} edit ${index + 1}`;
    if (typeof before !== "string" || !before || !before.isWellFormed() ||
        typeof after !== "string" || !after.isWellFormed() || before === after) {
      throw new Error(`${label} requires a nonempty before and different after, both valid Unicode strings`);
    }
    const start = original.indexOf(before);
    if (start < 0 || original.indexOf(before, start + 1) !== -1) {
      throw new Error(`${label} must match exactly once in the original`);
    }
    return { edit: index + 1, start, end: start + before.length, after };
  }).sort((a, b) => a.start - b.start);

  let offset = 0;
  let content = "";
  for (const range of ranges) {
    if (range.start < offset) throw new Error(`overlapping edits: ${file}`);
    content += original.slice(offset, range.start);
    range.outputStart = content.length;
    content += range.after;
    offset = range.end;
  }
  content += original.slice(offset);
  if (content === original) throw new Error(`edits leave the file unchanged: ${file}`);
  if (content.startsWith("\uFEFF") !== original.startsWith("\uFEFF")) {
    throw new Error(`edits must preserve the UTF-8 BOM: ${file}`);
  }
  return { content, ranges };
}

function excerpt(text, start, end, context) {
  const left = Array.from(text.slice(Math.max(0, start - 2 * context), start)).slice(-context);
  const change = Array.from(text.slice(start, end));
  const truncated = change.length > 2000;
  const right = truncated ? [] : Array.from(text.slice(end, end + 2 * context)).slice(0, context);
  return {
    text: left.join("") + change.slice(0, 2000).join("") + right.join(""),
    offset: left.length, length: change.length, truncated,
  };
}

function previewEdits(original, content, ranges, context) {
  let line = 1;
  let column = 1;
  let cursor = 0;
  return ranges.map(({ edit, start, end, outputStart, after }) => {
    for (const point of original.slice(cursor, start)) {
      cursor += point.length;
      if (point === "\n" || (point === "\r" && original[cursor] !== "\n")) {
        line++;
        column = 1;
      } else {
        column++;
      }
    }
    return {
      edit, line, column,
      before: excerpt(original, start, end, context),
      after: excerpt(content, outputStart, outputStart + after.length, context),
    };
  });
}

function validateFiles(input) {
  requireFields(input, ["files"]);
  if (!Array.isArray(input.files) || !input.files.length) throw new Error("expected a nonempty files array");
  const paths = new Set();
  for (const file of input.files) {
    requireFields(file, ["path", "input_sha256", "edits"]);
    if (!validateRelativePath(file.path).valid || typeof file.input_sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(file.input_sha256) || !Array.isArray(file.edits) || !file.edits.length) {
      throw new Error("each file requires a portable path, input_sha256 and nonempty edits array");
    }
    if (paths.has(file.path)) throw new Error(`duplicate path: ${file.path}`);
    paths.add(file.path);
  }
  return input.files;
}

function* sessionLines(text, note) {
  let indent = 0;
  let childList = false;
  let fence;
  for (const line of text.split(/\r\n?|\n/)) {
    if (/^[ \t]*$/.test(line)) continue;
    const [, spaces, marker, info] = line.match(/^([ \t]*)(`{3,}|~{3,})(.*)$/s) ?? [];
    if (spaces?.includes("\t")) throw new Error(`ambiguous fence indentation in ${note}`);
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && /^[ \t]*$/.test(info)) {
        if (spaces.length < indent) throw new Error(`dedented session fence in ${note}`);
        if (spaces.length <= indent + 3) fence = null;
      }
      continue;
    }
    if (!line.startsWith("  ")) indent = line.startsWith("- ") ? 2 : 0;
    if (!line.startsWith("    ")) childList = /^  (?:[-+*]|\d+[.)])[ \t]/.test(line);
    if (/^[ \t]*<(?:!--|(?:pre|code|details)\b)/i.test(line)) throw new Error(`unsupported HTML block in ${note}`);
    if (marker && !(marker[0] === "`" && info.includes("`"))) {
      if (childList || spaces.length > indent + 3) throw new Error(`ambiguous fence indentation in ${note}`);
      fence = marker;
    }
    if (/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+(?:`{3,}|~{3,})/.test(line)) {
      throw new Error(`unsupported session fence on a list marker in ${note}`);
    }
    yield line;
  }
  if (fence) throw new Error(`unclosed session fence in ${note}`);
}

async function readCandidates(root, sessions, note, operation) {
  const name = path.posix.basename(note);
  const target = path.join(root, note);
  if (!validateRelativePath(note).valid || !note.isWellFormed() || !isInsideRoot(root, path.dirname(target)) ||
      path.posix.join(sessions, name) !== note || !/^\d{4}-\d\d-\d\dT\d{6}Z(?:-\d{3,})?_[a-z-]+\.md$/.test(name) ||
      !name.endsWith(`_${operation}.md`)) {
    throw new Error(`expected a ${operation} note directly under registered sessions: ${note}`);
  }
  const stats = await lstat(target);
  if (!stats.isFile() || stats.nlink !== 1 || await realpath(target) !== target) {
    throw new Error(`expected a regular session note without links: ${note}`);
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(target));
  const items = new Map();
  const operations = [];
  let workFields = 0;
  let inWork = false;
  for (const line of sessionLines(text, note)) {
    if (!line.startsWith("  ")) {
      inWork = line.startsWith("- Work performed:");
      if (inWork) workFields++;
      if (line.startsWith("- Operation:")) operations.push(line.slice("- Operation:".length).trim());
    }
    if (!inWork) continue;
    const match = line.match(/^  - Candidate (C[1-9]\d*) (.*)$/s);
    if (!match) continue;
    const [, id, raw] = match;
    if (items.has(id)) throw new Error(`duplicate candidate: ${note}#${id}`);
    items.set(id, raw);
  }
  if (operations.length !== 1 || operations[0] !== operation) throw new Error(`expected one matching Operation in ${note}`);
  if (workFields !== 1) throw new Error(`expected one Work performed field in ${note}`);
  return items;
}

function candidateFiles(item, scopeId, ref) {
  requireFields(item, ["scope_id", "files"]);
  if (item.scope_id !== scopeId) throw new Error(`candidate scope mismatch: ${ref}`);
  return validateFiles({ files: item.files });
}

async function resolveFiles(root, sessions, scopeId, input) {
  if (!input || !Object.hasOwn(input, "candidates")) return validateFiles(input);
  requireFields(input, ["operation", "candidates"]);
  const { operation, candidates } = input;
  if (!["chapter-revision", "prose", "ai-cleanup"].includes(operation) || !Array.isArray(candidates) || !candidates.length) {
    throw new Error("expected a revision operation and nonempty candidates array");
  }
  const notes = new Map();
  const selected = new Set();
  const files = new Map();
  for (const ref of candidates) {
    const match = typeof ref === "string" && ref.match(/^(.+)#(C[1-9]\d*)$/);
    if (!match) throw new Error("expected a session_note.path#C<number> reference");
    const [, note, id] = match;
    if (selected.has(id)) throw new Error(`duplicate candidate selection: ${id}`);
    selected.add(id);
    if (!notes.has(note)) notes.set(note, await readCandidates(root, sessions, note, operation));
    const raw = notes.get(note).get(id);
    if (raw === undefined) throw new Error(`missing literal candidate: ${ref}`);
    for (const file of candidateFiles(JSON.parse(raw), scopeId, ref)) {
      const prior = files.get(file.path);
      if (!prior) files.set(file.path, file);
      else if (prior.input_sha256 !== file.input_sha256) throw new Error(`conflicting input versions: ${file.path}`);
      else prior.edits.push(...file.edits);
    }
  }
  return [...files.values()];
}

async function assembleEdits(projectRoot, scopeId, input, context) {
  const root = await realpath(projectRoot);
  const toolkit = path.join(root, ".author-toolkit");
  const manifestPath = path.join(toolkit, "project.json");
  if (!(await lstat(toolkit)).isDirectory() || !(await lstat(manifestPath)).isFile()) {
    throw new Error("expected a regular project manifest without symlinks");
  }
  const manifest = await readJson(manifestPath);
  if (!validateManifest(manifest).valid) throw new Error("expected a valid v3.1 project manifest");
  const manuscriptRoot = path.resolve(root, manifest.manuscript_root);
  if (await realpath(manuscriptRoot) !== manuscriptRoot) throw new Error("manuscript root must not traverse symlinks");
  const sources = context !== undefined && input && Object.hasOwn(input, "scope_id")
    ? candidateFiles(input, scopeId, "--preview")
    : await resolveFiles(root, manifest.paths.sessions, scopeId, input);
  await revisionScope(manifestPath, manifest, {
    scopeId, files: sources, recordedAt: manifest.updated_at,
  }, "preflight");

  const files = [];
  for (const file of sources) {
    const target = path.join(root, file.path);
    if (!(await lstat(target)).isFile() || await realpath(target) !== target) {
      throw new Error(`expected a regular manuscript file without symlinks: ${file.path}`);
    }
    const bytes = await readFile(target);
    if (sha256(bytes) !== file.input_sha256) throw new Error(`input hash mismatch: ${file.path}`);
    const original = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const { content, ranges } = replaceEdits(original, file);
    const summary = { path: file.path, action: "modify", input_sha256: file.input_sha256, output_sha256: sha256(content) };
    files.push(context === undefined ? { ...summary, content }
      : { ...summary, edits: previewEdits(original, content, ranges, context) });
  }
  return { root, files };
}

export async function previewEditBatch(projectRoot, scopeId, input, context = 120) {
  if (!Number.isInteger(context) || context < 0 || context > 2000) {
    throw new Error("--context must be an integer from 0 to 2000");
  }
  const { files } = await assembleEdits(projectRoot, scopeId, input, context);
  return { scope_id: scopeId, files };
}

export async function prepareEditBatch(projectRoot, scopeId, output, input) {
  if (!validateRelativePath(output).valid || !/^\.author-toolkit\/\.tmp\/[^/:]+\.json$/.test(output)) {
    throw new Error("--output must be .author-toolkit/.tmp/NAME.json");
  }
  const { root, files } = await assembleEdits(projectRoot, scopeId, input);
  const temporary = path.join(root, ".author-toolkit", ".tmp");
  await mkdir(temporary, { recursive: true, mode: 0o700 });
  if (!(await lstat(temporary)).isDirectory() || await realpath(temporary) !== temporary) {
    throw new Error("expected a non-symlink project .author-toolkit/.tmp directory");
  }
  await writeFile(path.join(root, output), `${JSON.stringify({ files }, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return { path: output, scope_id: scopeId, files: files.map(({ content, ...summary }) => summary) };
}
