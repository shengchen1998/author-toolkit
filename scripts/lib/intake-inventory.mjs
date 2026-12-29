import { readFile } from "node:fs/promises";

import { collectManuscriptInventory } from "./manuscript.mjs";
import { sha256 } from "./state-files.mjs";

function lineSegments(text) {
  const segments = [];
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    if (newline === -1) {
      segments.push(text.slice(start));
      break;
    }
    segments.push(text.slice(start, newline + 1));
    start = newline + 1;
  }
  return segments;
}

function structureMetrics(segments, characters) {
  const lines = segments.length;
  let paragraphs = 0;
  let inParagraph = false;
  for (const segment of segments) {
    const line = segment.replace(/\r?\n$/, "").replace(/\r$/, "");
    if (line.trim().length > 0) {
      if (!inParagraph) {
        paragraphs += 1;
        inParagraph = true;
      }
    } else {
      inParagraph = false;
    }
  }
  if (characters === 0) {
    return {
      lines,
      paragraphs,
      quartiles: { p25_line: null, p50_line: null, p75_line: null },
    };
  }
  const targets = {
    p25_line: Math.ceil(characters * 0.25),
    p50_line: Math.ceil(characters * 0.5),
    p75_line: Math.ceil(characters * 0.75),
  };
  const quartiles = { p25_line: null, p50_line: null, p75_line: null };
  let cumulative = 0;
  for (let index = 0; index < segments.length; index += 1) {
    cumulative += [...segments[index]].length;
    const lineNumber = index + 1;
    if (quartiles.p25_line === null && cumulative >= targets.p25_line) {
      quartiles.p25_line = lineNumber;
    }
    if (quartiles.p50_line === null && cumulative >= targets.p50_line) {
      quartiles.p50_line = lineNumber;
    }
    if (quartiles.p75_line === null && cumulative >= targets.p75_line) {
      quartiles.p75_line = lineNumber;
    }
  }
  return { lines, paragraphs, quartiles };
}

export async function readManuscriptSource(entry) {
  let contents;
  try {
    contents = await readFile(entry.absolute);
  } catch (error) {
    throw new Error(`cannot read manuscript ${entry.path}: ${error.message}`);
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(contents);
  } catch {
    throw new Error(`manuscript is not valid UTF-8: ${entry.path}`);
  }
  return { sha256: sha256(contents), text, segments: lineSegments(text) };
}

export async function readIntakeInventory({ projectRoot, manifest }) {
  const inventory = await collectManuscriptInventory(
    projectRoot,
    manifest.manuscript_root,
    manifest.paths,
  );
  const files = [];
  for (const entry of inventory.files) {
    const source = await readManuscriptSource(entry);
    const characters = [...source.text].length;
    files.push({
      path: entry.path,
      characters,
      sha256: source.sha256,
      ...structureMetrics(source.segments, characters),
    });
  }
  return { files, excluded_files: inventory.excludedFiles };
}
