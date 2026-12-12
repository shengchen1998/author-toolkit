import { readFile } from "node:fs/promises";
import path from "node:path";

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
        "Author approvals",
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
        "Finding records and audit runs",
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
        "Finding records and audit runs",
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
        "Author approvals",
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
      sections: Object.freeze([
        "Tracker and approvals",
        "Backup and creation commit",
        "Complete write",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: false,
      sections: Object.freeze([
        "Stale propagation",
        "Evidence reuse across skills",
        "Coverage units and synthesis",
      ]),
    }),
  ]),
  "revise-draft:baseline-pub-new": Object.freeze([
    Object.freeze({
      path: "revise-draft/references/stage-gates.md",
      preamble: true,
      sections: Object.freeze([
        "Operation routing",
        "Author confirmation and revision history",
        "Both publication routes",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: true,
      sections: Object.freeze([
        "Paths and manifest identity",
        "Shared scope and evidence",
        "Tracker and approvals",
        "Set pending",
        "Backup and creation commit",
        "Complete write",
      ]),
    }),
    Object.freeze({
      path: "revise-fiction/references/state-and-findings.md",
      preamble: true,
      sections: Object.freeze([
        "Task-based reading",
        "Author decision loop",
        "Author approvals",
        "Scope and input currency",
        "Stale propagation",
        "Evidence reuse across skills",
        "Coverage units and synthesis",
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
        "Direct entry and skips",
        "Strategy switching and evidence reuse",
        "Current-draft revision convergence and reports",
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
        "Current-draft revision convergence",
      ]),
    }),
    Object.freeze({
      path: "fiction-workshop/SKILL.md",
      preamble: true,
      sections: Object.freeze([
        "Session Continuity",
        "Editorial Personas",
        "Stopping Points",
        "Finding Format",
      ]),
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
        "Direct entry and skips",
        "Strategy switching and evidence reuse",
        "Current-draft revision convergence and reports",
      ]),
    }),
    Object.freeze({
      path: "author-project/references/operations.md",
      preamble: true,
      sections: Object.freeze([
        "Paths and manifest identity",
        "Shared scope and evidence",
        "Finding records and audit runs",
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
        "Current-draft revision convergence",
        "Pending actions and session writes",
      ]),
    }),
    Object.freeze({
      path: "fiction-workshop/SKILL.md",
      preamble: true,
      sections: Object.freeze([
        "Session Continuity",
        "Editorial Personas",
        "Stopping Points",
        "Finding Format",
      ]),
    }),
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

export async function readMarkdownSections({ filePath, sections = [], preamble = false }) {
  const text = await readFile(filePath, "utf8");
  const headings = markdownHeadings(text);
  const requested = [...new Set(sections)];
  const missing = requested.filter((section) => !headings.some((heading) => heading.title === section));
  if (missing.length > 0) throw new Error(formatUnknownSectionError(missing, headings));
  const ambiguous = requested.filter((section) => headings.filter((heading) => heading.title === section).length > 1);
  if (ambiguous.length > 0) throw new Error(`ambiguous Markdown section: ${ambiguous.join(", ")}`);
  return selectMarkdownSections(text, requested, { preamble }).join("\n\n");
}

function unknownRouteError(route) {
  const error = new Error(
    `unknown Markdown reading route: ${route} (available routes: ${Object.keys(READING_ROUTES).join(", ")})`,
  );
  error.code = "ERR_ARGUMENT";
  return error;
}

export async function readMarkdownRoute({ route, setupRoot }) {
  if (typeof route !== "string" || !Object.hasOwn(READING_ROUTES, route)) {
    throw unknownRouteError(route);
  }
  if (typeof setupRoot !== "string" || setupRoot.length === 0) {
    throw new Error("setupRoot is required to resolve reading routes");
  }
  const blocks = [];
  for (const entry of READING_ROUTES[route]) {
    const filePath = path.join(setupRoot, "..", entry.path);
    const content = await readMarkdownSections({
      filePath,
      sections: entry.sections,
      preamble: Boolean(entry.preamble),
    });
    blocks.push(`<!-- source: ${entry.path} -->\n\n${content}`);
  }
  return blocks.join("\n\n");
}
