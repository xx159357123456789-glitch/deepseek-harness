import { createHash } from "node:crypto";
var SCIENCE_PACKAGE_VERSION = 1;
var SciencePackageError = class extends Error {
  code;
  constructor(code, message) {
    super(`science: ${message}`);
    this.name = "SciencePackageError";
    this.code = code;
  }
};
function artifactEntry(file) {
  if (typeof file?.path !== "string") {
    throw new SciencePackageError("INVALID_INPUT", "every artifact needs a string path");
  }
  if (typeof file?.content !== "string") {
    throw new SciencePackageError("INVALID_INPUT", `artifact ${file?.path ?? "(unspecified)"} needs string content`);
  }
  const bytes = Buffer.from(file.content, "utf8");
  return { path: file.path, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength };
}
function exportSciencePackage(sessionEvents, artifactFiles, options = {}) {
  const pkg = { version: SCIENCE_PACKAGE_VERSION, createdAt: (new Date()).toISOString(), title: options.title ?? `science-session-${(new Date()).toISOString()}`, events: [...sessionEvents], tools: [...options.tools ?? []], artifacts: artifactFiles.map(artifactEntry), provenance: [...options.provenance ?? []] };
  return JSON.stringify(pkg);
}
function expectArray(value, field) {
  if (!Array.isArray(value)) {
    throw new SciencePackageError("INVALID_INPUT", `the package field ${field} must be an array`);
  }
  return value;
}
function importSciencePackage(json) {
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new SciencePackageError("INVALID_INPUT", "the package text is not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new SciencePackageError("INVALID_INPUT", "the package root must be a JSON object");
  }
  const pkg = parsed;
  if (pkg.version !== SCIENCE_PACKAGE_VERSION) {
    throw new SciencePackageError("UNSUPPORTED_VERSION", `unsupported .science package version ${JSON.stringify(pkg.version)}, expected ${String(SCIENCE_PACKAGE_VERSION)}`);
  }
  if (typeof pkg.title !== "string" || typeof pkg.createdAt !== "string") {
    throw new SciencePackageError("INVALID_INPUT", "the package fields title and createdAt must be strings");
  }
  const validated = { version: SCIENCE_PACKAGE_VERSION, createdAt: pkg.createdAt, title: pkg.title, events: expectArray(pkg.events, "events"), tools: expectArray(pkg.tools, "tools"), artifacts: expectArray(pkg.artifacts, "artifacts").map((entry) => {
    const artifact = entry;
    if (typeof artifact?.path !== "string" || typeof artifact?.sha256 !== "string" || typeof artifact?.bytes !== "number") {
      throw new SciencePackageError("INVALID_INPUT", "every artifact entry needs string path, string sha256, and number bytes");
    }
    return artifact;
  }), provenance: expectArray(pkg.provenance, "provenance") };
  return validated;
}
export { exportSciencePackage, importSciencePackage };
