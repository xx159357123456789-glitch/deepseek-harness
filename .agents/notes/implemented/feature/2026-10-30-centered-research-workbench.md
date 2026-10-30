# Agent Note: Centered research workbench and history route

Status: implemented

English | [中文](2026-10-30-centered-research-workbench.zh.md)

## Problem

Research forms occupied the document-reading column, and the only research-history reader was attached below those forms. Presales work needed a large module workspace without sacrificing document reading or the existing Workspace and Session browser. Moving the same forms also had to preserve Session-owned state and Host-owned module scope.

## Decision

The composer chip opens one centered workbench. Its root view controller holds only the active module and open flag, exposed to the trigger through the framework's observable-hook channel rather than one store mounted across incompatible root and Session scopes. The dialog declares the keyed Session workspace slot and keeps all twelve module forms mounted while switching within one Session, preserving local drafts without a second business store. A separate scope page reads `taoluModules` and sends whole-value `/modules` commands through the addressed Session.

The package registers no research page or default page in the document column. Document previews retain their ordinary navigation. The global sidebar links the Conversation and a history main panel while retaining the existing Workspace browser. The history reader binds the current Session, derives records from Chat research cards, filters topic and conclusion text, and reopens durable snapshots.

The product palette uses warm neutral surfaces, research green, and display-serif titles through the existing theme override layer. Components consume semantic tokens; no preview-page literals become production styles.

## Alternatives considered

**Keep modules in the right column.** This preserves document reading only by hiding it during module work and leaves history detached from global navigation.

**Share one store handle between root and Session slots.** The renderer forbids this scope pairing. A root observable source plus framework-bound hooks shares view state without moving Session data into a global store.

**Render only the selected module.** Keyed replacement discards local form drafts. Mounted module pages preserve them within a Session; Session identity still remounts the entire Session-bound subtree.

**Build a separate history index.** A second store could diverge from the transcript. The history reader derives from the same Chat cards used by the conversation.

The [composer entry decision](2026-09-15-module-entry-in-composer.md), [palette decision](2026-09-15-module-picker-command-palette.md), and [module-scope decision](2026-09-16-module-selection-chat-scope.md) retain their navigation and scope rationale.

## Consequences

Large forms scroll inside the dialog, with narrow layouts using a horizontal module navigator. Closing the dialog preserves the current Session's forms only while the application remains mounted; this is not durable draft persistence. The history panel covers cards in the active Chat target, not a cross-Session archive.

The modal has local focus containment and focus restoration because the shared primitive does not supply them. Other modal users still need the shared primitive improvement.

## Verification

TypeScript compilation and the browser bundle complete successfully. All 36 research UI test files pass with 632 tests, including mounted draft preservation, scope settlement, registry disposal, and history filtering. The deployed public Agent loads without a plugin error, opens the real GBD dialog at 1120×760 on desktop and 342×824 on mobile, has no horizontal page overflow, and opens the real Session history route. No model-visible input or Session format changed, so no recorded-model fixture was re-recorded.
