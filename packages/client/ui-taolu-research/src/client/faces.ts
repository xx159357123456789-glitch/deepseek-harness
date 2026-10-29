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
  /** Open the phenotype-recommendation page in the right column. */
  onOpenPhenotype(): void
  /** Open the bibliometrics page in the right column. */
  onOpenLit(): void
  /** Open the scheme-design page in the right column. */
  onOpenScheme(): void
  /** Open the GEO data page in the right column. */
  onOpenGeo(): void
  /** Open the cohort-dictionary page in the right column. */
  onOpenCohortDictionary(): void
  /** Open the NHANES dictionary page in the right column. */
  onOpenNhanes(): void
  /** Open the MIMIC cohort-feasibility page in the right column. */
  onOpenMimic(): void
  /** Open the FAERS signal page in the right column. */
  onOpenFaers(): void
  /** Open the Mendelian-randomization page in the right column. */
  onOpenMr(): void
  /** Open the network-pharmacology page in the right column. */
  onOpenNetworkPharmacology(): void
  /**
   * Replace this session's research-module selection by submitting one command line.
   *
   * The selection is logged state owned by the Host: the browser reaches it only
   * through the owning Session's command path, which is why the palette's
   * checkboxes are not a second local scope. The line is the whole-value
   * `/modules <all|id,id,…>` form the Host parses.
   * @param line - the complete command line, command name included.
   */
  setModules(line: string): void
}
