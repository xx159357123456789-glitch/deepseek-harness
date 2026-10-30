/**
 * Pure format core of the .science research package: export serializes the
 * session summaries plus a SHA-256 artifact manifest to one JSON string;
 * import parses and validates it, refusing any other format version.
 * @module @deepseek-ai/dsh-science-package/format
 */

import { createHash } from 'node:crypto'
import { SCIENCE_PACKAGE_VERSION } from './constants.ts'
import { SciencePackageError } from './errors.ts'
import type { ScienceArtifact, ScienceArtifactFile, ScienceEvent, SciencePackage, SciencePackageValidated, ScienceToolCall } from './types.ts'

/**
 * Hash one artifact file into its manifest entry.
 * @param file - the artifact file as captured at export time.
 * @returns the manifest entry with its SHA-256 digest and byte size.
 * @throws {SciencePackageError} `INVALID_INPUT` when path or content is not a string.
 */
function artifactEntry(file: ScienceArtifactFile): ScienceArtifact {
  if (typeof file?.path !== 'string') {
    throw new SciencePackageError('INVALID_INPUT', 'every artifact needs a string path')
  }
  if (typeof file?.content !== 'string') {
    throw new SciencePackageError('INVALID_INPUT', `artifact ${file?.path ?? '(unspecified)'} needs string content`)
  }
  const bytes = Buffer.from(file.content, 'utf8')
  return {
    path: file.path,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.byteLength,
  }
}

/**
 * Export one .science research package as a JSON string.
 * @param sessionEvents - the session event summaries to include.
 * @param artifactFiles - the artifact files to digest into the manifest.
 * @param options - optional title, tool-call summaries, and provenance chain;
 * `title` defaults to a timestamp label and `provenance` defaults to empty.
 * @returns the package JSON string, format version 1.
 * @throws {SciencePackageError} `INVALID_INPUT` naming the first malformed artifact.
 */
export function exportSciencePackage(
  sessionEvents: readonly ScienceEvent[],
  artifactFiles: readonly ScienceArtifactFile[],
  options: { readonly title?: string; readonly tools?: readonly ScienceToolCall[]; readonly provenance?: readonly unknown[] } = {},
): string {
  const pkg: SciencePackage = {
    version: SCIENCE_PACKAGE_VERSION,
    createdAt: new Date().toISOString(),
    title: options.title ?? `science-session-${new Date().toISOString()}`,
    events: [...sessionEvents],
    tools: [...(options.tools ?? [])],
    artifacts: artifactFiles.map(artifactEntry),
    provenance: [...(options.provenance ?? [])],
  }
  return JSON.stringify(pkg)
}

/**
 * Read one expected array field of a parsed package.
 * @param value - the parsed field value.
 * @param field - the field name for the error message.
 * @returns the value as an array.
 * @throws {SciencePackageError} `INVALID_INPUT` when the field is absent or not an array.
 */
function expectArray(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new SciencePackageError('INVALID_INPUT', `the package field ${field} must be an array`)
  }
  return value
}

/**
 * Import and validate one .science research package.
 * @param json - the package JSON string produced by {@link exportSciencePackage}.
 * @returns the validated package.
 * @throws {SciencePackageError} `INVALID_INPUT` when the text is not JSON,
 * not an object, misses a required array field, or has a malformed artifact entry.
 * @throws {SciencePackageError} `UNSUPPORTED_VERSION` when the format version
 * is not exactly 1.
 */
export function importSciencePackage(json: string): SciencePackageValidated {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new SciencePackageError('INVALID_INPUT', 'the package text is not valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new SciencePackageError('INVALID_INPUT', 'the package root must be a JSON object')
  }
  const pkg = parsed as Record<string, unknown>
  if (pkg.version !== SCIENCE_PACKAGE_VERSION) {
    throw new SciencePackageError(
      'UNSUPPORTED_VERSION',
      `unsupported .science package version ${JSON.stringify(pkg.version)}, expected ${String(SCIENCE_PACKAGE_VERSION)}`,
    )
  }
  if (typeof pkg.title !== 'string' || typeof pkg.createdAt !== 'string') {
    throw new SciencePackageError('INVALID_INPUT', 'the package fields title and createdAt must be strings')
  }
  const validated: SciencePackageValidated = {
    version: SCIENCE_PACKAGE_VERSION,
    createdAt: pkg.createdAt,
    title: pkg.title,
    events: expectArray(pkg.events, 'events') as readonly ScienceEvent[],
    tools: expectArray(pkg.tools, 'tools') as readonly ScienceToolCall[],
    artifacts: expectArray(pkg.artifacts, 'artifacts').map(entry => {
      const artifact = entry as Partial<ScienceArtifact>
      if (typeof artifact?.path !== 'string' || typeof artifact?.sha256 !== 'string' || typeof artifact?.bytes !== 'number') {
        throw new SciencePackageError('INVALID_INPUT', 'every artifact entry needs string path, string sha256, and number bytes')
      }
      return artifact as ScienceArtifact
    }),
    provenance: expectArray(pkg.provenance, 'provenance'),
  }
  return validated
}
