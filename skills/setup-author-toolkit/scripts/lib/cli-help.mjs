export function hasHelpFlag(args) {
  if (!Array.isArray(args)) return false;
  for (const argument of args) {
    if (argument === "--") return false;
    if (argument === "--help" || argument === "-h") return true;
  }
  return false;
}
