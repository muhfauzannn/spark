# Capture and compare

Use this harness for a section with uniquely identifiable elements and a repeatable interaction. It runs in isolated Chromium contexts and measures geometry relative to the section. Use the browser/DevTools workflow in [live inspection](workflow.md) for script-driven animation, WebGL, scroll timelines, sequences spanning several triggers, and interruptions.

For the default design-system adaptation, use captures to compare section structure, responsive changes, and motion. Judge planned changes in typography, color, and spacing against the project's design system. Use strict visual differences as an acceptance check for explicitly requested, authorized pixel-level reproduction.

## Define comparable scenarios

Create one JSON scenario for the source and one for the implementation. Keep target names, viewport names and dimensions, interaction semantics, and offsets aligned. The actual CSS selectors may differ. Each target and the section must resolve to exactly one element. Use a matching browser build, theme, locale, and device scale. Set `hasTouch` and use `tap` for a touch-specific scenario.

```json
{
  "url": "http://127.0.0.1:3000",
  "section": "[data-pricing]",
  "targets": {
    "selector": "[data-billing-toggle]",
    "plans": "[data-plan-grid]",
    "media": "[data-preview]"
  },
  "mask": ["[data-preview]"],
  "viewports": [
    { "name": "desktop", "width": 1440, "height": 900 },
    { "name": "mobile", "width": 390, "height": 844 }
  ],
  "interaction": { "type": "click", "target": "[data-billing-toggle]" },
  "framesMs": [0, 80, 160, 320]
}
```

The example requires new, inspectable animations triggered by the click. Omit `framesMs` for interactions with an immediate after-state. Omit `interaction` for a static capture. Supported other actions are `hover`, `focus`, `press` with a `key`, `tap`, and `scroll` with a document `y`. For scroll-linked motion, use the browser workflow and capture multiple explicit scroll positions. Section screenshots can scroll to reveal the section, so use a viewport crop when the precise document scroll position matters.

Mask only replaceable visual content, using matching regions in both captures. Include those same slots as measurement targets. Persist source captures before editing the implementation. Each capture requires a new directory and saves `capture.json` only after the run completes.

```sh
SKILL_DIR=.agents/skills/spark
node "$SKILL_DIR/scripts/capture.mjs" reference.scenario.json artifacts/baseline
node "$SKILL_DIR/scripts/capture.mjs" implementation.scenario.json artifacts/implementation
node "$SKILL_DIR/scripts/compare.mjs" artifacts/baseline artifacts/implementation artifacts/diff
```

For an installed skill, change into the skill directory and run `npm ci` followed by `PLAYWRIGHT_SKIP_BROWSER_GC=1 npm exec -- playwright install chromium`. In the Spark source repository, install dependencies with `npm ci` from the repo root. Set `SPARK_BROWSER_CHANNEL=chrome` to use local Chrome. The baseline and implementation must use the same browser version. Use the host's browser tools directly when the harness is unavailable.

## Interpret the comparison

- Capture screenshots, target bounds, opacity and transform, plus inspectable animation targets, keyframes, and timing.
- The harness pauses newly started document-timeline effects after one interaction and samples their local playheads at the requested offsets. Explicit effect delays are included. Use traces and frame recordings to measure input latency, main-thread stalls, animations started later by JavaScript, and runtime differences in effect start times.
- The comparator checks screenshots, measured geometry, effect timings, and keyframes. It writes a JSON report and changed-frame diff images. Mismatches return exit code 1. Animation metadata comparisons are deliberately strict. When two different animation implementations render the same motion, inspect the frame evidence and report the metadata differences.
- Optionally pass a fourth positional JSON file to set `geometryPx`, `timingMs`, `maxPixelDiffRatio`, or `pixelColorThreshold`. The defaults are 1 CSS pixel, 1 ms, 1% differing pixels, and 0.1 color threshold. Establish tolerances from the baseline evidence, intended fidelity, and capture resolution before implementation.
