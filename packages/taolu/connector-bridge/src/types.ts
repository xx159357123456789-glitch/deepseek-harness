/**
 * Shared types of the connector bridge: the plugin configuration shape and the
 * vendored Open-Science connector descriptor surface.
 * @module @deepseek-ai/dsh-connector-bridge/types
 */

/**
 * One vendored Open-Science tool descriptor. Structural subset of
 * `@aipoch/connector-core`'s `ToolDescriptor`: the fields this bridge reads.
 */
export interface ConnectorToolDescriptor {
  readonly id: string
  readonly connector: string
  readonly description: string
  /** JSON Schema (draft 2020-12) of the tool arguments. */
  readonly input: Record<string, unknown>
  readonly required?: readonly string[]
  readonly credentialKeys?: readonly string[]
  readonly totalTimeoutMs?: number
  readonly url?: (args: Record<string, unknown>) => string
  readonly parse?: (raw: unknown, args: Record<string, unknown>) => unknown
  readonly run?: (
    ctx: ConnectorToolContext,
    args: Record<string, unknown>,
  ) => Promise<unknown>
}

/** The `ToolContext` the vendored engine builds per call. */
export interface ConnectorToolContext {
  fetchJson(url: string): Promise<unknown>
  fetchText(url: string, accept?: string, options?: { retry?: false }): Promise<string>
  postJson(url: string, body: unknown, options?: { retry?: false; allowNoContent?: true }): Promise<unknown>
  postForm(url: string, body: FormData): Promise<unknown>
  readonly credentials: Readonly<Record<string, string | undefined>>
  readonly signal?: AbortSignal
}

/** Plugin configuration (validated by the Loader through `Config`). */
export interface ConnectorBridgeConfig {
  /** Connector ids whose tools register; unknown ids fail at activation. */
  readonly enabledConnectors: readonly string[]
  /** Cooperative timeout of one connector call in ms. */
  readonly requestTimeoutMs: number
}
