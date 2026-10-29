# Agent Note: The two blockers an end-to-end probe found after the wire fixes

Status: implemented

English | [中文](2026-10-10-taolu-e2e-blockers.zh.md)

## Problem

After [the SCRAM wire fixes](2026-10-09-taolu-pg-scram-wire-compat.md) let both clients authenticate, a real end-to-end probe of the tool code paths found two more blockers that unit suites could not see:

1. `tool-mimic`'s knowledge-base reader rejected the deployment's own `icd_codes.json` as malformed: its entry validator required every `code` to be a string, while the deployed file carries 168 bare-integer codes — the no-dot ICD-9 form MIMIC-IV itself stores (`1514` for `151.4`). Every MIMIC call would have failed with `KNOWLEDGE_BASE_UNAVAILABLE` before issuing a single query.
2. `tool-faers` capped a call at 30 s in the shipped presets (ceiling 120 s). Measured against the real source, one common-drug `drug` mode call (count + PT + SOC facets over the full `faers_raw.drug` ILIKE scan) takes about 100 s, and `reaction` mode about 33 s — both guaranteed `TIMEOUT` failures for exactly the keywords presales asks about most.

## Decision

Accept the integer codes (a safe integer stringifies losslessly; the snapshot only counts them), and raise the FAERS call timeout ceiling to 300 s with the measurement recorded in the ceiling's comment, the four presets moved to 300000 with it. The spec and README pins that named the old 120000 ceiling follow in the same change.

## Consequences

The MIMIC end-to-end probe over the real source answers the skill's own example cohort (ICU base + sepsis + age 18–89 + ≥24 h) in under a second with the full executed funnel (65366 → 5678 → 5423 → 4663); the FAERS probe runs all three modes through the tool's own SQL plans with real counts. No schema, record format, or public interface changed; the timeout is a bound a deployment sets inside the ceiling, not a behavioral promise.

## Testing

`knowledge-base.spec.ts` gains the bare-integer case; `config.spec.ts` and the bilingual READMEs now pin 300000. The acceptance evidence is the two probe scripts run against the deployment databases (mimic funnel executed counts; FAERS three modes with row counts and timings).
