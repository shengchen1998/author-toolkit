import { readFile } from "node:fs/promises";
import path from "node:path";

function selection(path, sections, preamble = false) {
  return Object.freeze({ path, sections: Object.freeze(sections), preamble });
}

const draftGates = "revise-draft/references/stage-gates.md";
const sharedState = "revise-fiction/references/state-and-findings.md";
const editingSections = ["Editing Workflow", "Role-Specific Guidance"];
const contextFit = selection("setup-author-toolkit/assets/references/context-fit.md", [], true);

export const READING_ROUTES = Object.freeze({
  "revise-draft:first-scope-before": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: true,
      sections: Object.freeze(["1. Intake"]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: true,
      sections: Object.freeze([
        "Paths and manifest identity",
        "Shared scope and evidence",
        "Intake inventory",
        "Record scope",
        "Set pending",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: true,
      sections: Object.freeze([
        "Task-based reading",
        "Author decision loop",
        "Scope and input currency",
        "Pending actions and session writes",
      ]),
    }),
  ]),
  "revise-draft:first-scope-after-cont": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: false,
      sections: Object.freeze([
        "Operation routing",
        "2. Draft baseline",
        "Both routes",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: false,
      sections: Object.freeze([
        "Finding allocation and ingestion",
        "Scaffold report",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: false,
      sections: Object.freeze([
        "Report envelope",
        "Finding identity across reruns",
      ]),
    }),
  ]),
  "revise-draft:first-scope-after-new": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: true,
      sections: Object.freeze([
        "Operation routing",
        "1. Intake",
        "2. Draft baseline",
        "Both routes",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: true,
      sections: Object.freeze([
        "Paths and manifest identity",
        "Shared scope and evidence",
        "Finding allocation and ingestion",
        "Intake inventory",
        "Record scope",
        "Scaffold report",
        "Set pending",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: true,
      sections: Object.freeze([
        "Task-based reading",
        "Report envelope",
        "Finding identity across reruns",
        "Author decision loop",
        "Scope and input currency",
        "Pending actions and session writes",
      ]),
    }),
  ]),
  "revise-draft:baseline-pub-cont": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: false,
      sections: Object.freeze(["Both publication routes"]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: false,
      sections: Object.freeze(["Publish baseline"]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: false,
      sections: Object.freeze(["Stale propagation"]),
    }),
  ]),
  "revise-draft:baseline-pub-new": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: true,
      sections: Object.freeze([
        "Operation routing",
        "2. Draft baseline",
        "Both publication routes",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: true,
      sections: Object.freeze([
        "Paths and manifest identity",
        "Shared scope and evidence",
        "Set pending",
        "Publish baseline",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: true,
      sections: Object.freeze([
        "Task-based reading",
        "Author decision loop",
        "Scope and input currency",
        "Stale propagation",
        "Pending actions and session writes",
      ]),
    }),
  ]),
  "revise-draft:diagnostics-cont": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: false,
      sections: Object.freeze([
        "3. Diagnostics",
        "Both diagnostics routes",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: false,
      sections: Object.freeze([
        "Coverage index",
        "Review brief",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: false,
      sections: Object.freeze([
        "Review brief and decision reuse",
        "Living tracker",
      ]),
    }),
    Object.freeze({
      path: "fiction-workshop/SKILL.md",
      preamble: true,
      sections: Object.freeze([
        "Editorial Personas",
        "Finding Format",
      ]),
    }),
    Object.freeze({
      path: "setup-author-toolkit/assets/references/workflow-reporting.md",
      preamble: true,
      sections: Object.freeze(["Diagnostic boundary"]),
    }),
  ]),
  "revise-draft:diagnostics-new": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: true,
      sections: Object.freeze([
        "Operation routing",
        "3. Diagnostics",
        "Both diagnostics routes",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: true,
      sections: Object.freeze([
        "Paths and manifest identity",
        "Shared scope and evidence",
        "Finding allocation and ingestion",
        "Scaffold report",
        "Coverage index",
        "Review brief",
        "Set pending",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: true,
      sections: Object.freeze([
        "Task-based reading",
        "Report envelope",
        "Finding identity across reruns",
        "Review brief and decision reuse",
        "Living tracker",
        "Author decision loop",
        "Scope and input currency",
        "Stale propagation",
        "Evidence reuse across skills",
        "Coverage units and synthesis",
        "Pending actions and session writes",
      ]),
    }),
    Object.freeze({
      path: "fiction-workshop/SKILL.md",
      preamble: true,
      sections: Object.freeze([
        "Editorial Personas",
        "Finding Format",
      ]),
    }),
    Object.freeze({
      path: "setup-author-toolkit/assets/references/workflow-reporting.md",
      preamble: true,
      sections: Object.freeze(["Diagnostic boundary"]),
    }),
  ]),
  "revise-draft:characters-cont": Object.freeze([
    selection(draftGates, ["4. Characters"]),
    selection("fiction-workshop/references/character-work.md", [
      "Voice Consistency", "Motivation Testing", "Relationship Dynamics", "Scene-by-Scene Arc Progress",
    ], true),
    selection("fiction-workshop/references/continuity-tracking.md", [
      "Categories of Continuity", "Tracking Methods", "Audit Process", "Feedback Format",
    ], true),
  ]),
  "revise-draft:revision-plan-cont": Object.freeze([
    selection(draftGates, ["5. Revision plan"]),
    selection(sharedState, ["Revision plan transition"]),
    selection("revise-fiction/assets/revision-plan-template.md", [
      "Finding actions", "Chapter batches", "Story Bible batches", "Deferred and dismissed findings",
      "Open questions", "Plan changes",
    ], true),
  ]),
  "revise-draft:chapter-revision-cont": Object.freeze([
    selection(draftGates, ["6. Chapter revision"]),
    selection(sharedState, ["Revision write gate"]),
    selection("fiction-workshop/SKILL.md", editingSections),
    contextFit,
  ]),
  "revise-draft:chapter-revision-new": Object.freeze([
    selection(draftGates, ["Operation routing", "6. Chapter revision"], true),
    selection("author-project/references/operations.md", [
      "Paths and manifest identity", "Shared scope and evidence", "Set pending",
    ], true),
    selection(sharedState, [
      "Task-based reading", "Author decision loop", "Revision plan transition", "Revision write gate",
      "Scope and input currency", "Stale propagation", "Pending actions and session writes",
    ], true),
    selection("fiction-workshop/SKILL.md", ["Editorial Personas", ...editingSections], true),
    contextFit,
  ]),
  "revise-draft:post-write-cont": Object.freeze([
    selection(draftGates, ["Post-write checks", "Revision loop"]),
    selection("author-project/references/read-operations.md", ["Revision evidence"]),
  ]),
});

function markdownHeadings(text) {
  const headings = [];
  let fence = null;
  let start = 0;

  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline + 1;
    const line = text.slice(start, newline === -1 ? text.length : newline);
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);

    if (fence) {
      const closing = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/);
      if (closing && closing[1][0] === fence.character && closing[1].length >= fence.length) {
        fence = null;
      }
    } else if (fenceMatch) {
      fence = { character: fenceMatch[1][0], length: fenceMatch[1].length };
    } else {
      const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\r?$/);
      if (heading) {
        const title = heading[2].replace(/[ \t]+#+[ \t]*$/, "").trimEnd();
        headings.push({ level: heading[1].length, title, start });
      }
    }
    start = end;
  }

  return headings.map((heading, index) => ({
    ...heading,
    end: headings.slice(index + 1).find((candidate) => candidate.level <= heading.level)?.start ?? text.length,
  }));
}

export function selectMarkdownSections(text, sections, { preamble = false, level } = {}) {
  const headings = markdownHeadings(text);
  const requested = new Set(sections);
  const selected = [];

  if (preamble) {
    const end = headings.find((heading) => heading.level === 2)?.start ?? text.length;
    if (end > 0) selected.push(text.slice(0, end).trimEnd());
  }
  for (const heading of headings) {
    if ((level === undefined || heading.level === level) && requested.has(heading.title)) {
      selected.push(text.slice(heading.start, heading.end).trimEnd());
    }
  }
  return selected;
}

function normalizeSectionTitle(title) {
  return title.toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

function sectionTokens(normalized) {
  return normalized.split(" ").filter((token) => token.length >= 2);
}

function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function closeMatchRank(missingTitle, candidateTitle) {
  const missing = normalizeSectionTitle(missingTitle);
  const candidate = normalizeSectionTitle(candidateTitle);
  if (!missing || !candidate) return null;
  if (missing === candidate) return 0;
  if (missing.length >= 2 && candidate.length >= 2 && (candidate.includes(missing) || missing.includes(candidate))) {
    return 1 + Math.abs(candidate.length - missing.length) / 1000;
  }
  const missingTokens = sectionTokens(missing);
  const candidateTokens = sectionTokens(candidate);
  const sharedTokens = missingTokens.filter((token) => candidateTokens.includes(token)).length;
  if (sharedTokens > 0) {
    return 2 - sharedTokens / (Math.max(missingTokens.length, candidateTokens.length) + 1);
  }
  const distance = levenshteinDistance(missing, candidate);
  const maxLength = Math.max(missing.length, candidate.length);
  const threshold = maxLength <= 3 ? 1 : Math.min(3, Math.max(2, Math.floor(maxLength * 0.35)));
  if (distance <= threshold) {
    return 3 + distance;
  }
  return null;
}

function formatUnknownSectionError(missing, headings) {
  const available = [...new Set(headings.map((heading) => heading.title))];
  const prefix = `unknown Markdown section: ${missing.join(", ")}`;
  if (available.length === 0) {
    return `${prefix} (available sections: none)`;
  }
  const closeMatches = available
    .map((title, index) => {
      const ranks = missing
        .map((requested) => closeMatchRank(requested, title))
        .filter((rank) => rank !== null);
      return ranks.length > 0 ? { title, index, rank: Math.min(...ranks) } : null;
    })
    .filter(Boolean)
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map((entry) => entry.title);

  if (closeMatches.length > 0) {
    return `${prefix} (closest matches: ${closeMatches.join(", ")}; available sections: ${available.join(", ")})`;
  }
  return `${prefix} (available sections: ${available.join(", ")})`;
}

function headingAnchor(title) {
  return title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "").replaceAll(" ", "-");
}

export async function readMarkdownSections({ filePath, sections = [], preamble = false, allowAnchors = false }) {
  const text = await readFile(filePath, "utf8");
  const headings = markdownHeadings(text);
  const titles = [];
  const missing = [];
  const ambiguous = [];
  for (const section of new Set(sections)) {
    let matches = headings.filter((heading) => heading.title === section);
    if (allowAnchors && matches.length === 0) {
      const anchor = section.replace(/^#/, "");
      if (anchor) matches = headings.filter((heading) => headingAnchor(heading.title) === anchor);
    }
    if (matches.length === 0) missing.push(section);
    else if (matches.length > 1) ambiguous.push(section);
    else titles.push(matches[0].title);
  }
  if (missing.length > 0) throw new Error(formatUnknownSectionError(missing, headings));
  if (ambiguous.length > 0) throw new Error(`ambiguous Markdown section: ${ambiguous.join(", ")}`);
  return selectMarkdownSections(text, titles, { preamble }).join("\n\n");
}

function routeArgumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

const URI_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function findClosingBackticks(line, openStart, tickCount) {
  let index = openStart + tickCount;
  while (index < line.length) {
    if (line[index] === "`") {
      let end = index;
      while (end < line.length && line[end] === "`") end += 1;
      if (end - index === tickCount) return index;
      index = end;
    } else {
      index += 1;
    }
  }
  return -1;
}

function findLinkLabelEnd(line, openBracket) {
  let depth = 1;
  let index = openBracket + 1;
  while (index < line.length) {
    const ch = line[index];
    if (ch === "\\" && index + 1 < line.length) {
      index += 2;
      continue;
    }
    if (ch === "`") {
      let end = index;
      while (end < line.length && line[end] === "`") end += 1;
      const tickCount = end - index;
      const close = findClosingBackticks(line, index, tickCount);
      index = close === -1 ? end : close + tickCount;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return -1;
}

function findLinkTargetEnd(line, openParen) {
  let depth = 1;
  let index = openParen + 1;
  let inAngle = false;
  let quote = null;
  while (index < line.length) {
    const ch = line[index];
    if (ch === "\\" && index + 1 < line.length) {
      index += 2;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      index += 1;
      continue;
    }
    if (inAngle) {
      if (ch === ">") inAngle = false;
      index += 1;
      continue;
    }
    if (ch === "<" && line.slice(openParen + 1, index).trim() === "") {
      inAngle = true;
    } else if (ch === "\"" || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return -1;
}

function resolveRelativeLinkDestination(destination, baseDir) {
  if (!destination || destination.startsWith("#") || URI_SCHEME.test(destination)) {
    return destination;
  }
  const hashIndex = destination.indexOf("#");
  const filePart = hashIndex === -1 ? destination : destination.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? "" : destination.slice(hashIndex);
  if (!filePart || filePart.startsWith("/") || path.isAbsolute(filePart)) {
    return destination;
  }
  return `${path.resolve(baseDir, filePart)}${fragment}`;
}

function rewriteLinkTarget(rawTarget, baseDir) {
  const angleMatch = rawTarget.match(/^([ \t]*)<([^>\r\n]+)>([\s\S]*)$/);
  if (angleMatch) {
    const [, prefix, destination, suffix] = angleMatch;
    const resolved = resolveRelativeLinkDestination(destination, baseDir);
    return resolved === destination ? rawTarget : `${prefix}<${resolved}>${suffix}`;
  }
  const plainMatch = rawTarget.match(/^([ \t]*)(\S+)([\s\S]*)$/);
  if (!plainMatch) return rawTarget;
  const [, prefix, destination, suffix] = plainMatch;
  const resolved = resolveRelativeLinkDestination(destination, baseDir);
  return resolved === destination ? rawTarget : `${prefix}${resolved}${suffix}`;
}

function rewriteLineRelativeMarkdownLinks(line, baseDir) {
  let output = "";
  let index = 0;
  while (index < line.length) {
    const ch = line[index];
    if (ch === "\\" && index + 1 < line.length) {
      output += line.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (ch === "`") {
      let end = index;
      while (end < line.length && line[end] === "`") end += 1;
      const tickCount = end - index;
      const close = findClosingBackticks(line, index, tickCount);
      const next = close === -1 ? end : close + tickCount;
      output += line.slice(index, next);
      index = next;
      continue;
    }
    if (ch === "[") {
      const labelEnd = findLinkLabelEnd(line, index);
      if (labelEnd !== -1 && line[labelEnd + 1] === "(") {
        const targetEnd = findLinkTargetEnd(line, labelEnd + 1);
        if (targetEnd !== -1) {
          const label = line.slice(index, labelEnd + 1);
          const rawTarget = line.slice(labelEnd + 2, targetEnd);
          output += `${label}(${rewriteLinkTarget(rawTarget, baseDir)})`;
          index = targetEnd + 1;
          continue;
        }
      }
    }
    output += ch;
    index += 1;
  }
  return output;
}

function rewriteRelativeMarkdownLinks(text, baseDir) {
  let output = "";
  let fence = null;
  let start = 0;

  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline + 1;
    const line = text.slice(start, newline === -1 ? text.length : newline);
    const suffix = newline === -1 ? "" : "\n";
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);

    if (fence) {
      output += line + suffix;
      const closing = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/);
      if (closing && closing[1][0] === fence.character && closing[1].length >= fence.length) {
        fence = null;
      }
    } else if (fenceMatch && !(fenceMatch[1][0] === "`" && line.slice(fenceMatch[0].length).includes("`"))) {
      fence = { character: fenceMatch[1][0], length: fenceMatch[1].length };
      output += line + suffix;
    } else {
      output += rewriteLineRelativeMarkdownLinks(line, baseDir) + suffix;
    }
    start = end;
  }

  return output;
}

export async function readMarkdownRoute({ route, setupRoot, part }) {
  if (typeof route !== "string" || !Object.hasOwn(READING_ROUTES, route)) {
    throw routeArgumentError(
      `unknown Markdown reading route: ${route} (available routes: ${Object.keys(READING_ROUTES).join(", ")})`,
    );
  }
  if (typeof setupRoot !== "string" || setupRoot.length === 0) {
    throw new Error("setupRoot is required to resolve reading routes");
  }
  const entries = READING_ROUTES[route];
  const sourcePath = (entry) => path.resolve(setupRoot, "..", entry.path);
  if (part === "list") {
    return entries.map((entry, index) => `${index + 1}/${entries.length} ${sourcePath(entry)}`).join("\n");
  }
  if (part !== undefined && (!Number.isInteger(part) || part < 1 || part > entries.length)) {
    throw routeArgumentError(`--part must be list or 1 to ${entries.length} for ${route}`);
  }
  const blocks = [];
  for (const entry of part === undefined ? entries : [entries[part - 1]]) {
    const filePath = sourcePath(entry);
    const content = rewriteRelativeMarkdownLinks(
      await readMarkdownSections({
        filePath,
        sections: entry.sections,
        preamble: Boolean(entry.preamble),
      }),
      path.dirname(filePath),
    );
    blocks.push(`<!-- source: ${filePath} -->\n\n${content}`);
  }
  if (part === undefined) return blocks.join("\n\n");
  const label = `part ${part}/${entries.length}: ${route}`;
  return `<!-- ${label} -->\n${blocks[0]}\n<!-- end ${label} -->`;
}
