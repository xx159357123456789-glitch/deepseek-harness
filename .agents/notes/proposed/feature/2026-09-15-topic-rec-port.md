# Agent Note: Port the topic-recommendation kernel 1:1 to a pure TypeScript library

Status: proposed

English | [中文](2026-09-15-topic-rec-port.zh.md)

## Problem

The yunying topic recommender's business core — the Top3 routine recommendation over a disease-evidence and route catalog — exists only inside a Python application tied to a local Windows SQLite file and a live Feishu sync. The `D:\sqtl` gateway needs the same recommendation decisions in TypeScript, but the source's local paths, credential tables, and customer-PII tables must never cross over, and the two implementations must not silently drift apart.

## Proposal

Port the kernel into `packages/taolu/topic-recommendation` under a strict 1:1 file mapping — `models.py` → `src/types.ts`, the `CatalogDatabase` read paths → `src/catalog.ts`, `recommendation.py` → `src/engine.ts`, plus `src/loader.ts` for the file boundary — so every ported method can be diffed against its Python origin line by line.

Four decisions shape the port:

1. **Snapshot-only data contract.** The library consumes only the architect-exported `assets/topic/catalog-snapshot.json` (`dsh-taolu/catalog-snapshot@1`), and only together with its manifest: the loader verifies the file's SHA-256 and the three table counts before parsing, and there is no code path that skips verification. This is the ported form of the upstream rule "refuse to fall back to a stale catalog when the live source cannot be read": the gateway card that wires this into an API inherits a load-time guarantee instead of a runtime one.
2. **Fidelity rules.** Branch structure, check order, and every business string are copied verbatim (the Chinese copy is business data); engine code keeps the upstream snake_case names (`_normalized_text`, `_score_range`, `quality_flag_label`) for auditability; Python's `{value:g}` formatting is reproduced by a dedicated helper; two upstream helpers with zero call sites (`_formal_route_focus_score`, `_mvp_route_order`) are omitted rather than shipped as dead code.
3. **Oracle fixtures, not live imports.** `tests/oracle/run_oracle.py` runs the upstream engine on a `%TEMP%` copy of the source SQLite — with `PYTHONDONTWRITEBYTECODE=1` and `sys.dont_write_bytecode`, the source repo stays byte-identical — and writes the request/expected fixture pair into the repository. The vitest spec replays the fixtures through the TypeScript engine and compares field for field; the Python leg self-skips on machines without the source checkout, while the fixture comparison always runs.
4. **Vocabularies live in the engine module.** The label maps and tag-term tables are runtime data in `src/engine.ts`, beside their only consumer, because the packages rule keeps `types.ts` types-only; the package root re-exports them, so consumer import paths are unchanged. A dedicated `vocabularies.ts` module was the first choice, but the task fence holds the file ledger frozen and rejects new files; splitting it out later is a mechanical move if a ledger rebind ever happens.

## Coverage and folded guards

The R1 coverage round drives `src/**` to the per-file 100% statement/branch/function/line bar. Guards that synthetic tests cannot reach because the port's own admission and guard code proves them dead are folded rather than transcribed, following the product-matching port's precedent: structured output implies a budget and a non-empty selected price; the Top3 slice implies ranks 1–3; route admission implies a non-null score and a non-empty delivery cycle; MVP admission implies non-empty `score_band` and `data_type`; a formal render with an empty requested disease implies a non-blank department; `scoreRange`'s third capture group is non-optional in its pattern; `formatG`'s exponential mantissa always carries a dot. Each fold site carries its proof inline; the oracle fixtures pin behavior on every reachable input; the README lists the folds. Guards that ARE reachable through caller-trusted inputs (NaN, infinities, blank-ish strings passing admission) are kept and pinned by tests instead.

## Oracle protocol

The runner's zero-write protocol is a hard requirement, not a courtesy: the source repo is read-only for this port. `PYTHONDONTWRITEBYTECODE=1` plus `sys.dont_write_bytecode = True` prevent `__pycache__` writes; the SQLite file is copied to `%TEMP%\oracle-topic.sqlite3` (or a caller-provided path) and only the copy is opened, so the engine's schema-init writes land on the copy. `git status --porcelain` on the source repo before and after an oracle run must produce identical sets.

## Alternatives considered

- **Idiomatic rewrite** (camelCase, remodeled modules) — loses line-by-line auditability against the 1295-line decision file and invites silent drift; rejected.
- **Port against the live SQLite** via a Node SQLite driver — adds a new dependency and reads the local app-data path the migration is meant to leave behind; rejected at plan level.
- **Run Python inside the spec on every test run** to regenerate expectations — makes the shared gates depend on the source checkout's venv and the live SQLite; committed fixtures with a self-skipping Python leg keep the hermetic comparison and the reproducible regeneration separate.
- **Port the two dead helpers too** for literal completeness — dead code fails the repo's hygiene bar and has no observable behavior to pin; omitted with the omission recorded here and in the README.

## Acceptance criteria

- The oracle spec replays 16 request scenarios (≥ 8 required) — normal Top3, no-evidence guidance, budget-tier matching, campaign/tie ranking, delisting exclusion, MVP-test status, data-quality labeling, direction-tag filtering — and every TypeScript output equals the Python fixture field for field.
- The loader asserts the three table counts against the manifest (142 / 1167 / 7888), and ≥ 20 sampled rows per table from the SQLite copy equal the loader's parse, including decoded `*_json` columns.
- `src/**` holds no network calls, no implicit file I/O, and no process-environment reads; snapshot path and contents arrive as explicit parameters.
- `pnpm vitest run packages/taolu/topic-recommendation` is green; the focused coverage command holds the per-file 100% statement/branch/function/line bar on `src/**`; `tsc -b tsconfig.host.json` exits 0; the six shared gates (tsconfig paths, module graph, README model experience, README summaries, translation pairing, export JSDoc) exit 0.
- The source repo's `git status --porcelain` set is unchanged across all oracle runs, and no diff of this task contains anything from `access_keys`, `consultation_logs`, or `recommendation_audit`.

## Risks

- **Snapshot drift** — the exported snapshot can fall behind the live catalog. The manifest pinning makes staleness explicit (a re-export changes the hash and the fixtures may need regeneration), but the gateway must re-export deliberately; this port will not notice a stale-but-unmodified snapshot.
- **Unreachable guidance branch** — on the current snapshot every approved-evidence disease matches a zero-requirement route, so `needs_data_confirmation` cannot arise from plain catalog data. Synthetic tests pin the branch and the oracle reaches it through the documented `live_routes` parameter, but a future catalog change could shift which scenarios exercise it.
- **Python/JavaScript whitespace divergence** — blank checks use `String.trim()`, whose whitespace set differs from `str.strip()` on exotic control characters. No exported row or business string hits the difference today; a future data change could.
- **The folded guards trade literal transcription for a provability argument** — each fold's proof rests on the port's own admission and guard code, which the unit suites pin. If a future change weakens an admission check, the proof must be re-examined before the folded branch can matter again; the inline proof comments name the exact guarantee each fold depends on.
