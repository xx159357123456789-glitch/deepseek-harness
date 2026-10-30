import type { EncoriContext } from './publication';
import { type Args } from './runtime';
export declare const BULK_TYPES: string[];
export declare const DATASETS: {
    assembly: string;
    data_type: string;
    filename: string;
    download_url: string;
}[];
type Dataset = (typeof DATASETS)[number];
export declare function head(ctx: EncoriContext, item: Dataset): Promise<Args>;
export declare function listDatasets(ctx: EncoriContext, args: Args): Promise<Args>;
export declare function download(ctx: EncoriContext, args: Args): Promise<Args>;
export {};
