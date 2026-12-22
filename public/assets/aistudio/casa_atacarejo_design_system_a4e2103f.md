---
name: "Casa & Atacarejo"
description: "Dark-mode glassmorphic design system for domestic financial control integrated with a real-time wholesale supermarket calculator."
---

## Overview

Casa & Atacarejo is a mobile-first domestic finance and smart wholesale (atacarejo) shopping assistant designed for calm, one-handed use inside the supermarket aisle and clear financial oversight on desktop. The visual personality is nocturnal, disciplined, and tactile: deep midnight-graphite grounds eliminate glare under bright store lighting, while subtle frosted-glass surfaces and fine translucent borders organize numbers without visual clutter.

The design system follows a **Glassmorphism** dark-mode approach paired with crisp geometric typography and tabular-aligned currency figures (`R$`), ensuring every budget threshold, unit price, and cart total is scannable in a split second.

## Colors

The palette anchors on a deep midnight-graphite ground (`#0B1326`) with layered translucent dark-blue surfaces (`#131B2E` to `#2D3449`) and crisp ice-blue-white text (`#DAE2FD`). Semantic status hues remain strictly functional and high-contrast:

- **Emerald (`#10B981` / `#4EDEA3`):** Income, savings, wholesale discounts, and healthy budget headroom.
- **Amber (`#F59E0B` / `#FFB95F`):** Budget caution alerts when approaching 80% of the monthly or cart limit.
- **Coral (`#EF4444` / `#FFB3AD`):** Expenses, overdue items, and budget limit overruns (>= 100%).

```yaml
colors:
  emerald-accent: "#10B981"
  amber-alert: "#F59E0B"
  coral-expense: "#EF4444"
  dark:
    primary: "#4EDEA3"
    on-primary: "#003824"
    primary-container: "#10B981"
    on-primary-container: "#00422B"
    secondary: "#9ED2B5"
    on-secondary: "#013824"
    secondary-container: "#21523C"
    on-secondary-container: "#91C4A8"
    tertiary: "#FFB3AF"
    on-tertiary: "#650911"
    tertiary-container: "#FC7C78"
    on-tertiary-container: "#711419"
    error: "#FFB3AD"
    on-error: "#68000A"
    error-container: "#930013"
    on-error-container: "#FFDAD7"
    warning: "#FFB95F"
    on-warning: "#472A00"
    warning-container: "#653E00"
    on-warning-container: "#FFDDB8"
    background: "#0B1326"
    on-background: "#DAE2FD"
    surface: "#0B1326"
    surface-dim: "#0B1326"
    surface-bright: "#31394D"
    surface-container-lowest: "#060E20"
    surface-container-low: "#131B2E"
    surface-container: "#171F33"
    surface-container-high: "#222A3D"
    surface-container-highest: "#2D3449"
    on-surface: "#DAE2FD"
    surface-variant: "#3C4A42"
    on-surface-variant: "#BBCABF"
    outline: "#86948A"
    outline-variant: "#3C4A42"
    inverse-surface: "#DAE2FD"
    inverse-on-surface: "#283044"
    inverse-primary: "#006C49"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

**Red Hat Text** serves as the geometric display and headline face for strong numerical presence in KPI totals and cart headers. **Instrument Sans** handles all UI labels, lists, and form controls with open counters for effortless legibility on a phone. **Spline Sans Mono** is reserved for compact codes, installment counters (`1/6`), and unit ratios.

All monetary values in Reais (`R$`), percentages, and quantities MUST apply `tabular-nums` (`font-variant-numeric: tabular-nums`) so columns and live totals never jitter during updates.

**Iconography Rule:** Use exclusively minimalist thin-stroke inline `<svg>` vector icons (`stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, Lucide/Heroicons style). Do NOT load or use Material Symbols, and NEVER use emojis anywhere in the interface.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Red Hat Text"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Mobile-first single-column layout (`390px`) optimized for thumb reachability: primary interactive controls (cart steppers, quick add, bottom navigation bar, and checkout action) sit comfortably in the lower two-thirds of the screen, while the live cart total and budget bar remain anchored in a sticky top header.

On desktop (`lg: 1024px+`), the fixed bottom bar transitions into a collapsible left sidebar (`240px` expanded / `72px` collapsed) and content expands into a 12-column fluid grid (`max-w-[1280px]`) with multi-column KPI rows and side-by-side summary/list panels. All spacing adheres to a `4px` / `8px` grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Depth is achieved through **translucent glassmorphism** rather than heavy drop shadows:
- Cards and sticky headers use `surface-container` or `surface-container-low` with subtle opacity (`bg-dark-surface-container/75 backdrop-blur-md`) and fine `1px` translucent borders (`border-dark-outline-variant/40`).
- Elevated overlays, modals, and the sticky cart header step up to `bg-dark-surface-container-high/85 backdrop-blur-xl` with a crisp `1px` top/outer highlight.
- No heavy black drop shadows or neon glow blobs; separation relies on tonal contrast and hairline borders.

## Shapes

Generous, friendly rounding softens dense financial tables and makes touch targets feel approachable on mobile. Cards use `16px` (`lg`), inner inputs and list rows use `12px` (`md`), compact badges use `8px` (`DEFAULT`), and primary action pills or toggles use `full`.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and immediate so one-handed data entry in the supermarket aisle feels effortless. Button presses and stepper taps respond in `100ms`; drawers, modals, and toast confirmations enter smoothly in `220ms` and exit in `150ms`. Only `transform`, `opacity`, and `background-color` are animated. Respect `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Language & Tone:** Brazilian Portuguese (`pt-BR`), direct, reassuring, and practical. Avoid financial jargon and keep labels concise.
- **Capitalisation:** Sentence case for headings, buttons, and labels; Title Case only for proper product/navigation names ("Visão Geral", "Finanças", "Calculadora", "Catálogo").
- **Action Labels:** Verb-first, outcome-oriented ("Iniciar Compra no Mercado", "Novo Lançamento", "Finalizar Compra e Lançar nas Despesas", "Cadastrar no Catálogo").
- **Numbers & Currency:** Always format as `R$ 1.234,56` with `tabular-nums`, comma as decimal separator, and dot for thousands.
- **Empty & Alert States:** Friendly and actionable (e.g., `"Sua compra ainda está vazia — busque um item acima para começar"`), with clear color + icon + text budget warnings when reaching 80% (amber) or exceeding 100% (coral).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`

## Do's and Don'ts

- **Do** use exclusively minimalist thin-stroke inline `<svg>` icons (Lucide/Heroicons style).
- **Don't** use emojis anywhere in the interface or load Material Symbols font.
- **Do** apply `tabular-nums` to all `R$` values, percentages, and counters.
- **Do** enforce the catalog's golden rule: one generic product per item, no brand names, no duplicates.
- **Don't** use pure `#000000` backgrounds or arbitrary hex/Tailwind color classes outside `tailwind.config.js`.
