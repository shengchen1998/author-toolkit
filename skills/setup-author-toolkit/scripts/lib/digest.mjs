import { readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { compareArtifactFiles, filenameTime, reportTime } from "./artifact-time.mjs";
import { extractReportEnvelope } from "./markdown.mjs";
import { trackerAuditRunRows } from "./state-drift.mjs";
import { inspectProjectManifest } from "./project-inspection.mjs";
import { selectProjectReviewJobs } from "./evidence-inspection.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { splitTrackerRow, TRACKER_STATUSES } from "./tracker.mjs";
import { pendingArtifactPaths } from "./pending-artifacts.mjs";
import { validateManifest } from "./manifest.mjs";
import { validateCoverageIndex } from "./artifacts.mjs";
import { code, concise, manifestNavigationFields } from "./navigation-fields.mjs";

function section(markdownText, name) {
  const match = markdownText.match(new RegExp(`^ {0,3}## ${name}[ \\t]*$`, "m"));
  if (!match) return "";
  const remainder = markdownText.slice(match.index + match[0].length);
  return remainder.split(/^ {0,3}## /m)[0];
}

function tableRows(markdownText, name) {
  const rows = [];
  for (const line of section(markdownText, name).split("\n")) {
    if (!line.trim().startsWith("|")) {
      if (rows.length > 0) break;
      continue;
    }
    if (/^\|\s*:?-{3,}/.test(line.trim()) || /^\|\s*(?:Finding ID|Stage)\s*\|/.test(line.trim())) {
      continue;
    }
    rows.push(splitTrackerRow(line));
  }
  return rows;
}

function field(markdownText, name) {
  const prefix = `- ${name}:`;
  const line = markdownText.split("\n").find((candidate) => candidate.trim().startsWith(prefix));
  return line?.trim().slice(prefix.length).trim() || null;
}

function relativePath(value) {
  const unquoted = value?.match(/^`([^`]+)`$/)?.[1] ?? value;
  return unquoted && validateRelativePath(unquoted).valid ? unquoted : null;
}

async function latestFile(projectRoot, directory, extension, excludedPaths = new Set(), auditTimes) {
  if (!relativePath(directory)) return null;
  const contenders = [];
  let latestSecond = Number.NEGATIVE_INFINITY;
  let fallback = null;
  async function visit(relativeDirectory) {
    let entries;
    try {
      entries = await readdir(path.resolve(projectRoot, relativeDirectory), { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const relative = path.posix.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) await visit(relative);
      else if (entry.isFile() && entry.name.endsWith(extension) && !excludedPaths.has(relative)) {
        let time = filenameTime(entry.name);
        const timestamp = auditTimes?.get(relative);
        if (Number.isFinite(timestamp)) time = { timestamp, sequence: time?.sequence ?? 1 };
        if (!time) {
          const candidate = { path: relative, mtimeMs: (await stat(path.resolve(projectRoot, relative))).mtimeMs };
          if (!fallback || compareArtifactFiles(candidate, fallback) > 0) fallback = candidate;
          continue;
        }
        const second = Math.floor(time.timestamp / 1000);
        if (second < latestSecond) continue;
        if (second > latestSecond) contenders.length = 0;
        latestSecond = second;
        contenders.push({ path: relative, time });
      }
    }
  }
  await visit(directory);
  if (!contenders.length) return fallback?.path ?? null;
  if (auditTimes && contenders.length > 1) {
    const latestTime = contenders.reduce((max, file) => Math.max(max, file.time.timestamp), -Infinity);
    for (const candidate of contenders) {
      if (Number.isFinite(auditTimes.get(candidate.path)) &&
          (candidate.time.timestamp < latestTime || candidate.time.sequence > 1)) continue;
      const markdown = await readFile(path.resolve(projectRoot, candidate.path), "utf8");
      try {
        const envelope = extractReportEnvelope(markdown);
        candidate.time = reportTime({ path: candidate.path, envelope }) ?? candidate.time;
      } catch (error) {
        if (error.code !== "ERR_REPORT_ENVELOPE") throw error;
      }
    }
  }
  return contenders.reduce((latest, file) => compareArtifactFiles(file, latest) > 0 ? file : latest).path;
}

function findingCounts(tracker) {
  const counts = Object.fromEntries(TRACKER_STATUSES.map((status) => [status, 0]));
  for (const row of tableRows(tracker, "Findings")) {
    const status = row[4]?.replaceAll("`", "").toLowerCase();
    if (Object.hasOwn(counts, status)) counts[status] += 1;
  }
  return counts;
}

function fallbackReport(tracker) {
  for (const row of tableRows(tracker, "Audit runs").reverse()) {
    const report = relativePath(row[2]);
    if (report) return report;
  }
  return null;
}

async function pendingArtifacts(pending, projectRoot) {
  const artifacts = await pendingArtifactPaths(projectRoot, pending);
  const total = artifacts.length;
  if (total === 0) return "none recorded";
  const visible = artifacts.slice(0, 2).map(code).join(", ");
  const remainder = total > 2 ? `, + ${total - 2} more; see ${code(pending.artifact_index ?? ".author-toolkit/project.json")}` : "";
  return `${visible}${remainder}`;
}

function executionEvidence(execution, scopeId) {
  if (!execution) return "not evaluated; use author-project status";
  const scope = scopeId ? ` in scope ${code(scopeId)}` : " across all scopes";
  const evidence = `${execution.executed}/${execution.required} verified; ${execution.unverified_count} unverified${scope}`;
  return execution.unverified_count > 0
    ? `${evidence}; strict execution gate would fail`
    : evidence;
}

export async function renderProjectDigest({ manifest, tracker, latestReport, latestSession, sessionText = "", projectRoot = "", execution = null, coverageIndex = null, reviewJobs = [] }) {
  const counts = findingCounts(tracker);
  const report = latestReport ?? fallbackReport(tracker);
  const scope = manifest.current_scope;
  const pending = manifest.pending_action;
  const plan = relativePath(field(sessionText, "Active plan"));
  const nextAction = execution?.unverified_count > 0
    ? `withheld until execution evidence is reconciled; use the ${code("revise-draft")} host command (strict execution gate would fail)`
    : `${concise(field(sessionText, "Next action") ?? field(tracker, "Next action") ?? (latestSession ? `read ${code(latestSession)} for the recorded next action` : "none recorded"))} (recorded; strategy gates not evaluated)`;
  const coveragePath = path.posix.join(manifest.paths.reports, "coverage-index.json");
  const coverageEntries = coverageIndex && coverageIndex.scope_id === scope?.scope_id && Array.isArray(coverageIndex.entries)
    ? coverageIndex.entries.filter((entry) => entry.synthesis_report)
    : [];
  const evidenceLinks = [
    `- Coverage index: ${coverageIndex ? `${code(coveragePath)} (scope ${code(coverageIndex.scope_id)}; recorded pointers, evidence not evaluated)` : "none recorded"}`,
    ...coverageEntries.map((entry) => `- Synthesis (${code(entry.operation)}): ${code(entry.synthesis_report)} (${entry.synthesis_coverage})`),
    ...(coverageIndex && coverageEntries.length === 0 ? ["- Synthesis: none recorded for the current scope"] : []),
    `- Review jobs: ${reviewJobs.length > 0
      ? reviewJobs.map((job) => `${code(job.mode)}/${code(job.perspective)} ${code(job.path)}`).join("; ")
      : "none recorded"} (recorded pointers, evidence not evaluated)`,
  ];
  const manifestFields = manifestNavigationFields(manifest);
  const lines = [
    "# Project State",
    "",
    "> Generated navigation cache. The manifest, tracker, and current evidence remain authoritative.",
    "> Regenerate with `author-project status --digest` (`project-digest.mjs --project-root <project-root>`); do not hand-maintain this file.",
    `- Generated at: ${code(new Date().toISOString())}`,
    "- Validation at generation: passed (project validation only; not an execution gate or current-draft revision convergence claim).",
    "- Freshness: generation-time snapshot only; rerun preflight before reuse.",
    "",
    manifestFields.scope,
    `- Scope hashes: ${scope ? `${code(".author-toolkit/project.json")} -> ${code("current_scope.files")}` : "none recorded"}`,
    manifestFields.pendingAction,
    manifestFields.pendingScope,
    manifestFields.pendingReason,
    `- Pending artifacts: ${await pendingArtifacts(pending, projectRoot)}`,
    `- Findings: ${Object.entries(counts).map(([status, count]) => `${status}=${count}`).join(", ")}`,
    `- Execution evidence: ${executionEvidence(execution, scope?.scope_id)}`,
    `- Active plan: ${plan ? code(plan) : "none recorded"}`,
    `- Latest report: ${report ? code(report) : "none recorded"}`,
    `- Latest session: ${latestSession ? code(latestSession) : "none recorded"}`,
    `- Next action: ${nextAction}`,
    ...evidenceLinks,
    "",
    "## Targeted follow-up after routine `check --digest`",
    "",
    "- Manifest: use `author-project read` for the bounded manifest projection and scope hashes.",
    "- Status: use `author-project status` for recorded blockers and execution evidence.",
    "- Validation: use `author-project validate` for current hashes and missing paths.",
    "- History: unlinked registered reports and sessions are historical records; read them only as needed. Reports may remain reusable evidence.",
    `- Tracker: ${code(manifest.paths.audit_tracker)} -> ${code("## Findings")}, ${code("## Audit runs")}, ${code("## Approved decisions")}`,
    "- Read the plan, latest session, and evidence linked above only as needed for the requested operation.",
    "- Regenerate after each shared-state operation; revalidate evidence before reuse. This cache grants no approval.",
    "",
  ];
  return lines.join("\n");
}

export async function generateProjectDigest(projectRoot) {
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  let scopeId;
  try {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (validateManifest(manifest).valid) scopeId = manifest.current_scope?.scope_id;
  } catch {}
  const validation = await inspectProjectManifest(manifestPath, { scopeId });
  if (!validation.valid) {
    const details = validation.checks
      .filter((check) => !check.valid)
      .flatMap((check) => check.errors.map((error) => `${check.path}: ${error.instancePath || "/"} ${error.message}`))
      .join("; ");
    throw new Error(`Cannot generate digest: project validation failed. ${details}`);
  }
  const { manifest } = validation;
  const tracker = await readFile(path.resolve(projectRoot, manifest.paths.audit_tracker), "utf8");
  const digest = await prepareProjectDigest(projectRoot, validation, tracker);
  return publishProjectDigest(projectRoot, digest);
}

// A finding batch changes no approval or execution records. Render against its
// validated candidate tracker before publishing any project files.
export async function prepareProjectDigest(projectRoot, validation, tracker) {
  const { manifest } = validation;
  const reviewBriefPath = path.posix.join(manifest.paths.reports, "review_brief.md");
  const coveragePath = path.posix.join(manifest.paths.reports, "coverage-index.json");
  const auditTimes = new Map(trackerAuditRunRows(tracker).map((row) => [row.report, Date.parse(row.runAt)]));
  const [latestReport, latestSession, coverageIndex, reviewJobs] = await Promise.all([
    latestFile(projectRoot, manifest.paths.reports, ".md", new Set([reviewBriefPath]), auditTimes),
    latestFile(projectRoot, manifest.paths.sessions, ".md"),
    readFile(path.resolve(projectRoot, coveragePath), "utf8")
      .then((text) => {
        const index = JSON.parse(text);
        const validation = validateCoverageIndex(index);
        if (!validation.valid) throw new Error("recorded coverage index failed its schema and identity checks");
        return index;
      })
      .catch((error) => {
        if (error.code === "ENOENT") return null;
        throw new Error(`Cannot generate digest from the recorded coverage index: ${error.message}`);
      }),
    manifest.current_scope ? selectProjectReviewJobs(projectRoot, manifest, manifest.current_scope.scope_id) : [],
  ]);
  const digest = await renderProjectDigest({
    manifest,
    tracker,
    execution: validation.checks.find((check) => check.path === "executions")?.summary,
    latestReport,
    latestSession,
    sessionText: latestSession ? await readFile(path.resolve(projectRoot, latestSession), "utf8") : "",
    projectRoot,
    coverageIndex,
    reviewJobs,
  });
  if (digest.trimEnd().split("\n").length > 50) throw new Error("Project digest exceeds 50 lines");
  return digest;
}

export async function publishProjectDigest(projectRoot, digest) {
  const destination = path.join(projectRoot, "PROJECT_STATE.md");
  const temporary = path.join(projectRoot, `.PROJECT_STATE.${process.pid}.tmp`);
  try {
    await writeFile(temporary, digest, { encoding: "utf8", flag: "wx" });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  return { path: destination, content: digest };
}
