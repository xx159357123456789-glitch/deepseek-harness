/** Preset-scoped tools for explicitly granted and individually confirmed browser-local operations. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-browser-files'
import type { BrowserFileGrantId, BrowserFileOperation, BrowserFileValue } from '@deepseek-ai/dsh-client-browser-files/types'
import { BrowserFileProtocolError, validateBrowserOperation } from '@deepseek-ai/dsh-client-browser-files/protocol'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'

/** Cordis function-plugin identity; mount only in the intended Agent presets. */
export const name = 'tool-browser-files'
/** Host directory broker and ordinary model-tool registry. */
export const inject = ['browserFiles', 'tools']

const grantParameter = { type: 'string', required: true, description: 'Exact grantId explicitly shared by the folder owner for this session; never infer or discover grants.' } as const
const pathParameter = { type: 'string', required: true, description: 'Slash-delimited relative path inside the authorized browser folder; never an absolute or server path.' } as const
const ownerWarning = 'The browser must stay open. Its owner must grant access and confirm EVERY operation. Paths address browser-local files, never the server filesystem. Returned data is sent to the server/model and recorded in the shared session log. Use small portions, not whole multi-GB files or raw sequencing analysis.'
const listOutput = {
  type: 'object', additionalProperties: false,
  properties: {
    kind: { type: 'string', const: 'list', required: true },
    path: { type: 'string', required: true },
    entries: { type: 'array', required: true, items: {
      type: 'object', additionalProperties: false,
      properties: {
        name: { type: 'string', required: true },
        kind: { type: 'string', enum: ['file', 'directory'], required: true },
        size: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
      },
    } },
    truncated: { type: 'boolean', required: true },
  },
} as const
const readOutput = {
  type: 'object', additionalProperties: false,
  properties: {
    kind: { type: 'string', const: 'read', required: true },
    path: { type: 'string', required: true },
    size: { type: 'integer', required: true },
    modifiedAt: { type: 'integer', required: true },
    offset: { type: 'integer', required: true },
    bytes: { type: 'integer', required: true },
    nextOffset: { type: 'integer', required: true },
    eof: { type: 'boolean', required: true },
    encoding: { type: 'string', enum: ['utf8', 'base64'], required: true },
    content: { type: 'string', required: true },
  },
} as const
const writeOutput = {
  type: 'object', additionalProperties: false,
  properties: {
    kind: { type: 'string', const: 'write', required: true },
    name: { type: 'string', required: true },
    bytes: { type: 'integer', required: true },
  },
} as const

/**
 * Register ordinary effect-owned tools without grant discovery or a separate Session event.
 * @param ctx - Preset-scoped context carrying the browser broker and tool registry.
 */
export function apply(ctx: Context): void {
  const service = ctx.browserFiles
  async function request(grantId: string, operation: BrowserFileOperation, exec: ToolRunContext): Promise<BrowserFileValue> {
    if (exec.agent === undefined || !/^[A-Za-z0-9_-]{32}$/u.test(grantId)) {
      throw new BrowserFileProtocolError('UNAVAILABLE', 'Use a grantId explicitly shared by the browser folder owner for this live session.')
    }
    validateBrowserOperation(operation, service.limits)
    return service.request(exec.agent, grantId as BrowserFileGrantId, operation, exec.signal)
  }
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'browser_local_list',
    description: `List a bounded set of names in an explicitly authorized browser-local folder with a read grant. ${ownerWarning}`,
    parameters: { grantId: grantParameter, path: { ...pathParameter, description: `${pathParameter.description} Use an empty string for the authorized folder itself.` } },
    output: { schema: listOutput, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    timeoutMs: service.limits.requestTimeoutMs,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const value = await request(args.grantId, { kind: 'list', path: args.path }, exec)
      if (value.kind !== 'list') throw new BrowserFileProtocolError('INVALID_REPLY', 'The browser did not return a directory listing.')
      return value
    },
    presentCall: () => ({ card: 'generic', title: 'Browser-local list' }),
    presentResult: () => ({ card: 'generic', title: 'Browser-local list' }),
  })), 'browser-files: list tool')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'browser_local_read',
    description: `Read one bounded byte window from a browser-local file with a read grant. The byte offset and nextOffset support later individually confirmed windows. ${ownerWarning}`,
    parameters: {
      grantId: grantParameter,
      path: pathParameter,
      offset: { type: 'integer', description: 'Nonnegative safe byte offset; defaults to 0.' },
      length: { type: 'integer', description: `Positive byte-window length, at most ${String(service.limits.maxReadBytes)} bytes; defaults to ${String(Math.min(4096, service.limits.maxReadBytes))}.` },
      encoding: { type: 'string', enum: ['utf8', 'base64'], description: 'UTF-8 text (default), or base64 for a bounded binary window.' },
    },
    output: { schema: readOutput, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    timeoutMs: service.limits.requestTimeoutMs,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const operation: BrowserFileOperation = { kind: 'read', path: args.path, offset: args.offset ?? 0,
        length: args.length ?? Math.min(4096, service.limits.maxReadBytes), encoding: args.encoding ?? 'utf8' }
      const value = await request(args.grantId, operation, exec)
      if (value.kind !== 'read') throw new BrowserFileProtocolError('INVALID_REPLY', 'The browser did not return a byte window.')
      return value
    },
    presentCall: () => ({ card: 'generic', title: 'Browser-local read' }),
    presentResult: () => ({ card: 'generic', title: 'Browser-local read' }),
  })), 'browser-files: read tool')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'browser_local_write_text',
    description: `Export one new UTF-8 text file into a browser-local folder with a separate write grant. Never overwrite an existing file and never retry automatically. ${ownerWarning}`,
    parameters: {
      grantId: grantParameter,
      name: { type: 'string', required: true, description: 'Requested basename ending in .txt, .md, .csv, .tsv, .json, or .log; no folders, hidden names, or executable files. The browser may append a fresh UUID; result.name is the actual exported basename.' },
      text: { type: 'string', required: true, description: `UTF-8 text to export, at most ${String(service.limits.maxWriteBytes)} encoded bytes.` },
    },
    output: { schema: writeOutput, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    timeoutMs: service.limits.requestTimeoutMs,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const value = await request(args.grantId, { kind: 'write', name: args.name, text: args.text }, exec)
      if (value.kind !== 'write') throw new BrowserFileProtocolError('INVALID_REPLY', 'The browser did not confirm the text export.')
      return value
    },
    presentCall: () => ({ card: 'generic', title: 'Browser-local text export' }),
    presentResult: () => ({ card: 'generic', title: 'Browser-local text export' }),
  })), 'browser-files: write tool')
}
