---
name: verify-gateway
description: Verify apps/gateway (@deepseek-ai/dsh-gateway) over real loopback HTTP after changes to version metadata, skills or MR catalog search.
---

# Verify Gateway

## Launch

From the workspace root with Node 24 and workspace dependencies installed, read [the feature map](features/README.md) and run the complete cycle.

```sh
node --import tsx/esm .agents/skills/verify-gateway/run.mjs
```

The source hardcodes a shared listener and asset paths. The runner copies the TypeScript server into a unique directory at the same depth, redirects the four asset locations and replaces the final listen block with an export. It binds that server to an OS-assigned loopback port, seeds three synthetic XLSX files and one unique Markdown skill, and leaves installers empty. No credentials or database are required. Never use the default start script here.

## Doctor

Require `Doctor PASS` before interpreting the drive. The runner owns the listening socket and reads `GET /api/version` to check the package version, MR module, exact run-specific skill and absence of installer metadata. Rerun from scratch to diagnose a failure.

## Drive

The same command follows the returned skill inventory, reads the module and queries the MR catalog. Check the mapped success and error responses. Extend the HTTP requests for new routes only after isolating their data sources.

## Evidence

Keep `.proofs/verify-gateway/run-*/run.log` and `requests.jsonl`. Match each logged GET to its status and JSON body. Require the workbook accession and exact Markdown content. The probes are read-only. For mutations, add a second read of the changed data. Report missing fixtures as failures and identify untested routes. These files prove local behavior with synthetic data only.

## Cleanup

The runner closes its own listener in `finally`, rebinds and releases the port, deletes scratch data and checks the retained files. Require `Released`, `Cleanup PASS` and exit zero. If interrupted, verify ownership using the printed PID and working directory before stopping only that process.

## Helpers

`run.mjs` is the complete command above. Use `/maintain-verification-skill` when routes or deployment settings change.
