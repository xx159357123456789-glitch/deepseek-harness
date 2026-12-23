---
description: "Deployment-configured feasibility tooling: the GBD classification workbook with PubMed verification, PubMed bibliometric feasibility, and scheme-answer tools over a qa-service checkout."
kind: "package-group"
---

# taolu/ — deployment-configured feasibility tools

English | [中文](README.zh.md)

## Summary

This group holds model-facing tools whose subject matter is a deployment's own data rather than a Harness runtime service, together with the pure libraries those tools and their consumers share. Each tool reads the deployment-supplied input named by its validated `Config` and registers its tools on the existing `ctx.tools` seam; a library here registers nothing and provides no service other subsystems consume.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`tool-gbd`](tool-gbd/README.md) | GBD feasibility tool over a configured classification workbook with PubMed verification | — (registers `taolu_gbd_feasibility` on `ctx.tools`) |
| [`tool-literature`](tool-literature/README.md) | PubMed bibliometric feasibility tool: literature volume, repetition pre-check, and candidate articles | — (registers `taolu_literature_decompose_topic`, `taolu_literature_expand_plan`, `taolu_literature_execute_query` on `ctx.tools`) |
| [`tool-qa`](tool-qa/README.md) | Scheme-answer adapter over a deployment's qa-service local rule path | — (registers `qa_answer`, `qa_triage`, `qa_phenotype_source`, `qa_knowledge` on `ctx.tools`) |
| [`tool-cohort-dictionary`](tool-cohort-dictionary/README.md) | Keyword search over the configured CHARLS and CLHLS cohort variable dictionaries | — (registers `taolu_cohort_variable_search` on `ctx.tools`) |
| [`tool-faers`](tool-faers/README.md) | FAERS adverse-event report-count precheck over a deployment-configured PostgreSQL source | — (registers `taolu_faers_signal_precheck` on `ctx.tools`) |
| [`tool-geo`](tool-geo/README.md) | GEO series (GSE) sample-structure feasibility check read from NCBI series-matrix metadata | — (registers `taolu_geo_feasibility` on `ctx.tools`) |
| [`tool-geo-datasets`](tool-geo-datasets/README.md) | GEO dataset research index search over the deployment's built JSONL artifact: disease terms plus species, tissue, sequencing, tumour, clinical, and prognosis conditions | — (registers `taolu_geo_dataset_search` on `ctx.tools`) |
| [`tool-mimic`](tool-mimic/README.md) | Read-only MIMIC cohort feasibility precheck: per-step funnel counts, field availability, and provenance | — (registers `taolu_mimic_cohort_feasibility` on `ctx.tools`) |
| [`tool-mr`](tool-mr/README.md) | Candidate outcome GWAS entry search over the configured UKB, EBI, and Finngen outcome catalogs | — (registers `taolu_mr_catalog_search` on `ctx.tools`) |
| [`tool-network-pharmacology`](tool-network-pharmacology/README.md) | Herb or compound name precheck against a deployment-configured network-pharmacology asset directory | — (registers `taolu_network_pharmacology_feasibility` on `ctx.tools`) |
| [`tool-research-report`](tool-research-report/README.md) | Terminal structured report of one multi-library research round: per-library status and evidence counts, the cross-library conclusion, and the round's limitations | — (registers `taolu_research_report` on `ctx.tools`) |
| [`tool-scheme-generate`](tool-scheme-generate/README.md) | Scheme draft generation over the vendored template tree: manifest-verified run-aware filling, self-check report, and honest 待定 placeholders instead of invented material | — (registers `taolu_scheme_generate` on `ctx.tools`) |
| [`tool-route-screening`](tool-route-screening/README.md) | Per-route traffic-light duplication screening of the compiled-in fourteen-route catalog over bounded PubMed reads, with red-line refusal of untraceable numbers | — (registers `taolu_route_screening` on `ctx.tools`) |
| [`tool-topic-recommendation`](tool-topic-recommendation/README.md) | Topic route recommendation over the manifest-verified catalog snapshot: a Top3 of route cards or an honest guidance state | — (registers `taolu_topic_recommendation` on `ctx.tools`) |
| [`tool-product-matching`](tool-product-matching/README.md) | Client-profile product matching over the compiled-in decision tree: verbatim pass-through with an honest manual-review fallback | — (registers `taolu_product_match` on `ctx.tools`) |
| [`module-selection`](module-selection/README.md) | Session-scoped research module selection: the logged `taolu/modules` scope, the `taoluModules` projection, the `/modules` command, the `taolu:modules` prompt section, and the skill visibility contribution that hides skills of unselected modules | — (registers nothing) |
| [`scheme-task`](scheme-task/README.md) | Session-owned route matching and explicit human confirmation; Host commands and preset-scoped candidate submission | `ctx.taoluSchemeTask` (Host entry) |
| [`learning`](learning/README.md) | Global read-only learning center: the AI-development draft catalog and per-lesson material, read by lesson id only | `ctx.taoluLearning` (Host entry) |
| [`research-rules`](research-rules/README.md) | Research route catalogue, screening-rule dispatch, and red-line numeric provenance as a pure library | — (registers nothing) |
| [`product-matching`](product-matching/README.md) | Product-recommendation decision tree and fund-path copy ported 1:1 from the upstream matcher, as a pure library with compiled-in data | — (registers nothing) |
| [`topic-recommendation`](topic-recommendation/README.md) | Topic-recommendation kernel ported 1:1 from the upstream recommender: manifest-verified catalog-snapshot loading and the Top3 engine, as a pure library | — (registers nothing) |
| [`disease-taxonomy`](disease-taxonomy/README.md) | Disease-name normalization as a pure library: the family taxonomy, synonym lookup, disease identity, compound splitting, and match levels | — (registers nothing) |
| [`nhanes-dictionary`](nhanes-dictionary/README.md) | Bounded NHANES variable-dictionary substring lookup with measured field reporting, as a pure library | — (registers nothing) |

<a id="related-documentation"></a>
## Related documentation

- [taolu research workbench](../client/ui-taolu-research/README.md) — the browser page that renders this group's Session projection.
- [Adding a tool](../../docs/cookbook/adding-a-tool.md) — the tool package conventions these packages follow.

<a id="dev-note"></a>
## Dev Note

None.
