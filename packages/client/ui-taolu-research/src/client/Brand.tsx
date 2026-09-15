/**
 * The presales product's occupants for the generic brand slots: the sidebar's
 * brand mark and name, and the blank-session hero's mark. They install at
 * {@link BRAND_PRIORITY}, below the official occupants' default rank, so the
 * product brand is what the shell renders while the slots stay replaceable.
 */
import { IconSparkle16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Brand.module.css'

/**
 * Registration priority of every occupant in this module. A single-slot cell
 * renders its lowest-priority entry, and the official occupants install at the
 * cell default 0, so the product brand must be negative to win: a positive
 * rank loses the cell instead.
 */
export const BRAND_PRIORITY = -1

/**
 * Owner props either mark seat supplies. The sidebar asks for a square edge
 * alone; the blank-session hero adds a host class that carries the surrounding
 * mark's geometry, which an occupant must forward to stay in that layout.
 */
export type TaoluBrandMarkProps =
  & Pick<SidebarBrandMarkOwnerProps, 'size'>
  & Partial<Pick<HeroBrandMarkOwnerProps, 'className'>>

/**
 * Render the product mark at the edge its host surface requests.
 * @param props - host-supplied mark presentation.
 * @returns the product mark.
 */
export function TaoluBrandMark({ size, className }: TaoluBrandMarkProps) {
  return <IconSparkle16 size={size} className={className} />
}

/** Composed props of the product name occupant: the bound `t` seat. */
export type TaoluBrandNameProps = PropsLocale<'taoluResearch'>

/**
 * Render the product name and its subtitle from the workbench dictionary.
 *
 * The name is the product's own, identical in both dictionaries; the subtitle
 * says what the product does, so it is translated. The sidebar shell owns the
 * row these sit in and sizes the block; this occupant only stacks the two lines.
 * @param props - composed slot props carrying the bound `t` seat.
 * @returns the product name and subtitle element.
 */
export function TaoluBrandName({ t }: TaoluBrandNameProps) {
  return (
    <span className={css.identity}>
      <span className={css.name}>{t('brand.name')}</span>
      <span className={css.subtitle}>{t('brand.subtitle')}</span>
    </span>
  )
}
