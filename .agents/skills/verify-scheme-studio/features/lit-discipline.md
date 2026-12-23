# Bibliometrics discipline gate (文献计量学调研 · 确认前不发查询)

The literature board is a four-step workbench whose hard rule is: NO PubMed query leaves the machine until the user explicitly presses「确认并检索」. Offline, the draft step (① 拆解主题词, which needs the model) fails with the honest stub error, and the discipline anchors must hold: the run button stays disabled, the board keeps its「未确认检索式」state, and nothing is sent. This journey verifies the red line survives the offline failure path.

## Sub-features

- `lit-nav` switches between 方案设计 (`#designMain`) and the literature board (`#litMain`), each hiding the other.
- `lit-counter` mirrors the topic input length (「n / 200 字符」).
- `lit-draft-offline` runs ① 拆解主题词 against the offline stub and surfaces the honest failure in `#litDraftStatus`.
- `lit-gate` keeps「确认并检索」(`#litRunBtn`) disabled and `#litRunState` on the「未确认检索式——确认前不会发起 PubMed 查询」state while no confirmed query exists.

## How to get to it (user POV)

- Sidebar nav「文献计量学调研」(`.nav[data-nav="文献计量学调研"]`) shows the board; `#navDesign` switches back.
- Step ① card `#litStepTopic` holds topic input `#litTopic`, counter `#litCounter`, draft button `#litDraftBtn`, status `#litDraftStatus`.
- Step ④ card `#litStepConfirm` holds the gate: `#litRunBtn`, `#litRunState`, result block `#litResult`.

## Driving it with BrowserOS neo

Preconditions:

- Doctor passed on the verify port; you are on the 方案设计 view before switching.
- No draft exists yet (fresh launch satisfies this).

- **Switch boards.** Click the「文献计量学调研」nav item. `#litMain` becomes visible, `#designMain` hidden. The board header reads「文献计量学」with chip「四步调研 · 确认后才检索」.
- **Type the topic.** Fill `#litTopic` with「脓毒症心肌损伤」. `#litCounter` reads「7 / 200 字符」.
- **Draft offline.** Click `#litDraftBtn`「拆解主题词」. `#litDraftStatus` shows an honest failure containing the stub text「验证实例已禁用模型调用（verify-scheme-studio 离线桩）」(the server 502/504/500 path renders the reason; allow up to ~30s for the draft timeout budget). No slot builder content appears in `#litSlots`, and `#litBuilderEmpty` stays「还没有词槽…」.
- **Assert the gate.** `#litRunBtn` is still disabled and `#litRunState` still reads「未确认检索式——确认前不会发起 PubMed 查询」. This is the red-line proof: with no confirmed draft, the UI offers no path to a PubMed call — and even a forced call would hit the launcher's PubMed refuse-stub.
- **Switch back.** Click `#navDesign`: `#designMain` returns, `#litMain` hides, and the STEP 1 grid state is preserved (template selection survives board switches).
- **Proof.** Capture the board in its failed-draft state (`helpers/neo-capture.mjs <pageId> <dir>/lit-discipline`) and write `lit-discipline-state.json` with `#litCounter`, `#litDraftStatus`, `#litRunBtn` disabled state, `#litRunState`, `#litBuilderEmpty` text, and `externalModelCalls: 0` (the stub refused server-side; nothing reached NCBI).

## Gotchas

- The draft failure text arrives from the server error path — wait for the status line to change before reading it; clicking repeatedly during the timeout budget stacks requests.
- Do not try to prove the red line by hand-crafting a query and pressing 确认并检索: without a draft the button is disabled by design. The offline PubMed stub is the second layer; the disabled gate is the assertion this journey makes.
- Real drafting quality (词槽/扩展词/MeSH chips) requires a live model and is OUT of scope offline — the map covers the gate, not the drafting quality.
- The topic counter counts characters, so a longer topic shows a bigger first number; assert the「n / 200」shape, not a specific pair, if you change the topic text.
