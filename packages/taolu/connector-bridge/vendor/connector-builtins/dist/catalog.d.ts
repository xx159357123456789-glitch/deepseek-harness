export type ConnectorMeta = {
    id: string;
    displayName: string;
    aliases?: string[];
    description: string;
    useWhen: string;
    sources: string[];
    termsUrl?: string;
    defaultEnabled?: boolean;
    requiresNcbi: boolean;
};
export declare const CONNECTOR_CATALOG: ConnectorMeta[];
