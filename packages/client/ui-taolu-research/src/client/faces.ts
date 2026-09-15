/**
 * The workbench's one injected face: the navigator's navigation verbs.
 *
 * The page components need no injected business face at all — their copy arrives
 * through the locale seat, their projections and Session liveness through
 * framework standard hooks, and their submit paths through the Session standard
 * kit's input actions. A registrant-private face is added here only where a
 * component genuinely cannot reach the fact it needs.
 */

/** What the sidebar footer navigator receives. */
export interface TaoluNavigatorInjected {
  /** Open the GBD research page in the right column. */
  onOpenGbd(): void
  /**
   * Open the scheme-answer page in the right column.
   *
   * One verb per page rather than one parameterized verb: each opens one fixed
   * page kind of its own, and a module parameter would be a contract the
   * navigator would have to translate back into the kinds it already knows.
   */
  onOpenQa(): void
  /** Open the bibliometrics page in the right column. */
  onOpenLit(): void
}
