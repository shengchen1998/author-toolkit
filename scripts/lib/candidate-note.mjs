import path from "node:path";

import { inspectExecutionReceipts } from "./execution-receipts.mjs";
import { readRevisionPlan, verifyRevisionPlan } from "./revision-plan.mjs";
import { parseJson, readJson } from "./state-files.mjs";
import { isInsideRoot } from "./tmp-cleanup.mjs";

const fields = new Set([
  "work_performed", "candidates", "author_decisions", "stale_propagation", "open_questions", "active_plan", "prior_edit",
]);

function singleLine(value, label) {
  if (typeof value !== "string" || !value.trim() || !value.isWellFormed() || /[\0\r\n\u0085\u2028\u2029]/.test(value)) {
    throw new Error(`${label} requires a nonempty single line`);
  }
}

async function priorReceipt(root, manifestPath, manifest, scopeId, id) {
  const index = await readJson(path.join(root, manifest.paths.backups, "index.json"));
  const receipt = index.executions?.find((item) => item?.approval_id === id);
  if (receipt?.scope_id !== scopeId || !receipt?.evidence?.path) {
    throw new Error(`prior_edit requires a receipt with preserved evidence in this scope: ${id}`);
  }
  const result = await inspectExecutionReceipts(manifest, manifestPath, { scopeId, expectedReceipt: receipt });
  if (!result.valid) throw new Error(`cannot verify prior_edit: ${result.errors[0].message}`);
  singleLine(receipt.approval_id, "approval ID");
  singleLine(receipt.operation, "receipt operation");
  for (const backup of receipt.backup_ids) singleLine(backup, "backup ID");
  return receipt;
}

// The caller holds the project write lock. Only new artifact references belong
// in this note. Inherited paths stay in the complete pending artifact list.
export async function prepareCandidateNote(root, manifestPath, manifest, values, text) {
  const note = parseJson(text, "--session-note-json");
  if (!note || typeof note !== "object" || Array.isArray(note)) throw new Error("--session-note-json requires an object");
  if (!Object.hasOwn(note, "work_performed")) throw new Error("work_performed is required");
  for (const [name, value] of Object.entries(note)) {
    if (!fields.has(name)) throw new Error(`unknown session note field: ${name}`);
    if (name !== "candidates") singleLine(value, name);
  }
  singleLine(values.reason, "--reason");
  const items = note.candidates;
  if (!items || typeof items !== "object" || Array.isArray(items) || !Object.keys(items).length) {
    throw new Error("candidates requires a nonempty object keyed by C<number>");
  }
  const awaitingCandidates = Object.keys(items);
  const lines = awaitingCandidates.map((id) => {
    if (!/^C[1-9]\d*$/.test(id)) throw new Error(`expected a bare candidate ID: ${id}`);
    const json = JSON.stringify(items[id]).replace(/[\u0085\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
    return `  - Candidate ${id} ${json}`;
  });

  const artifacts = new Set(values.artifacts);
  if (note.active_plan) {
    const plan = note.active_plan;
    if (plan.trim() !== plan) throw new Error("active_plan cannot have surrounding whitespace");
    await verifyRevisionPlan(root, await readRevisionPlan(root, plan), { plan });
    artifacts.add(plan);
  }
  const prior = note.prior_edit
    ? await priorReceipt(root, manifestPath, manifest, values.scope_id, note.prior_edit)
    : null;
  if (prior) artifacts.add(prior.evidence.path);
  const reports = [];
  const other = [];
  for (const file of artifacts) {
    singleLine(file, "artifact");
    const report = file.endsWith(".md") && isInsideRoot(path.join(root, manifest.paths.reports), path.resolve(root, file));
    (report ? reports : other).push(file);
  }

  const sessionNoteContent = [
    `# Session Note: ${values.operation}`, "",
    `- Operation: ${values.operation}`,
    `- Active plan: ${note.active_plan ?? "none"}`,
    `- Work performed: ${note.work_performed}`,
    ...(prior ? [`  - Execution receipt: ${prior.approval_id} (${prior.operation}) ${prior.evidence.path}`] : []),
    ...lines,
    `- Author decisions: ${note.author_decisions ?? "none"}`,
    "- Artifacts:",
    `  - Reports: ${reports.join(", ") || "none"}`,
    `  - Backups: ${prior?.backup_ids.join(", ") || "none"}`,
    `  - Other: ${other.join(", ") || "none"}`,
    `- Open questions: ${note.open_questions ?? "none"}`,
    `- Stale propagation: ${note.stale_propagation ?? "none"}`,
    `- Next action: ${values.reason}`, "",
  ].join("\n");
  return { sessionNoteContent, awaitingCandidates, artifacts: [...artifacts] };
}
