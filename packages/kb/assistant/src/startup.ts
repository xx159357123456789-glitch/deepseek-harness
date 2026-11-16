import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'

/**
 * The KB assistant's command-line provider: it parses the question positional
 * and `--date`, then publishes {@link KB_STARTUP_SERVICE}. The runner is an
 * ordinary consumer whose lazy config waits for that service. Mirrors the
 * shipped headless startup plugin's shape.
 * @module startup
 */

/** Stable Cordis plugin name. */
export const name = 'kb-startup'

/** Services required before the question can be resolved. */
export const inject = ['cmdlineArgs']

/** Service provided by this plugin and injected by the runner. */
export const KB_STARTUP_SERVICE = 'kbStartup'

/** What the runner row reads from {@link KB_STARTUP_SERVICE}. */
export interface KbStartupValues {
  /** The question text this invocation asked. */
  readonly question: string
  /** Optional UTC date filter (YYYY-MM-DD) the question is scoped to. */
  readonly date?: string
}

/** This app's command: the question positional, `--date`, and help. */
function kbCommand(): Command {
  return new Command()
    .name('dsh --profile kb')
    .description('Ask the AI knowledge assistant one question over the KB store and personal memory, print the answer, and exit.')
    .helpOption('-h, --help', 'show this help')
    .argument('[question...]', 'the question text; multiple words are joined by spaces')
    .option('--date <date>', 'scope the question to one UTC day (YYYY-MM-DD)')
    .addHelpText('after', `
Examples:
  dsh --profile kb "今天入库的资料讲了什么"      answer from the KB store and exit
  dsh --profile kb --date 2026-11-16 "..."     scope the question to one day
`)
}

/**
 * Parse and provide the question as an ordinary Cordis service. A missing or
 * whitespace-only question is a usage error, so on rejection (and on
 * `--help`) nothing is provided.
 * @param ctx - plugin context carrying the command line.
 */
export function apply(ctx: Context): void {
  const program = kbCommand()
  program.action(() => {
    const question = program.args.join(' ')
    if (question.trim() === '') program.error('error: a question is required, for example: dsh --profile kb "今天入库了什么资料"')
    const date = program.opts<{ date?: string }>().date
    ctx.provide(KB_STARTUP_SERVICE, {
      question,
      ...(date !== undefined ? { date } : {}),
    } satisfies KbStartupValues)
  })
  parseCmdline(ctx, program)
}
