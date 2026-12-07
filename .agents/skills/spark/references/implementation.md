# UI and motion implementation

## Build within the project

- Map each observed role to an existing component before coding. Follow project tokens and conventions for typography, spacing, color, radius, and breakpoints. Preserve section boundaries, element order, responsive reflow, and confirmed states. A three-card pricing section with a billing toggle keeps the three cards and toggle using the project's primitives.
- Use semantic HTML and the project's accessible components. Use buttons for actions and links for navigation. Give controls accessible names, expose the current state for patterns such as tabs and accordions, and preserve visible focus and keyboard operation. Confirm touch users can reach the same functionality.
- Build the base layout with normal CSS flow and the project's grid or flex patterns. Check narrow widths and long labels for clipping, wrap, and unintended horizontal page scroll. Let content dictate height where practical. Reserve space for media and placeholders so content keeps its position as assets load.
- Keep state in the project's existing component logic. Scope implementation and styles to the requested section. Use the reference's observed hierarchy and inventory as the scope for copy, controls, and decorations. [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md)

## Match the observed motion

Use the measured trigger, delay, duration, easing, stagger, and end state where available. Preserve the observed response to re-entry, reversal, or interrupted input. Use only effects within the selected section's evidence and scope.

| Observed motion | Implementation |
| --- | --- |
| Short hover, press, or simple state change | Use a CSS transition or the project's existing primitive. |
| A predefined sequence managed by CSS | Use CSS keyframes when they support the observed trigger and states. |
| Overlapping sequences, measured stagger, or coordinated reverse playback | Prefer GSAP timelines when they fit the project, or use its existing motion library if it supports the same behavior. |
| Scroll-linked motion with measured start and end positions, scrub, or pinning | Prefer GSAP ScrollTrigger when it fits the project, or use its existing equivalent. Match scrub or pinning only when the reference exposes that behavior. |

When selecting GSAP, check the project's dependencies first and use its package manager if GSAP must be added to implement the observed motion. Scope targets to the section. Use `useGSAP` when it is available in React or scope a `gsap.context()` to the component lifecycle. Revert animations on cleanup. Use `gsap.matchMedia()` for responsive or reduced-motion branches where needed and revert it on teardown. Clear listeners and callbacks created outside the GSAP context. [GSAP Timeline](https://gsap.com/docs/v3/GSAP/Timeline/) · [ScrollTrigger](https://gsap.com/docs/v3/Plugins/ScrollTrigger/) · [GSAP and React](https://gsap.com/resources/React/) · [GSAP matchMedia](https://gsap.com/docs/v3/GSAP/gsap.matchMedia%28%29/)

Prefer `transform` and `opacity` for moving or fading visual layers. Reserve layout space for pinned or animated content and profile interactions that have to change layout. Honor `prefers-reduced-motion` by keeping the same interaction and reaching a usable state with reduced or instant motion. [Chrome animation performance guidance](https://developer.chrome.com/docs/lighthouse/performance/non-composited-animations)

## Check the implementation

Open the implemented section in the project. Check narrow and wide layouts, keyboard focus and activation, touch interactions, and reduced motion. Replay animated states from their observed triggers. For interruptible interactions, trigger again before the first transition finishes and check the resulting state. For scroll or breakpoint-dependent motion, repeat it after resizing and confirm teardown leaves the section usable. Compare scripted sequences through browser frame recordings or Performance traces when inspection through the Web Animations API is unavailable. Record design-system adaptations and gaps in the evidence.
