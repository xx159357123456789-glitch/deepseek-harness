# UI Specification: Taolu Research Workbench

Status: user-approved design direction; implementation pending.

## Product outcome

- **Confirmed requirement**: a researcher can keep the conversation visible while selecting one research module and examining that module's parameters, conclusion, evidence, and artifacts.
- **Confirmed requirement**: the first delivered increment is the complete shell plus one real GBD path.
- **Constraint**: a visual module selection is not proof that a module ran, and a changed selection never rewrites an active or completed run.

## Desktop information architecture

```text
App frame
├─ Left: context and navigation
│  ├─ brand and workspace selector
│  ├─ new conversation and conversation search
│  ├─ grouped conversation history
│  └─ compact research-module navigator and next-run scope summary
├─ Center: conversation
│  ├─ workspace/session header
│  ├─ user and assistant messages
│  ├─ at most one compact running summary or required checkpoint
│  └─ fixed composer
└─ Right: selected module workspace
   ├─ module tabs
   ├─ module-specific controls for a future run
   ├─ stage conclusion and limitations
   ├─ evidence sources and query records
   └─ artifacts
```

## Left column

- **Confirmed requirement**: the expanded width is approximately 270 px; the DSH collapsed rail behavior remains available.
- **Confirmed requirement**: the column contains no generic project dashboard, favorites, shared-project navigation, or long checkbox inventory.
- **Confirmed requirement**: module choices use compact buttons. Each button exposes module name and one state: available, running, attention, completed, unavailable.
- **Confirmed requirement**: state uses an icon and text or accessible name; color is supplementary.
- **Confirmed requirement**: the selected module controls the right-panel view. A separate scope summary controls which available modules a future research run may call.
- **Proposal**: GBD is enabled in the first increment; later modules render as unavailable with an explicit status until accepted.

## Center column

- **Confirmed requirement**: ordinary conversation messages remain the primary content, and the composer stays fixed at the bottom.
- **Confirmed requirement**: evidence details, query expressions, structured parameters, and downloadable artifacts do not repeat in the transcript.
- **Confirmed requirement**: an active research run may add one compact status row. A blocking ambiguity may add one checkpoint interaction.
- **Confirmed requirement**: the preliminary assistant response links conceptually to the selected module workspace instead of embedding its evidence list.

## Right column

- **Confirmed requirement**: module tabs at the top mirror the selected module from the left column.
- **Confirmed requirement**: controls immediately below the tabs are defined by the selected module.
- **Confirmed requirement**: the first GBD control set enables only the disease or topic and the table-plus-PubMed verification path supported by the migrated source. Country, year, age, sex, incidence, mortality, and DALY controls are absent or explicitly unavailable and cannot be submitted.
- **Confirmed requirement**: applying control changes affects only a future run or an explicit rerun. Existing result cards retain the parameters and source version that produced them.
- **Confirmed requirement**: the result order is stage conclusion, limitations, evidence sources, query records, then artifacts.
- **Confirmed requirement**: evidence rows expose source type, title or locator, verification state, retrieval or dataset time, reading scope when relevant, and a safe open action.
- **Constraint**: the right column never derives a scientific conclusion by parsing assistant prose. It renders durable business result metadata.

## State ownership

| State | Owner | Durability |
|---|---|---|
| selected module for viewing | Client plugin store, per Session | View state; may reset unless later approved for persistence |
| edited module controls | Client plugin store, per Session | Draft view state until explicitly applied |
| allowed module set for a run | Host-owned run request/event | Snapshotted at run admission |
| GBD run status | Host business capability and Session events/projection | Durable or reconstructable |
| GBD conclusion, limitations, evidence, query record, artifacts | Host business result records projected to the Session | Durable or reconstructable |
| transient transport connectivity | Existing DSH Client model | Recovered through the owning DSH stream semantics |

## GBD lifecycle contract

- **Proposal**: `idle → queued → running → completed | failed | cancelled | interrupted` is the visible lifecycle. `interrupted` can create a later continuation attempt; no terminal state reverts.
- **Proposal**: temporary source or transport failures receive at most one automatic retry from one designated owner. Invalid input and missing data do not retry automatically.
- **Proposal**: cancellation targets one GBD run. Browser disconnect, navigation, and right-panel collapse do not cancel it.
- **Proposal**: a missing local match means only that the configured source has no verified match. It is not a claim that GBD contains no relevant data globally.
- **Proposal**: a completed feasibility result records the GBD source locator/version and any literature-verification scope actually used.

## Responsive behavior

- **Confirmed requirement**: at desktop widths, all three columns remain visible.
- **Proposal**: below the existing DSH layout breakpoint, the left column uses its collapsed rail and the right module workspace opens in the existing fullscreen presentation.
- **Constraint**: the center composer remains reachable at every supported width, and no horizontal page overflow is accepted.

## Visual direction

- **Confirmed requirement**: warm white content surfaces, deep forest-green left navigation, dark teal primary actions, muted gray-green supporting surfaces, and amber only for cautions.
- **Confirmed requirement**: thin dividers, restrained radii, little or no shadow, no gradients, no large charts, and no rainbow status cards.
- **Confirmed requirement**: the generated concept image approved by the user is a design reference, not implementation or data evidence.

## Acceptance scenarios

1. Open two Sessions, select different modules, switch between them, and observe that each Session restores its own module view without mixing results.
2. Select GBD on the left and observe GBD-specific controls at the top right; select an unavailable module and observe an explicit unavailable state without fabricated controls or results.
3. Start a GBD run with a known real source case; observe a compact center status, then a right-panel conclusion, limitation, source locator/version, query record, and artifact derived from durable metadata.
4. Change a GBD control while a run is active; verify the active run retains its admitted parameter snapshot and the edit applies only after an explicit future-run action.
5. Cancel one run; verify its terminal state differs from failed and completed, the Session remains usable, and another Session is unaffected.
6. Refresh and reconnect; verify completed facts return from Host state and an uncommitted interrupted run is not shown as completed.
7. Exercise the narrow layout; verify left navigation and right results remain reachable, statuses have text or accessible names, keyboard focus is visible, and the page does not overflow horizontally.
