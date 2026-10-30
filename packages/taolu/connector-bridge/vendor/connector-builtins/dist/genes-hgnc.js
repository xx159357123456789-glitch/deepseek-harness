"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HGNC_TOOLS = void 0;
const zod_1 = require("zod");
const rate_limited_json_1 = require("./rate-limited-json");
const API = 'https://rest.genenames.org';
const read = (0, rate_limited_json_1.rateLimitedJson)(100);
const response = zod_1.z
    .object({
    responseHeader: zod_1.z.object({}).passthrough(),
    response: zod_1.z
        .object({
        numFound: zod_1.z.number().int().nonnegative(),
        docs: zod_1.z.array(zod_1.z
            .object({
            hgnc_id: zod_1.z.string(),
            symbol: zod_1.z.string(),
            name: zod_1.z.string(),
            status: zod_1.z.string()
        })
            .passthrough())
    })
        .passthrough()
})
    .passthrough();
exports.HGNC_TOOLS = [
    {
        id: 'get_hgnc_gene',
        field: 'symbol',
        description: 'Fetch human gene nomenclature by exact HGNC symbol. Retains approved/withdrawn status, names, aliases, cross-references and modification dates.',
        example: 'BRCA1'
    },
    {
        id: 'resolve_hgnc_alias',
        field: 'alias_symbol',
        description: 'Resolve an exact human gene alias symbol through HGNC. Returns every matching gene; never silently chooses among ambiguous aliases. Use get_hgnc_gene for approved symbols.',
        example: 'P53'
    }
].map(({ id, field, description, example }) => ({
    id,
    connector: 'genes',
    credentialKeys: [],
    description,
    input: {
        type: 'object',
        properties: {
            symbol: {
                type: 'string',
                minLength: 1,
                maxLength: 100,
                pattern: '^[A-Za-z0-9][A-Za-z0-9_.@()+-]*$'
            }
        },
        required: ['symbol'],
        additionalProperties: false
    },
    required: ['symbol'],
    exampleArgs: { symbol: example },
    maxResponseBytes: 2_000_000,
    returns: '{ source: "HGNC", source_url, responseHeader, response: { numFound, docs: [{ hgnc_id, symbol, name, status, alias_symbol?, prev_symbol?, date_modified?, ... }] }. Exact lookup, no pagination; empty docs means no match. Cite HGNC and retain record status.',
    run: async (ctx, args) => {
        const url = `${API}/fetch/${field}/${encodeURIComponent(String(args.symbol))}`;
        const result = response.parse(await read(ctx, url));
        if (result.response.numFound !== result.response.docs.length)
            throw new Error('HGNC returned an incomplete exact lookup');
        return { source: 'HGNC', source_url: url, ...result };
    }
}));
