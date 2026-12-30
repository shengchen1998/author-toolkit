import path from "node:path";

function markdown(value) {
  return value.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("\r", " ").replaceAll("\n", " ").trim();
}

export function concise(value, limit = 240) {
  const characters = [...markdown(value)];
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}…` : characters.join("");
}

export function code(value) {
  return `\`${markdown(value)}\``;
}

export function pendingArtifactPointers(manifest, artifacts) {
  // Inherited lists append new paths. A recovered note can predate other sessions.
  const note = artifacts.findLast((artifact) => {
    const name = path.posix.basename(artifact);
    const operation = name.match(/^\d{4}-\d\d-\d\d(?:T\d{6}Z(?:-\d{3,})?)?_([a-z-]+)\.md$/)?.[1];
    return operation === manifest.pending_action.operation &&
      path.posix.join(manifest.paths.sessions, name) === path.posix.normalize(artifact);
  });
  if (!note) return artifacts.slice(0, 2);
  const other = artifacts.findLast((artifact) => artifact !== note);
  return other ? [note, other] : [note];
}

export function manifestNavigationFields(manifest) {
  const scope = manifest.current_scope;
  const pending = manifest.pending_action;
  return {
    scope: `- Scope: ${scope ? `${code(scope.scope_id)} (${scope.status}; ${scope.files.length} file${scope.files.length === 1 ? "" : "s"})` : "none recorded"}`,
    pendingAction: `- Pending action: ${pending ? `${code(pending.operation)} (${pending.status})` : "none recorded"}`,
    pendingScope: `- Pending scope: ${pending?.scope_id ? code(pending.scope_id) : "none recorded"}`,
    pendingReason: `- Pending reason: ${pending ? concise(pending.reason) : "none recorded"}`,
  };
}
