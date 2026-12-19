---
name: ui-quality-rules
description: >-
  Framework-agnostic catalog of 63 concrete UI defect and anti-slop rules plus
  worst-case stress-test fixtures. Use when stress-testing a component with
  extreme data (long names, unbreakable emails/URLs, empty/error/loading states),
  hunting specific defects across forms, focus, async races, keyboard, layout
  resilience, or AI-slop tells (slop-*), or checking state coverage and ship
  readiness. Complements angular-design-excellence, impeccable,
  mobile-responsive, and web-design-guidelines.
---

# UI Quality Rules

Focused, framework-agnostic rules and worst-case data fixtures extracted for Angular frontends. Respect the repository's `AGENTS.md` over any generic rule here (for example: no overlays/modals when prohibited, no gradients, specific component libraries, and Spanish UI copy).

## When to use this skill (vs. sibling skills)

- **`ui-quality-rules` (this skill):** concrete rule lookup (`rules/*.md`), anti-slop defect checks (`slop-*`), state coverage (`states-coverage.md`), and worst-case stress testing (`break-catalog.md`).
- **`angular-developer`:** Angular architecture, signals, SSR, DI, forms, routing, ARIA, and CLI.
- **`angular-design-excellence`:** product design, hierarchy, composition, and Angular UI implementation.
- **`ui-ux-pro-max`:** palettes, typography, UX guidelines, chart types, and design tokens.
- **`impeccable`:** deep visual critique, polish, direction, and rendered screenshots.
- **`mobile-responsive`:** Playwright overflow check from 320px to desktop.
- **`web-design-guidelines`:** quick Vercel accessibility and web interface checklist (`file:line`).

## How to use

1. **Pick only the relevant categories** from [rules/_sections.md](rules/_sections.md) — do not read all 63 rules for a small change.
2. **Stress-test with real edge data** using [references/break-catalog.md](references/break-catalog.md) (long hyphenated names, unbreakable emails/URLs, diacritics, zero/one/many items, missing images, long Spanish labels).
3. **Verify states** (loading, empty, error, partial, slow, offline/retry) with [references/states-coverage.md](references/states-coverage.md).
4. **Before finishing a major screen**, scan [references/craft-checklist.md](references/craft-checklist.md) and [references/ship-readiness.md](references/ship-readiness.md).

## Rule categories (63 rules)

| Prefix | Count | Focus |
| --- | --- | --- |
| `forms-` | 9 | Labels, autocomplete, paste/IME, error association, double-submit, mobile input sizing |
| `a11y-` | 9 | Semantic structure, accessible names, non-color state cues, media & tooltip contracts |
| `slop-` | 19 | Anti-AI clichés (eyebrow pills, pulsing dots, emoji in copy, decorative ordinals, token drift, left accent borders, mono overuse) |
| `async-` | 4 | Race conditions, optimistic rollback, error boundaries |
| `focus-` | 3 | Focus traps, restoration, dynamic content focus |
| `interaction-` | 3 | Keyboard operability, visible focus, hit targets |
| `states-` | 3 | Loading layout shift, missing empty state, missing error state |
| `dark-` | 2 | Hardcoded light tokens, physical left/right properties |
| `microcopy-` | 2 | Vague errors, leaked exception text/PII |
| `mobile-` | 2 | Hover-only affordances, viewport/`100vh`/safe-area |
| `nav-` | 2 | Real semantic links, live-region feedback |
| `perf-` | 2 | Image dimensions/priority (CLS), virtualizing long lists |
| `type-` | 2 | Readable body floor, hover weight shift |
| `layout-` | 1 | Surviving long content and sparse/dense data |

Ignore any isolated React-specific examples inside individual rule files (e.g., `useActionState`, `useFormStatus`, `jsx-a11y`) and apply the underlying principle in Angular.
