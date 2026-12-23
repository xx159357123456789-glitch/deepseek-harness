import { z } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { RunId, RouteId, SchemeDraft } from './types.ts'
import { TAOLU_SCHEME_TASK_META_KIND, TAOLU_SCHEME_TASK_META_VERSION } from './constants.ts'

/** Protocol limits for tool, event, and projection payloads. */
export const WIRE_BOUNDS = { runId: 64, routeId: 64, title: 256, summary: 2000, routes: 8, requirement: 8000, revisionDigits: 9, templateId: 512, value: 8192, rationale: 2000 } as const
/** Largest requirement revision admitted by the wire. */
export const REVISION_CEILING = Number('9'.repeat(WIRE_BOUNDS.revisionDigits))
/** Model-facing draft arguments, before manifest validation. */
export const draftInputSchema = z.object({ templateId: z.string().min(1).max(WIRE_BOUNDS.templateId), values: z.record(z.string().min(1).max(256), z.string().max(WIRE_BOUNDS.value)), rationale: z.string().max(WIRE_BOUNDS.rationale).default('') }).strict()
/** Durable template and human-value record. */
export const schemeDraftSchema: z.ZodType<SchemeDraft> = z.object({ templateId: z.string().min(1).max(WIRE_BOUNDS.templateId), values: z.record(z.string().min(1).max(256), z.string().max(WIRE_BOUNDS.value)), source: z.enum(['ai', 'human']), rationale: z.string().max(WIRE_BOUNDS.rationale) }).strict()
const routeCandidateSchema = z.object({ routeId: z.string().transform(value => brandString<RouteId>(value)), title: z.string(), summary: z.string() }).strict()
const runRecordSchema = z.object({ runId: z.string().transform(value => brandString<RunId>(value)), revision: z.number().int().positive(), status: z.enum(['active', 'settled', 'cancelled', 'superseded']), startedAt: z.number(), endedAt: z.number().optional(), callId: z.string().optional() }).strict()
/** Host projection fold state. */
export const schemeTaskStateSchema = z.object({ revision: z.number().int().nonnegative(), requirement: z.string().max(WIRE_BOUNDS.requirement), currentRun: runRecordSchema.nullable(), candidates: z.array(routeCandidateSchema), selectedRunId: z.string().transform(value => brandString<RunId>(value)).nullable(), selectedRouteId: z.string().transform(value => brandString<RouteId>(value)).nullable(), draft: schemeDraftSchema.nullable() }).strict()
/** Client-readable draft projection. */
export const schemeTaskProjectionSchema = z.object({ revision: z.number().int().nonnegative(), requirement: z.string().max(WIRE_BOUNDS.requirement), draft: schemeDraftSchema.nullable() }).strict()
/** Released route metadata schema, for reading historical tool results only. */
export const routesMetaSchema = z.object({ kind: z.literal(TAOLU_SCHEME_TASK_META_KIND), metaVersion: z.literal(TAOLU_SCHEME_TASK_META_VERSION), tool: z.literal('taolu_scheme_task_routes'), runId: z.string().transform(value => brandString<RunId>(value)), inputRevision: z.number(), routes: z.array(routeCandidateSchema) }).strict()
