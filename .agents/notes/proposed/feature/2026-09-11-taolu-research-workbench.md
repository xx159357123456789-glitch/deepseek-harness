# Agent Note: Taolu research workbench on the DSH Web composition

Status: proposed

English | [中文](2026-09-11-taolu-research-workbench.zh.md)

## Problem

A biomedical research product needs the DSH Session, Agent, tool, and Web foundations while presenting a focused three-column workbench. Copying the old Taolu Next.js application would create a second browser shell and runtime gateway, while replacing the shipped DSH right Sidebar would break the Conversation, reference, and tool presentations that depend on `ctx.sidebarRight`.

The first useful increment must also remain honest about its data. The available GBD source contains a disease classification list and supports PubMed verification; it does not contain country, year, age, sex, incidence, mortality, or DALY dimensions.

## Proposal

A Taolu bundle layers on top of the standard DSH Web bundles and selects a Taolu agent preset. The bundle adds one GBD Host plugin and one Taolu Client UI plugin without changing the Agent Loop, Web boot kernel, three-column frame, Conversation shell, or right Sidebar implementation.

The first GBD plugin combines the Service Definition, Provider, and Consumer roles because one provider and one tool evolve together in this increment. A general research-module registry is deferred until a second real module requires a shared operation or discovery contract.

### Host lifecycle and data

The Taolu preset gives its Sessions a biomedical persona and the `taolu_gbd_feasibility` tool. The tool accepts one disease or research topic, reads a configured workbook path, verifies the matched disease against PubMed through the existing `ctx.web` capability, and returns validated JSON with the conclusion, limitations, source version, row provenance, query record, reading scope, and evidence state.

Standard durable `tool/call` and `tool/result` events are the run record. The result's tool-private `meta` retains the validated UI projection, and a Host Session projection folds those standard events into the right-panel value. This increment adds no Session event type and does not change `SESSION_FORMAT_VERSION`; a retry is a new tool call, and an unmatched call at recovery is never presented as completed.

The workbook path is required deployment configuration. The repository does not copy the source workbook until its redistribution provenance is confirmed. Missing files, missing disease rows, PubMed unavailability, cancellation, and invalid input remain distinct outcomes; a local miss never claims that GBD has no relevant data globally.

### Browser composition

The Client plugin registers its compact module entry in `sidebar.footer.action` and its Session-scoped page through `ctx.sidebarRightTabs` plus `sidebar.right.pane.tab`. Selecting the entry opens the existing right Sidebar and never calls `ctx.layout.selectPanel`, so the center remains the Conversation.

The page presents the supported GBD controls and one block stating the run in flight or how the last one settled. A run's conclusion, limitations, evidence sources, and query record appear as a result card in the conversation, derived from that call's own durable `tool/result` metadata rather than from a projection: a projection keeps one latest run, so a card built from it would present a later run's conclusion under an earlier call's identity. Country, year, age, sex, incidence, mortality, and DALY controls are absent or explicitly unavailable. Other research modules may be listed as unavailable, but they expose no executable control or result.

The module page does not register a right-Sidebar guide entry because that would change the shipped default page selection. Right-Sidebar docking state remains memory-only. Client persistence may retain viewing preference, but it never becomes the authority for a run, conclusion, evidence record, or artifact.

The right-panel shortcut sends a user message through the same Session input path as typed conversation. The Agent remains the sole caller of the GBD tool; the Client does not call the GBD provider or a parallel execution API.

## Alternatives considered

**Copy the Taolu Next.js application and gateway.** This would duplicate the DSH Web shell, Session projection, and runtime lifecycle, creating two authorities for conversations and research state.

**Replace the `rightbar` occupant.** The shipped Conversation, file references, and tool views depend on `ctx.sidebarRight`; shadowing or unloading that occupant would leave required plugins pending or fail navigation at runtime.

**Call the GBD provider directly from the right panel.** A direct Remote or HTTP execution path would compete with the Agent tool path for run identity, cancellation, result ordering, and durable evidence.

**Create a generic module registry in the first increment.** One GBD provider does not establish a shared contract. Introducing a registry before a second module exists would add public state and lifecycle machinery without a current consumer.

**Expose planned GBD dimension filters.** The available workbook and contracts cannot execute them. Enabled placeholders would misrepresent product capability and produce unverifiable parameters.

## Acceptance criteria

- A profile composed from the standard Web bundles plus the Taolu bundle boots through `dsh --profile` and selects the Taolu preset without another application launcher.
- The left module entry opens the Taolu page in the existing right Sidebar while the center Conversation remains mounted.
- A real configured workbook case and a real PubMed request produce a replayable GBD result with source version, row provenance, query time, reading scope, conclusion, and limitations.
- Typed conversation and the right-panel shortcut reach the same Session input and the same model-facing tool; no direct Client-to-provider execution route exists.
- Refresh and reconnect rebuild each settled run's card from the durable log, while failure, cancellation, and interrupted work never appear as completed.
- Client strings pass the locale ownership check; focused unit, real composition, replay Web, and browser tests pass; the GUI review includes a truthful GIF from the reviewed tree.

## Risks

The source Taolu working tree is not an accepted baseline, so its code and documents are migration evidence only. The GBD workbook has no confirmed redistribution record, and real PubMed or model verification can be blocked by network or credentials. The standard right Sidebar adds docking chrome beyond the concept image, and a Session must exist before the module page can open. Future modules may justify a shared registry or stronger module-selection persistence, but this increment does not pre-commit their contracts.
