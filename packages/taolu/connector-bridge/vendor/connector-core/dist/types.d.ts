/** Configuration is resolved by the caller; the core does not own credential storage. */
export type ConnectorCredentials = Readonly<Record<string, string | undefined>>;
export type ToolContext = {
    redactDiagnosticText?: (value: string) => string;
    rawFetch?: typeof fetch;
    signal?: AbortSignal;
    fetchJson(url: string): Promise<unknown>;
    fetchText(url: string, accept?: string, options?: {
        retry?: false;
    }): Promise<string>;
    fetchJsonWithHeaders(url: string, options?: {
        allowHttpStatuses?: readonly number[];
    }): Promise<{
        body: unknown;
        headers: Headers;
        status: number;
    }>;
    postJson(url: string, body: unknown, options?: {
        retry?: false;
        allowNoContent?: true;
    }): Promise<unknown>;
    postForm(url: string, body: FormData): Promise<unknown>;
    postFormText?: (url: string, body: FormData) => Promise<string>;
    postUrlEncodedText?: (url: string, body: URLSearchParams) => Promise<string>;
    credentials: ConnectorCredentials;
};
export type ToolDescriptor = {
    id: string;
    connector: string;
    description: string;
    input: Record<string, unknown>;
    returns?: string;
    exampleArgs?: Record<string, unknown>;
    required?: string[];
    credentialKeys?: readonly string[];
    /** Optional credential collection policy; the host owns prompting and reauthorization. */
    optionalCredential?: {
        id: string;
        key: string;
        retryStatus: number;
    };
    requiredCredential?: string;
    format?: 'json' | 'text';
    totalTimeoutMs?: number;
    maxResponseBytes?: number;
    url?: (args: Record<string, unknown>) => string;
    parse?: (raw: unknown, args: Record<string, unknown>) => unknown;
    run?: (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown>;
};
