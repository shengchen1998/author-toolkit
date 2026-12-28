export const proseAudits = new Map([
  ["active-passive", ["zh-passive-constructions", "zh-agency", "zh-context"]],
  ["parallel-structure", ["zh-parallel-syntax", "zh-semantic-roles"]],
  ["sentence-variance", ["zh-segmentation", "zh-length-distribution", "zh-rhythm-runs"]],
  ["readability", ["zh-sentence-load", "zh-paragraph-load", "zh-vocabulary-access"]],
  ["echoes", ["zh-local-repetition", "zh-echo-context"]],
  ["frequency", ["zh-segmentation", "zh-frequency-profile", "zh-frequency-context"]],
  ["crutch-words", ["zh-configured-terms", "zh-crutch-frequency", "zh-crutch-context"]],
  ["filter-words", ["zh-filter-candidates", "zh-perception-purpose"]],
  ["adverb", ["zh-adverb-candidates", "zh-verb-strength", "zh-adverb-repetition"]],
  ["dialogue-tags", ["zh-dialogue-boundaries", "zh-attribution", "zh-tag-variation"]],
  ["sticky-sentences", ["zh-function-word-load", "zh-nominal-style", "zh-sentence-clarity"]],
  ["sentence-starters", ["zh-opening-segmentation", "zh-opening-patterns"]],
  ["tense-consistency", ["zh-aspect-markers", "zh-time-expressions", "zh-timeline-consistency"]],
  ["invented-term-consistency", ["zh-term-variants", "zh-format-consistency"]],
  ["cliches", ["zh-cliche-catalog", "zh-cliche-context"]],
  ["pronoun-clarity", ["zh-pronoun-antecedents", "zh-zero-subject"]],
  ["show-vs-tell", ["zh-emotion-presentation", "zh-dramatization-purpose"]],
  ["pov-consistency", ["zh-viewpoint-boundary", "zh-knowledge-boundary", "zh-perception-boundary"]],
]);

function sameChecks(values, expected) {
  return values.length === expected.size && new Set(values).size === values.length &&
    values.every((value) => expected.has(value));
}

function differences(values, expected) {
  const unique = new Set(values);
  const parts = [];
  for (const [label, names] of [
    ["missing", [...expected].filter((name) => !unique.has(name))],
    ["extra", [...unique].filter((name) => !expected.has(name))],
    ["duplicate", [...unique].filter((name) => values.indexOf(name) !== values.lastIndexOf(name))],
  ]) {
    if (names.length) parts.push(`${label}=${names.map((name) => name || "(empty)").join(",")}`);
  }
  return parts.join("; ");
}

function error(instancePath, message) {
  return { instancePath, keyword: "prose-coverage", message, params: {} };
}

function declarations(notes) {
  const fields = new Map();
  let ambiguous = false;
  for (const part of notes.split(/[;\r\n]|[ \t]+(?=[a-z][\w-]*=)/i)) {
    const field = part.trim().replace(/^(full|partial|skipped)\s+(?:language\s+)?coverage\b/i, "coverage=$1");
    const assignment = field.match(/^(scope_id|operation_coverage|requested_audits|subchecks)=(.*)$/);
    const summary = field.match(/^(?:language\s+)?coverage\s*(?:[:=]|\bis\b)\s*(full|partial|skipped)(?:\s*\(([a-z]{2,3}(?:-[a-z0-9]{2,8})*)\))?\.?$/i);
    if (!assignment && !summary) {
      if (/\b(?:scope_id|operation_coverage|requested_audits|subchecks|coverage)\b/i.test(field)) ambiguous = true;
      continue;
    }
    const key = assignment ? assignment[1] : "coverage";
    if (fields.has(key)) ambiguous = true;
    fields.set(key, assignment ? assignment[2].trim() : summary[1].toLowerCase());
    if (summary?.[2]) fields.set("language", summary[2].trim());
  }
  const list = (key) => fields.get(key)?.split(",").map((value) => value.trim());
  return {
    checks: list("subchecks") ?? [], requested: list("requested_audits") ?? null,
    scope: fields.get("scope_id"), language: fields.get("language"),
    incomplete: !ambiguous && ["operation_coverage", "coverage"].some((key) =>
      ["partial", "skipped"].includes(fields.get(key))),
    full: !ambiguous && fields.get("operation_coverage") === "full" && fields.get("coverage") === "full",
  };
}

export function proseLanguageFamily(language) {
  return typeof language === "string" ? language.match(/^(en|zh)(?:-|$)/i)?.[1].toLowerCase() : undefined;
}

function identity(report, scopeId, projectLanguage, location, unit, fields = declarations(report.engine.notes)) {
  const errors = [];
  const named = proseAudits.has(report.audit);
  const label = unit ? `unit ${unit.unit_id}` : `${named ? "report" : "synthesis"} ${report.report_id}`;
  const fail = (message) => errors.push(error(location, `${label}: ${message}`));
  const { checks, requested, scope, language, full } = fields;
  const projectFamily = proseLanguageFamily(projectLanguage);
  const reportFamily = proseLanguageFamily(report.language);
  const chinese = reportFamily === "zh";
  const matches = [...proseAudits.keys()].filter((audit) =>
    chinese ? proseAudits.get(audit).every((check) => checks.includes(check)) : checks.includes(audit));
  const standard = named || requested !== null || matches.length > 0 ||
    ((chinese || projectFamily === "zh") && report.skill.name === "prose-mechanics" && report.audit === "prose") ||
    unit?.subchecks.some((name) => proseAudits.has(name) ||
      (chinese && [...proseAudits.values()].some((names) => names.includes(name))));
  if (!standard) return { audits: [], errors };

  const audits = requested ?? (named ? [report.audit] : matches);
  if (!audits.length || new Set(audits).size !== audits.length || audits.some((audit) => !proseAudits.has(audit)) ||
      (named && (audits.length !== 1 || audits[0] !== report.audit)) || (unit && audits.length !== 1)) {
    const detail = requested !== null ? `requested_audits=${requested.join(",") || "(empty or repeated)"}`
      : `subchecks=${checks.join(",") || "(missing or repeated)"}`;
    fail(`invalid standard prose audit identity for ${report.audit}: ${detail}`);
    return { audits: [], errors };
  }
  const mixed = !unit && !named && projectLanguage?.toLowerCase() === "und" && report.language.toLowerCase() === "und";
  const expected = new Set(audits.flatMap((audit) => chinese ? proseAudits.get(audit) : [audit]));
  if (!mixed && !sameChecks(checks, expected)) fail(`report prose subchecks: ${differences(checks, expected)}`);
  if (unit && !sameChecks(unit.subchecks, expected) && !sameChecks(unit.subchecks, new Set(checks))) {
    fail(`unit prose subchecks: ${differences(unit.subchecks, expected)}`);
  }
  if (!named && report.audit !== "prose") fail(`conflicting standard prose audit: ${report.audit}`);
  if (report.skill.name !== "prose-mechanics") fail(`standard prose requires prose-mechanics, found ${report.skill.name}`);
  const coverageFamily = mixed ? language?.toLowerCase() : proseLanguageFamily(language);
  if ((!mixed && !reportFamily) || (projectFamily && reportFamily !== projectFamily) ||
      (language && coverageFamily !== (mixed ? "und" : reportFamily))) {
    fail(`conflicting prose language: project=${projectLanguage}, report=${report.language}, coverage=${language ?? "unspecified"}`);
  }
  if (report.stage !== "prose" || scope !== scopeId || !full || report.engine.degraded) {
    fail(`standard prose coverage requires the matching scope_id=${scopeId}, full operation and language coverage and a non-degraded run`);
  }
  if (new Set(report.inputs.map((input) => input.path)).size !== report.inputs.length) {
    fail("duplicate prose report input path");
  }
  return { audits, errors, checks, chinese, mixed, explicit: requested !== null };
}

export function prosePublicationIdentity(report, manifest, accumulate) {
  const fields = declarations(report.engine.notes);
  if (!accumulate && (report.engine.degraded || fields.incomplete)) return null;
  return identity(report, manifest.current_scope?.scope_id, manifest.language, "/engine/notes", null, fields);
}

// Only a synthesis can derive its declarations from already verified work.
// Keep any supplied declarations intact so conflicting claims fail validation.
export function composeProseNotes(notes, records, request) {
  const { requested, checks } = declarations(notes);
  const additions = [];
  if (requested === null) additions.push(`requested_audits=${request.audits.join(",")}`);
  if (!checks.length) {
    const names = new Set(records.flatMap(({ identity }) => identity.checks));
    additions.push(`subchecks=${[...names].join(",")}`);
  }
  return [notes, ...additions].join("; ");
}

export function proseUnitIdentity(unit, report, location, manifest = {}) {
  const scopeFiles = manifest.current_scope?.files;
  const result = identity(report, unit.scope_id, manifest.language, location, unit);
  if (result.audits.length) {
    const paths = new Set();
    const dependencies = new Set(unit.dependencies.map((file) => file.path));
    for (const file of unit.paths) {
      if (dependencies.has(file.path) || (scopeFiles && !scopeFiles.some((item) => item.path === file.path))) {
        result.errors.push(error(location, `unit ${unit.unit_id}: prose path must be a target-scope manuscript path distinct from dependencies: ${file.path}`));
      }
      const input = report.inputs.find((item) => item.path === file.path);
      if (!input || input.version_type !== "sha256" || input.version.toLowerCase() !== file.sha256 || paths.has(file.path)) {
        result.errors.push(error(location, `prose unit path must match a unique SHA-256 source input: ${file.path}`));
      }
      paths.add(file.path);
    }
    if (unit.kind !== "local" || unit.coverage !== "full") {
      result.errors.push(error(location, "standard prose coverage requires full local coverage units"));
    }
  }
  return result;
}

export function validateProseComposition(records, synthesis, manifest, location, request) {
  const { scope_id: scopeId, files } = manifest.current_scope;
  const errors = [];
  const pairs = new Map();
  for (const { unit, identity, errors: unitErrors } of records) {
    if (!identity?.audits.length || unitErrors.length) continue;
    const [audit] = identity.audits;
    for (const file of unit.paths) {
      const key = `${file.path}\0${audit}`;
      pairs.set(key, { ...file, audit, chinese: identity.chinese, checks: identity.checks });
    }
  }
  if (!synthesis) return errors;
  const selected = identity(synthesis, scopeId, manifest.language, location);
  if (selected.errors.length) return selected.errors;
  if (!selected.audits.length) {
    if (pairs.size || request) errors.push(error(location, "full prose synthesis must identify the requested audits"));
    return errors;
  }
  const paths = new Set((files ?? [...pairs.values()]).map((file) => file.path));
  const targets = synthesis.inputs.filter((input) => paths.has(input.path));
  if (!targets.length) errors.push(error(location, "full prose synthesis requires manuscript inputs"));
  if (request && (!sameChecks(selected.audits, new Set(request.audits)) ||
      !sameChecks(targets.map((file) => file.path), new Set(request.paths)))) {
    const audits = differences(selected.audits, new Set(request.audits));
    const paths = differences(targets.map((file) => file.path), new Set(request.paths));
    const detail = [audits && `audits: ${audits}`, paths && `paths: ${paths}`].filter(Boolean).join("; ");
    errors.push(error(location, `prose synthesis selection differs from the requested paths or audits (${detail})`));
  }
  const expected = new Set();
  for (const target of targets) {
    for (const audit of selected.audits) {
      const file = pairs.get(`${target.path}\0${audit}`);
      if (!file || (!selected.mixed && file.chinese !== selected.chinese) || target.version_type !== "sha256" ||
          target.version.toLowerCase() !== file.sha256) {
        errors.push(error(location, `missing or inconsistent prose coverage for ${target.path} / ${audit}`));
      } else if (selected.mixed) {
        for (const check of file.checks) expected.add(check);
      }
    }
  }
  if (selected.mixed && !sameChecks(selected.checks, expected)) {
    errors.push(error(location, `synthesis ${synthesis.report_id}: report prose subchecks: ${differences(selected.checks, expected)}`));
  }
  if (!selected.explicit) {
    for (const file of pairs.values()) {
      if (!selected.audits.includes(file.audit) || !targets.some((target) => file.path === target.path)) {
        errors.push(error(location, `prose synthesis omits ${file.path} / ${file.audit}`));
      }
    }
  }
  return errors;
}
