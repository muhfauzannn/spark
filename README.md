# Spark

Spark is an English-language Codex skill for finding, inspecting, and implementing one reference-led web component or section. It ships with a ready-to-search catalog of 50 websites and 435 section entries. Each site has a purpose summary, its original page URL, and an ordered outline from navigation through footer. Section entries include a locator, design use case, observed layout, and visible elements or controls where available.

Spark preserves the chosen section's hierarchy, responsive flow, interaction states, and motion. It implements that structure with the target project's design system.

The [implementation guide](.agents/skills/spark/references/implementation.md) covers semantic components, keyboard and touch behavior, responsive layout, and motion. Spark uses CSS for simple effects and can choose GSAP timelines or ScrollTrigger for coordinated or scroll-linked motion when appropriate.

## Install

Run this command from your project directory with Node.js 22.20 or later.

```sh
npx skills add muhfauzannn/spark --skill spark -a codex -a claude-code
```

Add `-g` to install across projects. Open a new agent session, then use `$spark` in Codex or `/spark` in Claude Code. [Skills CLI documentation](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-add)

You can start with this request.

> Use $spark to find a pricing comparison section with an annual billing control. Inspect the original on desktop and mobile, then implement that section with my app's existing design system.

The skill entry point is [.agents/skills/spark/SKILL.md](.agents/skills/spark/SKILL.md). Spark uses the browser and computer-use tools available in your agent session to inspect the original. Its Playwright harness supports repeatable geometry and motion comparisons.

## Set up the optional browser harness

Run these commands from the project where you installed Spark.

```sh
(
  cd .agents/skills/spark &&
  npm ci &&
  PLAYWRIGHT_SKIP_BROWSER_GC=1 npm exec -- playwright install chromium
)
```

For a global installation, substitute the path printed by the installer. The catalog works immediately after installing the skill.

## Search the catalog

With Node.js 22 or newer, catalog search and validation run without installing dependencies.

```sh
npm run catalog:search -- "pricing comparison table" --limit 5
npm run catalog:search -- "integration directory category filters"
npm run catalog:site -- "CodeRabbit"
npm run catalog:check
```

Spark searches its [bundled catalog](.agents/skills/spark/references/catalog.json) locally and opens the selected original website directly. The inventory describes the default rendered view of each listed page as observed on December 7, 2026, from desktop and mobile captures. Individual cards and headings are grouped with their parent section. Use the live inspection workflow to confirm current layout, interaction states, and motion for the selected section.

SaaSPO was used once to curate the initial list. The [seed file](sources/saaspo-seed.json) links directly to the original websites.

## Develop and test Spark

```sh
npm ci
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
npm test
```

To run with a locally installed Chrome instead, use `SPARK_BROWSER_CHANNEL=chrome npm test`. The browser test serves an original responsive fixture and a separate implementation. It compares desktop and mobile geometry, frames, and timing. A delayed version must fail even though the final pixels match.

The [capture guide](.agents/skills/spark/references/capture.md) shows how to run the same tools on an authorized reference and an implementation. Unit and browser tests live in [tests](tests/). Generated evidence belongs in the ignored `artifacts/` directory or the task's chosen output location.
