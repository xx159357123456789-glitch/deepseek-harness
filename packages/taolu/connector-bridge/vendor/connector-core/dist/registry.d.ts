import type { ToolDescriptor } from './types';
/** Schema rejection, distinct from unregistered descriptors and transport failures. */
export declare class ConnectorArgumentsError extends Error {
}
export type ConnectorRegistry = {
    readonly connectorIds: readonly string[];
    getConnectorTools(connector: string): ToolDescriptor[];
    getDescriptor(connector: string, method: string): ToolDescriptor | undefined;
    validateToolArguments(descriptor: ToolDescriptor, args: Record<string, unknown>): void;
};
export declare function createConnectorRegistry(descriptors: readonly ToolDescriptor[]): ConnectorRegistry;
