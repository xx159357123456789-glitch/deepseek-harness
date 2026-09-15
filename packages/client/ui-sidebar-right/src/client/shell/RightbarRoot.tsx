/**
 * Root-scoped controller for the right Sidebar's Session content and its no-Session guide.
 *
 * The column is a permanent part of the workbench: it draws the Session panel
 * while a Session is current, and one guide card while none is. Both are the
 * same box at the same width, so the column never appears or disappears.
 */
import { useLayoutEffect } from 'react'
import type { InjectFace, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '../contract/slots.ts'
import type { SidebarRightInjected } from './SidebarRight.tsx'
import css from './SidebarRight.module.css'

/** What the column's root seat needs from its host: the frame report and the guide's words. */
export type RightbarRootInjected = Pick<SidebarRightInjected, 'syncPresentation' | 'guideCopy'>

/** Full props of the column's root seat: frame geometry, panel selection, the Session renderer, and injected values. */
export type RightbarRootProps =
  & PropsRuntime<'rightbar'>
  & PropsRenderSlots<'rightbar.session'>
  & InjectFace<RightbarRootInjected>

/**
 * Render the right column: the Session-bound Sidebar while the Conversation is
 * selected, and otherwise the no-Session guide.
 *
 * With no Session there is no Session-scoped seat to report the column's
 * geometry, so this root reports it: the guide holds the same track and the
 * same width the Session panel uses, and hands that track over when a Session
 * arrives without a gap in between.
 * @param props - frame geometry, panel selection, the authorized Session renderer, the frame's presentation face, and the guide's copy.
 * @returns the current Session's right Sidebar, the no-Session guide, or nothing for a global panel.
 */
export function RightbarRoot({
  usePanelInfo, useSessions, SessionProvider, renderSlot, width, viewportWidth, canShow, syncPresentation, guideCopy,
}: RightbarRootProps) {
  const visible = usePanelInfo(info => info.activePanelId === null)
  const noSession = useSessions(state => state.current === undefined)

  // Reported only while no Session owns the column: a mounted Session seat
  // reports its own presentation, fullscreen included, and a second report from
  // here would overwrite it on the next render.
  useLayoutEffect(() => {
    if (!noSession) return
    syncPresentation({ shown: true, track: true, fullscreen: false })
  }, [noSession, syncPresentation])

  if (!visible) return null
  return (
    <SessionProvider empty={() => noSession ? <GuidePanel copy={guideCopy} /> : null}>
      {renderSlot('rightbar.session', { width, viewportWidth, canShow })}
    </SessionProvider>
  )
}

/**
 * The no-Session guide: the column's own box at the resolved panel width, with
 * one instruction and no controls. It draws no dock surface, because a surface
 * holds Session tabs and there is no Session to hold them for.
 */
function GuidePanel({ copy }: { copy: RightbarRootInjected['guideCopy'] }) {
  return (
    <div className={css.guide} data-sidebar-right-guide>
      <div className={css.guideCard} role="note">
        <p className={css.guideTitle}>{copy.title}</p>
        <p className={css.guideDetail}>{copy.detail}</p>
      </div>
    </div>
  )
}
