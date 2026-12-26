import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { revisionScope } from "./scope.mjs";
import { readJson, sha256 } from "./state-files.mjs";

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
    return { start, end: start + before.length, after };
  }).sort((a, b) => a.start - b.start);

  let offset = 0;
  let content = "";
  for (const { start, end, after } of ranges) {
    if (start < offset) throw new Error(`overlapping edits: ${file}`);
    content += original.slice(offset, start) + after;
    offset = end;
  }
  content += original.slice(offset);
  if (content === original) throw new Error(`edits leave the file unchanged: ${file}`);
  if (content.startsWith("\uFEFF") !== original.startsWith("\uFEFF")) {
    throw new Error(`edits must preserve the UTF-8 BOM: ${file}`);
  }
  return content;
}

export async function prepareEditBatch(projectRoot, scopeId, output, input) {
  if (!validateRelativePath(output).valid || !/^\.author-toolkit\/\.tmp\/[^/:]+\.json$/.test(output)) {
    throw new Error("--output must be .author-toolkit/.tmp/NAME.json");
  }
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
  await revisionScope(manifestPath, manifest, {
    scopeId, files: input.files, recordedAt: manifest.updated_at,
  }, "preflight");

  const files = [];
  for (const file of input.files) {
    const target = path.join(root, file.path);
    if (!(await lstat(target)).isFile() || await realpath(target) !== target) {
      throw new Error(`expected a regular manuscript file without symlinks: ${file.path}`);
    }
    const bytes = await readFile(target);
    if (sha256(bytes) !== file.input_sha256) throw new Error(`input hash mismatch: ${file.path}`);
    const original = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const content = replaceEdits(original, file);
    files.push({ path: file.path, action: "modify", input_sha256: file.input_sha256, content, output_sha256: sha256(content) });
  }

  const temporary = path.join(toolkit, ".tmp");
  await mkdir(temporary, { recursive: true, mode: 0o700 });
  if (!(await lstat(temporary)).isDirectory() || await realpath(temporary) !== temporary) {
    throw new Error("expected a non-symlink project .author-toolkit/.tmp directory");
  }
  await writeFile(path.join(root, output), `${JSON.stringify({ files }, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return { path: output, scope_id: scopeId, files: files.map(({ content, ...summary }) => summary) };
}
