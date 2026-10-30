"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rateLimitedJson = rateLimitedJson;
const connector_core_1 = require("@aipoch/connector-core");
// One limiter per upstream, shared by its descriptors across engine instances in this process.
function rateLimitedJson(intervalMs) {
    let nextRequestAt = 0;
    return async (ctx, url) => {
        for (;;) {
            ctx.signal?.throwIfAborted();
            const wait = nextRequestAt - Date.now();
            if (wait <= 0) {
                nextRequestAt = Date.now() + intervalMs;
                break;
            }
            await (0, connector_core_1.abortableDelay)(wait, ctx.signal);
        }
        // Retries inside the engine would bypass this upstream's request admission.
        return JSON.parse(await ctx.fetchText(url, 'application/json', { retry: false }));
    };
}
