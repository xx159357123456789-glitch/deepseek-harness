# @deepseek-ai/dsh-connector-bridge

Bridges the vendored Open-Science scientific data connectors into DSH Agent tools. Every enabled connector's `ToolDescriptor` registers as one tool named `taolu_<connector>_<id>` (dashes fold to underscores), executed through the upstream `ParserEngine` so pacing, retries, deadlines, and response bounds stay upstream behavior.

## Vendored code

The bridge imports the parser engine from the local `@aipoch/connector-core` dependency so source tests and the compiled host resolve the same vendored package.

`vendor/connector-core/` and `vendor/connector-builtins/` carry compiled copies of the upstream `@aipoch/connector-core` and `@aipoch/connector-builtins` packages, both licensed **Apache-2.0** (license files live in each vendor directory). This package does not modify upstream behavior; the bridge only adapts the call surface.

## Configuration

- `enabledConnectors` — connector ids to mount (default: the twenty pre-sales modules: clinical-trials, chembl, kegg, pathway-commons, pubmed, biorxiv, literature-openalex, literature-doi, drug-regulatory, dailymed, rxnorm, clinpgx, structures-pdb, gdc, variants-gnomad, variants-clinvar, genes, genes-enrichr, genes-reactome, human-genetics). An unknown id fails activation loudly.
- `requestTimeoutMs` — per-call cooperative timeout (default 120000); a descriptor's `totalTimeoutMs` overrides it per tool.

Mount the bridge once at Host scope alongside the settings provider. The deployment-wide `connector-bridge` namespace persists the enabled set and updates tool registrations live; preset Sessions inherit these tools rather than registering the same namespace again. Enabling a connector grants tool availability, not a guarantee that its external endpoint or required credentials are available.

## Credentials

Connectors that need credentials declare `credentialKeys`; the bridge reads each key from `OPSC_<KEY>` environment variables at call time. No credential value is stored or logged.

## Output bounds

One call's result is capped at 200,000 characters; an oversized result settles as `{ truncated: true, head }` instead of flooding the context.

