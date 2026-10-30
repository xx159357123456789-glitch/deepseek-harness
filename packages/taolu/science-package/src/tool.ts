/**
 * The two model-facing tools of the .science package capability:
 * `taolu_science_export` and `taolu_science_import`.
 * @module @deepseek-ai/dsh-science-package/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { InferArgs } from '@deepseek-ai/dsh-tools'
import { SCIENCE_EXPORT_TOOL_NAME, SCIENCE_IMPORT_TOOL_NAME } from './constants.ts'
import { exportSciencePackage, importSciencePackage } from './format.ts'
import type { ScienceArtifactFile, ScienceEvent, ScienceToolCall } from './types.ts'

/** Loose runtime shape of the export arguments, as inferred from the schema. */
interface ExportArgs {
  title: string
  events?: unknown[]
  tools?: unknown[]
  artifacts?: { path: string; content: string }[]
  provenance?: unknown[]
}

/**
 * Register the export and import tools.
 * @param ctx - context whose `tools` registry receives the registrations.
 * @returns the disposer that unregisters both tools.
 */
export function applyScienceTools(ctx: Context): () => void {
  const disposers = [
    ctx.tools.register(defineTool({
      name: SCIENCE_EXPORT_TOOL_NAME,
      description: 'Assemble the current research session into one .science package JSON string: '
        + 'session event summaries, tool call summaries, and a SHA-256 manifest of the artifact files. '
        + 'Pass the session events, tool calls, and artifact files you want preserved; provenance stays empty unless provided.',
      parameters: {
        title: { type: 'string', required: true, description: 'Human-readable package title.' },
        events: {
          type: 'array',
          items: { type: 'json' },
          description: 'Session event summaries: { kind, at, summary, detail? } each.',
        },
        tools: {
          type: 'array',
          items: { type: 'json' },
          description: 'Tool call summaries: { name, at, args?, resultSummary? } each.',
        },
        artifacts: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: { type: 'string', required: true, description: 'File path.' },
              content: { type: 'string', required: true, description: 'Raw UTF-8 content.' },
            },
          },
          description: 'Artifact files to digest into the manifest.',
        },
        provenance: {
          type: 'array',
          items: { type: 'json' },
          description: 'Optional source-chain entries; defaults to empty.',
        },
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      isConcurrencySafe: () => true,
      async execute(args) {
        const input = args as unknown as ExportArgs
        return exportSciencePackage((input.events ?? []) as readonly ScienceEvent[], (input.artifacts ?? []) as readonly ScienceArtifactFile[], {
          title: input.title,
          ...(input.tools === undefined ? {} : { tools: input.tools as readonly ScienceToolCall[] }),
          ...(input.provenance === undefined ? {} : { provenance: input.provenance }),
        })
      },
    })),
    ctx.tools.register(defineTool({
      name: SCIENCE_IMPORT_TOOL_NAME,
      description: 'Parse and validate one .science package JSON string. Refuses any format version other than 1. '
        + 'Returns the validated package summary: version, title, createdAt, and the event, tool, and artifact counts.',
      parameters: {
        json: { type: 'string', required: true, description: 'The .science package JSON string.' },
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      isConcurrencySafe: () => true,
      async execute(args: InferArgs<{ json: { type: 'string'; required: true } }>) {
        const pkg = importSciencePackage(args.json)
        return JSON.stringify({
          version: pkg.version,
          title: pkg.title,
          createdAt: pkg.createdAt,
          eventCount: pkg.events.length,
          toolCount: pkg.tools.length,
          artifactCount: pkg.artifacts.length,
          provenanceCount: pkg.provenance.length,
        })
      },
    })),
  ]
  return () => { for (const dispose of disposers) dispose() }
}
