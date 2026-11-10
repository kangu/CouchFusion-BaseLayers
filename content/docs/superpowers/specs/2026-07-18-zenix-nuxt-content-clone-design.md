# Zenix Homepage to Nuxt Content Components

## Goal

Adapt the MIT-licensed `JCodesMore/ai-website-cloner-template` workflow into a personal Codex skill for Vue 3, Nuxt 4, and the CouchFusion Content layer, then use it to reproduce `https://demo.7iquid.com/zenix/` as an editor-composable homepage with responsive, motion, and interaction parity.

The first run targets only the supplied homepage. Shared header and footer behavior visible on that page are in scope; linked internal pages and backend behavior are not.

## Outputs

1. A personal `clone-websites-to-nuxt-content` skill under `$CODEX_HOME/skills`.
2. A versioned Zenix evidence pack under `layers/content/docs/research/zenix/`.
3. Vue content components under the Content layer's runtime component convention.
4. Generated component-registry definitions and an importable CouchDB page-document fixture.
5. Responsive screenshots, state captures, visual comparisons, tests, and an implementation-result report.
6. A retrospective that updates the skill when the first run exposes omissions or inefficient steps.

## Skill Architecture

Keep `SKILL.md` below 500 lines and move detailed contracts into one-level references:

- `references/evidence-contract.md`: required screenshots, computed-style records, assets, state matrices, and provenance.
- `references/breakpoint-and-motion-audit.md`: CSS breakpoint discovery plus below/at/above sampling, scroll/hover/click/time state capture, animation timing, easing, and reduced-motion behavior.
- `references/nuxt-content-component-contract.md`: Vue/Nuxt SSR rules, Content layer paths, editable prop modelling, localization, `builderFieldMeta`, ImageKit selection, `data-prop-id`, registry generation, and CouchDB page documents.
- `references/component-spec-template.md`: the evidence-to-component handoff format.
- `references/visual-qa-and-retrospective.md`: deterministic comparison matrix, discrepancy classification, and skill feedback loop.
- `LICENSE`: retain the upstream MIT copyright and permission notice.

The skill must require browser automation, reuse `node-editor-component-builder` and `vuejs-to-content-editor` for project-specific contracts, and avoid assuming React, Next.js, shadcn, or Tailwind.

## Evidence Pipeline

1. Freeze the target URL, timestamp, viewport, browser, fonts, CSS, JavaScript libraries, and asset manifest.
2. Discover actual media-query breakpoints from loaded CSS instead of guessing ranges.
3. Capture stable viewport screenshots immediately below, at, and above each relevant breakpoint, plus the agreed canonical sizes.
4. Avoid stitched full-page screenshots as the sole reference for smooth-scroll, sticky, lazy-reveal, or pinned pages. Capture section viewports and scroll states separately.
5. Build a page topology and classify every section as static, click-, hover-, scroll-, drag-, or time-driven.
6. Capture each meaningful state with exact computed-style deltas, trigger mechanism, duration, easing, delay/stagger, transform origin, and asset layers.
7. Write one auditable component specification before implementing each component.

For Zenix, reconnaissance has already identified Inter Tight and DM Mono, GSAP 3.12.5, ScrollTrigger, Lenis, Swiper 11.1.3, reveal-child animations, scroll-effect settings, sticky header variants, accordions, tab/carousel behavior, testimonials, and case-study sliders. These findings must be re-captured into durable evidence rather than trusted only from conversation history.

## Content-Component Design

Component boundaries follow independent visual and editorial responsibility, not the source WordPress/Elementor tree. The final map is established after evidence capture, but is expected to include site chrome, hero, service/expertise presentation, device/platform showcase, strategy cards, metrics, platform steps, testimonials, case studies, FAQ, and footer CTA.

Each component must:

- expose user-facing content and meaningful variants as typed props;
- use typed arrays/objects for repeated content;
- define defaults suitable for immediate editor insertion;
- declare select metadata for every prop with two or more discrete options;
- mark every rendered editable leaf with an exact `data-prop-id` path;
- make localization ownership explicit for every text-bearing field;
- select and document an ImageKit rendering mode for image props;
- use semantic links and Nuxt routing where appropriate;
- preserve SSR-visible content and avoid hydration flashes;
- provide reduced-motion and unsupported-browser fallbacks;
- keep source page assembly in a minimal CouchDB page document.

## Verification

Verification has four gates:

1. **Evidence completeness:** every section has topology, assets, styles, responsive states, and interaction model recorded.
2. **Component correctness:** focused Vitest coverage for defaults, schema metadata, deep `data-prop-id` markers, interactions, and reduced motion.
3. **Editor correctness:** generated registry timestamp, component insertion, field editing, save/reload, nested-field focus, and page-document rendering.
4. **Parity:** same-size reference and implementation captures at canonical sizes and breakpoint boundary sizes; section overlays/diffs; interaction replay for header, reveals, tabs/carousels, FAQ, and hover/focus states.

No claim of 1:1 parity is made while unexplained discrepancies remain. Differences are classified as extraction error, implementation error, browser/rendering variance, unavailable asset, or intentional deviation.

## Retrospective and Skill Revision

After the homepage run, record:

- steps that produced reliable evidence;
- steps that were redundant or expensive;
- missed states, assets, or breakpoint behaviors;
- editor-contract failures;
- false visual-diff signals;
- prompts that caused guessing;
- deterministic scripts or templates worth adding.

Revise the skill only from observed failures, validate its structure, and forward-test it against the same homepage request without leaking the expected component map or retrospective conclusions.

## Safety and Scope

The reference is used for authorized analysis and implementation. Asset reuse must preserve provenance and licensing constraints. Do not reproduce backend behavior, authentication, tracking, or internal WordPress implementation. Preserve unrelated worktree changes and confine repository edits to the Content layer.
