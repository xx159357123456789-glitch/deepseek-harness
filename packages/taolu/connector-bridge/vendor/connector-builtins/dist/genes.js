"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GENES_TOOLS = void 0;
const genes_hgnc_1 = require("./genes-hgnc");
const genes_proteins_1 = require("./genes-proteins");
const genes_uniprot_mapping_1 = require("./genes-uniprot-mapping");
const genes_ontology_1 = require("./genes-ontology");
const genes_reactome_1 = require("./genes-reactome");
const genes_enrichr_1 = require("./genes-enrichr");
const genes_gprofiler_1 = require("./genes-gprofiler");
// "Genes & Ontologies" connector: gene/protein identity (mygene.info, UniProt), ontology terms
// (OLS4), GO annotations (QuickGO), Reactome pathways and cross-database enrichment. Tools are
// split across descriptor files by upstream API; this module aggregates them in display order.
const POOL = [
    ...genes_proteins_1.GENES_PROTEINS_TOOLS,
    ...genes_uniprot_mapping_1.GENES_UNIPROT_MAPPING_TOOLS,
    ...genes_ontology_1.GENES_ONTOLOGY_TOOLS,
    ...genes_reactome_1.GENES_REACTOME_TOOLS,
    ...genes_gprofiler_1.GENES_GPROFILER_TOOLS,
    ...genes_enrichr_1.GENES_ENRICHR_TOOLS
];
const ORDER = [
    'query_genes',
    'list_ontologies',
    'search_ontology_terms',
    'get_ontology_term',
    'get_go_annotations',
    'search_uniprot_entries',
    'get_uniprot_entries',
    'submit_uniprot_id_mapping',
    'get_uniprot_id_mapping_status',
    'get_uniprot_id_mapping_results',
    'map_reactome_pathways',
    'list_enrichment_sources',
    'enrich_gene_set',
    'list_enrichr_libraries',
    'enrich_gene_set_enrichr'
];
exports.GENES_TOOLS = [
    ...ORDER.map((id) => POOL.find((t) => t.id === id)),
    ...genes_hgnc_1.HGNC_TOOLS
];
