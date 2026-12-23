# MR catalog search

Clients search the catalog for a phenotype.

## Sub-features

- match, missing-query — Search all three workbooks and check a missing parameter.

## How to get to it (user POV)

Use `GET /api/mr/search?q=Gout` or omit `q` to see the validation error.

## Driving it with HTTP

Preconditions: [Baseline setup](README.md#baseline-preconditions).

- **MR catalog search** — Run `node --import tsx/esm .agents/skills/verify-gateway/run.mjs`. Require 200 with three total rows and only accession `U1`. `GET /api/mr/search` must return 400 with `MISSING_PARAM`.

## Gotchas

All three XLSX sources must load even when only one matches. Report missing workbook errors.
