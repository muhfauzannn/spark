---
name: ui-reference-lab
description: Find a concrete UI reference for a requested web component or section, inspect the live page at multiple viewport sizes and interaction states, then implement and verify the section against browser evidence. Use for reference-led heroes, pricing tables, feature sections, navigation, directories, testimonials, FAQs, and interaction or animation matching.
---

# UI Reference Lab

Work on one component or section at a time. Preserve a user-supplied reference when it fits the request. Otherwise, turn the brief into a section type, content requirements, viewport behavior, and interaction needs. Read the project for its existing components, tokens, and normal entry point.

1. **Shortlist.** Run the bundled catalog search using a few high-signal terms, such as `pricing comparison table` or `integration directory search`. Use the section notes to decide what is worth opening. Explain the final choice by function, content structure, and behavior. The catalog is a discovery aid and its observations can age.
2. **Open the original.** Use the available browser tools for navigation, rendered screenshots, scrolling, keyboard, pointer, and touch where supported. Use computer-use tools for visual inspection when the host grants that surface. Use browser inspection or Playwright where available for measurements and repeatable input. Read [live inspection](references/workflow.md) for the tool order, capture method, and access boundaries.
3. **Record before coding.** Identify the section boundary, child elements, wide and narrow layouts, and every relevant visible state. Capture the trigger and motion through time. Save a small evidence record with URLs, conditions, measurements, frames, and any unverified behavior. Read [capture and comparison](references/capture.md) when using the executable browser harness.
4. **Implement.** Render the observed section and states in the project’s stack. Keep the observed hierarchy and element inventory. Preserve asset-slot geometry with neutral placeholders, including aspect ratio, crop, clipping, and layering. Exact reproduction is for user-owned designs and references the user is authorized to reproduce. For other proprietary references, carry over the applicable layout pattern and interaction behavior with a visually distinct composition and styling. Respect the project’s accessibility conventions and reduced-motion settings.
5. **Verify.** Replay equivalent input under matching conditions. For authorized fidelity work, compare section geometry and permitted visual regions with the source baseline. Compare motion at meaningful offsets from the same trigger, including interruptions when relevant. For a visually distinct implementation, verify the agreed structure and behavior against the evidence. Iterate on discrepancies and report measured differences, placeholder exclusions, and unverified states.

Find candidates with `node <skill-dir>/scripts/catalog.mjs search "pricing comparison table"`. The same data is available for direct reading in [the catalog](references/catalog.json). The host controls browser, computer, network, and account access.
