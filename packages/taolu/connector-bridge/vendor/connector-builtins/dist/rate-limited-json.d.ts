import { type ToolContext } from '@aipoch/connector-core';
export declare function rateLimitedJson(intervalMs: number): (ctx: ToolContext, url: string) => Promise<unknown>;
