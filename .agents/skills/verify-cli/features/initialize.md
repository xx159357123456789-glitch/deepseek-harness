# Initialize a custom profile

## Sub-features

Copy the headless template and inspect its composed configuration.

## How to get to it (user POV)

`dsh --profile trial --from-default-profile headless --dump-config`

## Driving it with run.mjs

At the first prompt press Enter. Check create.json for exit 0 and the headless bundle. Check package.json for the same bundle and cordis.yml for the profile root.

## Gotchas

An existing trial directory prevents initialization. Start a fresh run.
