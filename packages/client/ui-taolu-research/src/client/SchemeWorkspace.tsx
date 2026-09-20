/**
 * The scheme-design module's workspace: the archived template library over the
 * variables of the one template a reader picks.
 *
 * Every fact shown comes from the generated manifest
 * (`scheme-manifest.generated.ts`), which is read out of the `.docx` templates
 * themselves, so this page restates no marker a template already carries. The
 * two editable marker groups are the author's; the third is what an AI pass
 * would draft, and this build connects no such pass — so it is presented
 * read-only with the reason beside it rather than as an inert input.
 *
 * The page submits nothing. It composes no request, writes no draft, calls no
 * Remote, and reaches no endpoint: what a reader types stays in this component's
 * own state for as long as the page is mounted. The generation verb is drawn
 * disabled with the reason stated where a reader looks for it.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import { Button, IconListPenOutline16, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { SCHEME_MANIFEST } from './scheme-manifest.generated.ts'
import type { TaoluResearchKey } from './locales.ts'
import css from './SchemeWorkspace.module.css'

/**
 * One generated template entry, as `scheme-manifest.generated.ts` writes it.
 *
 * The generated module carries data and no types, so the page states the fields
 * it reads. `scripts/gen-scheme-manifest.ts` owns the wider entry; these fields
 * are the ones this page presents.
 */
export interface SchemeTemplateEntry {
  /** `relativePath` without its extension, `/`-separated. */
  readonly id: string
  /** Top-level template directory, rendered as the group heading. */
  readonly level1: string
  /** Second-level directory, `null` where the group is one level deep. */
  readonly level2: string | null
  /** Path relative to `assets/scheme/templates`, `/`-separated. */
  readonly relativePath: string
  /** Original file name, extension included. */
  readonly fileName: string
  /** Lowercase hex SHA-256 of the file's bytes. */
  readonly sha256: string
  /** File size in bytes. */
  readonly bytes: number
  /** `{{variable}}` names a user fills in. */
  readonly curlyVars: readonly string[]
  /** Bracket markers a user fills in. */
  readonly userMarkers: readonly string[]
  /** Bracket markers an AI pass would generate. */
  readonly aiMarkers: readonly string[]
}

/** The workspace's translate thunk. */
type SchemeT = PropsLocale<'taoluResearch'>['t']

/** Props of the scheme-design workspace: the manifest it presents, and copy. */
export interface SchemeWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /**
   * The template library to present, in manifest order.
   *
   * A parameter rather than the module constant so the page's presentation of a
   * library can be read on its own, the shipped 46 entries included.
   */
  readonly templates?: readonly SchemeTemplateEntry[]
}

/** One top-level template group, with the entries the manifest files under it. */
export interface SchemeGroup {
  /** The `level1` directory name, verbatim: it is the folder's own name, not copy. */
  readonly level1: string
  /** The templates filed under it, in manifest order. */
  readonly templates: readonly SchemeTemplateEntry[]
}

/** Localized label key for each sub-group the manifest's `level2` carries. */
const LEVEL2_LABEL_KEYS = {
  '肿瘤': 'scheme.level2.tumor',
  '非肿瘤': 'scheme.level2.nonTumor',
} as const satisfies Record<string, TaoluResearchKey>

/**
 * The words for one `level2` sort.
 *
 * The manifest carries whichever directory names the archive holds, so a sort
 * this build has no label for is stated by the raw directory name it read: that
 * keeps a library an author filed under a new sub-directory readable without
 * inventing a word for it.
 * @param level2 - the `level2` directory name the entry carries.
 * @param t - the workspace's translate thunk.
 * @returns the localized word, or the raw directory name.
 */
export function level2Label(level2: string, t: SchemeT): string {
  const key = (LEVEL2_LABEL_KEYS as Record<string, TaoluResearchKey | undefined>)[level2]
  return key === undefined ? level2 : t(key)
}

/**
 * The groups one template library renders: one per `level1` directory, in
 * manifest order — which groups the entries already arrive sorted by.
 *
 * The heading is the directory name verbatim. It is the folder the template
 * lives in, which is a fact about the archive rather than copy this package
 * translates, and it names the templates beside it in every locale.
 * @param templates - the manifest entries to group.
 * @returns one entry per `level1` the library holds, in first-occurrence order.
 */
export function schemeGroups(templates: readonly SchemeTemplateEntry[]): readonly SchemeGroup[] {
  const groups: { level1: string; templates: SchemeTemplateEntry[] }[] = []
  for (const template of templates) {
    const group = groups.find(candidate => candidate.level1 === template.level1)
    if (group === undefined) groups.push({ level1: template.level1, templates: [template] })
    else group.templates.push(template)
  }
  return groups
}

/**
 * The marker groups of one template that a query keeps: a template matches on
 * its file name or its relative path, case-insensitively.
 * @param templates - the manifest entries to filter.
 * @param query - the raw filter text.
 * @returns the matching entries, in the order given.
 */
export function filterTemplates(
  templates: readonly SchemeTemplateEntry[],
  query: string,
): readonly SchemeTemplateEntry[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return templates
  return templates.filter(template =>
    template.fileName.toLowerCase().includes(needle)
    || template.relativePath.toLowerCase().includes(needle))
}

/**
 * The empty values of one template's editable marker groups.
 *
 * The page's initial state: every editable marker starts empty, and this build
 * validates nothing, persists nothing, and submits nothing.
 * @param template - the template whose markers are listed.
 * @returns one empty value per editable marker, in manifest order.
 */
export function emptyMarkerValues(template: SchemeTemplateEntry | undefined): Record<string, string> {
  const values: Record<string, string> = {}
  for (const marker of [...template?.curlyVars ?? [], ...template?.userMarkers ?? []]) values[marker] = ''
  return values
}

/** One marker group's heading, supporting line, and empty-state copy. */
interface MarkerGroupCopy {
  readonly title: string
  readonly detail: string
  readonly empty: string
}

/**
 * Render the right column's scheme-design page.
 *
 * The page reads no Session, no projection, and no service: the library is the
 * generated manifest, and the marker values are local to the page. That is why
 * the props carry copy alone.
 * @param props - the template library and copy.
 * @returns the page element.
 */
export function SchemeWorkspace({ templates = SCHEME_MANIFEST, t }: SchemeWorkspaceProps) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [values, setValues] = useState<Record<string, string>>({})
  const groups = schemeGroups(filterTemplates(templates, query))
  const selected = templates.find(template => template.id === selectedId)
  const select = (template: SchemeTemplateEntry): void => {
    setSelectedId(template.id)
    setValues(emptyMarkerValues(template))
  }

  return (
    <section className={css.page} aria-label={t('scheme.title')}>
      <div className={css.controls}>
        <p className={css.controlsTitle}>{t('scheme.title')}</p>
        <p className={css.intro}>{t('scheme.intro')}</p>
        <Input
          type="search"
          value={query}
          aria-label={t('scheme.search.aria')}
          placeholder={t('scheme.search')}
          icon={<IconListPenOutline16 size={14} />}
          onChange={(event) => { setQuery(event.target.value) }}
        />
      </div>
      {groups.length === 0
        ? (
          <div className={css.empty} role="status">
            <p className={css.emptyTitle}>{t('scheme.list.none')}</p>
            <p className={css.detail}>{t('scheme.list.noneDetail')}</p>
          </div>
        )
        : (
          <div className={css.library}>
            <div className={css.groups} role="list" aria-label={t('scheme.list.aria')}>
              {groups.map(group => (
                <div key={group.level1} className={css.group} role="listitem">
                  {/* The heading is the directory name the manifest read — it is
                      the folder's own name, not copy — and the count beside it
                      is the one fact the heading does not state. */}
                  <p className={css.groupHeading} aria-label={t('scheme.list.aria')}>
                    <span className={css.groupName}>{group.level1}</span>
                    <span className={css.groupCount}>
                      {t('scheme.group.templateCount', { n: String(group.templates.length) })}
                    </span>
                  </p>
                  <ul className={css.list}>
                    {group.templates.map(template => (
                      <li key={template.id}>
                        <button
                          type="button"
                          className={clsx(css.template, template.id === selectedId && css.templateSelected)}
                          aria-pressed={template.id === selectedId}
                          title={t('scheme.template.path') + ': ' + template.relativePath}
                          onClick={() => { select(template) }}
                        >
                          <span className={css.templateName}>{template.fileName}</span>
                          {template.level2 !== null && (
                            <span className={css.templateLevel2}>{level2Label(template.level2, t)}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className={css.detailPane}>
              {selected === undefined
                ? <NoSelection t={t} />
                : <TemplateDetail template={selected} values={values} setValues={setValues} t={t} />}
            </div>
          </div>
        )}
    </section>
  )
}

/** The state a page with no picked template shows. */
function NoSelection({ t }: { t: SchemeT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('scheme.empty.title')}</p>
      <p className={css.detail}>{t('scheme.empty.detail')}</p>
    </div>
  )
}

/**
 * One template's variables: the two editable groups over the read-only third,
 * then the generation verb that this increment does not connect.
 */
function TemplateDetail({ template, values, setValues, t }: {
  readonly template: SchemeTemplateEntry
  readonly values: Record<string, string>
  readonly setValues: (update: (current: Record<string, string>) => Record<string, string>) => void
  readonly t: SchemeT
}) {
  const field = (marker: string) => (
    <label key={marker} className={css.field}>
      <span className={css.fieldLabel}>{marker}</span>
      <Input
        type="text"
        // One row is drawn per marker the picked template carries, and picking
        // it seeded exactly those markers, so the record holds this key.
        value={values[marker]}
        aria-label={marker}
        onChange={(event) => {
          const next = event.target.value
          setValues(current => ({ ...current, [marker]: next }))
        }}
      />
    </label>
  )
  return (
    <>
      <p className={css.detailTitle}>{template.fileName}</p>
      <p className={css.muted}>{t('scheme.template.path') + ': ' + template.relativePath}</p>
      <p className={css.muted}>
        {t('scheme.template.bytes') + ': ' + t('scheme.template.bytesUnit', { bytes: String(template.bytes) })}
      </p>
      <p className={css.muted}>{t('scheme.template.sha256') + ': ' + template.sha256}</p>
      <MarkerGroup
        copy={{
          title: t('scheme.curly.title'),
          detail: t('scheme.curly.detail'),
          empty: t('scheme.curly.none'),
        }}
        markers={template.curlyVars}
      >
        {template.curlyVars.map(field)}
      </MarkerGroup>
      <MarkerGroup
        copy={{
          title: t('scheme.user.title'),
          detail: t('scheme.user.detail'),
          empty: t('scheme.user.none'),
        }}
        markers={template.userMarkers}
      >
        {template.userMarkers.map(field)}
      </MarkerGroup>
      <MarkerGroup
        copy={{
          title: t('scheme.ai.title'),
          detail: t('scheme.ai.detail'),
          empty: t('scheme.ai.none'),
        }}
        markers={template.aiMarkers}
      >
        {template.aiMarkers.map(marker => (
          <p key={marker} className={css.aiMarker}>{marker}</p>
        ))}
      </MarkerGroup>
      <div className={css.generate}>
        <Button variant="primary" size="md" disabled icon={<IconListPenOutline16 size={14} />}>
          {t('scheme.generate')}
        </Button>
        <p className={css.attention} role="status">{t('scheme.generate.disabled')}</p>
      </div>
    </>
  )
}

/**
 * One titled group of markers over the controls, or the group's own empty state
 * when the template carries none.
 * @param props.copy - the group's heading, supporting line, and empty-state text.
 * @param props.markers - the markers the template carries in this group.
 * @param props.children - one control per marker.
 * @returns the group element.
 */
function MarkerGroup({ copy, markers, children }: {
  readonly copy: MarkerGroupCopy
  readonly markers: readonly string[]
  readonly children: ReactNode
}) {
  return (
    <fieldset className={css.markerGroup}>
      <legend className={css.sectionTitle}>{copy.title}</legend>
      <p className={css.detail}>{copy.detail}</p>
      {markers.length === 0
        ? <p className={css.muted}>{copy.empty}</p>
        : <div className={css.fields}>{children}</div>}
    </fieldset>
  )
}
