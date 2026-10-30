/** Model-facing tool-name prefix. */
export const TOOL_NAME_PREFIX = 'taolu_'

/** Vendored connector modules this bridge can mount, and the export each carries. */
export const CONNECTOR_MODULES = {
  'clinical-trials': 'CLINICAL_TRIALS_TOOLS',
  'chembl': 'CHEMBL_TOOLS',
  'kegg': 'KEGG_TOOLS',
  'pathway-commons': 'PATHWAY_COMMONS_TOOLS',
  'pubmed': 'PUBMED_TOOLS',
  'biorxiv': 'BIORXIV_TOOLS',
  'literature-openalex': 'OPENALEX_LITERATURE_TOOLS',
  'literature-doi': 'DOI_LITERATURE_TOOLS',
  'drug-regulatory': 'DRUG_REGULATORY_TOOLS',
  'dailymed': 'DAILYMED_TOOLS',
  'rxnorm': 'RXNORM_TOOLS',
  'clinpgx': 'CLINPGX_TOOLS',
  'structures-pdb': 'STRUCTURES_PDB_TOOLS',
  'gdc': 'GDC_TOOLS',
  'variants-gnomad': 'VARIANTS_GNOMAD_TOOLS',
  'variants-clinvar': 'VARIANTS_CLINVAR_TOOLS',
  'genes': 'GENES_TOOLS',
  'genes-enrichr': 'GENES_ENRICHR_TOOLS',
  'genes-reactome': 'GENES_REACTOME_TOOLS',
  'human-genetics': 'HUMAN_GENETICS_TOOLS',
} as const satisfies Record<string, string>

export type ConnectorId = keyof typeof CONNECTOR_MODULES

/** Connectors enabled when `enabledConnectors` is not configured. */
export const DEFAULT_CONNECTORS: readonly ConnectorId[] = Object.keys(CONNECTOR_MODULES) as ConnectorId[]
