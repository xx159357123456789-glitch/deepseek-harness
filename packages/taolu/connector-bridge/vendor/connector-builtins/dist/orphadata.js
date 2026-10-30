"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ORPHADATA_TOOLS = void 0;
const zod_1 = require("zod");
const API = 'https://api.orphadata.com';
const disease = zod_1.z.object({ ORPHAcode: zod_1.z.number().int().positive() }).passthrough();
const genes = disease.extend({
    Date: zod_1.z.string(),
    DisorderGeneAssociation: zod_1.z.array(zod_1.z
        .object({
        Gene: zod_1.z.object({ Symbol: zod_1.z.string() }).passthrough(),
        DisorderGeneAssociationType: zod_1.z.string(),
        DisorderGeneAssociationStatus: zod_1.z.string()
    })
        .passthrough())
});
const phenotypes = zod_1.z
    .object({
    Date: zod_1.z.string(),
    Disorder: disease.extend({
        HPODisorderAssociation: zod_1.z.array(zod_1.z
            .object({
            HPO: zod_1.z.object({ HPOId: zod_1.z.string(), HPOTerm: zod_1.z.string() }).passthrough(),
            HPOFrequency: zod_1.z.string()
        })
            .passthrough())
    })
})
    .passthrough();
exports.ORPHADATA_TOOLS = ['genes', 'phenotypes'].map((kind) => ({
    id: `get_disease_${kind}`,
    connector: 'orphadata',
    credentialKeys: [],
    maxResponseBytes: 2_000_000,
    description: kind === 'genes'
        ? 'Retrieve Orphadata rare-disease gene associations by ORPHAcode, including association type/status, validation sources and gene database mappings.'
        : 'Retrieve Orphadata rare-disease HPO phenotypes and frequency categories by ORPHAcode. Keeps diagnostic criteria and validation metadata; frequency categories are not patient-specific probabilities.',
    input: {
        type: 'object',
        properties: { orphacode: { type: 'integer', minimum: 1, maximum: 2147483647 } },
        required: ['orphacode'],
        additionalProperties: false
    },
    required: ['orphacode'],
    exampleArgs: { orphacode: kind === 'genes' ? 166024 : 58 },
    returns: '{ source: "Orphadata / Orphanet", api_version: "1.0.0", source_url, data: { __count, __licence, results: { Date, ... } }, datasetCategory, ... }. Gene results contain DisorderGeneAssociation; phenotype results contain Disorder.HPODisorderAssociation with HPO and HPOFrequency. Retains dataset dates, validation and CC BY 4.0 attribution. Single disease, no pagination; HTTP 404 means no dataset record.',
    run: async (ctx, args) => {
        const route = kind === 'genes' ? 'rd-associated-genes' : 'rd-phenotypes';
        const url = `${API}/${route}/orphacodes/${args.orphacode}`;
        const envelope = zod_1.z
            .object({
            data: zod_1.z
                .object({
                __count: zod_1.z.literal(1),
                __licence: zod_1.z
                    .object({ identifier: zod_1.z.string(), link: zod_1.z.string(), name: zod_1.z.string() })
                    .passthrough(),
                results: zod_1.z.unknown()
            })
                .passthrough(),
            datasetCategory: zod_1.z.object({ name: zod_1.z.string(), lang: zod_1.z.string() }).passthrough()
        })
            .passthrough()
            .parse(await ctx.fetchJson(url));
        const result = kind === 'genes'
            ? genes.parse(envelope.data.results)
            : phenotypes.parse(envelope.data.results);
        const code = kind === 'genes' ? genes.parse(result).ORPHAcode : phenotypes.parse(result).Disorder.ORPHAcode;
        if (code !== args.orphacode)
            throw new Error('Orphadata returned a different ORPHAcode');
        return {
            source: 'Orphadata / Orphanet',
            api_version: '1.0.0',
            source_url: url,
            ...envelope,
            data: { ...envelope.data, results: result }
        };
    }
}));
