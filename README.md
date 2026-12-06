# Zan UI

Zan UI is an English-language Codex skill for finding, inspecting, and implementing one reference-led web component or section. The starter catalog contains 50 websites and 98 section annotations based on their original public pages. Each website includes a Saaspo discovery citation, an original page URL, and section notes that explain where to look and what the pattern suits.

## Use the skill

Open this repository as a Codex project. You can start with this request.

> Use $ui-reference-lab to find a pricing comparison section with an annual billing control. Inspect the original on desktop and mobile before implementing the section in my app. Keep the scope to that section.

The skill entry point is [.agents/skills/ui-reference-lab/SKILL.md](.agents/skills/ui-reference-lab/SKILL.md). Codex can use its available browser and computer-use tools to open the original, observe interactions, and collect evidence. Those tools use the access granted by the host. A separate Playwright harness supports repeatable geometry and motion comparisons.

## Search the catalog

With Node.js 22 or newer, catalog search and validation run without installing dependencies.

```sh
npm run catalog:search -- "pricing comparison table" --limit 5
npm run catalog:search -- "integration directory category filters"
npm run catalog:check
```

The [catalog](.agents/skills/ui-reference-lab/references/catalog.json) is versioned data. It contains original annotations and discovery links. Saaspo's gallery was used to discover candidates. The destination pages were inspected independently on December 7, 2026. These notes describe the rendered content observed on that date. Use the live inspection workflow to confirm current layout, responsive behavior, and motion for the selected section. [Saaspo Terms of Service](https://saaspo.com/terms)

## Run browser verification

```sh
npm ci
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
npm test
```

To run with a locally installed Chrome instead, use `ZAN_UI_BROWSER_CHANNEL=chrome npm test`. The browser test serves an original responsive fixture and a separate implementation. It compares desktop and mobile geometry, frames, and timing. A delayed version must fail even though the final pixels match.

The [capture guide](.agents/skills/ui-reference-lab/references/capture.md) shows how to run the same tools on an authorized reference and an implementation. Unit and browser tests live in [tests](tests/). Generated evidence belongs in the ignored `artifacts/` directory or the task's chosen output location.
