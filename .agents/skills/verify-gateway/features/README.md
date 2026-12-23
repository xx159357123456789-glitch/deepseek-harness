# HTTP verification map

## Baseline preconditions

The runner seeds three catalog rows and a unique skill in a private directory. Use only the loopback origin it prints.

## Driving conventions

Run `node --import tsx/esm .agents/skills/verify-gateway/run.mjs` from the workspace root for all entries. Require Doctor before evaluating results.

## Proof and skip reporting

Use the [evidence and cleanup instructions](../SKILL.md#evidence). Report the run directory, action and observed result for each entry. Record missing preconditions as failures and list any untested paths separately.

## Features

- [Version discovery](./version.md)
- [Skill discovery and retrieval](./skills.md)
- [MR catalog search](./catalog.md)
