/** Serializable presentation snapshots; browser handles and channel credentials stay in the runtime. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { BrowserFileGrant, BrowserFileRequest } from '../types.ts'

/** One operation waiting for explicit confirmation in its owner browser. */
export interface LocalFileReview {
  readonly request: BrowserFileRequest
  readonly exportName: string | null
  readonly busy: boolean
}
/** Read-only UI facts, not a persisted authorization source. */
export interface LocalFilesView {
  readonly connected: boolean
  readonly grants: readonly BrowserFileGrant[]
  readonly reviews: readonly LocalFileReview[]
  readonly errorCode: string | null
  readonly lastExport: { readonly sessionId: string; readonly name: string; readonly bytes: number } | null
}
/** @returns A fresh nonpersistent viewing source for one browser plugin lifetime. */
export function createLocalFilesView() {
  return createSnapshotStore<LocalFilesView>({ connected: false, grants: [], reviews: [], errorCode: null, lastExport: null })
}
