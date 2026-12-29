import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { inspectReviewDraft } from "./review-reconciliation.mjs";
import { parseJson, sha256 } from "./state-files.mjs";

function decodeDraft(bytes) {
  return parseJson(new TextDecoder("utf8", { fatal: true }).decode(bytes), "--review-draft");
}

export async function stageReviewDraft(projectRoot, bytes) {
  const identity = inspectReviewDraft(decodeDraft(bytes));
  const root = await realpath(projectRoot);
  const toolkit = path.join(root, ".author-toolkit");
  const temporary = path.join(toolkit, ".tmp");
  if (!(await lstat(toolkit)).isDirectory()) throw new Error("expected a non-symlink .author-toolkit directory");
  await mkdir(temporary, { recursive: true, mode: 0o700 });
  if (!(await lstat(temporary)).isDirectory() || await realpath(temporary) !== temporary) {
    throw new Error("expected a non-symlink project .author-toolkit/.tmp directory");
  }

  // Job and unit IDs stay in the draft. Each attempt gets unrelated, portable filenames.
  const prefix = `.author-toolkit/.tmp/review-${randomUUID()}`;
  const file = `${prefix}.draft.json`;
  await writeFile(path.join(root, file), bytes, { flag: "wx", mode: 0o600 });
  return {
    ...identity, path: file, sha256: sha256(bytes),
    body_path: `${prefix}.md`, envelope_path: `${prefix}.json`, dispositions_path: `${prefix}.dispositions.json`,
  };
}

export function verifyReviewDraft(bytes, expectedHash, expectedCount) {
  const hash = sha256(bytes);
  if (hash !== expectedHash) throw new Error("--review-draft-sha256 must match the reviewer's original bytes");
  const draft = decodeDraft(bytes);
  if (!Array.isArray(draft?.findings) || draft.findings.length !== expectedCount) {
    throw new Error("--review-draft-count must match the reviewer's explicit findings array");
  }
  return { draft, evidence: { sha256: hash, finding_count: expectedCount } };
}
