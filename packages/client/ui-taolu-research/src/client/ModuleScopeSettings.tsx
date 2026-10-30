import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaoluNavigatorInjected } from './faces.ts'
import { ModuleScopePicker } from './ModuleScopePicker.tsx'

/** Session-bound wrapper that keeps module-scope mutation on the owning Session. */
export function ModuleScopeSettings({ useProjection, setModules, t }: PropsRuntime<'taolu.workbench.module'> & TaoluNavigatorInjected & PropsLocale<'taoluResearch'>) {
  return <ModuleScopePicker useProjection={useProjection} setModules={setModules} t={t} />
}
