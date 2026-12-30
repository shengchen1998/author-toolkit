import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  readReportFindings,
  reportFindingIdentities,
  upsertTrackerAuditRuns,
  upsertTrackerFindings,
} from "./findings.mjs";
import { validateManifest } from "./manifest.mjs";
import { projectRootFromManifest } from "./project-files.mjs";
import { resolveProjectInput } from "./state-files.mjs";
import { injectTestFailure } from "./test-hooks.mjs";
import { validateTrackerFindingIds, validateTrackerV3Markdown } from "./tracker.mjs";
import { withProjectWriteLock } from "./write-lock.mjs";

export async function recordFindings(selection, manifest, { locked = false, lockedHistory } = {}) {
  const manifestPath = path.resolve(selection.manifest);
  const projectRoot = projectRootFromManifest(manifestPath);
  const resolvedReports = (selection.reports ?? []).map((report) =>
    resolveProjectInput(projectRoot, report),
  );
  if (resolvedReports.length === 0) {
    throw new Error("recordFindings requires at least one report");
  }
  const execute = async () => {
    const recordedManifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (
      !validateManifest(recordedManifest).valid ||
      JSON.stringify(recordedManifest) !== JSON.stringify(manifest)
    ) {
      throw new Error("project manifest changed before finding recording; reread it before retrying");
    }
    const trackerPath = path.resolve(projectRoot, recordedManifest.paths.audit_tracker);
    const tracker = await readFile(trackerPath, "utf8");
    const trackerValidation = validateTrackerFindingIds(tracker);
    if (!trackerValidation.valid) {
      throw new Error(trackerValidation.errors.map((error) => error.message).join("; "));
    }
    const history = locked && lockedHistory !== undefined
      ? lockedHistory
      : await reportFindingIdentities(projectRoot, recordedManifest.paths.reports);
    const bounded = recordedManifest.evidence_retention?.mode === "bounded";
    const reportsRoot = path.resolve(projectRoot, recordedManifest.paths.reports);
    const reports = [];
    for (const file of resolvedReports) {
      const report = await readReportFindings(file, projectRoot);
      if (path.dirname(file) !== reportsRoot && !path.dirname(file).startsWith(`${reportsRoot}${path.sep}`)) {
        throw new Error(`report must be beneath registered reports path: ${report.path}`);
      }
      reports.push(report);
    }

    const findings = upsertTrackerFindings(tracker, reports, history, { bounded });
    const auditRuns = upsertTrackerAuditRuns(findings.markdown, reports);
    const validation = await validateTrackerV3Markdown(auditRuns.markdown, projectRoot);
    if (!validation.valid) {
      throw new Error(validation.errors.map((error) => error.message).join("; "));
    }
    const temporary = `${trackerPath}.${process.pid}.tmp`;
    try {
      await writeFile(temporary, auditRuns.markdown, "utf8");
      if (await readFile(temporary, "utf8") !== auditRuns.markdown) {
        throw new Error("temporary tracker verification failed");
      }
      await rename(temporary, trackerPath);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    try {
      injectTestFailure("record-findings-verification");
      if (await readFile(trackerPath, "utf8") !== auditRuns.markdown) {
        throw new Error("published tracker verification failed");
      }
    } catch (error) {
      // The tracker may already reference this report. Keep both for recovery.
      throw Object.assign(new Error(`tracker replaced, verify registration before retrying: ${error.message}`),
        { code: "ERR_TRACKER_COMMITTED", cause: error });
    }
    return {
      inserted: findings.inserted,
      updated: findings.updated,
      audit_runs: { inserted: auditRuns.inserted, updated: auditRuns.updated },
    };
  };
  return locked ? execute() : withProjectWriteLock(manifestPath, manifest, execute);
}
