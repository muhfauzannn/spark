# Spark

Spark is an English-language skill for finding, inspecting, and implementing one reference-led web component or section. The catalog covers 910 websites, 3,860 reviewed pages, and 31,675 section entries. Page inventories include landing, pricing, product, integrations, docs, customer stories, contact, and public account entry pages where available. Section entries record purpose, a design use case, observed layout, and visible controls or form fields where applicable.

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
npm run catalog:search -- "tabbed product preview" --explore
npm run catalog:search -- "email field and provider buttons" --page login
npm run catalog:search -- "scroll motion" --collection gsap --page showcase --explore
npm run catalog:site -- "Cal.com" --pages
npm run catalog:site -- "Cal.com" --page login
npm run catalog:search -- "project gallery" --page case-study --explore
npm run catalog:check
npm run catalog:coverage
```

Spark searches its [bundled catalog](.agents/skills/spark/references/catalog.json) and [per-site page inventories](.agents/skills/spark/references/pages) locally and opens the selected original URL directly. Public page inventories cover entry pages and linked routes such as product, pricing, public account forms, work, case studies, and articles where observed. Each outline records visible landmarks and geometry. The site inventory reports which public page reviews were attempted. Use the live inspection workflow to confirm the current layout, interaction states, and motion of the selected section.

Use `--explore` when several patterns could fit the brief. It favors relevant matches on different pages and surfaces a comparable section below the first screen when available.

The initial [SaaSPO seed](sources/saaspo-seed.json) links to original websites. The [reference coverage log](sources/reference-coverage.json) records the selected SaaSPO additions, the public Osmo and GSAP showcase links, and the result of each visit. Use `--collection saaspo`, `--collection osmo`, or `--collection gsap` to filter by discovery source. Spark opens the original sites during live inspection.

## Develop and test Spark

```sh
npm ci
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
npm test
```

To run with a locally installed Chrome instead, use `SPARK_BROWSER_CHANNEL=chrome npm test`. The browser test serves an original responsive fixture and a separate implementation. It compares desktop and mobile geometry, frames, and timing. A delayed version must fail even though the final pixels match.

The [capture guide](.agents/skills/spark/references/capture.md) shows how to run the same tools on an authorized reference and an implementation. Unit and browser tests live in [tests](tests/). Generated evidence belongs in the ignored `artifacts/` directory or the task's chosen output location.

## Refresh public page coverage

The maintainer commands revisit the original sites in Chromium. They follow navigation and content links and save results incrementally. Use `--site <id>` to review individual sites. Use `--retry` for inconclusive loads and add `--thin` to revisit a short outline on a page with more expected content. Use `--refresh` on link passes after additional pages become available. Use `--seed-links <file>` with previously observed links when a primary page is temporarily unavailable. That file maps site IDs to arrays of records with `href` and `label`.

```sh
node scripts/catalog-audit.mjs --phase primary
node scripts/catalog-audit.mjs --phase existing
node scripts/catalog-audit.mjs --phase linked
node scripts/catalog-audit.mjs --phase deeper
node scripts/catalog-audit-apply.mjs --date YYYY-MM-DD
npm run catalog:check
```

The linked passes prioritize page types and sample repeated templates. Public review data records the number of destinations discovered and the outcome of each attempted URL. The merge retains previous evidence when a live observation is incomplete.
