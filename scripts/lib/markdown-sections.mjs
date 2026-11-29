import { readFile } from "node:fs/promises";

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

export async function readMarkdownSections({ filePath, sections = [], preamble = false }) {
  const text = await readFile(filePath, "utf8");
  const headings = markdownHeadings(text);
  const requested = [...new Set(sections)];
  const missing = requested.filter((section) => !headings.some((heading) => heading.title === section));
  if (missing.length > 0) throw new Error(`unknown Markdown section: ${missing.join(", ")}`);
  const ambiguous = requested.filter((section) => headings.filter((heading) => heading.title === section).length > 1);
  if (ambiguous.length > 0) throw new Error(`ambiguous Markdown section: ${ambiguous.join(", ")}`);
  return selectMarkdownSections(text, requested, { preamble }).join("\n\n");
}
