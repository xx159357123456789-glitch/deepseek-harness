# Research module search

## Sub-features

Browse the research catalog, recover from an empty search and dismiss the picker without changing scope.

## How to get to it (user POV)

In the presales session, click Modules in the composer toolbar. Choose Module scope settings in the Research module list, then click the same-named button in the settings pane.

## Driving it with Playwright

Run `node .agents/skills/verify-taolu-web/run.mjs modules`. Open the button named “Choose a research module and open the workbench”. Follow the two scope buttons above and expect thirteen listbox options including Learning center. Fill the “Search research modules by name or description” combobox with `zz-no-module-42`, expect “No module matches” and zero options, then replace the text with `GEO`. Exactly one GEO option must remain. Clear the field to restore the catalog and press Escape to return to the composer.

## Gotchas

Scope checkboxes can be disabled in this profile. This journey tests search and leaves scope untouched. A missing composer or preset activation error fails the run. The empty home has no research results.
