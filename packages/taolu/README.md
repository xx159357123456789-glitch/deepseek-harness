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
| [`tool-literature`](tool-literature/README.md) | PubMed bibliometric feasibility tool: literature volume, repetition pre-check, and candidate articles | — (registers `taolu_literature_feasibility` on `ctx.tools`) |
| [`tool-qa`](tool-qa/README.md) | Scheme-answer adapter over a deployment's qa-service local rule path | — (registers `qa_answer`, `qa_triage`, `qa_phenotype_source`, `qa_knowledge` on `ctx.tools`) |
| [`research-rules`](research-rules/README.md) | Research route catalogue, screening-rule dispatch, and red-line numeric provenance as a pure library | — (registers nothing) |

<a id="related-documentation"></a>
## Related documentation

- [taolu research workbench](../client/ui-taolu-research/README.md) — the browser page that renders this group's Session projection.
- [Adding a tool](../../docs/cookbook/adding-a-tool.md) — the tool package conventions these packages follow.

<a id="dev-note"></a>
## Dev Note

None.
