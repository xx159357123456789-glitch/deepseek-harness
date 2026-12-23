# Reuse an existing profile

## Sub-features

Protect an existing profile from reinitialization and read it again.

## How to get to it (user POV)

`dsh --profile trial --dump-config`

## Driving it with run.mjs

At the second prompt press Enter. The repeated initialization in repeat.json must exit 1 with “already exists” and leave package.json unchanged. The reopen.json dump must equal the original with exit 0.

## Gotchas

Keep the same temporary home for both calls. A fresh home loses the custom profile.
