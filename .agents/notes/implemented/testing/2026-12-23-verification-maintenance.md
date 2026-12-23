# Agent Note: Keep CLI verification isolated and flag stale journeys

Status: implemented

English | [中文](2026-12-23-verification-maintenance.zh.md)

## Problem

Profile inspection writes files. A shared home can alter user settings or hide first-run failures. Command and UI changes can also leave verification instructions stale.

## Decision

The CLI helper creates a temporary home per run and stores transcripts outside it. The pre-commit check rejects added unsafe casts, suppressions and reserved ports in verification work. It warns when staged changes touch covered code without a corresponding skill edit.

On pull requests outside deepseek-ai/deepseek-harness, GitHub runs a frozen install, strict typecheck, verification maintenance, CLI, module scope and gateway checks on Ubuntu. The maintenance check compares the index to the merge commit’s first parent. Upstream jobs retain their existing conditions inside the upstream repository.

## Alternatives considered

Running all journeys at commit time requires dependencies and services unrelated to most edits. Requiring a map rewrite for every implementation change encourages meaningless edits.

## Consequences

Agents can inspect evidence after teardown. The staged check sees literal additions and file paths. Reviewers still decide whether the journeys cover the changed behavior.
