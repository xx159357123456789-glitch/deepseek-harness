# Resolve conflicting dump flags

## Sub-features

Diagnose incompatible requests for default and composed configuration.

## How to get to it (user POV)

`dsh --profile trial --dump-config --dump-default-config`

## Driving it with run.mjs

Continue through the second prompt. Check conflict.json for exit 1, empty stdout and “mutually exclusive” on stderr. Use only --dump-config as in reopen.json for the successful request.

## Gotchas

Use both switches in one invocation. Separate invocations cannot exercise this diagnostic.
