"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VARIANTS_TOOLS = void 0;
const variants_gnomad_1 = require("./variants-gnomad");
const variants_clinvar_1 = require("./variants-clinvar");
const variants_dbsnp_1 = require("./variants-dbsnp");
const variants_mavedb_1 = require("./variants-mavedb");
// "Variants" connector: gnomAD population frequencies/constraint, structural and mitochondrial
// variants and liftover; ClinVar records/search; dbSNP; and MaveDB functional assays.
// Tools are split by upstream source and aggregated here in display order.
exports.VARIANTS_TOOLS = [
    ...variants_gnomad_1.VARIANTS_GNOMAD_TOOLS,
    ...variants_clinvar_1.VARIANTS_CLINVAR_TOOLS,
    ...variants_dbsnp_1.VARIANTS_DBSNP_TOOLS,
    ...variants_mavedb_1.VARIANTS_MAVEDB_TOOLS
];
