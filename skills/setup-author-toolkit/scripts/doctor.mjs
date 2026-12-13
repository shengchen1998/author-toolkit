#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";

import { hasHelpFlag } from "./lib/cli-help.mjs";
import { inspectSetupPayload, requiredSiblingNames, resolveSetupRoot } from "./lib/setup-payload.mjs";

function argumentError(message) {
  const error = new Error(message);
  error.code = "ERR_ARGUMENT";
  return error;
}

function usage() {
  console.log(`Usage:
  node scripts/doctor.mjs [--project-root DIR] [--require-sibling NAME]... [--json]

Verify the installed setup skill's regular files against payload-manifest.json.
Repeat --require-sibling to verify required regular files in each named sibling.
Supported siblings: ${requiredSiblingNames().join(", ")}.
With --project-root, also verify that AGENTS.md matches the installed template
and CLAUDE.md is a relative symlink to AGENTS.md. Project manifests, manuscript,
and historical evidence are not checked. The five strategy entries are assumed
to be installed. This command writes nothing and reports only a summary and
failures.`);
}

function payloadDigestLabel(digest) {
  return typeof digest === "string" && /^[a-f\d]{8,}$/i.test(digest)
    ? `digest ${digest.slice(0, 8)}`
    : "digest unavailable";
}

function outputFailures(label, failures) {
  console.log(`${label}: ${failures.length}`);
  for (const failure of failures) console.log(`- ${failure.path}: ${failure.reason}`);
}

function options(args) {
  const result = { json: false, requireSiblings: [] };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--project-root" && args[index + 1]) {
      result.projectRoot = path.resolve(args[++index]);
    } else if (args[index] === "--require-sibling" && args[index + 1]) {
      const name = args[++index];
      if (!requiredSiblingNames().includes(name)) {
        throw argumentError(`Unsupported required sibling: ${name}`);
      }
      result.requireSiblings.push(name);
    } else if (args[index] === "--json") {
      result.json = true;
    } else {
      throw argumentError(`Unknown or incomplete argument: ${args[index]}`);
    }
  }
  return result;
}

try {
  const args = process.argv.slice(2);
  if (hasHelpFlag(args)) {
    usage();
  } else {
    const selection = options(args);
    const scriptRoot = fileURLToPath(new URL("../", import.meta.url));
    const result = await inspectSetupPayload(resolveSetupRoot(scriptRoot), selection);
    if (selection.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const digest = payloadDigestLabel(result.payload_digest);
      const project = result.project.checked ? "; project entry files included" : "";
      console.log(
        `Setup payload: ${result.files} files (${result.references} references, ${result.clis} CLIs); ${digest}${project}`,
      );
      outputFailures("Payload failures", result.payload_failures);
      for (const sibling of result.siblings) {
        console.log(`Sibling ${sibling.name}: ${sibling.files} required files`);
        outputFailures(
          `Sibling ${sibling.name} failures`,
          result.sibling_failures.filter((failure) => failure.path.startsWith(`sibling:${sibling.name}/`)),
        );
      }
      if (result.project.checked) {
        outputFailures("Project entry failures", result.entry_failures);
      } else {
        console.log("Project entry check: skipped (no --project-root)");
      }
      console.log("Project state: not checked");
      if (result.payload_failures.length > 0) {
        console.log("Exit reason: incomplete installed payload; stop shared work");
      } else if (result.sibling_failures.length > 0) {
        console.log("Exit reason: incomplete toolkit installation; stop setup");
      } else if (result.entry_failures.length > 0) {
        console.log("Exit reason: project entry files need repair; continue setup entry-file repair");
      }
    }
    process.exitCode = result.valid ? 0 : 1;
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "ERR_ARGUMENT") usage();
  process.exitCode = error.code === "ERR_ARGUMENT" ? 2 : 1;
}
