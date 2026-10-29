# Agent Note: Research module palette regrouped by data domain

Status: proposed

## Problem

The module palette grouped its ten modules along a mixed axis — feasibility / evidence / real-world / mechanism / design — that readers did not use when looking for a module: a scheme author thinks in data domain (clinical, omics, drug & toxicology) first, and the old axis put GEO under "feasibility" next to GBD although the two answer different questions on different data. The 2026-04 review asked for the member-level move, not a renaming: cohort dictionaries belong with clinical data, GEO and MR belong together as omics.

## Proposal

Regroup the palette along five data-domain groups, in reader order: `clinical` (gbd, mimic, faers, cohort-dictionary), `omics` (geo, mr), `drug-tox` (network-pharmacology), `scheme` (qa, scheme-design), `misc` (bibliometrics). The group stays a presentation axis over the registry: module availability, openers, and the module-scope checkboxes are untouched, and the registry array order (the ModuleStrip) is unchanged.

## Consequences

- `TaoluModuleGroup`, `TAOLU_MODULE_GROUPS`, and `GROUP_LABEL_KEYS` in `packages/client/ui-taolu-research/src/client/modules.ts` are the whole mechanism; the picker derives everything from them.
- Dictionary keys move from `navigator.group.{feasibility,evidence,realWorld,mechanism,design}` to `navigator.group.{clinical,omics,drugTox,scheme,misc}` in both `zh` and `en`. The `zh` object is the key-set source of truth (`TaoluResearchKey = keyof typeof zh`), so the two sides must add and drop keys together.
- Group ids are kebab-case (`drug-tox`); locale keys use the existing camelCase convention (`drugTox`).

## Review suggestion

Confirm whether `misc` should keep bibliometrics alone or absorb future one-off modules; if it stays a single-member group for more than a release, consider folding it into a label-less tail section instead of a named group.

## Verification

`pnpm run test:gui` in `packages/client/ui-taolu-research` covers the new grouping: `tests/module-picker.client.spec.tsx` asserts the five headings in order, both dictionaries' group labels, and the per-group row counts (4/2/1/2/1). `pnpm run verify-client-ui-i18n` guards the dictionary key parity.
