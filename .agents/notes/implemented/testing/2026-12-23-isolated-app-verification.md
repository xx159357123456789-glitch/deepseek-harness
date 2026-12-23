# Agent Note: Isolated Gateway and Desktop verification

Status: implemented

English | [中文](2026-12-23-isolated-app-verification.zh.md)

## Problem

Gateway starts on a fixed port with shared assets. Desktop claims a profile lock and can relaunch itself. Driving an existing instance can interfere with another session and obscure which build produced the evidence.

## Decision

[Gateway verification](../../../skills/verify-gateway/SKILL.md) redirects the source copy's asset paths and owns its loopback listener. [Desktop verification](../../../skills/verify-desktop/SKILL.md) loads the built shell with private user data and an empty development project. It observes the missing host through IPC and stops at keyboard focus on Restart.

## Alternatives considered

**Shared development instances** cannot establish that a response or window belongs to the checkout under review.

**A complete desktop runtime** can prove successful startup but requires a prepared host and cannot exercise the missing-host diagnostic in the same launch.

## Consequences

Both runners retain evidence separately from disposable state. Gateway launch changes require reviewing the copy step. The desktop check covers failure handling and leaves successful backend startup and packaged recovery to separate runs.
