import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ProductSettingsState } from './store.ts'

export type ProductSettingsInjected = {
  setEnabled(enabled: readonly string[]): void
  save(namespace: string, value: readonly string[] | boolean): Promise<void>
  hooks: { productSettings: SnapshotStore<ProductSettingsState> }
}

/** Framework-bound product settings props shared by the connector and upload sections. */
export type ProductSettingsProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'taoluResearch'>
  & InjectFace<ProductSettingsInjected>
