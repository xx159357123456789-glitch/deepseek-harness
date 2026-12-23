---
description: "Share one manifest-backed scheme template draft between AI recommendations and human editing."
kind: "package-reference"
---
# @deepseek-ai/dsh-taolu-scheme-task
English | [中文](README.zh.md)
## Summary
Share one Session-backed scheme template draft between AI recommendations and human editing. The Host validates every template id and human slot against the configured manifest before recording it. The browser restores the current template and values from the Session projection. Document generation remains a separate human-confirmed operation through `taolu_scheme_generate`.
## Use this package
Mount the Host entry once and the agent entry in each authorized preset. Both need the same template manifest.
```yaml
- name: '@deepseek-ai/dsh-taolu-scheme-task/host'
  config:
    manifestPath: /srv/taolu/assets/scheme/manifest.json
```
```yaml
- name: '@deepseek-ai/dsh-taolu-scheme-task/agent'
```
The Host supplies `startMatch`, `selectTemplate`, and `cancel` through the generated Remote. The model calls `taolu_scheme_draft` with a real template id, known values, and an optional recommendation. AI and human updates replace the same draft; they are not independent route and template tasks. A successful update appends `taolu/scheme-task/drafted` and flushes the Session before acknowledgement.
## Understand the implementation
The Host loads the manifest at activation and owns validation, Session writes, and the Remote. The preset registers only the model-facing draft tool and consumes the Host service. The projection restores the latest requirement and template draft. Released route events remain readable; old route candidates are not treated as templates.
## Model Experience
The model sees one draft tool. It asks about missing facts rather than inventing values and does not generate a docx. Its request carries only the template id, human values, and recommendation. The Host rejects unknown templates and slot names. The tool adds no system-prompt section; enabling it changes the tool catalog.
## Known Limitations and Deferred Work
- The latest valid draft wins; concurrent AI and human edits are not merged field by field.
- Template selection does not prove data feasibility or research quality. Table-phenotype checks belong to the phenotype module, not bibliometrics.
- Draft persistence follows the configured DSH Session provider.
- No invariant companion is published: validation, event folds, and tool disposal are covered by focused and real Loader tests.
