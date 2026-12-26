import { readFile } from "node:fs/promises";
import path from "node:path";

import { validateManifest } from "./manifest.mjs";
import { validateScopeCurrency } from "./project-files.mjs";
import { validateRelativePath } from "./schemas.mjs";
import { cleanTrackerCell, splitTrackerRow } from "./tracker.mjs";

const ID_PATTERN = /^O-\d{3,}$/;
const OBSERVED = "Observed in the text";
const INFERRED = "Inferred from the text";
const UNKNOWN = "Unknown or unwritten";
const REVIEW = "Source-fidelity review";
const CONFIRMATION_HISTORY = "Author confirmation and revision history";
const HEADER_STATUSES = new Set(["proposed", "confirmed", "derived"]);
const HEADER_FIELD_KEYS = new Map([
  ["Status", "status"],
  ["Scope ID", "scopeId"],
  ["Input versions", "inputVersions"],
  ["Updated at", "updatedAt"],
]);
const DISPOSITIONS = new Set([
  "keep",
  "revise",
  `move to ${INFERRED}`,
  `move to ${UNKNOWN}`,
]);
const REVIEW_HEADINGS = [
  "Assertion ID",
  "Drafted observed assertion",
  "Manuscript path and line or short passage, or no direct support",
  "Disposition",
  "Resulting statement or destination",
];
const INFERRED_HEADINGS = [
  "Moved assertion ID",
  "Interpretation",
  "Evidence paths",
  "Alternative or uncertainty",
  "Author decision",
];
const UNKNOWN_HEADINGS = [
  "Moved assertion ID",
  "Topic",
  "Current status",
  "Effect on current-text diagnosis",
];
const OBSERVED_SUBSECTIONS = [
  "Premise and current conflict",
  "Principal characters and current choices",
  "Stated feelings and observed shifts",
  "World facts and timeline constraints",
  "Chapter order and manuscript events",
];
const LEGACY_OBSERVED_SUBSECTIONS = new Map([
  ["Stated feelings and observed shifts", "Current arc trends"],
  ["Chapter order and manuscript events", "Chapter order and current turning points"],
]);

function baselineError(instancePath, message) {
  return { instancePath, keyword: "draft-baseline", message, params: {} };
}

function baselineWarning(instancePath, message) {
  return { instancePath, keyword: "draft-baseline-warning", message, params: {} };
}

function locatedSection(lines, heading, errors) {
  const starts = lines.flatMap((line, index) => line === `## ${heading}` ? [index] : []);
  if (starts.length !== 1) {
    errors.push(baselineError(`/${heading}`, `expected exactly one ## ${heading} heading; found ${starts.length}`));
    return { lines: [], start: 0 };
  }
  const end = lines.findIndex((line, index) => index > starts[0] && /^## /.test(line));
  return {
    lines: lines.slice(starts[0] + 1, end === -1 ? lines.length : end),
    start: starts[0] + 1,
  };
}

function section(lines, heading, errors) {
  return locatedSection(lines, heading, errors).lines;
}

function isTableSeparator(line, columns) {
  const cells = splitTrackerRow(line ?? "");
  return cells?.length === columns && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function table(lines, heading, headings, errors, aliases = []) {
  const acceptedHeadings = [headings, ...aliases];
  const tableIndex = lines.findIndex((line) => {
    const cells = splitTrackerRow(line);
    return acceptedHeadings.some((candidate) => (
      cells?.length === candidate.length && cells.every((cell, index) => cell === candidate[index])
    ));
  });
  if (tableIndex === -1 || !isTableSeparator(lines[tableIndex + 1], headings.length)) {
    errors.push(baselineError(`/${heading}`, `expected the ${headings.join(", ")} table`));
    return { rows: [], end: lines.length };
  }
  const rows = [];
  const firstRow = tableIndex + 2;
  let end = firstRow;
  for (; end < lines.length && lines[end].trim(); end += 1) {
    const index = end - firstRow;
    const cells = splitTrackerRow(lines[end]);
    if (!cells || cells.length !== headings.length) {
      errors.push(baselineError(`/${heading}/${index}`, `row must have ${headings.length} columns`));
      continue;
    }
    rows.push({ cells, index, lineIndex: end });
  }
  return { rows, end };
}

function isIndependentTableSeparator(line = "", columns) {
  const cells = line.trim().replace(/^\||\|$/g, "").split("|");
  return cells.length === columns && cells.every((cell) => /^:?-+:?$/.test(cell.trim()));
}

function interruptedReviewIds({ lines, start }, end, errors) {
  const ids = new Set();
  let cursor = end;
  while (cursor < lines.length && !lines[cursor].trim()) {
    const gap = cursor;
    while (cursor < lines.length && !lines[cursor].trim()) cursor += 1;
    const firstRow = cursor;
    while (cursor < lines.length) {
      const cells = splitTrackerRow(lines[cursor]);
      if (cells?.length !== REVIEW_HEADINGS.length) break;
      const id = cleanTrackerCell(cells[0]);
      if (!ID_PATTERN.test(id) || !DISPOSITIONS.has(cleanTrackerCell(cells[3]))) break;
      if (cursor === firstRow && isIndependentTableSeparator(lines[cursor + 1], cells.length)) break;
      ids.add(id);
      cursor += 1;
    }
    const count = cursor - firstRow;
    if (!count) break;
    const blanks = firstRow - gap;
    errors.push(baselineError(
      `/${REVIEW}`,
      `baseline line ${start + gap + 1}: ${REVIEW} table interrupted. Remove ${blanks} blank line${blanks === 1 ? "" : "s"} before ${count} review row${count === 1 ? "" : "s"} starting at line ${start + firstRow + 1}.`,
    ));
  }
  return ids;
}

function registerLocation(locations, id, heading, index, errors, duplicateHint = "", assertion = null, extra = {}) {
  if (locations.has(id)) {
    errors.push(baselineError(`/${heading}/${index}/id`, `duplicate final assertion ID: ${id}${duplicateHint}`));
    return;
  }
  locations.set(id, { heading, index, assertion, ...extra });
}

function observedSubsections(lines, errors) {
  for (const heading of OBSERVED_SUBSECTIONS) {
    const legacyHeading = LEGACY_OBSERVED_SUBSECTIONS.get(heading);
    const acceptedHeadings = legacyHeading ? [heading, legacyHeading] : [heading];
    const count = lines.filter((line) => acceptedHeadings.some(
      (candidate) => line === `### ${candidate}`,
    )).length;
    const legacyDetail = legacyHeading ? ` (legacy alias: ### ${legacyHeading})` : "";
    if (count !== 1) {
      errors.push(baselineError(
        `/${OBSERVED}/${heading}`,
        `expected exactly one ### ${heading} subsection; found ${count}${legacyDetail}`,
      ));
    }
  }
}

function observedRows(lines) {
  const rows = [];
  let subsection = false;
  for (const [index, line] of lines.entries()) {
    if (/^### /.test(line)) {
      subsection = true;
      continue;
    }
    if (!line.trim() || (!subsection && !/^\s*[-*+]\s+\[O-/.test(line))) continue;
    rows.push({ index, match: line.match(/^- \[(O-\d{3,})\]\s+(\S.*)$/) });
  }
  return rows;
}

function observedIds(lines, locations, errors) {
  for (const { index, match } of observedRows(lines)) {
    if (!match) {
      errors.push(baselineError(
        `/${OBSERVED}/${index}`,
        "each assertion must be one single-line bullet in the form - [O-NNN] assertion",
      ));
      continue;
    }
    const text = match[2];
    const citations = lineCitations(text);
    registerLocation(
      locations,
      match[1],
      OBSERVED,
      index,
      errors,
      "",
      assertionBeforeCitation(text, citations),
      {
        normalizedText: normalizedAssertionText(text),
        hasCitations: citations.length > 0,
      },
    );
  }
}

function destinationIds(lines, heading, headings, locations, errors) {
  const { rows } = table(lines, heading, headings, errors, [["Source ID", ...headings.slice(1)]]);
  for (const { cells, index } of rows) {
    const id = cleanTrackerCell(cells[0]);
    if (id === "—") continue;
    if (!ID_PATTERN.test(id)) {
      errors.push(baselineError(`/${heading}/${index}/id`, `${headings[0]} must be O-NNN for an assertion moved from Observed in the text or — for an entry drafted directly in this table`));
      continue;
    }
    if (!cleanTrackerCell(cells[1])) {
      errors.push(baselineError(`/${heading}/${index}`, "a moved assertion requires destination content"));
    }
    registerLocation(
      locations,
      id,
      heading,
      index,
      errors,
      "; only a destination entry for a recorded move may retain O-NNN; use — for an entry drafted directly in this table",
    );
  }
}

function cleanHeaderValue(value = "") {
  const trimmed = value.trim();
  const codeSpan = trimmed.match(/^`([^`]+)`$/);
  return codeSpan ? codeSpan[1].trim() : trimmed;
}

function headerMetadata(lines) {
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
    if (key === "inputVersions") {
      const nested = value ? [value] : [];
      for (let next = index + 1; next < headerLines.length; next += 1) {
        const line = headerLines[next];
        if (!/^[ \t]+/.test(line)) break;
        const item = line.trim().replace(/^[-*+]\s*/, "").trim();
        if (item) nested.push(item);
      }
      if (nested.length > 0) value = nested.join("; ");
    }
    fields[key].push(value);
  }
  return fields;
}

const PLACEHOLDER_HISTORY_PATTERNS = [
  /^(?:none(?:\s+(?:recorded|yet)){0,2}|n\/a|tbd|[—–-]+)$/i,
  /^no\s+(?:author\s+)?(?:confirmations?|revisions?|history|entries|records?)(?:\s+(?:or|and)\s+(?:author\s+)?(?:confirmations?|revisions?))?(?:\s+(?:history|records?|entries))?(?:\s+(?:recorded|yet)){0,2}$/i,
  /^(?:(?:pending|awaiting|waiting\s+for)\s+(?:author\s+)?confirmation(?:\s+(?:or|and)\s+revision(?:\s+history)?)?|pending|to\s+be\s+confirmed(?:\s+by\s+(?:the\s+)?author)?|not\s+(?:yet\s+)?confirmed(?:\s+by\s+(?:the\s+)?author)?(?:\s+yet)?|unconfirmed)$/i,
  /^(?:(?:目前|当前)?(?:尚无|暂无|无)(?:任何)?(?:(?:作者)?(?:确认|修订)(?:(?:或|与|及|、)(?:确认|修订))?(?:历史)?(?:记录)?|(?:历史)?记录|历史)?|(?:等待|待)(?:作者)?确认(?:(?:或|与|及|、)修订)?|(?:尚未|暂未|未)(?:经|由)?(?:作者)?确认)$/,
];

export function isPlaceholderHistoryLine(line) {
  if (typeof line !== "string") return true;
  const trimmed = line.trim();
  if (!trimmed) return true;
  let body = trimmed.replace(/^[-*+]\s+/, "").trim().replace(/[.。…]+$/, "").trim();
  const wrapped = body.match(/^(?:（(.+)）|\((.+)\)|\*\*(.+)\*\*|__(.+)__|\*(.+)\*|_(.+)_)$/);
  if (wrapped) {
    body = (wrapped[1] ?? wrapped[2] ?? wrapped[3] ?? wrapped[4] ?? wrapped[5] ?? wrapped[6])
      .trim()
      .replace(/[.。…]+$/, "")
      .trim();
  }
  return !body || PLACEHOLDER_HISTORY_PATTERNS.some((pattern) => pattern.test(body));
}

export function draftBaselineStatus(markdown) {
  const { status } = headerMetadata(markdown.split(/\r?\n/));
  return status.length === 1 ? status[0] : null;
}

export function deriveDraftBaseline(markdown, updatedAt) {
  const lines = markdown.split(/\r?\n/);
  const header = headerMetadata(lines);
  if (header.status.length !== 1 || header.status[0] !== "proposed") {
    throw new Error("proposal requires exactly one - Status: header with value proposed");
  }
  if (header.updatedAt.length !== 1) throw new Error("proposal requires exactly one - Updated at: header");
  lines[lines.findIndex((line) => line.startsWith("- Status:"))] = "- Status: derived";
  lines[lines.findIndex((line) => line.startsWith("- Updated at:"))] = `- Updated at: ${updatedAt}`;
  const history = lines.indexOf(`## ${CONFIRMATION_HISTORY}`);
  if (history !== -1) {
    const end = lines.findIndex((line, index) => index > history && /^## /.test(line));
    lines.splice(history, (end === -1 ? lines.length : end) - history);
  }
  return lines.join(markdown.includes("\r\n") ? "\r\n" : "\n");
}

function validateHeaderAndHistory(lines, header, errors, warnings) {
  if (header.status.length === 0) return;
  if (header.status.length > 1) {
    errors.push(baselineError("/header/status", `expected at most one - Status: header; found ${header.status.length}`));
    return;
  }
  const status = header.status[0];
  if (!HEADER_STATUSES.has(status)) {
    errors.push(baselineError("/header/status", `unsupported draft-baseline Status: ${status || "(empty)"}; expected proposed, derived or confirmed`));
    return;
  }

  const historyStarts = lines.flatMap((line, index) => line === `## ${CONFIRMATION_HISTORY}` ? [index] : []);
  if (status === "proposed") {
    if (historyStarts.length === 1) {
      const historyEnd = lines.findIndex((line, index) => index > historyStarts[0] && /^## /.test(line));
      const historyLines = lines.slice(historyStarts[0] + 1, historyEnd === -1 ? lines.length : historyEnd);
      const placeholderCount = historyLines.filter((line) => line.trim().length > 0 && isPlaceholderHistoryLine(line)).length;
      if (placeholderCount > 0) {
        warnings.push(baselineWarning(
          `/${CONFIRMATION_HISTORY}`,
          `proposed draft baseline contains ${placeholderCount} placeholder line(s) in ## ${CONFIRMATION_HISTORY}; leave the section empty unless retaining prior substantive confirmation history`,
        ));
      }
    }
    return;
  }

  if (header.scopeId.length !== 1 || !header.scopeId[0]) {
    errors.push(baselineError("/header/scope_id", `${status} draft baseline requires a nonempty - Scope ID: header`));
  }
  if (header.inputVersions.length !== 1 || !header.inputVersions[0]) {
    errors.push(baselineError("/header/input_versions", `${status} draft baseline requires a nonempty - Input versions: header`));
  }
  if (header.updatedAt.length !== 1 || !header.updatedAt[0]) {
    errors.push(baselineError("/header/updated_at", `${status} draft baseline requires a nonempty - Updated at: header`));
  } else if (!Number.isFinite(Date.parse(header.updatedAt[0]))) {
    errors.push(baselineError("/header/updated_at", `${status} draft baseline requires a valid parseable - Updated at: timestamp: ${header.updatedAt[0]}`));
  }
  if (status === "derived") {
    if (historyStarts.length && section(lines, CONFIRMATION_HISTORY, errors).some((line) => line.trim())) {
      errors.push(baselineError(`/${CONFIRMATION_HISTORY}`, "derived draft baseline must omit author confirmation history or leave it empty"));
    }
    return;
  }

  if (historyStarts.length !== 1) {
    errors.push(baselineError(
      `/${CONFIRMATION_HISTORY}`,
      `expected exactly one ## ${CONFIRMATION_HISTORY} heading; found ${historyStarts.length}`,
    ));
    return;
  }
  const historyEnd = lines.findIndex((line, index) => index > historyStarts[0] && /^## /.test(line));
  const historyLines = lines.slice(historyStarts[0] + 1, historyEnd === -1 ? lines.length : historyEnd);
  if (!historyLines.some((line) => !isPlaceholderHistoryLine(line))) {
    errors.push(baselineError(
      `/${CONFIRMATION_HISTORY}`,
      `confirmed draft baseline requires at least one substantive entry in ## ${CONFIRMATION_HISTORY}`,
    ));
  }
}

export function validateDraftBaseline(markdown) {
  const errors = [];
  const warnings = [];
  const lines = markdown.split(/\r?\n/);
  const header = headerMetadata(lines);
  validateHeaderAndHistory(lines, header, errors, warnings);
  const locations = new Map();
  const observed = section(lines, OBSERVED, errors);
  observedSubsections(observed, errors);
  observedIds(observed, locations, errors);
  destinationIds(section(lines, INFERRED, errors), INFERRED, INFERRED_HEADINGS, locations, errors);
  destinationIds(section(lines, UNKNOWN, errors), UNKNOWN, UNKNOWN_HEADINGS, locations, errors);

  const reviewSection = locatedSection(lines, REVIEW, errors);
  const { rows: reviewRows, end } = table(reviewSection.lines, REVIEW, REVIEW_HEADINGS, errors);
  const interruptedIds = interruptedReviewIds(reviewSection, end, errors);
  if (header.status[0] === "derived") {
    if (!reviewRows.length && !interruptedIds.size) {
      errors.push(baselineError(`/${REVIEW}`, "derived draft baseline requires at least one source-fidelity review row"));
    }
    for (const [id, location] of locations) {
      if (location.heading === OBSERVED && !location.hasCitations) {
        errors.push(baselineError(`/${OBSERVED}/${location.index}`, `${id} requires a manuscript path:line citation`));
      }
    }
  }
  const reviewed = new Map();
  for (const { cells, index } of reviewRows) {
    const id = cleanTrackerCell(cells[0]);
    const instancePath = `/${REVIEW}/${index}`;
    if (!ID_PATTERN.test(id)) {
      errors.push(baselineError(`${instancePath}/id`, "Assertion ID must use O-NNN"));
      continue;
    }
    if (reviewed.has(id)) {
      errors.push(baselineError(`${instancePath}/id`, `duplicate review row for ${id}`));
      continue;
    }
    const disposition = cleanTrackerCell(cells[3]);
    const result = cleanTrackerCell(cells[4]);
    const normalizedResult = normalizedAssertionText(cells[4]);
    const resultCitations = lineCitations(cells[4]);
    const resultHasCitations = resultCitations.length > 0;
    const resultHasQuotedCitations = resultCitations.some((citation) => citation.quotations.length > 0);
    const assertion = cleanTrackerCell(cells[1]);
    const support = cleanTrackerCell(cells[2]);
    const compactKeep = disposition === "keep" && assertion === "—" && support === "—";
    if (!compactKeep && (!assertion || assertion === "—")) {
      errors.push(baselineError(`${instancePath}/assertion`, "drafted observed assertion is required"));
    }
    if (!compactKeep && (!support || support === "—")) {
      errors.push(baselineError(`${instancePath}/support`, "manuscript support or its absence is required"));
    }
    if (!DISPOSITIONS.has(disposition)) {
      errors.push(baselineError(`${instancePath}/disposition`, `unsupported disposition: ${disposition || "(empty)"}`));
    }
    if (disposition !== "keep" && (!result || result === "—")) {
      errors.push(baselineError(`${instancePath}/result`, "revise and move require a resulting statement or destination"));
    }
    if (disposition === "revise" && isBareCitationOnlySupport(cells[2])) {
      warnings.push(baselineWarning(
        `${instancePath}/support`,
        `revise row for ${id} cites only bare path-and-line citation(s) without explanatory rationale or verbatim quotation`,
      ));
    }
    reviewed.set(id, {
      disposition,
      result,
      normalizedResult,
      resultHasCitations,
      resultHasQuotedCitations,
      index,
    });
  }

  for (const id of locations.keys()) {
    if (!reviewed.has(id) && !interruptedIds.has(id)) {
      errors.push(baselineError(`/${REVIEW}`, `missing review row for ${id}`));
    }
  }
  for (const [id, review] of reviewed) {
    const location = locations.get(id);
    if (!location) {
      errors.push(baselineError(`/${REVIEW}/${review.index}/id`, `reviewed assertion ${id} has no recorded destination`));
      continue;
    }
    const expected = review.disposition === `move to ${INFERRED}`
      ? INFERRED
      : review.disposition === `move to ${UNKNOWN}`
        ? UNKNOWN
        : OBSERVED;
    if (DISPOSITIONS.has(review.disposition) && location.heading !== expected) {
      errors.push(baselineError(
        `/${REVIEW}/${review.index}/disposition`,
        `${review.disposition} does not match the recorded location ${location.heading}`,
      ));
    }
    if (
      review.disposition === "revise" &&
      location.heading === OBSERVED &&
      review.result &&
      review.result !== "—"
    ) {
      const useFullInlineMatch = location.hasCitations && (
        review.resultHasQuotedCitations ||
        (location.assertion === null && review.resultHasCitations)
      );
      const expectedAssertion = useFullInlineMatch ? location.normalizedText : location.assertion;
      if (typeof expectedAssertion === "string" && review.normalizedResult !== expectedAssertion) {
        errors.push(baselineError(
          `/${REVIEW}/${review.index}/result`,
          `revise resulting statement does not match the final Observed assertion; expected=${JSON.stringify(expectedAssertion)} actual=${JSON.stringify(review.normalizedResult)}${whitespaceOnlyDifferenceHint(expectedAssertion, review.normalizedResult)}`,
        ));
      }
    }
  }
  const summary = {
    observed: 0,
    review_rows: reviewed.size,
    keep: 0,
    revise: 0,
    move_inferred: 0,
    move_unknown: 0,
  };
  for (const location of locations.values()) {
    if (location.heading === OBSERVED) summary.observed += 1;
  }
  for (const review of reviewed.values()) {
    if (review.disposition === "keep") summary.keep += 1;
    else if (review.disposition === "revise") summary.revise += 1;
    else if (review.disposition === `move to ${INFERRED}`) summary.move_inferred += 1;
    else if (review.disposition === `move to ${UNKNOWN}`) summary.move_unknown += 1;
  }
  return { valid: errors.length === 0, errors, warnings, summary };
}

const CITATION_TEXT = /^(.+):(\d+(?:-\d+)?(?:(?:,|，)\d+(?:-\d+)?)*)$/;
const BARE_CITATION = /(?:^|(?<=[\s()（）\[\]|，。；、]))([^\s`()（）\[\]|，。；、]+?):(\d+(?:-\d+)?(?:(?:,|，)\d+(?:-\d+)?)*)(?!(?:,|，)[\p{L}\p{N}_,，-])(?=$|[\s`()（）\[\]|，。；、「」.,;!?])/gu;
const CLAUSE_BOUNDARY = /[;；。]/;

function blankRange(text, start, end) {
  return `${text.slice(0, start)}${" ".repeat(end - start)}${text.slice(end)}`;
}

function parseCitationText(text) {
  const match = CITATION_TEXT.exec(text);
  if (!match || !/\.(?:md|markdown|txt)$/i.test(match[1])) return null;
  return { path: match[1], selection: match[2] };
}

function lineCitations(line) {
  const quotations = [];
  let withoutQuotations = line;
  for (const match of line.matchAll(/「([^」]*)」/g)) {
    quotations.push({ text: match[1], start: match.index, end: match.index + match[0].length });
    withoutQuotations = blankRange(withoutQuotations, match.index, match.index + match[0].length);
  }

  const citations = [];
  let withoutCodeSpans = withoutQuotations;
  for (const match of withoutQuotations.matchAll(/`([^`\r\n]+)`/g)) {
    const citation = parseCitationText(match[1]);
    if (citation) {
      citations.push({ ...citation, start: match.index, end: match.index + match[0].length });
    }
    withoutCodeSpans = blankRange(withoutCodeSpans, match.index, match.index + match[0].length);
  }
  for (const match of withoutCodeSpans.matchAll(BARE_CITATION)) {
    const citation = parseCitationText(`${match[1]}:${match[2]}`);
    if (citation) {
      citations.push({ ...citation, start: match.index, end: match.index + match[0].length });
    }
  }
  citations.sort((left, right) => left.start - right.start);
  for (const [index, citation] of citations.entries()) {
    const nextCitation = citations[index + 1];
    const nextStart = nextCitation?.start ?? line.length + 1;
    citation.quotations = quotations.filter((quotation) => {
      if (quotation.start < citation.end || quotation.start >= nextStart) return false;
      if (
        nextCitation &&
        CLAUSE_BOUNDARY.test(withoutQuotations.slice(citation.end, quotation.start)) &&
        !CLAUSE_BOUNDARY.test(withoutQuotations.slice(quotation.end, nextCitation.start))
      ) {
        return false;
      }
      return true;
    });
  }
  return citations;
}

const CITATION_SUPPORT_ONLY = /^[\s()（）\[\]|，。；、.,;!?]*$/;
const BARE_CITATION_SEPARATOR_ONLY = /^[\s()（）\[\]|，。；、.,;!?/]*$/;

function isBareCitationOnlySupport(rawCell) {
  const text = rawCell.trim();
  if (!text) return false;
  const citations = lineCitations(text);
  if (citations.length === 0) return false;
  if (citations.some((citation) => citation.quotations.some((quotation) => quotation.text.trim().length > 0))) {
    return false;
  }
  let remainder = text;
  for (const citation of citations) {
    remainder = blankRange(remainder, citation.start, citation.end);
  }
  return BARE_CITATION_SEPARATOR_ONLY.test(remainder);
}

function normalizedAssertionText(text) {
  return cleanTrackerCell(text).replaceAll("\\|", "|");
}

function whitespaceOnlyDifferenceHint(expected, actual) {
  if (expected.replace(/\s+/gu, "") !== actual.replace(/\s+/gu, "")) return "";
  const expectedPoints = Array.from(expected);
  const actualPoints = Array.from(actual);
  let offset = 0;
  while (
    offset < expectedPoints.length &&
    offset < actualPoints.length &&
    expectedPoints[offset] === actualPoints[offset]
  ) {
    offset += 1;
  }
  return `; the difference is whitespace only, first difference at zero-based code-point offset ${offset}`;
}

function hasOnlyCitationSupport(text, citations) {
  const offset = citations[0].start;
  let suffix = text.slice(offset);
  for (const citation of citations) {
    suffix = blankRange(suffix, citation.start - offset, citation.end - offset);
    for (const quotation of citation.quotations) {
      suffix = blankRange(suffix, quotation.start - offset, quotation.end - offset);
    }
  }
  return CITATION_SUPPORT_ONLY.test(suffix);
}

function assertionBeforeCitation(text, citations = lineCitations(text)) {
  if (citations.length === 0 || !hasOnlyCitationSupport(text, citations)) return null;
  let assertion = text.slice(0, citations[0].start).trimEnd();
  if (["(", "（", "["].includes(assertion.at(-1))) {
    assertion = assertion.slice(0, -1).trimEnd();
  }
  return normalizedAssertionText(assertion);
}

function nonBracketQuotations(line) {
  let stripped = line;
  for (const match of line.matchAll(/「([^」]*)」/g)) {
    stripped = blankRange(stripped, match.index, match.index + match[0].length);
  }
  for (const match of stripped.matchAll(/`([^`\r\n]+)`/g)) {
    stripped = blankRange(stripped, match.index, match.index + match[0].length);
  }
  const quotations = [];
  for (const pattern of [/"([^"\r\n]+)"/g, /“([^”\r\n]+)”/g]) {
    for (const match of stripped.matchAll(pattern)) {
      const trimmed = match[1].trim();
      if (Array.from(trimmed).length < 2) continue;
      quotations.push({ text: trimmed, index: match.index });
    }
  }
  quotations.sort((left, right) => left.index - right.index);
  return quotations;
}

function citedRanges(selection) {
  const ranges = [];
  for (const item of selection.replaceAll("，", ",").split(",")) {
    const [startText, endText] = item.split("-");
    const start = Number(startText);
    const end = Number(endText ?? startText);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 1 ||
      end < start
    ) {
      return null;
    }
    ranges.push({ start, end });
  }
  return ranges;
}

function manuscriptLines(text) {
  const content = text.startsWith(String.fromCodePoint(0xfeff)) ? text.slice(1) : text;
  const lines = content.split("\n").map((line) => line.endsWith("\r") ? line.slice(0, -1) : line);
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

function selectedSource(lines, ranges) {
  const selected = new Set();
  for (const range of ranges) {
    for (let line = range.start; line <= range.end; line += 1) selected.add(line);
  }
  return [...selected].sort((left, right) => left - right).map((line) => lines[line - 1]).join("\n");
}

function quotationMatches(source, quotation) {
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

function citationTargets(lines) {
  const targets = [];
  const observed = locatedSection(lines, OBSERVED, []);
  for (const { index, match } of observedRows(observed.lines)) {
    const lineIndex = observed.start + index;
    targets.push({
      lineIndex,
      segments: [lines[lineIndex]],
      observedIndex: match ? index : null,
    });
  }

  const addTableRows = (heading, headings, aliases = []) => {
    const located = locatedSection(lines, heading, []);
    const { rows } = table(located.lines, heading, headings, [], aliases);
    for (const { cells, lineIndex } of rows) {
      targets.push({
        lineIndex: located.start + lineIndex,
        segments: cells,
        observedIndex: null,
      });
    }
  };
  addTableRows(INFERRED, INFERRED_HEADINGS, [["Source ID", ...INFERRED_HEADINGS.slice(1)]]);
  addTableRows(UNKNOWN, UNKNOWN_HEADINGS, [["Source ID", ...UNKNOWN_HEADINGS.slice(1)]]);
  addTableRows(REVIEW, REVIEW_HEADINGS);
  return targets.sort((left, right) => left.lineIndex - right.lineIndex);
}

function validateInputVersions(value, files, errors) {
  let rest = value.trim();
  for (const [index, file] of files.entries()) {
    const prefix = rest.startsWith(`\`${file.path}\``) ? `\`${file.path}\`` : file.path;
    const pair = rest.startsWith(prefix) && rest.slice(prefix.length).match(
      /^(?:[\s:：=—–(（`-]+)(?:sha-?256[\s:：=`]+)?([a-f0-9]{64})(?![a-f0-9])`?/i,
    );
    if (!pair || pair[1].toLowerCase() !== file.sha256) {
      errors.push(baselineError("/header/input_versions", `Input versions must list current path and sha256 pairs in scope order; expected ${file.path} sha256:${file.sha256}`));
      return;
    }
    rest = rest.slice(prefix.length + pair[0].length).trimStart()
      .replace(/^(?:[（(,，]\s*\d[\d,，]*[\p{L}\s]*[)）]|[)）])/u, "").trimStart();
    if (index < files.length - 1 && /^[;；,，]/.test(rest)) rest = rest.slice(1).trimStart();
  }
  if (rest) errors.push(baselineError("/header/input_versions", "Input versions must contain exactly the current manuscript path and sha256 pairs"));
}

async function validateProjectCitations(markdown, projectRoot) {
  const manifestPath = path.join(projectRoot, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!validateManifest(manifest).valid) {
    return {
      errors: [baselineError("/project", "project-aware citation validation requires a valid v3.1 project manifest")],
      warnings: [],
    };
  }
  if (manifest.current_scope?.status !== "confirmed") {
    return {
      errors: [baselineError("/current_scope", "project-aware citation validation requires a confirmed current scope")],
      warnings: [],
    };
  }

  const scopePaths = new Set(manifest.current_scope.files.map((file) => file.path));
  const sources = new Map();
  const errors = [];
  const warnings = [];
  let citationIndex = 0;
  const lines = markdown.split(/\r?\n/);
  const header = headerMetadata(lines);
  if (header.status[0] === "derived") {
    validateInputVersions(header.inputVersions[0] ?? "", manifest.current_scope.files, errors);
    const currency = await validateScopeCurrency(manifest, manifestPath, { exactInventory: true });
    if (!currency.valid) return { errors: [...errors, ...currency.errors], warnings };
  }
  if (
    header.status.length === 1 &&
    ["confirmed", "derived"].includes(header.status[0]) &&
    header.scopeId.length === 1 &&
    header.scopeId[0] &&
    header.scopeId[0] !== manifest.current_scope.scope_id
  ) {
    errors.push(baselineError(
      "/header/scope_id",
      `${header.status[0]} draft baseline Scope ID ${header.scopeId[0]} does not match current_scope.scope_id ${manifest.current_scope.scope_id}`,
    ));
  }
  for (const { lineIndex, segments, observedIndex } of citationTargets(lines)) {
    const observedSources = observedIndex !== null ? [] : null;
    for (const segment of segments) {
      for (const citation of lineCitations(segment)) {
        const instancePath = `/citations/${citationIndex}`;
        citationIndex += 1;
        const location = `${citation.path}:${citation.selection}`;
        if (!validateRelativePath(citation.path).valid) {
          errors.push(baselineError(instancePath, `baseline line ${lineIndex + 1}: citation path must be a portable project-relative path: ${citation.path}`));
          continue;
        }
        if (!scopePaths.has(citation.path)) {
          errors.push(baselineError(instancePath, `baseline line ${lineIndex + 1}: citation path is not a current-scope manuscript: ${citation.path}`));
          continue;
        }
        const ranges = citedRanges(citation.selection);
        if (!ranges) {
          errors.push(baselineError(instancePath, `baseline line ${lineIndex + 1}: cited lines must be 1-based inclusive ranges: ${location}`));
          continue;
        }
        if (!sources.has(citation.path)) {
          sources.set(citation.path, readFile(path.resolve(projectRoot, citation.path), "utf8").then(manuscriptLines));
        }
        const sourceLines = await sources.get(citation.path);
        const lastLine = Math.max(...ranges.map((range) => range.end));
        if (lastLine > sourceLines.length) {
          errors.push(baselineError(instancePath, `baseline line ${lineIndex + 1}: cited line ${lastLine} is outside ${citation.path} (${sourceLines.length} lines)`));
          continue;
        }
        const source = selectedSource(sourceLines, ranges);
        if (observedSources) observedSources.push(source);
        for (const [quotationIndex, quotation] of citation.quotations.entries()) {
          if (!quotationMatches(source, quotation.text)) {
            errors.push(baselineError(instancePath, `baseline line ${lineIndex + 1}: direct quotation ${quotationIndex + 1} does not match ${location} verbatim or as ordered ellipsis fragments`));
          }
        }
      }
    }
    if (observedSources && observedSources.length > 0) {
      const citedUnion = observedSources.join("\n");
      const seen = new Set();
      for (const { text } of nonBracketQuotations(segments[0])) {
        if (seen.has(text) || !citedUnion.includes(text)) continue;
        seen.add(text);
        warnings.push(baselineWarning(
          `/${OBSERVED}/${observedIndex}`,
          `baseline line ${lineIndex + 1}: Observed assertion quotes ${JSON.stringify(text)} verbatim from cited manuscript line(s); use a preceding path:line citation with 「…」 for verbatim quotations, or backticks/plain prose for non-verbatim discussion`,
        ));
      }
    }
  }
  return { errors, warnings };
}

export async function validateDraftBaselineWithProject(markdown, projectRoot) {
  const structural = validateDraftBaseline(markdown);
  const { errors: citationErrors, warnings: citationWarnings } = await validateProjectCitations(markdown, projectRoot);
  return {
    valid: structural.valid && citationErrors.length === 0,
    errors: [...structural.errors, ...citationErrors],
    warnings: [...structural.warnings, ...citationWarnings],
    summary: structural.summary,
  };
}
