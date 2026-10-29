# Agent Note: Product default model switch to DeepSeek with a dual-key transition

Status: implemented

English | [中文](2026-10-14-model-switch-deepseek.zh.md)

## Problem

The product shipped with the Zhipu GLM route (`zai-coding-cn/glm-5.3-flash`) as the default model for every session, keyed by `ZHIPU_API_KEY` handed to colleague machines through the gateway's `/api/model-key`. On 2026-10-14 the user ruled to switch the product to `deepseek-flash` at high thinking effort with a DeepSeek credential. Changing only the route row would hard-break every deployed colleague package: their local service pulls whatever `/api/model-key` answers and their composition still resolves `ZHIPU_API_KEY`, so a bare contract swap strands them with no working credential.

## Decision

The taolu-web patch restates three rows: `llm-deepseek` pins `reasoningEffort: 'high'` explicitly (the provider default is already `high`; the pin stops a provider-side default change from silently altering the product), `agent-default-model` moves to `deepseek-official/deepseek-flash`, and the `llm-pi-ai` Zhipu row stays mounted as the rollback path. An execution-level assertion in `packages/bundle/taolu-web/tests/entry-composition.spec.ts` pins the default route the four entries resolve through `agentDefaultModel.currentSelection()`.

`/api/model-key` answers under a dual-key transition contract: a bare call returns `ZHIPU_API_KEY` (pre-switch colleague packages keep working), `?name=DEEPSEEK_API_KEY` returns the DeepSeek key, a name the gateway holds no key for answers `503 KEY_NOT_CONFIGURED`, and a supported-but-unconfigured name answers the same. The response carries the answered name; `scripts/local-service-key.ts` requests `DEEPSEEK_API_KEY` by name and stores the value under the returned name (`refs.DEEPSEEK_API_KEY`), leaving any existing `refs.ZHIPU_API_KEY` in place for the rollback route. `start-local.ps1` checks for `refs.DEEPSEEK_API_KEY`, and `start-taolu.ps1` warns on the new key while keeping the Zhipu warning as a transition hint.

Rollback path: restate `agent-default-model` back to `zai-coding-cn/glm-5.3-flash`. The Zhipu route row and every stored `refs.ZHIPU_API_KEY` stay untouched throughout, so the rollback is a one-row patch with no credential migration.

## Alternatives considered

**Change the route row only.** Colleague machines would keep a `refs.ZHIPU_API_KEY` credential their new composition never reads and have no path to pull the DeepSeek key; the first session fails on a missing credential.

**Make `/api/model-key` always answer the newest key.** Pre-switch colleague packages would store a DeepSeek key under their hardcoded `refs.ZHIPU_API_KEY` name, and their Zhipu-routed requests would fail with an invalid credential — worse than missing, because the failure surfaces only after a successful-looking store.

**Delete the Zhipu route row.** That removes the rollback path and breaks pre-switch colleague packages immediately; the dual-key contract exists precisely to keep both alive during the transition.

## Consequences

The gateway holds and names two credentials until the transition ends; the bare-call branch of the contract can be retired once no pre-switch colleague package remains. `storeKey` gained the credential name as a parameter, so the pull module and the invocation embedded in `start-local.ps1` changed together. Colleague machines that already ran `start-local.ps1` fetch the DeepSeek key on their next launch because the existence check now looks for `refs.DEEPSEEK_API_KEY`. The full-library probe skips without `DEEPSEEK_API_KEY` and pins `deepseek-official/deepseek-flash` explicitly. DEC-013 (the Zhipu default) is superseded by a new decision record registered by the architect, and frozen specs P2/F8 carry the current wording.
