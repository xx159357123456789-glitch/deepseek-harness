"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DGIDB_TOOLS = void 0;
const zod_1 = require("zod");
const API = 'https://dgidb.org/api/graphql';
const identity = zod_1.z
    .object({ name: zod_1.z.string().nullable(), conceptId: zod_1.z.string().nullable() })
    .passthrough();
const interaction = zod_1.z
    .object({
    interactionScore: zod_1.z.number().nullable(),
    interactionTypes: zod_1.z.array(zod_1.z.object({ type: zod_1.z.string().nullable(), directionality: zod_1.z.string().nullable() }).passthrough()),
    interactionAttributes: zod_1.z.array(zod_1.z.object({ name: zod_1.z.string().nullable(), value: zod_1.z.string().nullable() }).passthrough()),
    publications: zod_1.z.array(zod_1.z.object({ pmid: zod_1.z.number().int() }).passthrough()),
    sources: zod_1.z.array(zod_1.z
        .object({
        sourceDbName: zod_1.z.string(),
        sourceDbVersion: zod_1.z.string().nullable(),
        license: zod_1.z.string().nullable(),
        licenseLink: zod_1.z.string().nullable()
    })
        .passthrough())
})
    .passthrough();
exports.DGIDB_TOOLS = ['genes', 'drugs'].map((root) => {
    const other = root === 'genes' ? 'drug' : 'gene';
    const pageSchema = zod_1.z.object({
        pageInfo: zod_1.z.object({ endCursor: zod_1.z.string().nullable(), hasNextPage: zod_1.z.boolean() }),
        nodes: zod_1.z.array(identity.extend({ interactions: zod_1.z.array(interaction.extend({ [other]: identity })) }))
    });
    const query = `query($name: String!, $after: String) {
    ${root}(names: [$name], first: 1, after: $after) {
      pageInfo { endCursor hasNextPage }
      nodes { name conceptId interactions {
        ${other} { name conceptId }
        interactionScore interactionTypes { type directionality }
        interactionAttributes { name value } publications { pmid }
        sources { sourceDbName sourceDbVersion license licenseLink }
      } }
    }
  }`;
    return {
        id: root === 'genes' ? 'get_dgidb_gene_drugs' : 'get_dgidb_drug_genes',
        connector: 'clinical-genomics',
        credentialKeys: [],
        maxResponseBytes: 2_000_000,
        description: `Query DGIdb drug–gene interactions by ${root === 'genes' ? 'gene' : 'drug'} name. One matching record per page, with full interaction sources, source versions, licenses, types, attributes and publication evidence. Names can match multiple records; follow next_cursor explicitly.`,
        input: {
            type: 'object',
            properties: {
                name: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
                after: { type: 'string', minLength: 1, maxLength: 500 }
            },
            required: ['name'],
            additionalProperties: false
        },
        required: ['name'],
        exampleArgs: { name: root === 'genes' ? 'BRAF' : 'IMATINIB' },
        returns: '{ source: "DGIdb", source_url, nodes: [{ name, conceptId, interactions: [{ gene|drug, interactionScore, interactionTypes, interactionAttributes, publications, sources }] }], pageInfo, next_cursor }. Interactions within each node are unpaginated upstream; oversized replies fail explicitly. Aggregated evidence is not clinical advice. Cite DGIdb and individual sources; source-specific reuse terms apply.',
        run: async (ctx, args) => {
            const raw = zod_1.z
                .object({
                errors: zod_1.z.array(zod_1.z.unknown()).optional(),
                data: zod_1.z.record(zod_1.z.string(), zod_1.z.unknown()).nullish()
            })
                .parse(await ctx.postJson(API, {
                query,
                variables: { name: args.name, after: args.after ?? null }
            }));
            if (raw.errors?.length)
                throw new Error('DGIdb returned GraphQL errors; no partial results were accepted');
            const page = pageSchema.parse(raw.data?.[root]);
            if (page.pageInfo.hasNextPage &&
                (!page.pageInfo.endCursor || page.pageInfo.endCursor === args.after))
                throw new Error('DGIdb returned a non-advancing page cursor');
            return {
                source: 'DGIdb',
                source_url: API,
                ...page,
                next_cursor: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
            };
        }
    };
});
