export type MoleculeRenderResult = {
    valid: true;
    molfile: string;
    smiles: string;
    formula: string;
    molecular_weight: number;
    heavy_atom_count: number;
    filename_suggestion: string;
} | {
    valid: false;
    error: string;
};
export declare const renderMoleculeStructure: (args: Record<string, unknown>) => Promise<MoleculeRenderResult>;
