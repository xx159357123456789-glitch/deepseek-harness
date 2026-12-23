# Learning center: global read-only ownership and lesson-id-only reads

**Decision:** the learning center is a global read-only surface with two owners: `packages/taolu/learning` owns the Host Remote (catalog/lesson/video) and `ui-taolu-research`'s LearningWorkspace/LearningVideo own the page and the controlled video tab. Reads are lesson-id-only against `assets/taolu/learning/`; `assetRoot` is an explicit cordis.yml config, never a code constant.

**Why lesson-id-only:** a request never names a path, the id resolves through the loaded catalog, and every file read is re-checked to stay inside the root after normalization. This keeps the whole content plane unreachable by path-shaped input, which a static-serve alternative would not.

**Why no Session state:** course content is deployment-versioned, not session-scoped; a projection would force every reader through one Session's history for content that is identical everywhere. The video tab reads its URL from the open's `params` and re-validates the player.bilibili.com allowlist client-side, so no URL crosses without the Host's and the tab's checks both passing.

**Scope boundary:** the learning module holds no research-scope vote — `ModuleScopePicker` and `ModulePicker` exclude it from scope counts and render no checkbox. `packages/api/remotes/tsconfig.client.json` needs the learning reference added when the ledger allows it.
