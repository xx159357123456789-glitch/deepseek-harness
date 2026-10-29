# Agent Note: The taolu PostgreSQL clients speak the wire format a real server speaks

Status: implemented

English | [中文](2026-10-09-taolu-pg-scram-wire-compat.zh.md)

## Problem

The hand-rolled PostgreSQL clients of `tool-mimic` and `tool-faers` failed against every standards-compliant server, so the MIMIC/FAERS prechecks could never have worked against the deployed instance, whatever the credentials:

1. `tool-mimic`'s `authenticateScram` read the AuthenticationSASL mechanism list as `count uint32 + cstrings`. The real message is a cstring sequence with a closing NUL and no count (`SCRAM-SHA-256\0\0`), so the client read `SCRA` as a count of about 1.4 billion and always failed with `the SCRAM mechanism list is malformed`.
2. `tool-faers`'s `ScramSha256` built the auth message as `server-first + client-final-without-proof`, omitting the `client-first-message-bare` RFC 5802 requires as the first segment. The wrong client signature made every conforming server answer 28P01 (password authentication failed) for a correct password.
3. `tool-mimic`'s `encodeDescribePortalMessage` encoded the Describe kind byte as `cstring('P')`, leaving a stray NUL the server rejects with 08P01 `invalid message format`, so no query could run even after a repaired handshake.

Every scripted fake server mirrored the bug it sat next to: the MIMIC specs sent the invented count prefix, and the FAERS "server genuinely verifies" helper recomputed the proof with the same wrong auth-message formula as the client, so both suites were green while the wire was wrong.

## Decision

Parse and verify on the wire exactly as PostgreSQL 17 documents it. The mechanism list is read as cstrings to the end of the payload, tolerating the closing NUL; the FAERS auth message is `client-first-bare + ',' + server-first + ',' + client-final-without-proof`, with the bare part derived as `clientFirstMessage.slice(GS2_HEADER.length)` over the named `n,,` constant rather than a magic 3; the Describe kind is one raw byte. The fakes were corrected to the same bytes — the MIMIC scripts send `SCRAM-SHA-256\0\0`, and `scramVerifyServerSide` takes `clientFirstBare` and recomputes the RFC formula — so a regression now fails the suite instead of agreeing with it.

## Consequences

Both clients complete SCRAM-SHA-256 against the deployment server (PostgreSQL 17.10) and answer `SELECT current_database()`; the malformed-list and empty-list refusals keep their behavior and their tests. The `tool-mimic` SCRAM mathematics was correct all along — the RFC 7677 vectors pinned it — and is untouched.

## Testing

`pg-client.spec.ts` and `integration.spec.ts` (`tool-mimic`) send the real mechanism-list bytes; `postgres-client.spec.ts` (`tool-faers`) verifies the client proof with the RFC-correct formula, and the RFC 7677 vector case still pins the core math. Beyond the suites, a one-off probe script opened both databases through the packages' own connection contracts and printed the server-reported version.
