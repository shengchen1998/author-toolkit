import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";

import { readManuscriptSource } from "./intake-inventory.mjs";
import { reportEvidenceValue } from "./markdown.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { sha256 } from "./state-files.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";

export function reportError(message) {
  const error = new Error(message);
  error.code = "ERR_REPORT_SCAFFOLD";
  return error;
}

export function resolveReportDestination(projectRoot, manifest, destination) {
  if (!validateRelativePath(destination).valid || !destination.endsWith(".md")) {
    throw reportError("--output must be a portable project-relative Markdown path");
  }
  const reportsRoot = path.resolve(projectRoot, manifest.paths.reports);
  const target = path.resolve(projectRoot, destination);
  if (path.dirname(target) !== reportsRoot && !path.dirname(target).startsWith(`${reportsRoot}${path.sep}`)) {
    throw reportError("report destination must be beneath the registered reports path");
  }
  return { reportsRoot, target };
}

export async function assertRegularFile(root, target) {
  if (!(await lstat(target)).isFile() || !isInsideRoot(await realpath(root), await realpath(target))) {
    throw new Error(`expected a regular file beneath ${root}: ${target}`);
  }
}

export function quotationMatches(source, quotation) {
  if (!/[…]|\.\.\./.test(quotation)) return source.includes(quotation);
  const fragments = quotation.split(/…|\.\.\./).filter((fragment) => fragment.length > 0);
  if (fragments.length === 0) return false;
  let offset = 0;
  for (const fragment of fragments) {
    const index = source.indexOf(fragment, offset);
    if (index === -1) return false;
    offset = index + fragment.length;
  }
  return true;
}

export async function readReviewSource(root, file, expectedHash) {
  if (!validateRelativePath(file).valid) throw new Error("expected a portable manuscript path");
  const absolute = path.resolve(root, file);
  await assertRegularFile(root, absolute);
  const manuscript = await readManuscriptSource({ absolute, path: file });
  if (manuscript.sha256 !== expectedHash) throw new Error(`manuscript changed: ${file}`);
  const text = manuscript.text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  return { text, lines: text.split("\n", manuscript.segments.length) };
}

// Cache within one inspection only. Publication and subsequent checks need a
// new reader so that a previous observation cannot authorize a later write.
export function reportInputHashes(projectRoot) {
  const hashes = new Map();
  return async (relativePath) => {
    if (!hashes.has(relativePath)) {
      if (!validateRelativePath(relativePath).valid) throw new Error("expected a portable project-relative input path");
      const file = path.resolve(projectRoot, relativePath);
      await assertRegularFile(projectRoot, file);
      hashes.set(relativePath, sha256(await readFile(file)));
    }
    return hashes.get(relativePath);
  };
}

export async function inspectReportInputs(bytes, envelope, hashInput, details) {
  const inputs = [];
  const seen = new Set();
  let matches = true;
  for (const input of envelope.inputs) {
    let actual = null;
    if (input.version_type === "sha256") {
      try {
        actual = await hashInput(input.path);
      } catch {
        // Missing or unsafe historical dependencies remain unverifiable.
      }
    }
    const match = actual === null ? null : actual === input.version.toLowerCase();
    if (!match || seen.has(input.path)) matches = false;
    seen.add(input.path);
    if (details || inputs.length < 12) inputs.push({ ...input, actual_sha256: actual, matches: match });
  }
  const findings = details ? envelope.findings : envelope.findings.slice(0, 12);
  const field = (name) => reportEvidenceValue(envelope.engine.notes, name) ?? null;
  return {
    report_id: envelope.report_id,
    sha256: sha256(bytes),
    stage: envelope.stage,
    audit: envelope.audit,
    scope_id: field("scope_id"),
    review_mode: field("review_mode"),
    subchecks: field("subchecks"),
    operation_coverage: field("operation_coverage"),
    unit: field("unit"),
    reviewer: field("reviewer"),
    finding_ids: findings.map((finding) => finding.id),
    omitted_finding_count: envelope.findings.length - findings.length,
    inputs,
    omitted_input_count: envelope.inputs.length - inputs.length,
    inputs_match: matches,
  };
}
