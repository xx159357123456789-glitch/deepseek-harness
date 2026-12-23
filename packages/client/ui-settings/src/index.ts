/** Host configuration for the browser settings persistence preference. */
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'

/** Remote preference persistence is an explicit authenticated-deployment opt-in. */
export interface Config {
  allowRemotePersistence?: boolean
}

/** Validate the Host-controlled preference; unrelated deployments retain memory-only settings. */
export const Config: Schema<Config> = Schema.object({
  allowRemotePersistence: Schema.boolean().default(false),
})

/**
 * Publish the persistence opt-in before browser plugins start. This is a UI
 * preference, not authentication: the deployment must protect its settings API.
 * @param ctx - Host context collecting index injections.
 * @param config - Validated deployment configuration.
 */
export function apply(ctx: Context, config: Config = {}): void {
  if (config.allowRemotePersistence !== true) return
  ctx.on('webserver/index-inject', (table) => {
    table.push({
      kind: 'script', placement: 'body',
      text: 'document.documentElement.setAttribute("data-dsh-remote-settings", "enabled")',
    })
  })
}
