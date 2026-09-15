# GEO verified evidence matrix

English | [中文](README.zh.md)

`geo_verified_full_v2.xlsx` is the product's local evidence matrix for the GEO research directions. One workbook answers disease-level feasibility questions for several modules, so it is stored once and shared rather than copied per module.

## Provenance

| Field | Value |
|---|---|
| Source | `D:\claude\taolu\assets\GEO\geo_verified_full_v2.xlsx` |
| SHA-256 | `3D1E6023D195EEE8BB22D6A19D7E89AADA76F3F7C103CBBF8BAC39A59A1B6495` |
| Size | 689,693 bytes |
| Source modified | 2026-09-08T04:09:05Z |
| Vendored | 2026-09-12 |

## Sheets

| Sheet | Rows | Columns | Read by code |
|---|---|---|---|
| Sheet1 | 901 | 16 | Yes |
| 证据审计 | 1,461 | 11 | Yes |
| 待核验 | 5,639 | 4 | No |

`Sheet1` is a cross-module matrix: GEO owns the bulk RNA, single-cell, and spatial columns, and the remaining columns belong to other modules.

## Reading rules

- A direction hit means the direction column is non-empty for the exactly matched disease or alias.
- An empty cell states that this matrix holds no confirmed data; it never states that a public repository has none.
- A subtype question does not inherit the row of a broader disease.
- The reported source version is this file's modification time, at second precision.

## License status

The workbook is a team-compiled evidence table whose 证据审计 sheet carries third-party identifiers and quoted abstract excerpts. Redistribution terms are unconfirmed; the file is vendored by explicit user decision and is intended for internal product use.

## Dev Note

Provenance questions belong to the architecture workspace. This note records facts about one data file and claims no product behavior.
