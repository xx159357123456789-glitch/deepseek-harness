# Agent Note: Reviewed 5433-to-18889 QA memory migration tool

Status: implemented

English | [中文](2026-12-25-qa-memory-migration-tool.zh.md)

## Problem

The team QA assistant keeps taught memories as Hindsight experience banks. The valid corpus (44 real entries across 12 banks on the local `sqtlonboarding` Postgres, exposed through the loopback Hindsight API) has to reach the cloud `127.0.0.1:18889` service and a user's engine run directory without ever leaking local accounts, host paths, or credential text, and without duplicating anything when the migration is retried. The engine (`candidate.py`) loads method/knowledge assets from files under the run directory but only registers experiences through `role-assets.json` records that point at `hindsight_bank` names; a migration that writes banks without those records, or records without banks, produces data the engine silently ignores.

## Decision

`apps/qa-pi/formal/engine/memory_migration.py` performs the whole flow as four subcommands over one reviewed package (JSONL, one asset per line, carrying `kind`, stable `asset_id`, and source provenance):

- `migrate` — experiences are written into Hindsight banks with deterministic document keys (`onboarding-<scope16><sha256(bank/memory_id)[:16]>`), each key checked via `memories/list` before writing, so a re-run performs zero new writes. Every bank is registered in the run directory's `role-assets.json` as `{id, kind: "experience", scope: "方案答疑经历", title: "历史经历", version: 1, active: true, hindsight_bank}`. Method and knowledge rows are written as `skills/<id>/SKILL.md` / `knowledge/<id>.md` files in the exact body format `_write_non_experience` produces, with matching manifest records. Engine-added records (the protected `style` row) are preserved on re-runs; an applied migration appends one `role-changes.jsonl` audit line.
- `verify` — imports the real `candidate` module and runs one scripted `run_turn` (fixed proposal, no changes), then fails unless recall is non-empty (or provably empty for a second, unregistered user), the expected substring and the selected method land in the system prompt, and no `教你：` / `【项目：` / `[experience:` marker or scrub pattern appears.
- `count` — per-bank valid memory counts for pre-flight and idempotency checks.
- `serve-stub` — a loopback-only stdlib Hindsight stand-in with naive bigram recall for tests; it refuses the Postgres ports 5433/5434 and rejects a second bind (`allow_reuse_address = False`), which matters on Windows where two processes would otherwise silently share a port.

Three guards live in the tool itself. The base URL must be loopback HTTP and never 5433/5434 (the migration targets only the isolated Hindsight service). The scrub guard rejects the whole package on any hit of local account names, drive-letter/UNC/unix paths, credential-shaped keywords, phone numbers, or emails. Asset ids and document keys are stable derivations, so idempotency holds at both the Hindsight and manifest layers.

The default bank `onboarding-memory-local` cannot be referenced from `candidate.py`, whose recall derives `onboarding-project-<hash>` bank ids from the registered name; its experience entries therefore move to a named bank (`方案答疑通用带教`) while the nine project banks keep their original names. Bank-id derivation in the tool is asserted equal to `memory_reader._scope` so write and recall route to the same bank forever.

## Alternatives considered

- **Migrating raw SQL rows with `pg_dump` restore** — rejected: the cloud schema is written through the service (embeddings, chunking, aliases), and a direct table load would bypass the API contract that `memory_reader` depends on.
- **Per-memory experience records (36 rows)** — rejected: `candidate.py` queries one bank per record every turn; per-bank records (10 rows) match the source grouping and keep the prompt context small, at the cost of per-entry markers, which migrated entries therefore omit (recall output stays clean without them).
- **Monkey-patched `memory_reader` in tests** (the `pi.test.mjs` fixture style) — kept for the existing engine tests but rejected for this suite: the migration's value is exact REST behavior, idempotency at the transport layer, and bank-id routing, none of which a patch would exercise.

## Consequences

- The package file is the only carrier of review decisions; the tool never invents classifications, and a leaky package fails before any filesystem or network write.
- Migration is idempotent but not self-cleaning: a bank renamed in a revised package leaves the old bank behind, and revoked engine records are never resurrected by re-running.
- The verify mode writes into the target run directory (manifest, session files) by design; it is a sandbox proof, not a read-only check, and must not be pointed at a live user directory.
- The stub's recall is substring scoring, not embeddings — it proves routing, registration, and leak freedom, not ranking quality.

## Testing

`apps/qa-pi/memory-migration.test.mjs` (node --test, four tests): full migrate/idempotent-rerun/count cycle against the stub, leak-package rejection before any write, bank-id equivalence with `memory_reader._scope`, and end-to-end `candidate.run_turn` recall through the real reader with cross-user isolation and a post-turn idempotent re-run.
