import type { ToolContext } from '@aipoch/connector-core';
export type Args = Record<string, unknown>;
export declare const MAX_BYTES: number;
export declare const success: (url: string) => Args;
export declare class EncoriError extends Error {
    readonly code: string;
    readonly retryable: boolean;
    readonly statusCode: number | null;
    readonly sourceUrl: string | null;
    constructor(code: string, message: string, retryable?: boolean, statusCode?: number | null, sourceUrl?: string | null);
    asResult(): Args;
}
export declare function failure(error: unknown, url?: string | null): EncoriError;
export declare function encoriCall(ctx: ToolContext, operation: () => Promise<Args>): Promise<Args>;
export declare function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T>;
type ReceiveOptions = {
    idleTimeoutMs?: number;
    retries?: number;
};
type BodyContext = {
    signal: AbortSignal;
    touch: () => void;
};
export declare function receive<T>(url: string, ctx: ToolContext, init: RequestInit | (() => RequestInit), read: (response: Response, body: BodyContext) => Promise<T>, options?: ReceiveOptions): Promise<T>;
export declare function readBytes(response: Response, { signal, touch }: BodyContext): Promise<Uint8Array>;
export {};
