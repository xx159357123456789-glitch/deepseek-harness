# Agent Note: NHANES dictionary research module

Status: proposed

## Problem

The clinical group needed an NHANES entry beside the Chinese-cohort dictionaries (see [the palette regroup note](2026-04-taolu-module-regroup.md)): the gateway already served `/api/nhanes/search` over `@deepseek-ai/dsh-nhanes-dictionary`, but no session could name the capability, no `taolu*` projection existed for a workbench page to fold, and the aggregate research card's `nhanes` library row could therefore never be backed by a real call. A connected module must name a session-callable capability and own a page; a palette entry alone would have masqueraded as connected.

## Proposal

Add the NHANES module as the eleventh registry module, clinical group, mirroring the cohort-dictionary chain end to end:

- New Host package `@deepseek-ai/dsh-tool-nhanes-dictionary`: a cordis function plugin (`taolu-nhanes-dictionary`) registering `taolu_nhanes_dictionary_lookup` (one required `keyword`) and the `taoluNhanesDictionary` Session projection. Local mode delegates to the upstream `lookupNhanesVariables` (Config is that package's `TaoluNhanesConfig` verbatim, plus `gatewayUrl`/`gatewayRequestTimeoutMs`); gateway mode issues one `GET {gatewayUrl}/api/nhanes/search?q=` and reads the 200 body as the same upstream envelope. The upstream `matched` status reads as `completed`; the conclusion and the standing limitations are the record's own text.
- `module-selection/src/modules.ts` gains the `nhanes` row (`skills: ['nhanes']`, `tools: ['taolu_nhanes_dictionary_lookup']`), so `/modules`, the `taolu:modules` section, and skill visibility cover it.
- The workbench gains the `taolu-nhanes-dictionary` page kind, the `NhanesWorkspace` page over the `taoluNhanesDictionary` projection, and the `nhanes` opener on the navigator, the pane strip, and the injected face.
- All four bundle presets mount the row (gateway-URL mode, `TAOLU_NHANES_DICT_PATH` for local mode) and the bundle declares the package dependency.

## Consequences

- The `nhanes` skill, previously unmapped (visible under every selection), is now gated by the `nhanes` module; the skill-visibility fixtures in `module-selection` moved to `tcga` as the unmapped example. `assets/taolu/skills/README.md` still names `nhanes` as an unmapped example and needs the follow-up doc sync.
- The tool result envelope, persisted `tool/result.meta`, and projection wire value are versioned by `TAOLU_NHANES_META_VERSION = 1`, mirroring the upstream identity rather than importing it, so `src/types.ts` stays free of the Host file reader; the module-selection spec pins the two homes against each other.
- Gateway mode trusts the gateway's envelope: only its `tool`/`metaVersion` identity is checked, so a gateway returning a stale-but-versioned envelope is indistinguishable from a fresh one at this seam.
- The research card needed no change: its roster already carried `nhanes → taolu_nhanes_dictionary_lookup`; the module wiring is what makes those rows reachable.

## Review suggestion

Confirm whether the NHANES page should also register a `tool.call.toolview` transcript row later; today its calls render as the generic tool card, same as cohort-dictionary and GEO data.

## Verification

`pnpm --filter @deepseek-ai/dsh-tool-nhanes-dictionary exec vitest run` (tool, projection, gateway, real Loader composition), `pnpm --filter @deepseek-ai/dsh-taolu-module-selection exec vitest run`, `pnpm --filter @deepseek-ai/dsh-client-ui-taolu-research exec vitest run` (includes `tests/nhanes-workspace.client.spec.tsx`), the bundle's `tests/entry-composition.spec.ts` (per-preset tool matrix now includes `TAOLU_NHANES_TOOL_NAME`), and `pnpm run test:gui`. The `/modules` roster is model-visible: the keyless recorded-session snapshots covering the module list or the tool catalog were refreshed with `DSH_SNAPSHOT=refresh pnpm run test:snapshot`.
