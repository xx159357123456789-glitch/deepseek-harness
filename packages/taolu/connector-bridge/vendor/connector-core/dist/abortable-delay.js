"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.abortableDelay = void 0;
const abortableDelay = (ms, signal) => {
    signal?.throwIfAborted();
    if (!signal)
        return new Promise((resolve) => setTimeout(resolve, ms));
    return new Promise((resolve, reject) => {
        const finish = () => {
            signal.removeEventListener('abort', abort);
            resolve();
        };
        const abort = () => {
            clearTimeout(timer);
            reject(signal.reason);
        };
        const timer = setTimeout(finish, ms);
        signal.addEventListener('abort', abort, { once: true });
    });
};
exports.abortableDelay = abortableDelay;
