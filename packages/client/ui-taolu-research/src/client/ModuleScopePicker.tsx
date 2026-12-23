/** Session module-scope settings, separate from workspace navigation. */
import { useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaoluModulesProjection } from '@deepseek-ai/dsh-taolu-module-selection'
import { ModulePicker } from './ModulePicker.tsx'
import { TAOLU_MODULES, type TaoluModuleId } from './modules.ts'
import type { TaoluNavigatorInjected } from './faces.ts'

export type ModuleScopePickerProps =
  Pick<PropsRuntime<'taolu.workbench.module'>, 'useProjection'>
  & Pick<InjectFace<TaoluNavigatorInjected>, 'setModules'>
  & PropsLocale<'taoluResearch'>

// Learning is global read-only content, not a research capability, so it
// holds no vote in the Host-owned research scope.
const ALL = TAOLU_MODULES.filter(module => module.id !== 'learning').map(module => module.id)

/** Edit the Host-owned module scope without making scope a second local navigation state. */
export function ModuleScopePicker({ useProjection, setModules, t }: ModuleScopePickerProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const projection = useProjection('taoluModules') as TaoluModulesProjection | undefined
  const [echo, setEcho] = useState<readonly TaoluModuleId[] | null>(null)
  const echoedScope = useRef<string | null>(null)
  const scope = projection?.modules.join(',') ?? ''
  if (echoedScope.current !== null && echoedScope.current !== scope) {
    echoedScope.current = null
    if (echo !== null) setEcho(null)
  }
  const checked = echo ?? (projection?.modules ?? ALL) as readonly TaoluModuleId[]
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => { setOpen(true) }}>{t('workbench.scope')}</button>
      <ModulePicker
        open={open}
        openers={{}}
        checked={checked}
        disabled={projection === undefined || projection.pending}
        pending={projection?.pending ?? false}
        onToggle={(id) => {
          if (projection === undefined || projection.pending) return
          const next = ALL.filter(candidate => candidate === id ? !checked.includes(id) : checked.includes(candidate))
          echoedScope.current = scope
          setEcho(next)
          setModules(`/modules ${next.join(',')}`)
        }}
        triggerRef={triggerRef}
        onClose={() => { setOpen(false) }}
        onOpen={() => {}}
        t={t}
      />
    </>
  )
}
