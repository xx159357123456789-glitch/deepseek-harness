---
description: "Host gateway plugin: the retired standalone gateway's complete taolu retrieval surface as anonymous webServer routes inside the always-on product process."
---

# @deepseek-ai/dsh-host-taolu-gateway

## Summary

Mount `dsh-host-taolu-gateway` in the always-on product composition (server side only) to serve every taolu retrieval endpoint from the product process's own webServer, replacing the retired standalone gateway app on port 3181 (`architect/plans/PRESALES-DESKTOP-FULL-002.json`, GA-1). Each route is a thin HTTP adapter over a taolu tool package's business function; no retrieval, matching, or conclusion text is reimplemented here.

Mounted routes (GA-2 tools call these):

| Route | Method | Business function |
|---|---|---|
| `/api/nhanes/search?q=` | GET | `dsh-nhanes-dictionary` `lookupNhanesVariables` |
| `/api/mr/search?q=` | GET | `dsh-tool-mr` `runCatalogSearch` (adds `results` + `totalCatalogRows`) |
| `/api/netpharm/search?q=` | GET | `dsh-tool-network-pharmacology` `runNetworkPharmacologyFeasibility` |
| `/api/mimic/check` | POST | `dsh-tool-mimic` `parseCohortDefinitionInput`, then DB gate |
| `/api/faers/search?q=` | GET | `dsh-tool-faers` `parseFaersKeyword`, then DB gate |
| `/api/tcga/availability?q=` | GET | filename match + `dsh-tool-gbd` bounded workbook reader |
| `/api/cohort/search?q=` | GET | `dsh-tool-cohort-dictionary` `runSearch` |
| `/api/geo/gse/:gseId?gplId=` | GET | `dsh-tool-geo` `runSampleMapping` (NCBI network) |
| `/api/gbd/check?q=` | GET | `dsh-tool-gbd` `runFeasibility` (PubMed network) |
| `/api/qa` | POST | `dsh-tool-qa` `loadService(...).answerPackage` |
| `/api/geo-datasets/search?q=t1,t2` | GET | `dsh-tool-geo-datasets` `runGeoDatasetSearch` |

Error bodies are `{ error, code }` with the retired gateway's stable codes: `400 MISSING_PARAM` (no `q`), `400 INVALID_INPUT`, `413 BODY_OVER_BOUND`, `400 INVALID_JSON`, `405` on a wrong method, `503 DB_NOT_CONFIGURED` (MIMIC/FAERS without `MIMIC_PG_HOST`/`FAERS_PG_HOST`), `501 DB_NOT_WIRED` (credentials present, no read path in this build), `504 UPSTREAM_TIMEOUT`. A missing source is a loud `500 SOURCE_MISSING`, never an empty result.

Not ported from the retired gateway: `/api/version` and `/api/download` (owned by `dsh-host-desktop-update-feed` in the same composition; a second registration would fail the boot as a duplicate route) and `/api/skills` (the desktop bundle ships its own skills, GA-4). `tool-research-report` needs no server asset at all — it is a pure validator — so it has no route and GA-2 keeps it fully local.

## Configuration

Every field is required; the known-good deployment values are the retired gateway's constants (see `tests/gateway.spec.ts` and the taolu packages' own `assertConfigBounds` ceilings).

| Field | Meaning |
|---|---|
| `dataRoot` | Absolute data root; the plugin derives `孟德尔随机化/`, `网络药理学/`, `GEO-TCGA/TCGA临床/`, `CLHLS-CHARLS/`, `GBD/GBD.xlsx` under it. Must exist at mount. |
| `nhanesDataPath` | Absolute path of the NHANES variable dictionary JSON. Must be a file at mount. |
| `qaServiceRoot` | Absolute qa-service checkout directory; checked with `inspectServiceRoot` at mount. |
| `geoLibraryPath` | Absolute built GEO dataset JSONL index. Must be a file at mount. |
| `nhanes` … `geoDatasets` | Per-endpoint read bounds mirroring each taolu package's own config fields. |

PostgreSQL credentials are not config fields: the deployment injects `MIMIC_PG_*` / `FAERS_PG_*` process variables.

## Trust story

The routes never consult a `connection` service: the desktop research tools are server-to-server callers on the LAN with no browser session (same reasoning as `desktop-update-feed`). The exposure is bounded by construction — read-only retrieval over deployment-owned asset directories, two bounded POST bodies (1 MiB), per-call abort budgets, and no session, tool, or model-visible state behind the routes. The plugin mounts server side only; desktop compositions never list it.

## Known Limitations and Deferred Work

- The nested bound fields are checked by each taolu package's own read path, not by a gateway-side `assertConfigBounds` pass; a deployment copying the known-good values is the tested configuration.
- The MIMIC/FAERS read paths remain unwired (`501 DB_NOT_WIRED` once credentials exist), exactly as in the retired gateway.
