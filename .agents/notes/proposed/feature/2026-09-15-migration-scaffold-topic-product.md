# Agent Note: Migration scaffold for topic recommendation and product matching

Status: proposed

English | [中文](2026-09-15-migration-scaffold-topic-product.zh.md)

## Problem

The pre-sales product this repository ports lives upstream in `D:\claude\yunying` as Python: the product decision tree (`core/product_matcher.py`, `core/report.py`) and the taolu topic recommender (`topic_recommender/`). The deployment needs both as pure TypeScript libraries under `packages/taolu/`, but a package cannot land with its implementation in one step: tsconfig paths, the module graph, the lockfile, and the documentation gates all key off the package manifest. Registering half a package turns gates red, and registering an implementation before it exists would make the product navigator claim a module works when it does not.

## Proposal

Land both packages as audited skeletons first — task `MIG-RECO-SCAFFOLD-001` — and let two implementation cards fill them: `architect/plans/MIG-TOPIC-REC-001.json` (topic recommendation over the exported catalog) and `architect/plans/MIG-PRODUCT-MATCH-001.json` (the product matcher). Each skeleton holds only types and, for topic recommendation, one injected config interface; neither registers any tool, prompt, or session event.

The migration is **copy, not cut**: the upstream repositories stay read-only, and the scaffold card asserts their `git status --porcelain` before and after its work with an equal line set. The topic recommender's data source is the exported catalog snapshot at `assets/topic/catalog-snapshot.json` (format `dsh-taolu/catalog-snapshot@1`; 142 catalog routes, 7888 disease-evidence rows, 1167 department-disease rows), whose row shapes the skeleton mirrors 1:1 as measured across every row.

The two packages are deliberately asymmetric. `topic-recommendation` declares a runtime `TopicRecommendationConfig` because its snapshot arrives as a deployment-supplied file whose path only the calling composition knows. `product-matching` declares none because its products data compiles into the package as a TypeScript data module in the implementation card, so no value exists to inject.

## Alternatives considered

- Expose the recommendation logic directly from the LAN gateway with no library packages — rejected: the tools, presets, and client could not consume the logic, and the gateway would become the only runtime for behavior that multiple surfaces need.
- Run the Python upstream as a sidecar process instead of porting — rejected: the harness packages are ESM TypeScript with no Python runtime dependency, and `W1-RULES-001` already established the port-to-TypeScript-with-Python-oracle pattern this migration follows.
- Land one combined package for both business domains — rejected: the two domains have disjoint data sources (an exported catalog snapshot versus compiled YAML) and independent evolution; separate packages keep each oracle protocol and README contract single-purpose.

## Verification

`src/**` of both packages greps clean of `ctx.tool`, `ctx.effect`, `ctx.plugin`, and `register`; `tsc -b tsconfig.host.json` reports zero errors attributable to the new packages; the tsconfig-paths and module-graph generators rerun clean; both lockfile importers exist; and the documentation gates add no failure naming either package.

## Acceptance criteria

- Both packages export only types (`CatalogRouteRow`, `DiseaseEvidenceRow`, `DepartmentDiseaseRow`, `ClientProfile`, `ProductMatch`) and the one config interface; no runtime behavior, no tool registration, and no dependency beyond the cordis peer/dev pair.
- `architect/plans/MIG-TOPIC-REC-001.json` and `architect/plans/MIG-PRODUCT-MATCH-001.json` are the named owners of everything the skeletons defer.
- The upstream working trees show an unchanged `git status --porcelain` set before and after: copy, not cut.

## Risks

Row shapes drift when upstream re-exports its catalog. The snapshot format string (`dsh-taolu/catalog-snapshot@1`) and the measured column sets pin today's shape; a re-export that adds, drops, or retypes a column must update `src/types.ts` and the importing code together. The 42-column `CatalogRouteRow` is wide by design — it is the upstream table, not a curated projection — so consumers read it as data, not as an API to stabilize.
