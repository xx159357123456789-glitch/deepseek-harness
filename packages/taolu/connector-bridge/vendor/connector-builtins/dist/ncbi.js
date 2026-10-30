"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ncbiEtiquette = ncbiEtiquette;
// Builds the NCBI E-utilities etiquette query suffix; empty when unset (calls still work).
function ncbiEtiquette(credentials) {
    const parts = [];
    if (credentials.ncbiEmail)
        parts.push(`email=${encodeURIComponent(credentials.ncbiEmail)}`);
    if (credentials.ncbiApiKey)
        parts.push(`api_key=${encodeURIComponent(credentials.ncbiApiKey)}`);
    return parts.length ? `&${parts.join('&')}` : '';
}
