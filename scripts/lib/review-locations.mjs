import { quotationMatches, readReviewSource } from "./report-inputs.mjs";

// Reserve one unambiguous spelling for literal manuscript citations. Prose,
// historical discussion and the generated reconciliation trace are not parsed.
export function reviewCitations(body = "") {
  const citations = [];
  const pattern = /`([^`\r\n]+):(\d+)(?:-(\d+))?`[ \t]*「([^」\r\n]*)」/g;
  for (const [index, text] of body.split(/\r?\n/).entries()) {
    for (const [, file, start, end = start, quote] of text.matchAll(pattern)) {
      citations.push({ id: `body line ${index + 1}`, location: { file, line: Number(start), end_line: Number(end), quote } });
    }
  }
  return citations;
}

export function requireReviewQuote({ id, location }) {
  if ((location.line !== undefined || location.quote !== undefined) &&
      !location.quote?.replace(/…|\.\.\./g, "").trim()) {
    throw new Error(`${id}: supply a nonblank location.quote from ${location.file}`);
  }
}

function uniqueLine(lines, ranges, quote) {
  let match;
  for (const { start, end } of ranges) {
    for (let line = start; line <= end; line++) {
      if (!quotationMatches(lines[line - 1], quote)) continue;
      if (match !== undefined) return;
      match = line;
    }
  }
  return match;
}

// Staging and synthesis use the same boundaries. Adjacent chunks can form one
// passage, but two request ranges separated by a gap cannot.
export async function checkReviewLocations(root, findings, sources, { manuscripts = new Map(), suggest = false } = {}) {
  const mismatches = [];
  for (const finding of findings) {
    const { id, location } = finding;
    const { file, line, end_line: end = line } = location;
    const assigned = sources.filter((source) => source.path === file);
    if (!assigned.length) throw new Error(`${id}: ${file} lies outside the assigned source ranges`);
    requireReviewQuote(finding);
    if (!manuscripts.has(file)) manuscripts.set(file, await readReviewSource(root, file, assigned[0].sha256));
    if (!location.quote) continue;
    const { lines } = manuscripts.get(file);
    const ranges = [];
    for (const { line_start: start = 1, line_end: last = lines.length } of assigned) {
      if (last > lines.length) throw new Error(`${id}: invalid assigned source ranges for ${file}`);
      if (ranges.at(-1)?.end === start - 1) ranges.at(-1).end = last;
      else ranges.push({ start, end: last });
    }
    const quote = location.quote.replaceAll("\r\n", "\n");
    const selected = line === undefined ? ranges : [{ start: line, end }];
    const label = line === undefined ? file : `${file}:${line}${end === line ? "" : `-${end}`}`;
    const inRange = line === undefined || (end >= line && ranges.some((r) => line >= r.start && end <= r.end));
    if (inRange && selected.some((r) => quotationMatches(lines.slice(r.start - 1, r.end).join("\n"), quote))) continue;
    const hint = suggest && line !== undefined && line === end ? uniqueLine(lines, ranges, quote) : undefined;
    const reason = inRange ? "quotation does not match the assigned source ranges" : "invalid location outside the assigned source ranges";
    mismatches.push(`${id}: ${label}: ${reason}` + (hint ? `; check ${file}:${hint} and resubmit` : ""));
    if (!suggest || mismatches.length === 12) break;
  }
  if (mismatches.length) throw new Error(mismatches.join("\n"));
  return manuscripts;
}
