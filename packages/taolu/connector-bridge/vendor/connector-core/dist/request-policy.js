"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withTimeoutSignal = exports.connectorRetryDelay = exports.boundedExponentialBackoff = exports.CONNECTOR_RETRYABLE_STATUS = void 0;
exports.CONNECTOR_RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const boundedExponentialBackoff = (attempt, baseMs = 400, maxMs = 4_000) => Math.min(baseMs * 2 ** attempt, maxMs);
exports.boundedExponentialBackoff = boundedExponentialBackoff;
const connectorRetryDelay = (attempt, retryAfter, baseMs = 400) => {
    const value = retryAfter?.trim();
    if (value && /^\d+$/.test(value)) {
        // Keep even very long waits: the caller checks its remaining budget before scheduling.
        return Number(value) * 1_000;
    }
    if (value && /[a-z]/i.test(value)) {
        const retryAt = Date.parse(value);
        if (Number.isFinite(retryAt))
            return Math.max(0, retryAt - Date.now());
    }
    return (0, exports.boundedExponentialBackoff)(attempt, baseMs) + Math.random() * baseMs;
};
exports.connectorRetryDelay = connectorRetryDelay;
const withTimeoutSignal = async (timeoutMs, signal, operation) => {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const requestSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
    try {
        return await operation(requestSignal);
    }
    finally {
        clearTimeout(timer);
    }
};
exports.withTimeoutSignal = withTimeoutSignal;
