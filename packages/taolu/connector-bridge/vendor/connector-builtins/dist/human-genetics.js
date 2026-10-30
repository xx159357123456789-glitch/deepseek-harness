"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HUMAN_GENETICS_TOOLS = void 0;
const humangenetics_gwas_1 = require("./humangenetics-gwas");
const humangenetics_eqtl_1 = require("./humangenetics-eqtl");
const humangenetics_phewas_1 = require("./humangenetics-phewas");
// "Human Genetics" connector: human genetic-association evidence across the GWAS Catalog, the
// eQTL Catalogue, and PheWeb PheWAS portals (FinnGen, BioBank Japan). Split by upstream source;
// this module aggregates them in the connector's display order.
exports.HUMAN_GENETICS_TOOLS = [
    ...humangenetics_gwas_1.HUMANGENETICS_GWAS_TOOLS,
    ...humangenetics_eqtl_1.HUMANGENETICS_EQTL_TOOLS,
    ...humangenetics_phewas_1.HUMANGENETICS_PHEWAS_TOOLS
];
