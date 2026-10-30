import type { ConnectorToolDescriptor } from './types.ts'

/**
 * The keywords the host tool registry's enforced JSON Schema subset accepts.
 * Everything else an upstream descriptor carries is stripped from the
 * model-visible copy; the vendored engine still validates the ORIGINAL
 * descriptor.input against every call through ajv, so stripping only widens
 * what the registry layer accepts, never what a call enforces.
 */
const SUPPORTED_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])


/**
 * Narrow one schema node to the registry subset.
 * @param node - a JSON Schema node from an upstream descriptor.
 * @returns the narrowed copy, or `{}` (accept any JSON) when the node's
 *   composition cannot be expressed in the subset.
 */
function narrow(node: unknown): Record<string, unknown> {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return {}
  const source = node as Record<string, unknown>
  const out: Record<string, unknown> = {}
  if (typeof source['type'] === 'string' && SUPPORTED_TYPES.has(source['type'])) out['type'] = source['type']
  else if (Array.isArray(source['type'])) {
    // A type union narrows to its first supported member; ajv still holds the union.
    const member = source['type'].find(t => typeof t === 'string' && SUPPORTED_TYPES.has(t))
    if (member !== undefined) out['type'] = member
  }
  if (Array.isArray(source['enum'])) out['enum'] = source['enum']
  if ('const' in source) out['const'] = source['const']
  if (Array.isArray(source['oneOf'])) {
    const branches = source['oneOf'].map(narrow)
    if (branches.length >= 2) out['oneOf'] = branches
  }
  if (source['additionalProperties'] === false) out['additionalProperties'] = false
  if (source['properties'] !== null && typeof source['properties'] === 'object' && !Array.isArray(source['properties'])) {
    const properties: Record<string, unknown> = {}
    for (const [key, property] of Object.entries(source['properties'])) {
      properties[key] = narrow(property)
    }
    out['properties'] = properties
  }
  if (Array.isArray(source['required']) && source['required'].every(item => typeof item === 'string')) {
    out['required'] = source['required']
  }
  // items only accompanies an array type; a union narrowed to a non-array member drops it.
  if (out['type'] === 'array' || (out['type'] === undefined && source['items'] !== undefined)) {
    if (source['items'] !== undefined) out['items'] = narrow(source['items'])
  }
  if (typeof source['description'] === 'string') out['description'] = source['description']
  return out
}

/**
 * Narrow one descriptor's input schema to the registry-enforced subset.
 * @param descriptor - the upstream descriptor.
 * @returns the model-visible schema; call enforcement stays in the engine.
 */
export function registryInputSchema(descriptor: ConnectorToolDescriptor): Record<string, unknown> {
  return narrow(descriptor.input)
}

