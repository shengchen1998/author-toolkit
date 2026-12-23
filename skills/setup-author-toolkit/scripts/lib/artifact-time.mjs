import { readdir } from "node:fs/promises";
import path from "node:path";

export function compactUtcTimestamp(timestamp, field) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) throw new Error(`invalid ${field} timestamp: ${timestamp}`);
  return date.toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "");
}

export async function nextArtifactSuffix({ directory, stamp, reportIds = [], idBase }) {
  let last = 0;
  if (directory) {
    const names = await readdir(directory).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const name of names) {
      if (!name.startsWith(stamp)) continue;
      const match = name.slice(stamp.length).match(/^(?:-(\d+))?_[a-z-]+\.md$/i);
      if (match) last = Math.max(last, Number(match[1] ?? 1));
    }
  }
  for (const id of reportIds) {
    if (typeof id !== "string" || !id.startsWith(idBase)) continue;
    const match = id.slice(idBase.length).match(/^(?:-(\d+))?$/);
    if (match) last = Math.max(last, Number(match[1] ?? 1));
  }
  if (!Number.isSafeInteger(last + 1)) throw new Error("artifact sequence exhausted");
  return last ? `-${String(last + 1).padStart(3, "0")}` : "";
}

export function filenameTime(file) {
  const match = path.basename(file).match(/^(\d{4}-\d{2}-\d{2})(?:[_T](\d{2}):?(\d{2}):?(\d{2})Z?(?:-(\d+))?)?(?:_|\.)/);
  if (!match) return null;
  const time = match[2] ? `${match[2]}:${match[3]}:${match[4]}` : "00:00:00";
  const timestamp = Date.parse(`${match[1]}T${time}Z`);
  return Number.isFinite(timestamp) ? { timestamp, sequence: Number(match[5] ?? 1) } : null;
}

function comparePaths(left, right) {
  return left.path > right.path ? 1 : left.path < right.path ? -1 : 0;
}

export function compareArtifactFiles(left, right) {
  const leftTime = left.time?.timestamp ?? left.mtimeMs;
  const rightTime = right.time?.timestamp ?? right.mtimeMs;
  return leftTime - rightTime || (left.time?.sequence ?? 1) - (right.time?.sequence ?? 1) || comparePaths(left, right);
}

export function reportTime({ envelope, path }) {
  const timestamp = Date.parse(envelope?.created_at);
  if (!Number.isFinite(timestamp)) return filenameTime(path);
  const match = String(envelope.report_id).match(/-\d{8}T\d{6}Z-(\d+)$/);
  return { timestamp, sequence: match ? Number(match[1]) : filenameTime(path)?.sequence ?? 1 };
}

export function compareReports(left, right) {
  return compareArtifactFiles({ path: left.path, time: reportTime(left) }, { path: right.path, time: reportTime(right) });
}

export function timestampWarnings(timestamp, field) {
  return Date.parse(timestamp) > Date.now() + 5 * 60_000
    ? [{ field, message: `${field} is more than 5 minutes in the future; check the clock and omit explicit timestamps for automatic naming.` }]
    : [];
}
