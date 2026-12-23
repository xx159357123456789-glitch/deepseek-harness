# Electron verification map

## Baseline preconditions

Build the desktop package as described in [Launch](../SKILL.md#launch). The empty project deliberately lacks a host. Use an interactive Windows session.

## Driving conventions

Run `node .agents/skills/verify-desktop/run.mjs` from the workspace root for all entries. Require Doctor before evaluating results.

## Proof and skip reporting

Use the [evidence and cleanup instructions](../SKILL.md#evidence). Report the run directory, action and observed result for each entry. Record missing preconditions as failures and list any untested paths separately.

## Features

- [Startup diagnostics](./startup.md)
- [Keyboard recovery navigation](./keyboard.md)
- [Plugin menu availability](./plugins.md)
