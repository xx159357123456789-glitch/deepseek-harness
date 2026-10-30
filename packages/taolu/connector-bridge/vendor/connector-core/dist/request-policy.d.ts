export declare const CONNECTOR_RETRYABLE_STATUS: Set<number>;
export declare const boundedExponentialBackoff: (attempt: number, baseMs?: number, maxMs?: number) => number;
export declare const connectorRetryDelay: (attempt: number, retryAfter: string | null, baseMs?: number) => number;
export declare const withTimeoutSignal: <Result>(timeoutMs: number, signal: AbortSignal | undefined, operation: (requestSignal: AbortSignal) => Promise<Result>) => Promise<Result>;
