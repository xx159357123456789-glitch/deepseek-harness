"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GENOMES_TOOLS = void 0;
const genomes_blast_1 = require("./genomes-blast");
const genomes_clustal_1 = require("./genomes-clustal");
const genomes_ensembl_1 = require("./genomes-ensembl");
const genomes_reference_1 = require("./genomes-reference");
const genomes_ucsc_1 = require("./genomes-ucsc");
// "Genomes" connector: NCBI BLAST, EMBL-EBI Clustal Omega, Ensembl REST
// (gene/variant/homology/sequence/overlap) plus the UCSC Genome Browser (tracks, track data,
// conservation, TFBS, chrom sizes). Split by upstream API; this module aggregates them in display
// order.
exports.GENOMES_TOOLS = [
    ...genomes_blast_1.GENOMES_BLAST_TOOLS,
    ...genomes_clustal_1.GENOMES_CLUSTAL_TOOLS,
    ...genomes_ensembl_1.GENOMES_ENSEMBL_TOOLS,
    ...genomes_reference_1.GENOMES_REFERENCE_TOOLS,
    ...genomes_ucsc_1.GENOMES_UCSC_TOOLS
];
