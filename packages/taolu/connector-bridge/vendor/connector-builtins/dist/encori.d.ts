import type { ToolDescriptor } from '@aipoch/connector-core';
import type { EncoriPublisher } from './encori/publication';
export type { EncoriPublisher } from './encori/publication';
export declare const createEncoriTools: (publishFile: EncoriPublisher) => ToolDescriptor[];
