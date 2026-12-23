# Agent Note: Explicit persistence for authenticated remote settings

Status: implemented

English | [中文](2026-10-30-authenticated-remote-settings.zh.md)

## Problem

An authenticated SQTL deployment needs to save connector selections and an official-model Session Log preference from its public HTTPS page. The browser settings mirror defaults to memory-only operation away from loopback, leaving these controls unavailable even when the Host document accepts writes. A Host row configuration cannot directly configure the browser plugin because the browser Loader creates its entries by name alone.

## Decision

The settings Host plugin validates `allowRemotePersistence`, default `false`, and publishes an enabled choice through its page-bootstrap injection. The browser settings plugin reads that Host-owned choice before constructing the shared mirror. Without the opt-in, non-loopback pages retain memory-only behavior. The preference does not authenticate requests, grant API authority, or change Host/Origin checks; the deployment must protect the complete API with its existing authentication.

SQTL exposes native General, OpenScience, and current-Session Skills sections. The [single-presales decision](../simplification/2026-11-02-presales-only-identity.md) owns preset-section removal. The connector bridge mounts once at Host scope so one deployment-wide namespace controls inherited tool registrations. Official-log contribution keeps one request-extension registration and reads the live settings source at request preparation; disabling it omits subsequent log suffixes without duplicate registrations. Feedback telemetry remains disabled and has no additional product control.

The settings modal portals to the document body. Sidebar-local light label overrides must not enter a light-background dialog; modal colors come from the page theme while the trigger retains the sidebar theme.

## Alternatives considered

**Enable remote persistence unconditionally.** This changes other remote compositions without their operators opting in. The default remains memory-only.

**Pass the Host config as a browser apply argument.** The browser Loader does not forward Host row configuration. Changing the general module manifest for one preference widens the work; the existing index-injection mechanism carries this non-secret boolean before browser activation.

**Register one connector settings namespace per preset.** Namespace registration and its saved value belong to the shared deployment document. Repeated registrations conflict and cannot represent one operator choice coherently.

**Re-register the official-log extension on every toggle.** Repeated enable/disable cycles can retain an earlier contributor. A stable registration checks the effective choice for each future request instead.

## Consequences

All authenticated users of one Host share these choices. This adds neither accounts nor per-user configuration isolation. Turning log attachment off cannot retract a suffix already prepared or sent, and does not disable ordinary model inference. Connector availability does not verify remote datasets, service reachability, or credentials.

This decision partially supersedes the unconditional non-loopback restriction in [Host-backed Web preferences](../bug-fix/2026-08-06-host-backed-web-preferences.md). That note remains active for the shared mirror, revision fences, and lifecycle guarantees; no implemented note is fully superseded or archived. The [browser-authentication decision](2026-08-24-browser-token-authentication.md) remains the API authority owner.

## Verification

Focused settings tests exercise Host bootstrap opt-in and its default, preloaded mirrors, revision-fenced saves, retained save confirmation, missing namespaces, and actual Session skill discovery. Official-log tests attach a settings provider after the contributor, alternate enabled and disabled values repeatedly, and observe omitted or included fields without a real provider request. The modal test observes its DOM outside the sidebar container.

The public HTTPS acceptance reads the configured navigation sections, saves the unchanged enabled-connector set, reloads and compares the Host value, observes official upload still disabled, and lists the Session's actual skills. It also observes unauthenticated 401, authenticated 200, intact local-authorization controls, and readable modal heading contrast. No public verification enables log upload or probes all external connector services.
