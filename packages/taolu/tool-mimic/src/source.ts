/**
 * One read-only source session: connection, explicit `READ ONLY` transaction,
 * server-side statement timeout, and the query seam the feasibility run uses.
 *
 * The session is the only place this package touches the database. It opens
 * the transaction before any statement runs and closes the connection on the
 * way out, so a failed or cancelled run cannot leave a session open. The
 * interface is deliberately this small so the specs can substitute a scripted
 * source without a database.
 * @module @deepseek-ai/dsh-tool-mimic/source
 */

import { MimicReadonlyPgClient, type MimicConnectionConfig, type MimicPgClientDeps } from './pg-client.ts'

/** The statement seam one feasibility run executes through. */
export interface MimicSourceLike {
  /**
   * Runs one parameterized statement inside the open read-only transaction.
   * @param text - the statement text with `$n` placeholders.
   * @param values - the bind values, in placeholder order.
   */
  query(text: string, values: readonly unknown[]): Promise<readonly Record<string, unknown>[]>
  /** Closes the session; idempotent. */
  close(): Promise<void>
}

/**
 * Opens one read-only source session.
 * @param config - the resolved connection configuration.
 * @param signal - the caller's cancellation signal.
 * @param deps - injectable socket internals; production uses TCP and TLS.
 * @returns the session, inside an open `READ ONLY` transaction with the
 * configured statement timeout applied.
 * @throws {TaoluMimicError} as {@link MimicReadonlyPgClient.connect} and the
 * transaction statements do.
 */
export async function openMimicReadOnlySource(
  config: MimicConnectionConfig,
  signal: AbortSignal,
  deps?: MimicPgClientDeps,
): Promise<MimicSourceLike> {
  const client = new MimicReadonlyPgClient(config, deps)
  await client.connect(signal)
  try {
    await client.query('BEGIN TRANSACTION READ ONLY', [], signal)
    await client.query("SELECT set_config('statement_timeout', $1, true)", [`${String(config.statementTimeoutMs)}ms`], signal)
  } catch (error: unknown) {
    await client.close()
    throw error
  }
  return {
    async query(text, values) {
      return await client.query(text, values, signal)
    },
    async close() {
      await client.close()
    },
  }
}

/**
 * Runs `body` inside one read-only source session, closing the session on
 * every path.
 * @param config - the resolved connection configuration.
 * @param signal - the caller's cancellation signal.
 * @param body - the statements the run executes.
 * @param deps - injectable socket internals, forwarded to the session.
 * @returns the body's result.
 * @throws {TaoluMimicError} as the session and the body do.
 */
export async function withMimicReadOnlySource<T>(
  config: MimicConnectionConfig,
  signal: AbortSignal,
  body: (source: MimicSourceLike) => Promise<T>,
  deps?: MimicPgClientDeps,
): Promise<T> {
  const source = await openMimicReadOnlySource(config, signal, deps)
  try {
    return await body(source)
  } finally {
    await source.close()
  }
}
