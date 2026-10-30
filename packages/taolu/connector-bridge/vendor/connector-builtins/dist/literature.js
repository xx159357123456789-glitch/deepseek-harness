"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LITERATURE_TOOLS = void 0;
const literature_openalex_1 = require("./literature-openalex");
const literature_arxiv_1 = require("./literature-arxiv");
const literature_doi_1 = require("./literature-doi");
// "Literature Graph" connector: the OpenAlex scholarly graph (works/authors/venues/citations)
// plus arXiv preprints, Crossref updates and DataCite research outputs. The tool set is split across two descriptor files by upstream API
// (OpenAlex REST vs arXiv Atom); this module is the single aggregate the registry imports.
exports.LITERATURE_TOOLS = [
    ...literature_openalex_1.OPENALEX_LITERATURE_TOOLS,
    ...literature_arxiv_1.ARXIV_LITERATURE_TOOLS,
    ...literature_doi_1.DOI_LITERATURE_TOOLS
];
