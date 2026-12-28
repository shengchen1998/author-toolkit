import { readFile } from "node:fs/promises";

import { selectMarkdownSections } from "./markdown-sections.mjs";

const setupContractValues = [
  "Setup `setup.installation`",
  "Setup `setup.project_state`",
  "Setup `setup.strategy_gate`",
  "Setup `start_here.status`",
  "Scope `status`",
  "Pending action `status`",
  "Approval `Status`",
];
const presetDefinitions = {
  setup: {
    coreTerms: [
      "strategy",
      "user entry",
      "installation status",
      "project-state status",
      "strategy-gate status",
      "operation",
      "shared project state",
      "manuscript",
      "manuscript inventory",
      "scope",
      "current scope",
      "previous scope",
      "base scope",
      "current evidence",
      "stale evidence",
      "approval",
      "execution receipt",
      "execution recovery audit",
      "backup index inspection",
      "unverified approval",
      "recorded blocker",
      "current-draft revision convergence",
      "navigation cache",
      "pending artifact index",
      "pending action",
      "input version",
      "operation completion",
    ],
    contractValues: setupContractValues,
  },
  "setup-report": {
    coreTerms: [
      "current scope",
      "previous scope",
      "base scope",
      "stale evidence",
      "approval",
      "execution receipt",
      "unverified approval",
      "recorded blocker",
      "current-draft revision convergence",
      "navigation cache",
      "pending action",
      "operation completion",
    ],
    contractValues: setupContractValues,
  },
  reporting: {
    coreTerms: [
      "operation",
      "shared project state",
      "manuscript",
      "current manuscript",
      "manuscript inventory",
      "scope",
      "current scope",
      "previous scope",
      "base scope",
      "target scope",
      "full-manuscript scope",
      "requested pass",
      "narrowed requested pass",
      "change set",
      "request set",
      "work set",
      "operation gate",
      "author gate",
      "stable operation gate",
      "current evidence",
      "reusable evidence",
      "stale evidence",
      "whole-report evidence",
      "coverage unit",
      "full local coverage unit",
      "coverage index",
      "synthesis",
      "full-target synthesis",
      "operation coverage",
      "language coverage",
      "review coverage",
      "subcheck",
      "current-scope review",
      "full-target current-scope review",
      "base-scope review",
      "final review",
      "review job",
      "request review",
      "review brief",
      "reader-state",
      "fresh reader",
      "finding",
      "finding ID allocation",
      "finding batch upsert",
      "audit run",
      "author decision",
      "author decision loop",
      "context-fit check",
      "confirmation",
      "approval",
      "complete write",
      "execution receipt",
      "preserved post-write evidence",
      "unverified approval",
      "recorded blocker",
      "Story Bible",
      "request completion",
      "current-draft revision convergence",
      "operation completion",
      "input version",
      "skill version",
      "immutable report",
      "report scaffold",
      "living artifact",
      "pending action",
      "report stage",
      "no-edit skip",
    ],
    contractValues: [
      "Scope `status`",
      "Pending action `status`",
      "Finding tracker `Status`",
      "Approval `Status`",
      "Coverage `coverage` and `synthesis_coverage`",
      "Coverage unit `kind`",
      "Review job `mode`",
      "Review `perspective`",
      "Review job `status`",
      "Review unit `status`",
      "Creation context `version_type` and report input `version_type`",
      "Manuscript file `action`",
      "Finding `severity`",
      "Finding `location.scope`",
      "Finding `confidence`",
      "Report `engine.name`",
    ],
    writingRules: true,
  },
  "report-findings": {
    coreTerms: [
      "operation",
      "current scope",
      "target scope",
      "current evidence",
      "reusable evidence",
      "stale evidence",
      "coverage unit",
      "full local coverage unit",
      "coverage index",
      "synthesis",
      "operation coverage",
      "language coverage",
      "subcheck",
      "finding",
      "finding ID allocation",
      "finding batch upsert",
      "audit run",
      "author decision",
      "author decision loop",
      "input version",
      "skill version",
      "immutable report",
      "report scaffold",
      "report stage",
    ],
    contractValues: [
      "Scope `status`",
      "Finding tracker `Status`",
      "Coverage `coverage` and `synthesis_coverage`",
      "Coverage unit `kind`",
      "Creation context `version_type` and report input `version_type`",
      "Finding `severity`",
      "Finding `location.scope`",
      "Finding `confidence`",
      "Report `engine.name`",
    ],
    writingRules: true,
  },
};

export const TERMINOLOGY_PRESETS = Object.keys(presetDefinitions);

function selectedSections(text, requested) {
  return selectMarkdownSections(text, requested, { level: 2 });
}

function selectedPreset(text, name) {
  const preset = presetDefinitions[name];
  if (!preset) {
    throw new Error(`unknown terminology preset: ${name}`);
  }
  const presetSections = [
    ["Core terms", preset.coreTerms.map((term) => `\`${term}\``)],
    ["Contract values", preset.contractValues],
  ].map(([sectionName, keys]) => {
    const section = selectedSections(text, [sectionName])[0];
    const lines = section.split("\n");
    const separator = lines.findIndex((line) => line.startsWith("| ---"));
    const requested = new Set(keys);
    const found = new Set();
    const selected = lines.filter((line, index) => {
      if (!line.startsWith("|")) return true;
      if (index === separator - 1 || index === separator) return true;
      const key = line.split("|")[1].trim();
      if (!requested.has(key)) return false;
      found.add(key);
      return true;
    });
    const missing = keys.filter((key) => !found.has(key));
    if (missing.length > 0) {
      throw new Error(`${name} terminology preset is missing: ${missing.join(", ")}`);
    }
    return selected.join("\n").replace(/\n{3,}/g, "\n\n");
  });
  return preset.writingRules
    ? [...selectedSections(text, ["Writing rules"]), ...presetSections]
    : presetSections;
}

export async function readTerminology({ terminologyPath, preset, sections = [] }) {
  let text;
  try {
    text = await readFile(terminologyPath, "utf8");
  } catch (error) {
    throw new Error(`cannot read installed terminology: ${error.message}`);
  }
  if (preset) return selectedPreset(text, preset).join("\n\n");
  const selected = selectedSections(text, sections);
  if (selected.length !== sections.length) {
    const present = new Set([...text.matchAll(/^## ([^\n]+)$/gm)].map((match) => match[1]));
    const missing = sections.filter((section) => !present.has(section));
    throw new Error(`unknown terminology section: ${missing.join(", ")}`);
  }
  return selected.join("\n\n");
}
