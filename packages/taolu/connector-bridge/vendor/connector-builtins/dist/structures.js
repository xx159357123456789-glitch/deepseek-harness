"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.STRUCTURES_TOOLS = void 0;
const structures_emdb_1 = require("./structures-emdb");
const structures_complexportal_1 = require("./structures-complexportal");
const structures_intact_1 = require("./structures-intact");
const structures_pdb_1 = require("./structures-pdb");
const structures_alphafold_1 = require("./structures-alphafold");
// "Structures & Interactions" connector: 3D structures and molecular interactions across PDB,
// AlphaFold, EMDB (cryo-EM), Complex Portal, and IntAct. Tools are split across descriptor files
// by upstream source; this module aggregates them in the connector's display order.
exports.STRUCTURES_TOOLS = [
    ...structures_emdb_1.STRUCTURES_EMDB_TOOLS,
    ...structures_complexportal_1.STRUCTURES_COMPLEXPORTAL_TOOLS,
    ...structures_intact_1.STRUCTURES_INTACT_TOOLS,
    ...structures_pdb_1.STRUCTURES_PDB_TOOLS,
    ...structures_alphafold_1.STRUCTURES_ALPHAFOLD_TOOLS
];
