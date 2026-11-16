/**
 * `@deepseek-ai/dsh-kb-assistant`: the AI knowledge assistant's Cordis plugin
 * (M3 task C). Registers the kb_search / kb_today / kb_memory_list /
 * kb_memory_add tools, the fixed assistant rules section (external-data
 * defense and three-way memory sourcing), and the user-session runner that
 * attaches through the framework's create-or-adopt seam so one user keeps one
 * conversation across rounds and process restarts.
 *
 * Exports follow the shipped headless bundle's two-plugin shape: `.` is the
 * runner, `./startup` the command-line provider.
 * @module @deepseek-ai/dsh-kb-assistant
 */

export {
  Config,
  ensureKbAgent,
  name,
  apply,
  type Config as KbRunnerConfig,
} from './runner.ts'
export { apply as applyStartup, inject as startupInject, name as startupName, KB_STARTUP_SERVICE, type KbStartupValues } from './startup.ts'
export { applyKbTools, fenceToolResult, KB_STORE_SERVICE } from './tools.ts'
export { KB_ASSISTANT_RULES, KB_RULES_SECTION_NAME } from './rules.ts'
export { todayReport, formatTodayReport, type KbTodayEntry, type KbTodayReport } from './knowledge.ts'
