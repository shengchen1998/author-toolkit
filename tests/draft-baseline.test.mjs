import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { isPlaceholderHistoryLine } from "../scripts/lib/draft-baseline.mjs";
import { validateDraftBaseline, validateDraftBaselineWithProject } from "../scripts/lib/index.mjs";
import { exampleRoot, root } from "./helpers.mjs";

const validator = path.join(root, "scripts", "validate.mjs");
const draftBaselineTemplate = path.join(root, "skills", "revise-draft", "assets", "draft-baseline-template.md");
const INFERRED_HEADINGS = "| Moved assertion ID | Interpretation | Evidence paths | Alternative or uncertainty | Author decision |\n|---|---|---|---|---|";
const UNKNOWN_HEADINGS = "| Moved assertion ID | Topic | Current status | Effect on current-text diagnosis |\n|---|---|---|---|";
const REVIEW_HEADINGS = "| Assertion ID | Drafted observed assertion | Manuscript path and line or short passage, or no direct support | Disposition | Resulting statement or destination |\n|---|---|---|---|---|";
const LEGACY_VALIDATOR_AUTHORING = "Run the installed draft-baseline validator with `--project-root` after applying the review and before presentation. It checks the required `Observed in the text` subsections, final ID coverage, review rows, revision and move details, dispositions, and recorded locations. For an explicit machine-checked citation, use a portable manuscript path with 1-based lines, comma-separated lines, or an inclusive range, such as `manuscript/1.md:3`, `manuscript/1.md:3,5`, or `manuscript/1.md:23-31`; backticks around the path and lines are optional. Any `「…」` direct quotations later on the same baseline line apply to the nearest preceding path-and-line citation. Without an ellipsis, each quotation must be verbatim within the union of the cited lines; `…` or `...` separates nonempty fragments that must match in order. No other whitespace, punctuation, or missing-character normalization occurs. A path and lines without a quotation remain valid. For a `revise` row, the validator makes this comparison only when a parsed citation and all following citation-support syntax identify the assertion boundary, applying the same cell cleanup to both sides. A free-form citation, text after a parsed citation, or another uncertain boundary skips the comparison and remains subject to semantic review. The validator does not establish assertion atomicity, support from free-form citations or paraphrases, or the semantic categories above; those remain semantic review requirements.";
const FEELINGS_SHIFTS_SUBSECTION = "Stated feelings and observed shifts";
const LEGACY_FEELINGS_SHIFTS_SUBSECTION = "Current arc trends";
const CHAPTER_ORDER_SUBSECTION = "Chapter order and manuscript events";
const LEGACY_CHAPTER_ORDER_SUBSECTION = "Chapter order and current turning points";
const OBSERVED_SUBSECTIONS = [
  "Premise and current conflict",
  "Principal characters and current choices",
  FEELINGS_SHIFTS_SUBSECTION,
  "World facts and timeline constraints",
  CHAPTER_ORDER_SUBSECTION,
];

function defaultReview() {
  return [
    "| O-001 | The meeting lasts three days. | `manuscript/1.md:3` | keep | — |",
    "| O-002 | Today is the first meeting day. | No direct support for first day. | revise | She returned at 18:00. |",
    "| O-003 | The object was left deliberately. | `manuscript/1.md:13` | move to Inferred from the text | The object may have been left deliberately. |",
    "| O-004 | Today is the first meeting day. | No direct support. | move to Unknown or unwritten | The current meeting day |",
  ];
}

function compactKeepReview() {
  return defaultReview().map((row) => row.startsWith("| O-001")
    ? "| O-001 | — | — | keep | — |"
    : row);
}

function fixture(overrides = {}) {
  const values = {
    observed: [
      "- [O-001] The meeting lasts three days. (`manuscript/1.md:3`)",
      "- [O-002] She returned at 18:00. (`manuscript/1.md:5`)",
    ],
    observedHeadings: OBSERVED_SUBSECTIONS,
    inferred: [
      "| O-003 | The object may have been left deliberately. | `manuscript/1.md:13` | It may be unrelated. | Undecided |",
      "| — | The attendant may return. | `manuscript/1.md:5` | The scene may end here. | Undecided |",
    ],
    unknown: [
      "| O-004 | The current meeting day | Unwritten | Does not block diagnosis |",
      "| — | The ending | Unwritten | Does not block diagnosis |",
    ],
    review: defaultReview(),
    ...overrides,
  };
  return `# Draft Baseline

## Observed in the text

${values.observedHeadings.map((heading, index) => `### ${heading}\n\n${index === 0 ? values.observed.join("\n") : ""}`).join("\n\n")}

## Inferred from the text

${INFERRED_HEADINGS}
${values.inferred.join("\n")}

## Unknown or unwritten

${UNKNOWN_HEADINGS}
${values.unknown.join("\n")}

## Source-fidelity review

${REVIEW_HEADINGS}
${values.review.join("\n")}
`;
}

function projectFixture(overrides = {}) {
  return fixture(overrides).replaceAll("manuscript/1.md", "manuscript/chapter-01.md");
}

function citationFixture(entries) {
  return fixture({
    observed: entries.map(({ id, citation, assertion = "A cited fact." }) => (
      `- [${id}] ${assertion} (${citation})`
    )),
    inferred: [],
    unknown: [],
    review: entries.map(({ id }) => `| ${id} | — | — | keep | — |`),
  });
}

function revisionFixture(observed, result) {
  return fixture({
    observed: [
      "- [O-001] The meeting lasts three days. (`manuscript/1.md:3`)",
      `- [O-002] ${observed}`,
    ],
    review: defaultReview().map((row) => row.startsWith("| O-002")
      ? `| O-002 | Today is the first meeting day. | No direct support for first day. | revise | ${result} |`
      : row),
  });
}

function messages(markdown) {
  return validateDraftBaseline(markdown).errors.map((error) => error.message).join("\n");
}

function runValidator(args, cwd = root) {
  return spawnSync(process.execPath, [validator, ...args], { cwd, encoding: "utf8" });
}

async function temporaryDirectory(t) {
  const output = path.join(root, ".test-output");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "draft-baseline-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function copyProject(t, language = "en") {
  const directory = await temporaryDirectory(t);
  const project = path.join(directory, "project");
  await cp(exampleRoot(language), project, { recursive: true });
  return { directory, project };
}

async function setChapterLines(project, lines, chapter = "manuscript/chapter-01.md", isolated = false) {
  const contents = `${lines.join("\n")}\n`;
  await writeFile(path.join(project, chapter), contents, "utf8");
  const manifestFile = path.join(project, ".author-toolkit", "project.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  const scopeFile = {
    path: chapter,
    sha256: createHash("sha256").update(contents).digest("hex"),
  };
  if (isolated) {
    manifest.current_scope.files = [scopeFile];
  } else {
    manifest.current_scope.files.find((file) => file.path === chapter).sha256 = scopeFile.sha256;
  }
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

test("draft baseline validation accepts keep, revise, moves, and directly drafted destination rows", () => {
  const result = validateDraftBaseline(fixture());
  assert.deepEqual(result.errors, []);
  assert.equal(result.valid, true);
  assert.deepEqual(result.summary, {
    observed: 2,
    review_rows: 4,
    keep: 1,
    revise: 1,
    move_inferred: 1,
    move_unknown: 1,
  });

  const legacy = fixture().replaceAll("Moved assertion ID", "Source ID");
  assert.equal(validateDraftBaseline(legacy).valid, true, messages(legacy));
});

test("draft baseline validation accepts compact keep rows and requires change audit fields", () => {
  const compact = fixture({ review: compactKeepReview() });
  assert.equal(validateDraftBaseline(compact).valid, true, messages(compact));

  for (const row of [
    "| O-001 | — | `manuscript/1.md:3` | keep | — |",
    "| O-001 | The meeting lasts three days. | — | keep | — |",
  ]) {
    const mixed = fixture({
      review: compactKeepReview().map((candidate) => candidate.startsWith("| O-001") ? row : candidate),
    });
    assert.equal(validateDraftBaseline(mixed).valid, false);
  }

  const missingRevisionAssertion = fixture({
    review: compactKeepReview().map((row) => row.startsWith("| O-002")
      ? row.replace("Today is the first meeting day.", "—")
      : row),
  });
  assert.equal(validateDraftBaseline(missingRevisionAssertion).valid, false);
  assert.match(messages(missingRevisionAssertion), /drafted observed assertion is required/);

  const missingMoveSupport = fixture({
    review: compactKeepReview().map((row) => row.startsWith("| O-003")
      ? row.replace("`manuscript/1.md:13`", "—")
      : row),
  });
  assert.equal(validateDraftBaseline(missingMoveSupport).valid, false);
  assert.match(messages(missingMoveSupport), /manuscript support or its absence is required/);
});

test("draft baseline validation requires every template subsection within Observed in the text", () => {
  for (const heading of OBSERVED_SUBSECTIONS) {
    const missing = fixture({
      observedHeadings: OBSERVED_SUBSECTIONS.filter((candidate) => candidate !== heading),
    });
    assert.equal(validateDraftBaseline(missing).valid, false);
    assert.match(messages(missing), new RegExp(`expected exactly one ### ${heading} subsection; found 0`));
  }

  const duplicate = fixture({
    observedHeadings: [...OBSERVED_SUBSECTIONS, OBSERVED_SUBSECTIONS[0]],
  });
  assert.equal(validateDraftBaseline(duplicate).valid, false);
  assert.match(messages(duplicate), /expected exactly one ### Premise and current conflict subsection; found 2/);

  const heading = FEELINGS_SHIFTS_SUBSECTION;
  const misplaced = fixture({
    observedHeadings: OBSERVED_SUBSECTIONS.filter((candidate) => candidate !== heading),
  }).replace("## Inferred from the text", `## Inferred from the text\n\n### ${heading}`);
  assert.equal(validateDraftBaseline(misplaced).valid, false);
  assert.match(
    messages(misplaced),
    /expected exactly one ### Stated feelings and observed shifts subsection; found 0 \(legacy alias: ### Current arc trends\)/,
  );
});

test("draft baseline validation accepts legacy Observed subsection aliases only when unique", async () => {
  const template = await readFile(draftBaselineTemplate, "utf8");
  assert.match(template, /^### Stated feelings and observed shifts$/m);
  assert.doesNotMatch(template, /^### Current arc trends$/m);

  const legacyChapterOrder = fixture({
    observedHeadings: OBSERVED_SUBSECTIONS.map((heading) => (
      heading === CHAPTER_ORDER_SUBSECTION ? LEGACY_CHAPTER_ORDER_SUBSECTION : heading
    )),
  });
  assert.equal(validateDraftBaseline(legacyChapterOrder).valid, true, messages(legacyChapterOrder));

  const duplicateChapterOrder = fixture({
    observedHeadings: [...OBSERVED_SUBSECTIONS, LEGACY_CHAPTER_ORDER_SUBSECTION],
  });
  assert.equal(validateDraftBaseline(duplicateChapterOrder).valid, false);
  assert.match(messages(duplicateChapterOrder), /expected exactly one ### Chapter order and manuscript events subsection; found 2 \(legacy alias: ### Chapter order and current turning points\)/);

  const legacyFeelingsShifts = fixture({
    observedHeadings: OBSERVED_SUBSECTIONS.map((heading) => (
      heading === FEELINGS_SHIFTS_SUBSECTION ? LEGACY_FEELINGS_SHIFTS_SUBSECTION : heading
    )),
  });
  assert.equal(validateDraftBaseline(legacyFeelingsShifts).valid, true, messages(legacyFeelingsShifts));

  const bothLegacy = fixture({
    observedHeadings: OBSERVED_SUBSECTIONS.map((heading) => {
      if (heading === FEELINGS_SHIFTS_SUBSECTION) return LEGACY_FEELINGS_SHIFTS_SUBSECTION;
      if (heading === CHAPTER_ORDER_SUBSECTION) return LEGACY_CHAPTER_ORDER_SUBSECTION;
      return heading;
    }),
  });
  assert.equal(validateDraftBaseline(bothLegacy).valid, true, messages(bothLegacy));

  const duplicateFeelingsShifts = fixture({
    observedHeadings: [...OBSERVED_SUBSECTIONS, LEGACY_FEELINGS_SHIFTS_SUBSECTION],
  });
  assert.equal(validateDraftBaseline(duplicateFeelingsShifts).valid, false);
  assert.match(
    messages(duplicateFeelingsShifts),
    /expected exactly one ### Stated feelings and observed shifts subsection; found 2 \(legacy alias: ### Current arc trends\)/,
  );
});

test("draft baseline validation reports missing and duplicate review rows", () => {
  const missing = fixture({ review: defaultReview().filter((row) => !row.startsWith("| O-002")) });
  assert.equal(validateDraftBaseline(missing).valid, false);
  assert.match(messages(missing), /missing review row for O-002/);

  const duplicate = fixture({ review: [...defaultReview(), defaultReview()[0]] });
  assert.equal(validateDraftBaseline(duplicate).valid, false);
  assert.match(messages(duplicate), /duplicate review row for O-001/);
});

test("draft baseline CLI locates a blank line after the review separator without a missing-row cascade", async (t) => {
  const { project } = await copyProject(t);
  const entries = Array.from({ length: 18 }, (_, index) => ({
    id: `O-${String(index + 1).padStart(3, "0")}`,
    citation: "manuscript/chapter-01.md:1",
  }));
  const valid = citationFixture(entries);
  const blankLine = valid.split(REVIEW_HEADINGS)[0].split("\n").length + 2;
  const interrupted = valid.replace(REVIEW_HEADINGS, `${REVIEW_HEADINGS}\n`);
  const file = path.join(project, "proposal.md");
  const args = ["--project-root", project, "--draft-baseline", "proposal.md"];
  await writeFile(file, interrupted, "utf8");
  const failure = runValidator(args);
  assert.equal(failure.status, 1, failure.stderr);
  assert.ok(failure.stderr.includes(`baseline line ${blankLine}: Source-fidelity review table interrupted. Remove 1 blank line before 18 review rows starting at line ${blankLine + 1}.`), failure.stderr);
  assert.doesNotMatch(failure.stderr, /missing review row/);

  await writeFile(file, valid, "utf8");
  const repaired = runValidator(args);
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.match(repaired.stdout, /review_rows=18/);
});

test("draft baseline reports each gap and genuinely missing ID without counting detached rows", () => {
  const [first, second, , fourth] = defaultReview();
  const review = [first, " \t", "", second.replace("O-002", "`O-002`"), "", fourth];
  const markdown = fixture({ review });
  const line = markdown.split("\n").indexOf(first) + 2;
  const result = validateDraftBaseline(markdown.replaceAll("\n", "\r\n"));
  assert.equal(result.valid, false);
  assert.equal(result.summary.review_rows, 1);
  assert.deepEqual(result.errors.map((error) => error.message), [
    `baseline line ${line}: Source-fidelity review table interrupted. Remove 2 blank lines before 1 review row starting at line ${line + 2}.`,
    `baseline line ${line + 3}: Source-fidelity review table interrupted. Remove 1 blank line before 1 review row starting at line ${line + 4}.`,
    "missing review row for O-003",
  ]);

  const derived = headedFixture({
    status: "derived",
    includeHistoryHeading: false,
    overrides: { review: ["", ...compactKeepReview()] },
  });
  const detached = validateDraftBaseline(derived);
  assert.equal(detached.valid, false);
  assert.equal(detached.summary.review_rows, 0);
  assert.equal(detached.errors.length, 1);
  assert.match(detached.errors[0].message, /Remove 1 blank line before 4 review rows/);
});

test("draft baseline leaves trailing whitespace, unrelated text and subsequent tables outside the review", () => {
  const row = defaultReview()[3];
  for (const suffix of [
    "", " \t\n", `Notes\n${row}`, `## Open questions and scope notes\n${row}`,
    `${REVIEW_HEADINGS}\n${row}`, `${row}\n|---|---|---|---|---|\n${row}`,
    `${row}\n---|---|---|---|---\n${row}`, `${row}\n|-|-|-|-|-|\n${row}`,
    `${row}\n :-- | -: | :-: | - | - | \n${row}`, `${row}\n| - | - | - | - | -\n${row}`,
    "| O-004 | Notes | Here | Pending | Later |", "| A | B | C | keep | D |",
  ]) {
    const valid = validateDraftBaseline(`${fixture()} \t\n${suffix}`);
    assert.deepEqual(valid.errors, [], suffix);
    assert.equal(valid.summary.review_rows, 4);
    const missing = validateDraftBaseline(`${fixture({ review: defaultReview().slice(0, 3) })}\n${suffix}`);
    assert.deepEqual(missing.errors.map((error) => error.message), ["missing review row for O-004"], suffix);
  }
});

test("only independent tables allow short delimiters and optional outer pipes", () => {
  for (const delimiter of ["|-|-|-|-|-|", "---|---|---|---|---"]) {
    const headings = REVIEW_HEADINGS.replace("|---|---|---|---|---|", delimiter);
    const invalid = fixture().replace(REVIEW_HEADINGS, headings);
    assert.match(messages(invalid), /expected the Assertion ID, Drafted observed assertion/);
  }
  const interrupted = fixture({ review: ["", defaultReview()[0], "-|-|-|-"] });
  assert.match(messages(interrupted), /Remove 1 blank line before 1 review row/);
});

test("draft baseline validation rejects a move without its recorded destination", () => {
  const markdown = fixture({ inferred: [] });
  const result = validateDraftBaseline(markdown);
  assert.equal(result.valid, false);
  assert.match(messages(markdown), /reviewed assertion O-003 has no recorded destination/);
  assert.doesNotMatch(messages(markdown), /missing review row for O-004/);
});

test("draft baseline validation checks disposition locations and revision results", () => {
  const wrongDestination = fixture({
    review: defaultReview().map((row) => row.startsWith("| O-003")
      ? row.replace("move to Inferred from the text", "move to Unknown or unwritten")
      : row),
  });
  assert.match(messages(wrongDestination), /move to Unknown or unwritten does not match the recorded location Inferred from the text/);

  const missingResult = fixture({
    review: defaultReview().map((row) => row.startsWith("| O-002")
      ? row.replace(/She returned at 18:00\. \|$/, "— |")
      : row),
  });
  assert.match(messages(missingResult), /revise and move require a resulting statement or destination/);

  const unsupported = fixture({
    review: defaultReview().map((row) => row.startsWith("| O-001")
      ? row.replace("| keep |", "| drop |")
      : row),
  });
  assert.match(messages(unsupported), /unsupported disposition: drop/);
});

test("draft baseline validation checks revise results only at explicit citation boundaries", () => {
  const matching = fixture();
  assert.equal(validateDraftBaseline(matching).valid, true, messages(matching));

  const mismatched = fixture({
    review: defaultReview().map((row) => row.startsWith("| O-002")
      ? row.replace("She returned at 18:00.", "She returned at 17:00.")
      : row),
  });
  const mismatchedResult = validateDraftBaseline(mismatched);
  assert.equal(mismatchedResult.valid, false);
  assert.equal(mismatchedResult.errors.length, 1, messages(mismatched));
  assert.equal(
    mismatchedResult.errors[0].message,
    "revise resulting statement does not match the final Observed assertion; expected=\"She returned at 18:00.\" actual=\"She returned at 17:00.\"",
  );

  const freeForm = fixture({
    observed: [
      "- [O-001] The meeting lasts three days. (`manuscript/1.md:3`)",
      "- [O-002] A different final assertion. See the opening passage.",
    ],
  });
  assert.equal(validateDraftBaseline(freeForm).valid, true, messages(freeForm));
  assert.doesNotMatch(messages(freeForm), /resulting statement does not match/);
});

test("draft baseline revise handoff keeps citations in final Observed bullets", () => {
  const observed = "She returned at 18:00. (`manuscript/1.md:5`)";
  const matching = revisionFixture(observed, "She returned at 18:00.");
  assert.equal(validateDraftBaseline(matching).valid, true, messages(matching));

  const duplicatedCitation = revisionFixture(observed, "She returned at 18:00. (`manuscript/1.md:5`)");
  const duplicatedResult = validateDraftBaseline(duplicatedCitation);
  assert.equal(duplicatedResult.valid, false);
  assert.equal(duplicatedResult.errors.length, 1, messages(duplicatedCitation));
  assert.match(duplicatedResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);
});

test("draft baseline revision mismatch diagnostics expose Chinese punctuation differences", () => {
  const observed = "断言（引用）。 (`manuscript/1.md:5`)";
  const mismatched = revisionFixture(observed, "断言。");
  const mismatchedResult = validateDraftBaseline(mismatched);
  assert.equal(mismatchedResult.valid, false);
  assert.equal(mismatchedResult.errors.length, 1, messages(mismatched));
  assert.equal(
    mismatchedResult.errors[0].message,
    "revise resulting statement does not match the final Observed assertion; expected=\"断言（引用）。\" actual=\"断言。\"",
  );

  const matching = revisionFixture(observed, "断言（引用）。");
  assert.equal(validateDraftBaseline(matching).valid, true, messages(matching));
});

test("draft baseline revision mismatch diagnostics expose whitespace-only differences", () => {
  const mismatched = revisionFixture("一件SM用的。 (`manuscript/1.md:5`)", "一件 SM 用的。");
  const mismatchedResult = validateDraftBaseline(mismatched);
  assert.equal(mismatchedResult.valid, false);
  assert.equal(mismatchedResult.errors.length, 1, messages(mismatched));
  const message = mismatchedResult.errors[0].message;
  assert.ok(
    message.startsWith("revise resulting statement does not match the final Observed assertion; expected=\"一件SM用的。\" actual=\"一件 SM 用的。\""),
    message,
  );
  assert.match(message, /whitespace only/);
  assert.match(message, /zero-based code-point offset 2/);
});

test("draft baseline revision comparison skips text after a parsed citation when cell 5 has no parsed citation", () => {
  const cases = [
    {
      observed: "She returned. (`manuscript/1.md:5`) before midnight.",
      result: "She returned.",
    },
    {
      observed: "She returned (`manuscript/1.md:5`) before midnight.",
      result: "She returned before midnight.",
    },
  ];
  for (const { observed, result } of cases) {
    const markdown = revisionFixture(observed, result);
    assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
    assert.doesNotMatch(messages(markdown), /resulting statement does not match/);
  }
});

test("draft baseline revision comparison checks inline-citation Observed bullets when cell 5 also cites lines", () => {
  const matchingCases = [
    {
      observed: "She returned (`manuscript/1.md:5`) before midnight.",
      result: "She returned (`manuscript/1.md:5`) before midnight.",
    },
    {
      observed: "她在 `manuscript/1.md:3` 看到甲，又在 `manuscript/1.md:5` 看到乙。",
      result: "她在 `manuscript/1.md:3` 看到甲，又在 `manuscript/1.md:5` 看到乙。",
    },
    {
      observed: "She returned | left (`manuscript/1.md:5`) before midnight.",
      result: String.raw`She returned \| left (` + "`manuscript/1.md:5`" + ") before midnight.",
    },
    {
      observed: "`manuscript/1.md:3` has no chapter headings.",
      result: "`manuscript/1.md:3` has no chapter headings.",
    },
  ];
  for (const { observed, result } of matchingCases) {
    const markdown = revisionFixture(observed, result);
    assert.equal(validateDraftBaseline(markdown).valid, true, `${observed}: ${messages(markdown)}`);
  }

  const proseMismatch = revisionFixture(
    "She returned (`manuscript/1.md:5`) before midnight.",
    "She arrived (`manuscript/1.md:5`) before midnight.",
  );
  const proseResult = validateDraftBaseline(proseMismatch);
  assert.equal(proseResult.valid, false);
  assert.equal(proseResult.errors.length, 1, messages(proseMismatch));
  assert.equal(
    proseResult.errors[0].message,
    "revise resulting statement does not match the final Observed assertion; expected=\"She returned (`manuscript/1.md:5`) before midnight.\" actual=\"She arrived (`manuscript/1.md:5`) before midnight.\"",
  );

  const lineMismatch = revisionFixture(
    "She returned (`manuscript/1.md:5`) before midnight.",
    "She returned (`manuscript/1.md:6`) before midnight.",
  );
  const lineResult = validateDraftBaseline(lineMismatch);
  assert.equal(lineResult.valid, false);
  assert.equal(lineResult.errors.length, 1, messages(lineMismatch));
  assert.match(lineResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);

  const whitespaceMismatch = revisionFixture(
    "一件SM用的（`manuscript/1.md:5`）并挂在门后。",
    "一件 SM 用的（`manuscript/1.md:5`）并挂在门后。",
  );
  const whitespaceResult = validateDraftBaseline(whitespaceMismatch);
  assert.equal(whitespaceResult.valid, false);
  assert.equal(whitespaceResult.errors.length, 1, messages(whitespaceMismatch));
  assert.match(whitespaceResult.errors[0].message, /whitespace only/);
  assert.match(whitespaceResult.errors[0].message, /zero-based code-point offset 2/);

  const freeFormObserved = revisionFixture(
    "A free-form final assertion. See the opening passage.",
    "A different statement (`manuscript/1.md:5`) with a citation.",
  );
  assert.equal(validateDraftBaseline(freeFormObserved).valid, true, messages(freeFormObserved));
});

test("draft baseline revision comparison checks sentence-final quoted inline citations strictly", () => {
  const matchingCases = [
    {
      observed: "她提到 `manuscript/1.md:7`「可能明天联系」。",
      result: "她提到 `manuscript/1.md:7`「可能明天联系」。",
    },
    {
      observed: "她提到 manuscript/1.md:7「可能明天联系」。",
      result: "她提到 manuscript/1.md:7「可能明天联系」。",
    },
    {
      observed: "她记录了甲 | 乙并提到 `manuscript/1.md:7`「可能明天联系」。",
      result: String.raw`她记录了甲 \| 乙并提到 ` + "`manuscript/1.md:7`" + "「可能明天联系」。",
    },
    {
      observed: "她在 `manuscript/1.md:3` 提到甲，又在 `manuscript/1.md:7`「可能明天联系」。",
      result: "她在 `manuscript/1.md:3` 提到甲，又在 `manuscript/1.md:7`「可能明天联系」。",
    },
  ];
  for (const { observed, result } of matchingCases) {
    const markdown = revisionFixture(observed, result);
    assert.equal(validateDraftBaseline(markdown).valid, true, `${observed}: ${messages(markdown)}`);
  }

  const quoteMismatch = revisionFixture(
    "她提到 `manuscript/1.md:7`「可能明天联系」。",
    "她提到 `manuscript/1.md:7`「可能后天联系」。",
  );
  const quoteResult = validateDraftBaseline(quoteMismatch);
  assert.equal(quoteResult.valid, false);
  assert.equal(quoteResult.errors.length, 1, messages(quoteMismatch));
  assert.equal(
    quoteResult.errors[0].message,
    "revise resulting statement does not match the final Observed assertion; expected=\"她提到 `manuscript/1.md:7`「可能明天联系」。\" actual=\"她提到 `manuscript/1.md:7`「可能后天联系」。\"",
  );

  const lineMismatch = revisionFixture(
    "她提到 `manuscript/1.md:7`「可能明天联系」。",
    "她提到 `manuscript/1.md:8`「可能明天联系」。",
  );
  const lineResult = validateDraftBaseline(lineMismatch);
  assert.equal(lineResult.valid, false);
  assert.equal(lineResult.errors.length, 1, messages(lineMismatch));
  assert.match(lineResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);

  const proseMismatch = revisionFixture(
    "她提到 `manuscript/1.md:7`「可能明天联系」。",
    "她说 `manuscript/1.md:7`「可能明天联系」。",
  );
  const proseResult = validateDraftBaseline(proseMismatch);
  assert.equal(proseResult.valid, false);
  assert.equal(proseResult.errors.length, 1, messages(proseMismatch));
  assert.match(proseResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);

  const whitespaceMismatch = revisionFixture(
    "她提到 `manuscript/1.md:7`「可能明天联系」。",
    "她提到`manuscript/1.md:7`「可能明天联系」。",
  );
  const whitespaceResult = validateDraftBaseline(whitespaceMismatch);
  assert.equal(whitespaceResult.valid, false);
  assert.equal(whitespaceResult.errors.length, 1, messages(whitespaceMismatch));
  assert.match(whitespaceResult.errors[0].message, /whitespace only/);
  assert.match(whitespaceResult.errors[0].message, /zero-based code-point offset 3/);

  const unquotedCell5 = revisionFixture(
    "她提到 `manuscript/1.md:7`「可能明天联系」。",
    "她提到 `manuscript/1.md:7`。",
  );
  const unquotedResult = validateDraftBaseline(unquotedCell5);
  assert.equal(unquotedResult.valid, false);
  assert.equal(unquotedResult.errors.length, 1, messages(unquotedCell5));
  assert.match(unquotedResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);

  const extraQuoteInCell5 = revisionFixture(
    "She returned at 18:00. (`manuscript/1.md:5`)",
    "She returned at 18:00. (`manuscript/1.md:5`，「At 18:00」)",
  );
  const extraQuoteResult = validateDraftBaseline(extraQuoteInCell5);
  assert.equal(extraQuoteResult.valid, false);
  assert.equal(extraQuoteResult.errors.length, 1, messages(extraQuoteInCell5));
  assert.match(extraQuoteResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);

  const duplicatedTerminalCitationZh = revisionFixture(
    "她提到此事。（`manuscript/1.md:7`）",
    "她提到此事。（`manuscript/1.md:7`）",
  );
  const duplicatedZhResult = validateDraftBaseline(duplicatedTerminalCitationZh);
  assert.equal(duplicatedZhResult.valid, false);
  assert.equal(duplicatedZhResult.errors.length, 1, messages(duplicatedTerminalCitationZh));
  assert.match(duplicatedZhResult.errors[0].message, /revise resulting statement does not match the final Observed assertion/);

  const freeFormWithQuotedCell5 = revisionFixture(
    "A free-form final assertion. See the opening passage.",
    "她提到 `manuscript/1.md:7`「可能明天联系」。",
  );
  assert.equal(validateDraftBaseline(freeFormWithQuotedCell5).valid, true, messages(freeFormWithQuotedCell5));
});

test("draft baseline revision comparison accepts terminal citation support and square brackets", () => {
  for (const observed of [
    "She returned. [manuscript/1.md:5]",
    "She returned. manuscript/1.md:5，「She returned.」",
    "She returned. manuscript/1.md:3；manuscript/1.md:5",
  ]) {
    const markdown = revisionFixture(observed, "She returned.");
    assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
  }

  const mismatch = revisionFixture("She returned. [manuscript/1.md:5]", "She left.");
  assert.match(messages(mismatch), /revise resulting statement does not match the final Observed assertion/);
});

test("draft baseline revision comparison uses existing table escape and code-span handling", () => {
  const cases = [
    {
      assertion: String.raw`She returned \| left.`,
      result: String.raw`She returned \| left.`,
    },
    {
      assertion: "She returned | left.",
      result: "`She returned | left.`",
    },
    {
      assertion: "She returned | left.",
      result: String.raw`She returned \| left.`,
    },
    {
      assertion: String.raw`She returned \| left.`,
      result: "`She returned | left.`",
    },
    {
      assertion: "`She returned | left.`",
      result: String.raw`She returned \| left.`,
    },
    {
      assertion: "`She returned \\| left.`",
      result: "`She returned | left.`",
    },
    {
      assertion: "She returned `briefly | immediately`.",
      result: "She returned `briefly | immediately`.",
    },
  ];
  for (const { assertion, result } of cases) {
    const markdown = fixture({
      observed: [
        "- [O-001] The meeting lasts three days. (`manuscript/1.md:3`)",
        `- [O-002] ${assertion} (\`manuscript/1.md:5\`)`,
      ],
      review: defaultReview().map((row) => row.startsWith("| O-002")
        ? `| O-002 | Today is the first meeting day. | No direct support for first day. | revise | ${result} |`
        : row),
    });
    assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
  }

  const mismatchedCodeSpan = fixture({
    observed: [
      "- [O-001] The meeting lasts three days. (`manuscript/1.md:3`)",
      "- [O-002] She returned `briefly | immediately`. (`manuscript/1.md:5`)",
    ],
    review: defaultReview().map((row) => row.startsWith("| O-002")
      ? "| O-002 | Today is the first meeting day. | No direct support for first day. | revise | She returned `briefly | later`. |"
      : row),
  });
  assert.match(messages(mismatchedCodeSpan), /revise resulting statement does not match the final Observed assertion/);
});

test("draft baseline validation requires identified single-line observed assertions and unique final IDs", () => {
  const unidentified = fixture({ observed: ["- The meeting lasts three days."] });
  assert.match(messages(unidentified), /each assertion must be one single-line bullet/);

  const duplicate = fixture({
    inferred: ["| O-001 | A duplicated assertion. | `manuscript/1.md:3` | None. | Undecided |"],
  });
  assert.match(messages(duplicate), /duplicate final assertion ID: O-001/);
  assert.match(messages(duplicate), /only a destination entry for a recorded move may retain O-NNN; use — for an entry drafted directly in this table/);
});

test("project-aware draft baseline validation accepts exact, ellipsis, multiline, and path-only citations", async (t) => {
  const { project } = await copyProject(t);
  const citations = [
    "`manuscript/chapter-01.md:3`，「At 23:10」",
    "manuscript/chapter-01.md:3，「At 23:10…twelve years of voices.」",
    "manuscript/chapter-01.md:3，「At 23:10...twelve years of voices.」",
    "manuscript/chapter-01.md:3-5，「At 23:10…Ning Lin did not hear」",
    "manuscript/chapter-01.md:3,5，「At 23:10」「Ning Lin did not hear」",
    "manuscript/chapter-01.md:3, 「At 23:10」",
    "manuscript/chapter-01.md:3， 「At 23:10」",
    "manuscript/chapter-01.md:3,5, 「At 23:10」「Ning Lin did not hear」",
    "manuscript/chapter-01.md:3，5， 「At 23:10」「Ning Lin did not hear」",
    "manuscript/chapter-01.md:3. 「At 23:10」",
    "manuscript/chapter-01.md:3，「At 23:10」；manuscript/chapter-01.md:7，「There was salt」",
    "manuscript/chapter-01.md:3",
    "manuscript/chapter-01.md:3-5",
  ];
  for (const citation of citations) {
    const markdown = citationFixture([{ id: "O-001", citation }]);
    const result = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(result.valid, true, result.errors.map((error) => error.message).join("\n"));
  }

  const reversed = citationFixture([{
    id: "O-001",
    citation: "manuscript/chapter-01.md:3，「twelve years of voices.…At 23:10」",
  }]);
  const reversedResult = await validateDraftBaselineWithProject(reversed, project);
  assert.equal(reversedResult.valid, false);
  assert.match(reversedResult.errors[0].message, /ordered ellipsis fragments/);
});

test("project-aware draft baseline validation accepts the raw shipped template outside manuscript/1.md scope", async (t) => {
  const { project } = await copyProject(t, "zh");
  const template = await readFile(draftBaselineTemplate, "utf8");
  assert.equal(validateDraftBaseline(template).valid, true, messages(template));
  const result = await validateDraftBaselineWithProject(template, project);
  assert.equal(result.valid, true, result.errors.map((error) => error.message).join("\n"));
});

test("project-aware draft baseline validation accepts the raw template and legacy authoring prose with isolated manuscript/1.md scope", async (t) => {
  const { project } = await copyProject(t, "zh");
  const lines = Array.from({ length: 31 }, (_, index) => `Line ${index + 1}.`);
  await setChapterLines(project, lines, "manuscript/1.md", true);
  const template = await readFile(draftBaselineTemplate, "utf8");
  assert.equal(validateDraftBaseline(template).valid, true, messages(template));
  const rawResult = await validateDraftBaselineWithProject(template, project);
  assert.equal(rawResult.valid, true, rawResult.errors.map((error) => error.message).join("\n"));

  const legacyTemplate = template.replace(REVIEW_HEADINGS, `${LEGACY_VALIDATOR_AUTHORING}\n\n${REVIEW_HEADINGS}`);
  assert.equal(validateDraftBaseline(legacyTemplate).valid, true, messages(legacyTemplate));
  const legacyResult = await validateDraftBaselineWithProject(legacyTemplate, project);
  assert.equal(legacyResult.valid, true, legacyResult.errors.map((error) => error.message).join("\n"));
});

test("project-aware draft baseline validation checks injected citations only in shipped-template data rows", async (t) => {
  const { project } = await copyProject(t);
  const template = await readFile(draftBaselineTemplate, "utf8");
  const citation = "manuscript/chapter-01.md:3，「not written in the source」";
  const observed = `- [O-001] A cited fact. (${citation})`;
  const inferred = `| — | An interpretation. | ${citation} | It may be unrelated. | Undecided |`;
  const unknown = `| — | A future turn (${citation}) | Unwritten | Does not block diagnosis |`;
  const review = `| O-001 | A cited fact. | ${citation} | keep | — |`;
  const markdown = template
    .replace("### Premise and current conflict\n", `### Premise and current conflict\n\n${observed}\n`)
    .replace(INFERRED_HEADINGS, `${INFERRED_HEADINGS}\n${inferred}`)
    .replace(UNKNOWN_HEADINGS, `${UNKNOWN_HEADINGS}\n${unknown}`)
    .replace(REVIEW_HEADINGS, `${REVIEW_HEADINGS}\n${review}`);
  assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
  const result = await validateDraftBaselineWithProject(markdown, project);
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 4, result.errors.map((error) => error.message).join("\n"));
  for (const row of [observed, inferred, unknown, review]) {
    const baselineLine = markdown.split("\n").findIndex((line) => line === row) + 1;
    assert.ok(
      result.errors.some((error) => error.message === `baseline line ${baselineLine}: direct quotation 1 does not match manuscript/chapter-01.md:3 verbatim or as ordered ellipsis fragments`),
      `Missing citation failure for baseline line ${baselineLine}`,
    );
  }
});

test("project-aware draft baseline validation leaves malformed bare selectors to semantic review", async (t) => {
  const { project } = await copyProject(t);
  for (const selector of ["3-4-1", "3oops"]) {
    const markdown = citationFixture([{
      id: "O-001",
      citation: `manuscript/chapter-01.md:${selector}，「not written in the source」`,
    }]);
    assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
    const result = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(result.valid, true, result.errors.map((error) => error.message).join("\n"));
  }
});

test("project-aware draft baseline validation prevents comma-list prefix fallback", async (t) => {
  const { project } = await copyProject(t);
  const selectors = [
    "3,4oops",
    "3，4oops",
    "3,4,5oops",
    "3，4，5oops",
    "3,4,,5",
    "3，4，，5",
    "3,4-5,6oops",
    "3，4-5，6oops",
  ];
  for (const selector of selectors) {
    const markdown = citationFixture([{
      id: "O-001",
      citation: `manuscript/chapter-01.md:${selector}，「not written in the source」`,
    }]);
    assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
    const result = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(result.valid, true, `${selector}: ${result.errors.map((error) => error.message).join("\n")}`);
  }
});

test("O-003, O-020, and O-026 regressions fail only in project-aware citation mode", async (t) => {
  const { project } = await copyProject(t);
  const lines = Array.from({ length: 57 }, (_, index) => `Line ${index + 1}.`);
  lines[2] = "我也只是帮经理做做笔记。";
  lines[8] = "浴室里有一面大镜子。";
  lines[10] = "我冲出浴室，来到衣柜前。";
  lines[56] = "我就开始享受到了受虐的痛苦。";
  await setChapterLines(project, lines);

  const markdown = citationFixture([
    { id: "O-003", citation: "manuscript/chapter-01.md:3，「我只是帮经理做做笔记」" },
    { id: "O-020", citation: "manuscript/chapter-01.md:57，「我开始享受到了受虐的痛苦」" },
    { id: "O-026", citation: "manuscript/chapter-01.md:7,11，「浴室里有一面大镜子」「来到衣柜前」" },
  ]);
  assert.equal(validateDraftBaseline(markdown).valid, true, messages(markdown));
  const projectResult = await validateDraftBaselineWithProject(markdown, project);
  assert.equal(projectResult.valid, false);
  assert.equal(projectResult.errors.length, 3);
  for (const id of ["O-003", "O-020", "O-026"]) {
    const baselineLine = markdown.split("\n").findIndex((line) => line.includes(`[${id}]`)) + 1;
    assert.ok(
      projectResult.errors.some((error) => error.message.includes(`baseline line ${baselineLine}: direct quotation 1`)),
      `Missing ${id} citation failure`,
    );
  }

  const proposal = path.join(project, "proposal.md");
  await writeFile(proposal, markdown, "utf8");
  const standalone = runValidator(["--draft-baseline", proposal]);
  assert.equal(standalone.status, 0, standalone.stderr);
  assert.match(standalone.stdout, /1 checks, 0 failures/);
  const manifest = runValidator([
    "--manifest", path.join(project, ".author-toolkit", "project.json"),
    "--draft-baseline", proposal,
  ]);
  assert.equal(manifest.status, 0, manifest.stderr);
  assert.match(manifest.stdout, /6 checks, 0 failures/);
  const projectAware = runValidator(["--project-root", project, "--draft-baseline", "proposal.md"]);
  assert.equal(projectAware.status, 1);
  assert.equal(projectAware.stderr.match(/direct quotation 1 does not match/g)?.length, 3);
  const combined = runValidator([
    "--project-root", project,
    "--manifest", path.join(project, ".author-toolkit", "project.json"),
    "--draft-baseline", proposal,
  ]);
  assert.equal(combined.status, 1);
  assert.match(combined.stdout, /11 checks, 1 failures/);
  assert.equal(combined.stderr.match(/direct quotation 1 does not match/g)?.length, 3);
});

test("project-aware draft baseline validation rejects unsafe paths, non-scope files, and invalid lines", async (t) => {
  const { project } = await copyProject(t);
  const cases = [
    ["/tmp/outside.md:1", /portable project-relative path/],
    ["../outside.md:1", /portable project-relative path/],
    ["~/outside.md:1", /portable project-relative path/],
    ["file:///tmp/outside.md:1", /portable project-relative path/],
    ["C:\\outside.md:1", /portable project-relative path/],
    ["manuscript/missing.md:1", /not a current-scope manuscript/],
    ["manuscript/chapter-01.md:0", /1-based inclusive ranges/],
    ["manuscript/chapter-01.md:3-1", /1-based inclusive ranges/],
    ["manuscript/chapter-01.md:92", /cited line 92 is outside/],
  ];
  for (const [citation, expected] of cases) {
    const markdown = citationFixture([{ id: "O-001", citation }]);
    const result = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(result.valid, false, citation);
    assert.match(result.errors.map((error) => error.message).join("\n"), expected, citation);
  }
});

test("draft baseline CLI validates Markdown and resolves project-relative paths", async (t) => {
  const directory = await temporaryDirectory(t);
  const validFile = path.join(directory, "valid.md");
  await writeFile(validFile, fixture({ review: compactKeepReview() }), "utf8");
  const valid = runValidator(["--draft-baseline", validFile]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /1 checks, 0 failures/);

  const invalidFile = path.join(directory, "invalid.md");
  await writeFile(invalidFile, fixture({ inferred: [] }), "utf8");
  const invalid = runValidator(["--draft-baseline", invalidFile]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /O-003 has no recorded destination/);

  const duplicateFile = path.join(directory, "duplicate.md");
  await writeFile(duplicateFile, fixture({
    inferred: ["| O-001 | A duplicated assertion. | `manuscript/1.md:3` | None. | Undecided |"],
  }), "utf8");
  const duplicate = runValidator(["--draft-baseline", duplicateFile]);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /only a destination entry for a recorded move may retain O-NNN; use — for an entry drafted directly in this table/);

  assert.equal(runValidator(["--draft-baseline"]).status, 2);
  const help = runValidator(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /With exactly one --project-root, draft-baseline Markdown also receives/);
  assert.match(help.stdout, /standalone and pure --manifest modes stay structural/);
  assert.match(help.stdout, /disposition summary/);

  const project = path.join(directory, "project");
  await cp(exampleRoot(), project, { recursive: true });
  await writeFile(path.join(project, "proposal.md"), projectFixture(), "utf8");
  const fromProject = runValidator([
    "--project-root", project,
    "--draft-baseline", "proposal.md",
  ], directory);
  assert.equal(fromProject.status, 0, fromProject.stderr);
  assert.match(fromProject.stdout, /proposal\.md/);
});

function headedFixture({
  status = "confirmed",
  scopeId = "scope-example-revision",
  inputVersions = "manuscript/chapter-01.md sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  updatedAt = "2026-12-12T00:00:00Z",
  history = "- 2026-12-12T00:00:00Z (EDIT-001): Author confirmed baseline for scope-example-revision with no content differences.",
  headerLines = null,
  includeHistoryHeading = true,
  overrides = {},
} = {}) {
  const header = headerLines ?? [
    `- Status: ${status}`,
    `- Scope ID: ${scopeId}`,
    `- Input versions: ${inputVersions}`,
    `- Updated at: ${updatedAt}`,
  ];
  const base = projectFixture(overrides).replace(
    "# Draft Baseline\n",
    `# Draft Baseline\n\n${header.join("\n")}\n`,
  );
  if (!includeHistoryHeading) return base;
  return `${base}\n## Author confirmation and revision history\n\n${history}\n`;
}

test("draft baseline validation enforces header Status and confirmed metadata/history", () => {
  const confirmed = headedFixture();
  assert.equal(validateDraftBaseline(confirmed).valid, true, messages(confirmed));

  const multilineInputs = headedFixture({
    headerLines: [
      "- Status: confirmed",
      "- Scope ID: `scope-example-revision`",
      "- Input versions:",
      "  - `manuscript/chapter-01.md`: `sha256:0123456789abcdef`",
      "- Updated at: `2026-12-12T00:00:00Z`",
    ],
  });
  assert.equal(validateDraftBaseline(multilineInputs).valid, true, messages(multilineInputs));

  const proposedEmpty = headedFixture({
    status: "proposed",
    scopeId: "",
    inputVersions: "",
    updatedAt: "",
    history: "None recorded.",
  });
  assert.equal(validateDraftBaseline(proposedEmpty).valid, true, messages(proposedEmpty));

  for (const status of ["draft", "approved", ""]) {
    const invalidStatus = headedFixture({ status });
    assert.equal(validateDraftBaseline(invalidStatus).valid, false, `status=${status}`);
    assert.match(messages(invalidStatus), /unsupported draft-baseline Status/);
  }

  const duplicateStatus = headedFixture({
    headerLines: [
      "- Status: proposed",
      "- Status: confirmed",
      "- Scope ID: scope-example-revision",
      "- Input versions: manuscript/chapter-01.md sha256:abc",
      "- Updated at: 2026-12-12T00:00:00Z",
    ],
  });
  assert.equal(validateDraftBaseline(duplicateStatus).valid, false);
  assert.match(messages(duplicateStatus), /expected at most one - Status: header; found 2/);

  const missingMeta = headedFixture({
    scopeId: "",
    inputVersions: "",
    updatedAt: "",
  });
  assert.equal(validateDraftBaseline(missingMeta).valid, false);
  assert.match(messages(missingMeta), /nonempty - Scope ID: header/);
  assert.match(messages(missingMeta), /nonempty - Input versions: header/);
  assert.match(messages(missingMeta), /nonempty - Updated at: header/);

  const invalidTimestamp = headedFixture({ updatedAt: "not-a-timestamp" });
  assert.equal(validateDraftBaseline(invalidTimestamp).valid, false);
  assert.match(messages(invalidTimestamp), /valid parseable - Updated at: timestamp/);

  const missingHistoryHeading = headedFixture({ includeHistoryHeading: false });
  assert.equal(validateDraftBaseline(missingHistoryHeading).valid, false);
  assert.match(messages(missingHistoryHeading), /expected exactly one ## Author confirmation and revision history heading; found 0/);

  for (const placeholder of [
    "",
    "None",
    "None.",
    "none recorded",
    "None recorded.",
    "- None recorded.",
    "* none.",
    "—",
    "- —",
    "-",
    "- -",
    "N/A",
    "- n/a.",
    "无。",
    "- 暂无记录。",
  ]) {
    const rejected = headedFixture({ history: placeholder });
    assert.equal(validateDraftBaseline(rejected).valid, false, `placeholder=${JSON.stringify(placeholder)}`);
    assert.match(messages(rejected), /at least one substantive entry in ## Author confirmation and revision history/);
  }

  const metalinguisticQuotes = headedFixture({
    overrides: {
      observed: [
        "- [O-001] The narrator never calls \"herself\" helpless. (`manuscript/chapter-01.md:3`)",
        "- [O-002] She returned at 18:00. (`manuscript/chapter-01.md:5`)",
      ],
    },
  });
  assert.equal(validateDraftBaseline(metalinguisticQuotes).valid, true, messages(metalinguisticQuotes));
});

test("project-aware draft baseline validation verifies confirmed Scope ID against current_scope", async (t) => {
  const { project } = await copyProject(t);

  const matching = headedFixture({ scopeId: "scope-example-revision" });
  const matchingResult = await validateDraftBaselineWithProject(matching, project);
  assert.equal(matchingResult.valid, true, matchingResult.errors.map((error) => error.message).join("\n"));

  const mismatched = headedFixture({ scopeId: "scope-other" });
  assert.equal(validateDraftBaseline(mismatched).valid, true, messages(mismatched));
  const mismatchedResult = await validateDraftBaselineWithProject(mismatched, project);
  assert.equal(mismatchedResult.valid, false);
  assert.match(
    mismatchedResult.errors.map((error) => error.message).join("\n"),
    /confirmed draft baseline Scope ID scope-other does not match current_scope\.scope_id scope-example-revision/,
  );

  const proposedMismatched = headedFixture({
    status: "proposed",
    scopeId: "scope-other",
    history: "",
  });
  const proposedResult = await validateDraftBaselineWithProject(proposedMismatched, project);
  assert.equal(proposedResult.valid, true, proposedResult.errors.map((error) => error.message).join("\n"));
});

test("project-aware draft baseline validation scopes table citations per cell without leaking quotations across columns", async (t) => {
  const { project } = await copyProject(t);

  const crossColumnIsolated = projectFixture({
    observed: [
      "- [O-001] She returned | left. (`manuscript/chapter-01.md:3`，「At 23:10」)",
      "- [O-002] The narrator never writes 「not in line 3」. (`manuscript/chapter-01.md:5`)",
    ],
    inferred: [
      "| O-003 | The file entry may be deliberate. | `manuscript/chapter-01.md:3` | Alternative wording mentions 「not in line 3」. | Undecided |",
      "| — | The attendant may return. | `manuscript/chapter-01.md:5` | `a | b` 「not in line 5」 | Undecided |",
    ],
    unknown: [
      "| O-004 | The current meeting day (`manuscript/chapter-01.md:3`) | Unwritten 「not in line 3」 | Does not block diagnosis |",
    ],
    review: [
      "| O-001 | — | — | keep | — |",
      "| O-002 | Drafted with `manuscript/chapter-01.md:3`. | `manuscript/chapter-01.md:3`，「At 23:10」 | revise | The narrator never writes 「not in line 3」. |",
      "| O-003 | Drafted with `manuscript/chapter-01.md:3`. | Support mentions 「not in line 3」 without citing line 3 here. | move to Inferred from the text | Moved note mentioning 「not in line 3」. |",
      "| O-004 | Today is the first day. | `manuscript/chapter-01.md:3` | move to Unknown or unwritten | Unwritten 「not in line 3」 |",
    ],
  });
  assert.equal(validateDraftBaseline(crossColumnIsolated).valid, true, messages(crossColumnIsolated));
  const isolatedResult = await validateDraftBaselineWithProject(crossColumnIsolated, project);
  assert.equal(isolatedResult.valid, true, isolatedResult.errors.map((error) => error.message).join("\n"));

  const sameCellFailures = projectFixture({
    observed: [
      "- [O-001] She returned | left. (`manuscript/chapter-01.md:3`，「wrong in observed bullet」)",
      "- [O-002] She returned at 18:00. (`manuscript/chapter-01.md:5`)",
    ],
    inferred: [
      "| O-003 | The file entry may be deliberate. | `manuscript/chapter-01.md:3` | Alternative cites `manuscript/chapter-01.md:5`，「wrong in inferred col 4」. | Undecided |",
      "| — | Escaped pipe stays in one cell. | `manuscript/chapter-01.md:3` \\| note 「wrong after escaped pipe」 | Unrelated. | Undecided |",
    ],
    unknown: [
      "| O-004 | The current meeting day (`manuscript/chapter-01.md:3`) | Unwritten (`manuscript/chapter-01.md:5`，「wrong in unknown col 3」) | Does not block diagnosis |",
    ],
    review: [
      "| O-001 | — | — | keep | — |",
      "| O-002 | Today is the first day. | `manuscript/chapter-01.md:3`，「wrong in review col 3」 | revise | She returned at 18:00. |",
      "| O-003 | The entry was deliberate. | `manuscript/chapter-01.md:3`，「At 23:10」 | move to Inferred from the text | See `manuscript/chapter-01.md:5`，「wrong in review col 5」 |",
      "| O-004 | Today is the first day. | No direct support. | move to Unknown or unwritten | The current meeting day |",
    ],
  });
  assert.equal(validateDraftBaseline(sameCellFailures).valid, true, messages(sameCellFailures));
  const failureResult = await validateDraftBaselineWithProject(sameCellFailures, project);
  assert.equal(failureResult.valid, false);
  const failureLines = sameCellFailures.split("\n");
  const expectedErrors = [
    {
      needle: "[O-001] She returned | left.",
      location: "manuscript/chapter-01.md:3",
    },
    {
      needle: "wrong in inferred col 4",
      location: "manuscript/chapter-01.md:5",
    },
    {
      needle: "wrong after escaped pipe",
      location: "manuscript/chapter-01.md:3",
    },
    {
      needle: "wrong in unknown col 3",
      location: "manuscript/chapter-01.md:5",
    },
    {
      needle: "wrong in review col 3",
      location: "manuscript/chapter-01.md:3",
    },
    {
      needle: "wrong in review col 5",
      location: "manuscript/chapter-01.md:5",
    },
  ];
  assert.equal(
    failureResult.errors.length,
    expectedErrors.length,
    failureResult.errors.map((error) => error.message).join("\n"),
  );
  for (const { needle, location } of expectedErrors) {
    const baselineLine = failureLines.findIndex((line) => line.includes(needle)) + 1;
    assert.ok(baselineLine > 0, `Could not find fixture line for ${needle}`);
    assert.ok(
      failureResult.errors.some((error) => (
        error.message === `baseline line ${baselineLine}: direct quotation 1 does not match ${location} verbatim or as ordered ellipsis fragments`
      )),
      `Missing expected failure for ${needle} on baseline line ${baselineLine}: ${failureResult.errors.map((error) => error.message).join("\n")}`,
    );
  }
});

test("draft baseline validation returns disposition summary and validate CLI prints it on pass", async (t) => {
  const { directory, project } = await copyProject(t);
  const template = await readFile(draftBaselineTemplate, "utf8");
  const templateStructural = validateDraftBaseline(template);
  assert.equal(templateStructural.valid, true);
  assert.deepEqual(templateStructural.summary, {
    observed: 0,
    review_rows: 0,
    keep: 0,
    revise: 0,
    move_inferred: 0,
    move_unknown: 0,
  });
  const templateProject = await validateDraftBaselineWithProject(template, project);
  assert.equal(templateProject.valid, true);
  assert.deepEqual(templateProject.summary, templateStructural.summary);

  const mixed = projectFixture({
    observed: [
      "- [O-001] The meeting lasts three days. (`manuscript/chapter-01.md:3`)",
      "- [O-002] She returned at 18:00. (`manuscript/chapter-01.md:5`)",
      "- [O-005] Salt remained on the quay. (`manuscript/chapter-01.md:7`)",
    ],
    inferred: [
      "| O-003 | The object may have been left deliberately. | `manuscript/chapter-01.md:3` | It may be unrelated. | Undecided |",
      "| O-006 | The clerk waited for rain. | `manuscript/chapter-01.md:5` | It may be routine. | Undecided |",
      "| — | Directly drafted inference. | `manuscript/chapter-01.md:7` | Alternative. | Undecided |",
    ],
    unknown: [
      "| O-004 | The current meeting day | Unwritten | Does not block diagnosis |",
    ],
    review: [
      "| O-001 | — | — | keep | — |",
      "| O-002 | Today is the first meeting day. | No direct support. | revise | She returned at 18:00. |",
      "| O-003 | The object was left deliberately. | `manuscript/chapter-01.md:3` | move to Inferred from the text | The object may have been left deliberately. |",
      "| O-004 | Today is the first meeting day. | No direct support. | move to Unknown or unwritten | The current meeting day |",
      "| O-005 | — | — | keep | — |",
      "| O-006 | The clerk waited for rain. | `manuscript/chapter-01.md:5` | move to Inferred from the text | The clerk waited for rain. |",
    ],
  });
  const expectedSummary = {
    observed: 3,
    review_rows: 6,
    keep: 2,
    revise: 1,
    move_inferred: 2,
    move_unknown: 1,
  };
  const structural = validateDraftBaseline(mixed);
  assert.equal(structural.valid, true, structural.errors.map((error) => error.message).join("\n"));
  assert.deepEqual(structural.summary, expectedSummary);

  const projectValid = await validateDraftBaselineWithProject(mixed, project);
  assert.equal(projectValid.valid, true, projectValid.errors.map((error) => error.message).join("\n"));
  assert.deepEqual(projectValid.summary, expectedSummary);

  const badCitation = mixed.replace(
    "`manuscript/chapter-01.md:3`",
    "`manuscript/chapter-01.md:3`，「not in source」",
  );
  const projectInvalid = await validateDraftBaselineWithProject(badCitation, project);
  assert.equal(projectInvalid.valid, false);
  assert.deepEqual(projectInvalid.summary, expectedSummary);

  const unsupportedDisposition = fixture({
    review: defaultReview().map((row) => row.startsWith("| O-001")
      ? row.replace("| keep |", "| drop |")
      : row),
  });
  const unsupportedResult = validateDraftBaseline(unsupportedDisposition);
  assert.equal(unsupportedResult.valid, false);
  assert.deepEqual(unsupportedResult.summary, {
    observed: 2,
    review_rows: 4,
    keep: 0,
    revise: 1,
    move_inferred: 1,
    move_unknown: 1,
  });

  const baselineFile = path.join(project, "draft-baseline.md");
  await writeFile(baselineFile, mixed, "utf8");

  const standalone = runValidator(["--draft-baseline", baselineFile], directory);
  assert.equal(standalone.status, 0, standalone.stderr);
  assert.ok(
    standalone.stdout.includes(
      `ok - ${baselineFile}\n  summary: observed=3, review_rows=6 (keep=2, revise=1, move_inferred=2, move_unknown=1)\n`,
    ),
    standalone.stdout,
  );

  const withProject = runValidator(["--project-root", project, "--draft-baseline", "draft-baseline.md"], directory);
  assert.equal(withProject.status, 0, withProject.stderr);
  assert.ok(
    withProject.stdout.includes(
      `ok - ${baselineFile}\n  summary: observed=3, review_rows=6 (keep=2, revise=1, move_inferred=2, move_unknown=1)\n`,
    ),
    withProject.stdout,
  );
  assert.equal(withProject.stdout.match(/  summary:/g)?.length, 1, withProject.stdout);

  const invalidFile = path.join(project, "bad-citation-baseline.md");
  await writeFile(invalidFile, badCitation, "utf8");
  const failingProject = runValidator(["--project-root", project, "--draft-baseline", "bad-citation-baseline.md"], directory);
  assert.equal(failingProject.status, 1);
  assert.doesNotMatch(failingProject.stdout, /  summary:/);
  assert.doesNotMatch(failingProject.stderr, /  summary:/);

  const structuralInvalidFile = path.join(directory, "structural-invalid.md");
  await writeFile(structuralInvalidFile, unsupportedDisposition, "utf8");
  const failingStandalone = runValidator(["--draft-baseline", structuralInvalidFile], directory);
  assert.equal(failingStandalone.status, 1);
  assert.doesNotMatch(failingStandalone.stdout, /  summary:/);
  assert.doesNotMatch(failingStandalone.stderr, /  summary:/);
});

test("draft baseline validation flags bare-citation revise rows as non-blocking warnings", async (t) => {
  const { project } = await copyProject(t);

  const bareReviseSupports = [
    "`manuscript/chapter-01.md:3`",
    "manuscript/chapter-01.md:3",
    "`manuscript/chapter-01.md:3-5`",
    "`manuscript/chapter-01.md:3,5`",
    "`manuscript/chapter-01.md:3`, `manuscript/chapter-01.md:5`",
    "`manuscript/chapter-01.md:3`；`manuscript/chapter-01.md:5`",
    "(`manuscript/chapter-01.md:3`、`manuscript/chapter-01.md:5`)",
    "`manuscript/chapter-01.md:3` / `manuscript/chapter-01.md:5`",
  ];
  for (const support of bareReviseSupports) {
    const markdown = projectFixture({
      review: defaultReview().map((row) => row.startsWith("| O-002")
        ? `| O-002 | Today is the first meeting day. | ${support} | revise | She returned at 18:00. |`
        : row),
    });
    const structural = validateDraftBaseline(markdown);
    assert.equal(structural.valid, true, support);
    assert.deepEqual(structural.errors, [], support);
    assert.equal(structural.warnings.length, 1, support);
    assert.equal(structural.warnings[0].instancePath, "/Source-fidelity review/1/support");
    assert.equal(structural.warnings[0].keyword, "draft-baseline-warning");
    assert.match(structural.warnings[0].message, /revise row for O-002.*bare path-and-line citation/);

    const projectResult = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(projectResult.valid, true, projectResult.errors.map((error) => error.message).join("\n"));
    assert.deepEqual(projectResult.warnings, structural.warnings, support);
  }

  const substantiveReviseSupports = [
    "No direct support for first day.",
    "`manuscript/chapter-01.md:3` records 23:10 rather than first day.",
    "`manuscript/chapter-01.md:3` 仅写时间，未写首日。",
    "`manuscript/chapter-01.md:3`，「At 23:10」",
    "「At 23:10」（`manuscript/chapter-01.md:3`）",
  ];
  for (const support of substantiveReviseSupports) {
    const markdown = projectFixture({
      review: defaultReview().map((row) => row.startsWith("| O-002")
        ? `| O-002 | Today is the first meeting day. | ${support} | revise | She returned at 18:00. |`
        : row),
    });
    const structural = validateDraftBaseline(markdown);
    assert.equal(structural.valid, true, support);
    assert.deepEqual(structural.warnings, [], support);

    const projectResult = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(projectResult.valid, true, projectResult.errors.map((error) => error.message).join("\n"));
    assert.deepEqual(projectResult.warnings, [], support);
  }

  const nonReviseBare = projectFixture({
    review: [
      "| O-001 | The meeting lasts three days. | `manuscript/chapter-01.md:3` | keep | — |",
      "| O-002 | Today is the first meeting day. | No direct support for first day. | revise | She returned at 18:00. |",
      "| O-003 | The object was left deliberately. | `manuscript/chapter-01.md:3` | move to Inferred from the text | The object may have been left deliberately. |",
      "| O-004 | Today is the first meeting day. | `manuscript/chapter-01.md:5` | move to Unknown or unwritten | The current meeting day |",
    ],
  });
  assert.deepEqual(validateDraftBaseline(nonReviseBare).warnings, []);
  assert.deepEqual((await validateDraftBaselineWithProject(nonReviseBare, project)).warnings, []);
});

test("validate CLI prints non-blocking draft-baseline warnings on pass and exits 0", async (t) => {
  const { directory, project } = await copyProject(t);

  const help = runValidator(["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /non-blocking warning lines/);

  const warnedMarkdown = projectFixture({
    review: defaultReview().map((row) => row.startsWith("| O-002")
      ? "| O-002 | Today is the first meeting day. | `manuscript/chapter-01.md:5` | revise | She returned at 18:00. |"
      : row),
  });
  const warnedFile = path.join(project, "warned-baseline.md");
  await writeFile(warnedFile, warnedMarkdown, "utf8");

  const standalone = runValidator(["--draft-baseline", warnedFile], directory);
  assert.equal(standalone.status, 0, standalone.stderr);
  assert.equal(standalone.stderr, "");
  assert.match(standalone.stdout, /ok - .*warned-baseline\.md/);
  assert.match(standalone.stdout, /  summary: observed=2, review_rows=4 \(keep=1, revise=1, move_inferred=1, move_unknown=1\)/);
  assert.match(
    standalone.stdout,
    /  warning: \/Source-fidelity review\/1\/support revise row for O-002 cites only bare path-and-line citation\(s\) without explanatory rationale or verbatim quotation/,
  );
  assert.match(standalone.stdout, /1 checks, 0 failures/);

  const withProject = runValidator(["--project-root", project, "--draft-baseline", "warned-baseline.md"], directory);
  assert.equal(withProject.status, 0, withProject.stderr);
  assert.equal(withProject.stderr, "");
  assert.match(
    withProject.stdout,
    /  warning: \/Source-fidelity review\/1\/support revise row for O-002 cites only bare path-and-line citation\(s\) without explanatory rationale or verbatim quotation/,
  );
  assert.match(withProject.stdout, /6 checks, 0 failures/);

  const cleanFile = path.join(project, "clean-baseline.md");
  await writeFile(cleanFile, projectFixture(), "utf8");
  const clean = runValidator(["--draft-baseline", cleanFile], directory);
  assert.equal(clean.status, 0, clean.stderr);
  assert.doesNotMatch(clean.stdout, /  warning:/);

  const failingWarned = warnedMarkdown.replace(
    "- [O-001] The meeting lasts three days. (`manuscript/chapter-01.md:3`)",
    "- [O-001] The meeting lasts three days. (`manuscript/chapter-01.md:3`，「not in source」)",
  );
  const failingFile = path.join(project, "failing-warned-baseline.md");
  await writeFile(failingFile, failingWarned, "utf8");
  const failing = runValidator(["--project-root", project, "--draft-baseline", "failing-warned-baseline.md"], directory);
  assert.equal(failing.status, 1);
  assert.doesNotMatch(failing.stdout, /  warning:/);
});

test("project-aware draft baseline validation avoids cross-clause quotation misbinding in multi-citation cells", async (t) => {
  const { project } = await copyProject(t, "zh");
  const lines = Array.from({ length: 25 }, (_, index) => `第${index + 1}行内容。`);
  lines[12] = "她看见甲，又看见乙。";
  lines[18] = "那是黑色皮革做的。";
  await setChapterLines(project, lines, "manuscript/1.md", true);

  const reviewWithSupport = (support) => fixture({
    observed: [
      "- [O-001] 房内可见甲与乙。 (`manuscript/1.md:13`)",
      "- [O-002] 物品是黑色皮革做的。 (`manuscript/1.md:19`)",
    ],
    inferred: [],
    unknown: [],
    review: [
      "| O-001 | — | — | keep | — |",
      `| O-002 | 第13行写到了黑色。 | ${support} | revise | 物品是黑色皮革做的。 |`,
    ],
  });

  const validSupports = [
    "所引 manuscript/1.md:13 只支持「甲」与「乙」；「黑色」仅见于 manuscript/1.md:19「那是黑色皮革做的」",
    "所引 manuscript/1.md:13 只支持「甲」与「乙」; 「黑色」仅见于 manuscript/1.md:19「那是黑色皮革做的」",
    "所引 manuscript/1.md:13 只支持「甲」与「乙」。「黑色」仅见于 manuscript/1.md:19「那是黑色皮革做的」",
    "所引 manuscript/1.md:13 支持「甲」；「不存在」未见于 manuscript/1.md:13，见于 manuscript/1.md:19「那是黑色皮革做的」",
    "所引 manuscript/1.md:13 支持「甲」；「不存在」未见于 manuscript/1.md:19",
    "所引 manuscript/1.md:13 支持「甲」；「不存在」与「同样不存在」未见于 manuscript/1.md:19",
    "manuscript/1.md:13. 「甲」",
  ];
  for (const support of validSupports) {
    const markdown = reviewWithSupport(support);
    assert.equal(validateDraftBaseline(markdown).valid, true, `${support}: ${messages(markdown)}`);
    const result = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(result.valid, true, `${support}: ${result.errors.map((error) => error.message).join("\n")}`);
    assert.deepEqual(result.warnings, [], support);
  }

  const failingCases = [
    {
      support: "所引 manuscript/1.md:13 只支持「错误甲」与「乙」；「黑色」仅见于 manuscript/1.md:19「那是黑色皮革做的」",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "所引 manuscript/1.md:13 只支持「甲」与「错误乙」；「黑色」仅见于 manuscript/1.md:19「那是黑色皮革做的」",
      expected: /direct quotation 2 does not match manuscript\/1\.md:13/,
    },
    {
      support: "所引 manuscript/1.md:13 只支持「甲」与「乙」；「黑色」仅见于 manuscript/1.md:19「错误皮革」",
      expected: /direct quotation 1 does not match manuscript\/1\.md:19/,
    },
    {
      support: "manuscript/1.md:13。「wrong」",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13；「wrong」",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13. 「wrong」",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13「wrong」对照 manuscript/1.md:19",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13，「wrong」，对照 manuscript/1.md:19",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13. 「wrong」；manuscript/1.md:19「那是黑色皮革做的」",
      expected: /direct quotation 1 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13「她看见甲，又看见乙。」「wrong」对照 manuscript/1.md:19",
      expected: /direct quotation 2 does not match manuscript\/1\.md:13/,
    },
    {
      support: "manuscript/1.md:13「甲」；这里误引「wrong」。见 manuscript/1.md:19",
      expected: /direct quotation 2 does not match manuscript\/1\.md:13/,
    },
  ];
  for (const { support, expected } of failingCases) {
    const markdown = reviewWithSupport(support);
    assert.equal(validateDraftBaseline(markdown).valid, true, `${support}: ${messages(markdown)}`);
    const result = await validateDraftBaselineWithProject(markdown, project);
    assert.equal(result.valid, false, support);
    assert.equal(result.errors.length, 1, `${support}: ${result.errors.map((error) => error.message).join("\n")}`);
    assert.match(result.errors[0].message, expected, support);
  }
});

test("isPlaceholderHistoryLine classifies English and Chinese placeholders without misclassifying substantive entries", () => {
  const placeholders = [
    "",
    "   ",
    "-",
    "- -",
    "—",
    "- —",
    "None",
    "None.",
    "None yet.",
    "none recorded",
    "None recorded yet.",
    "- None recorded.",
    "* none.",
    "- _None recorded._",
    "N/A",
    "- n/a.",
    "- TBD",
    "- No author confirmation.",
    "- No author confirmation yet.",
    "- No author confirmation recorded yet.",
    "- No author confirmation or revision history.",
    "- No author confirmation or revision history yet.",
    "- No author confirmation or revision records.",
    "- No confirmation or revision history recorded.",
    "- No revision history yet.",
    "- No history recorded.",
    "- Pending author confirmation.",
    "- (Pending author confirmation.)",
    "- *Awaiting author confirmation.*",
    "- Waiting for author confirmation.",
    "- To be confirmed by the author.",
    "- Not yet confirmed.",
    "- Not confirmed yet.",
    "- Unconfirmed.",
    "无。",
    "- 暂无。",
    "- 暂无记录。",
    "- 尚无记录。",
    "- 尚无作者确认或修订记录。",
    "- 暂无作者确认或修订记录。",
    "- 暂无作者确认记录。",
    "- 暂无作者确认。",
    "- 无作者确认或修订记录。",
    "- 目前尚无作者确认或修订记录。",
    "- 当前暂无作者确认记录。",
    "- （尚无作者确认或修订记录。）",
    "- 待作者确认。",
    "- 等待作者确认",
    "- （待作者确认）",
    "- 待确认。",
    "- 尚未经作者确认。",
    "- 尚未作者确认。",
    "- 暂未确认。",
    "- 未确认。",
  ];
  for (const line of placeholders) {
    assert.equal(isPlaceholderHistoryLine(line), true, `expected placeholder: ${JSON.stringify(line)}`);
  }

  const substantive = [
    "- 2026-12-12T00:00:00Z (EDIT-001): Author confirmed baseline for scope-example-revision with no content differences.",
    "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.",
    "- 2026-12-12T17:13:14Z (EDIT-001): 作者确认基线，无内容差异。",
    "- 2026-12-12T17:13:14Z (EDIT-002): 作者已确认当前基线，暂无需修订。",
    "- 2026-12-12 (EDIT-001): No revisions requested; author confirmed.",
    "- 2026-12-12 (EDIT-001): Author confirmed baseline (pending chapter 2).",
    "- Author confirmed the baseline on 2026-12-12.",
    "- 作者于 2026-12-12 确认当前基线。",
    "- 待作者确认后已于 2026-12-12 补充确认。",
    "- EDIT-001: Confirmed.",
  ];
  for (const line of substantive) {
    assert.equal(isPlaceholderHistoryLine(line), false, `expected substantive: ${JSON.stringify(line)}`);
  }
});

test("draft baseline validation warns on placeholder history lines when proposed and still rejects them when confirmed", async (t) => {
  const { directory, project } = await copyProject(t);

  for (const placeholder of [
    "- 尚无作者确认或修订记录。",
    "- 暂无作者确认记录。",
    "- 待作者确认。",
    "- No author confirmation or revision history yet.",
    "- Pending author confirmation.",
  ]) {
    const proposed = headedFixture({
      status: "proposed",
      history: placeholder,
    });
    const structural = validateDraftBaseline(proposed);
    assert.equal(structural.valid, true, `${placeholder}: ${messages(proposed)}`);
    assert.deepEqual(structural.errors, [], placeholder);
    assert.equal(structural.warnings.length, 1, placeholder);
    assert.equal(structural.warnings[0].instancePath, "/Author confirmation and revision history");
    assert.equal(structural.warnings[0].keyword, "draft-baseline-warning");
    assert.match(structural.warnings[0].message, /1 placeholder line\(s\)/);

    const projectResult = await validateDraftBaselineWithProject(proposed, project);
    assert.equal(projectResult.valid, true, projectResult.errors.map((error) => error.message).join("\n"));
    assert.deepEqual(projectResult.warnings, structural.warnings, placeholder);

    const confirmed = headedFixture({
      status: "confirmed",
      history: placeholder,
    });
    assert.equal(validateDraftBaseline(confirmed).valid, false, `confirmed should reject ${placeholder}`);
    assert.match(messages(confirmed), /at least one substantive entry in ## Author confirmation and revision history/);
  }

  const multiplePlaceholders = headedFixture({
    status: "proposed",
    history: "- 尚无作者确认或修订记录。\n- Pending author confirmation.",
  });
  const multiResult = validateDraftBaseline(multiplePlaceholders);
  assert.equal(multiResult.valid, true, messages(multiplePlaceholders));
  assert.equal(multiResult.warnings.length, 1);
  assert.match(multiResult.warnings[0].message, /2 placeholder line\(s\)/);

  const mixedProposed = headedFixture({
    status: "proposed",
    history: "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.\n- 暂无作者确认记录。",
  });
  const mixedResult = validateDraftBaseline(mixedProposed);
  assert.equal(mixedResult.valid, true, messages(mixedProposed));
  assert.equal(mixedResult.warnings.length, 1);
  assert.equal(mixedResult.warnings[0].keyword, "draft-baseline-warning");

  const emptyProposed = headedFixture({
    status: "proposed",
    history: "",
  });
  assert.equal(validateDraftBaseline(emptyProposed).valid, true);
  assert.deepEqual(validateDraftBaseline(emptyProposed).warnings, []);

  const substantiveProposed = headedFixture({
    status: "proposed",
    history: "- 2026-11-01T00:00:00Z (EDIT-001): Prior baseline confirmation.",
  });
  assert.equal(validateDraftBaseline(substantiveProposed).valid, true);
  assert.deepEqual(validateDraftBaseline(substantiveProposed).warnings, []);

  const warnedFile = path.join(project, "proposed-placeholder-baseline.md");
  await writeFile(warnedFile, headedFixture({
    status: "proposed",
    history: "- 尚无作者确认或修订记录。",
  }), "utf8");
  const cliResult = runValidator(["--project-root", project, "--draft-baseline", "proposed-placeholder-baseline.md"], directory);
  assert.equal(cliResult.status, 0, cliResult.stderr);
  assert.equal(cliResult.stderr, "");
  assert.match(
    cliResult.stdout,
    /  warning: \/Author confirmation and revision history proposed draft baseline contains 1 placeholder line\(s\)/,
  );
});

test("project-aware draft baseline validation warns on verbatim ASCII and Chinese quotes in Observed bullets", async (t) => {
  const { directory: enDir, project: enProject } = await copyProject(t, "en");
  const { project: zhProject } = await copyProject(t, "zh");

  const asciiQuoted = citationFixture([{
    id: "O-001",
    assertion: "The archive lost voices \"At 23:10\" and \" At 23:10 \" again.",
    citation: "`manuscript/chapter-01.md:3`",
  }]);
  assert.deepEqual(validateDraftBaseline(asciiQuoted).warnings, []);
  const asciiResult = await validateDraftBaselineWithProject(asciiQuoted, enProject);
  assert.equal(asciiResult.valid, true, asciiResult.errors.map((error) => error.message).join("\n"));
  assert.equal(asciiResult.warnings.length, 1);
  assert.equal(asciiResult.warnings[0].keyword, "draft-baseline-warning");
  assert.match(asciiResult.warnings[0].instancePath, /^\/Observed in the text\/\d+$/);
  const asciiLine = asciiQuoted.split("\n").findIndex((line) => line.includes("[O-001]")) + 1;
  assert.match(
    asciiResult.warnings[0].message,
    new RegExp(`^baseline line ${asciiLine}: Observed assertion quotes "At 23:10" verbatim from cited manuscript line\\(s\\);.*「…」`),
  );

  const unionQuoted = citationFixture([{
    id: "O-001",
    assertion: "She recalls \"At 23:10\" and \"Ning Lin did not hear\" across lines.",
    citation: "`manuscript/chapter-01.md:3`, `manuscript/chapter-01.md:5`",
  }]);
  const unionResult = await validateDraftBaselineWithProject(unionQuoted, enProject);
  assert.equal(unionResult.valid, true, unionResult.errors.map((error) => error.message).join("\n"));
  assert.equal(unionResult.warnings.length, 2);
  assert.match(unionResult.warnings[0].message, /quotes "At 23:10" verbatim/);
  assert.match(unionResult.warnings[1].message, /quotes "Ning Lin did not hear" verbatim/);

  const rangeQuoted = citationFixture([{
    id: "O-001",
    assertion: "Across the opening, \"Ning Lin did not hear\" is stated.",
    citation: "`manuscript/chapter-01.md:3-5`",
  }]);
  const rangeResult = await validateDraftBaselineWithProject(rangeQuoted, enProject);
  assert.equal(rangeResult.valid, true, rangeResult.errors.map((error) => error.message).join("\n"));
  assert.equal(rangeResult.warnings.length, 1);
  assert.match(rangeResult.warnings[0].message, /quotes "Ning Lin did not hear" verbatim/);

  const zhQuoted = citationFixture([{
    id: "O-001",
    assertion: "正文写到“潮汐声音馆”宣布弄丢声音，且重复“潮汐声音馆”。",
    citation: "`manuscript/chapter-01.md:3`",
  }]);
  const zhResult = await validateDraftBaselineWithProject(zhQuoted, zhProject);
  assert.equal(zhResult.valid, true, zhResult.errors.map((error) => error.message).join("\n"));
  assert.equal(zhResult.warnings.length, 1);
  assert.equal(zhResult.warnings[0].keyword, "draft-baseline-warning");
  assert.match(zhResult.warnings[0].message, /quotes "潮汐声音馆" verbatim/);

  const uncitedLineQuote = citationFixture([{
    id: "O-001",
    assertion: "She recalls \"Ning Lin did not hear\" later.",
    citation: "`manuscript/chapter-01.md:3`",
  }]);
  const uncitedResult = await validateDraftBaselineWithProject(uncitedLineQuote, enProject);
  assert.equal(uncitedResult.valid, true, uncitedResult.errors.map((error) => error.message).join("\n"));
  assert.deepEqual(uncitedResult.warnings, []);

  const enBracketWrappedQuotes = citationFixture([{
    id: "O-001",
    assertion: "The error text is quoted properly.",
    citation: "`manuscript/chapter-01.md:11`，「\"CATALOG INDEX UNAVAILABLE. SOURCE MEDIA MAY BE DEGRADED.\"」",
  }]);
  const enBracketWrappedResult = await validateDraftBaselineWithProject(enBracketWrappedQuotes, enProject);
  assert.equal(enBracketWrappedResult.valid, true, enBracketWrappedResult.errors.map((error) => error.message).join("\n"));
  assert.deepEqual(enBracketWrappedResult.warnings, []);

  const customLines = [
    "# Chapter 1",
    "",
    "A 3 盐 𠀀 At 23:10 exact phrase.",
  ];
  await setChapterLines(enProject, customLines);
  const nonWarningCases = [
    citationFixture([{
      id: "O-001",
      assertion: "The narrator never calls \"herself\" helpless.",
      citation: "`manuscript/chapter-01.md:3`",
    }]),
    citationFixture([{
      id: "O-001",
      assertion: "Single code points \"A\", \"3\", “盐”, and \"𠀀\" do not trigger warnings.",
      citation: "`manuscript/chapter-01.md:3`",
    }]),
    citationFixture([{
      id: "O-001",
      assertion: "Code spans `\"At 23:10\"` and `“exact phrase”` are ignored.",
      citation: "`manuscript/chapter-01.md:3`",
    }]),
    citationFixture([{
      id: "O-001",
      assertion: "Corner brackets are already verified.",
      citation: "`manuscript/chapter-01.md:3`，「At 23:10」",
    }]),
    fixture({
      observed: [
        "- [O-001] Free-form assertion with \"At 23:10\" and no path citation.",
      ],
      inferred: [],
      unknown: [],
      review: [
        "| O-001 | — | — | keep | — |",
      ],
    }),
    projectFixture({
      observed: [
        "- [O-001] The archive opened. (`manuscript/chapter-01.md:3`)",
        "- [O-002] She returned at 18:00. (`manuscript/chapter-01.md:3`)",
      ],
      inferred: [
        "| O-003 | Interpretation mentions \"At 23:10\" and “exact phrase”. | `manuscript/chapter-01.md:3` | Unrelated. | Undecided |",
      ],
      unknown: [
        "| O-004 | Unknown topic \"At 23:10\" | Unwritten “exact phrase” | Does not block diagnosis |",
      ],
      review: [
        "| O-001 | — | — | keep | — |",
        "| O-002 | Drafted \"At 23:10\" | Support notes \"At 23:10\" in `manuscript/chapter-01.md:3`. | revise | She returned at 18:00. |",
        "| O-003 | Drafted | `manuscript/chapter-01.md:3` | move to Inferred from the text | Interpretation mentions \"At 23:10\" |",
        "| O-004 | Drafted | No direct support. | move to Unknown or unwritten | Unknown topic \"At 23:10\" |",
      ],
    }),
  ];
  for (const markdown of nonWarningCases) {
    const result = await validateDraftBaselineWithProject(markdown, enProject);
    assert.equal(result.valid, true, result.errors.map((error) => error.message).join("\n"));
    assert.deepEqual(result.warnings, [], markdown);
  }

  const bracketWrappedQuotes = citationFixture([{
    id: "O-001",
    assertion: "The dialog is quoted properly.",
    citation: "`manuscript/chapter-01.md:11`，「“目录索引不可用。源介质可能已损坏。”」",
  }]);
  const bracketWrappedResult = await validateDraftBaselineWithProject(bracketWrappedQuotes, zhProject);
  assert.equal(bracketWrappedResult.valid, true, bracketWrappedResult.errors.map((error) => error.message).join("\n"));
  assert.deepEqual(bracketWrappedResult.warnings, []);

  const warnedFile = path.join(enProject, "verbatim-quote-warning.md");
  await writeFile(warnedFile, asciiQuoted, "utf8");
  const cliProject = runValidator(["--project-root", enProject, "--draft-baseline", "verbatim-quote-warning.md"], enDir);
  assert.equal(cliProject.status, 0, cliProject.stderr);
  assert.equal(cliProject.stderr, "");
  assert.match(cliProject.stdout, /ok - .*verbatim-quote-warning\.md/);
  assert.match(
    cliProject.stdout,
    new RegExp(`  warning: /Observed in the text/\\d+ baseline line ${asciiLine}: Observed assertion quotes "At 23:10" verbatim from cited manuscript line\\(s\\)`),
  );
  assert.match(cliProject.stdout, /0 failures/);

  const json = runValidator(["--project-root", enProject, "--draft-baseline", warnedFile, "--json"], enDir);
  assert.equal(json.status, 0, json.stderr);
  const check = JSON.parse(json.stdout).checks.at(-1);
  assert.equal(check.summary.observed, 1);
  assert.equal(check.warnings[0].keyword, "draft-baseline-warning");
  assert.match(check.warnings[0].message, /verbatim/);
  assert.doesNotMatch(json.stdout, /At 23:10/);

  const mismatch = path.join(enProject, "mismatch.md");
  await writeFile(mismatch, revisionFixture("Original wording. (`manuscript/1.md:5`)", "Replacement wording."));
  const failed = runValidator(["--draft-baseline", mismatch, "--json"], enDir);
  assert.equal(failed.status, 1);
  assert.match(JSON.parse(failed.stdout).checks[0].errors[0].message, /resulting statement/);
  assert.doesNotMatch(failed.stdout, /Original wording|Replacement wording/);

  const cliStandalone = runValidator(["--draft-baseline", warnedFile], enDir);
  assert.equal(cliStandalone.status, 0, cliStandalone.stderr);
  assert.doesNotMatch(cliStandalone.stdout, /  warning:/);
});
