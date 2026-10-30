"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isSecureRemoteUrl = void 0;
// Transport admission shared by credential validation and independent clients.
const node_net_1 = require("node:net");
const isLoopbackHost = (hostname) => {
    const unbracketed = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
    if (unbracketed.toLowerCase() === 'localhost' || unbracketed === '::1')
        return true;
    return (0, node_net_1.isIP)(unbracketed) === 4 && unbracketed.split('.')[0] === '127';
};
const isSecureRemoteUrl = (value) => {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname));
    }
    catch {
        return false;
    }
};
exports.isSecureRemoteUrl = isSecureRemoteUrl;
