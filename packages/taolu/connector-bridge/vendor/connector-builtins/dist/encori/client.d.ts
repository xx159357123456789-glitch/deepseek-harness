import type { EncoriContext } from './publication';
export declare const BASE = "https://rnasysu.com/encori";
export declare const REFERENCE = "https://rnasysu.com/encori/api/ref/ENCORI_referenceData.zip";
export { type Args } from './runtime';
import { type Args } from './runtime';
export declare function outputDirectory(value: unknown, signal?: AbortSignal): Promise<string>;
export declare function saveRaw(raw: Uint8Array, endpoint: string, directory: unknown, ctx: EncoriContext): Promise<string>;
export declare function checkBody(text: string): void;
export declare function parseTable(text: string, tableName?: string): {
    columns: string[];
    citation_lines: string[];
    records: Args[];
};
export declare function query(ctx: EncoriContext, args: Args, endpoint: string, mapping: Record<string, string>): Promise<Args>;
export declare function references(ctx: EncoriContext, args: Args): Promise<Args>;
