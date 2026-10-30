import type { ConnectorToolDescriptor } from './types.ts'

/**
 * Read one connector call's credentials from the environment. Each
 * `credentialKeys` entry maps to `OPSC_<KEY>`; a missing required key settles
 * as `undefined` and the connector's own run() reports the gap.
 * @param descriptor - the called tool descriptor.
 * @param env - the environment read at call time.
 * @returns the credential record the vendored engine forwards.
 */
export function readCredentials(
  descriptor: ConnectorToolDescriptor,
  env: NodeJS.ProcessEnv,
): Record<string, string | undefined> {
  const credentials: Record<string, string | undefined> = {}
  for (const key of descriptor.credentialKeys ?? []) {
    credentials[key] = env['OPSC_' + key]
  }
  return credentials
}
