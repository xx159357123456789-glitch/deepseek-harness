import type { ConnectorCredentials, ToolDescriptor } from './types';
export declare class ConnectorHttpError extends Error {
    readonly name = "ConnectorHttpError";
    readonly status: number;
    constructor(status: number, url: string, suffix?: string);
}
export declare class ParserEngine {
    private readonly redactDiagnosticText;
    private readonly fetchImpl;
    private readonly userAgent;
    private readonly timeoutMs;
    private readonly totalTimeoutMs;
    private readonly maxResponseBytes;
    private readonly retries;
    private readonly backoffMs;
    constructor(opts?: {
        redactDiagnosticText?: (value: string) => string;
        fetchImpl?: typeof fetch;
        userAgent?: string;
        timeoutMs?: number;
        totalTimeoutMs?: number;
        maxResponseBytes?: number;
        retries?: number;
        retryBackoffMs?: number;
    });
    call(descriptor: ToolDescriptor, args: Record<string, unknown>, credentials: ConnectorCredentials, signal?: AbortSignal): Promise<unknown>;
    private makeContext;
}
