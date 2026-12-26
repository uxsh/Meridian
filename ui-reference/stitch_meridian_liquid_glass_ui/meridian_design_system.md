---
name: "Meridian Liquid Glass"
description: "An Apple-inspired Frosted Arctic & Sapphire liquid glass design system for Meridian, supporting both Light Mode and Dark Mode."
---

## Overview

Meridian Liquid Glass pairs translucent frosted glass panes with ambient radial sapphire gradients, allowing `backdrop-blur` layers and crisp specular borders to define hierarchy without heavy chrome. The system supports both **Light Mode** (Frosted Arctic `#EEF2F7` canvas with `#DBEAFE` / `#E0E7FF` radial washes and `#0071E3` Apple Sapphire accents) and **Dark Mode** (Deep Slate `#06090F` canvas with `#0F274A` sapphire radial glow and `#3B82F6` Luminous Sapphire accents), keeping message streams, inputs, and status cards crisp and high-contrast while rails, headers, and pills show stronger frosted translucency.

## Colors

The palette is anchored in **Apple Sapphire** (`#0071E3` in Light Mode, `#3B82F6` Luminous Sapphire in Dark Mode) over cool arctic and deep slate glass surfaces. Both Light Mode and Dark Mode are first-class variants.

- **Primary (Sapphire):** Used for active workspace indicators, primary actions, unread dots, and interactive highlights.
- **Surfaces (Frosted Arctic & Deep Slate):** Translucent glass tiers (`rgba(255,255,255,0.62)` in Light Mode; `rgba(15,23,42,0.56)` in Dark Mode) paired with crisp specular borders.
- **Status & Semantic:** Reserved strictly for AI proposal statuses (`PENDING`, `Approved`), unread counts, and system alerts.

```yaml
colors:
  sapphire-accent: "#0071E3"
  status-approved: "#10B981"
  on-status-approved: "#052E16"
  status-pending: "#F59E0B"
  on-status-pending: "#2C1800"
  light:
    primary: "#0071E3"
    on-primary: "#FFFFFF"
    primary-container: "#DBEAFE"
    on-primary-container: "#002F66"
    secondary: "#475569"
    on-secondary: "#FFFFFF"
    secondary-container: "#E0E7FF"
    on-secondary-container: "#1E293B"
    tertiary: "#4F46E5"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#E0E7FF"
    on-tertiary-container: "#1E1B4B"
    error: "#DC2626"
    on-error: "#FFFFFF"
    error-container: "#FEE2E2"
    on-error-container: "#7F1D1D"
    background: "#EEF2F7"
    on-background: "#0F172A"
    surface: "#EEF2F7"
    surface-dim: "#E2E8F0"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F8FAFC"
    surface-container: "#F1F5F9"
    surface-container-high: "#E2E8F0"
    surface-container-highest: "#CBD5E1"
    on-surface: "#0F172A"
    surface-variant: "#E2E8F0"
    on-surface-variant: "#475569"
    outline: "#64748B"
    outline-variant: "#CBD5E1"
    inverse-surface: "#0F172A"
    inverse-on-surface: "#F8FAFC"
    inverse-primary: "#3B82F6"
  dark:
    primary: "#3B82F6"
    on-primary: "#06090F"
    primary-container: "#0F274A"
    on-primary-container: "#BAE6FD"
    secondary: "#94A3B8"
    on-secondary: "#0F172A"
    secondary-container: "#1E293B"
    on-secondary-container: "#E2E8F0"
    tertiary: "#60A5FA"
    on-tertiary: "#06090F"
    tertiary-container: "#1E3A8A"
    on-tertiary-container: "#DBEAFE"
    error: "#F87171"
    on-error: "#450A0A"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
    background: "#06090F"
    on-background: "#F8FAFC"
    surface: "#06090F"
    surface-dim: "#06090F"
    surface-bright: "#1E293B"
    surface-container-lowest: "#06090F"
    surface-container-low: "#0B1120"
    surface-container: "#0F172A"
    surface-container-high: "#1E293B"
    surface-container-highest: "#334155"
    on-surface: "#F8FAFC"
    surface-variant: "#1E293B"
    on-surface-variant: "#94A3B8"
    outline: "#64748B"
    outline-variant: "#334155"
    inverse-surface: "#F8FAFC"
    inverse-on-surface: "#0F172A"
    inverse-primary: "#0071E3"
```

## Typography

Meridian uses **Red Hat Text** for channel headers, pane titles, and structured UI labels, paired with **Instrument Sans** for crisp, high-legibility message streams and thread discussions, and **Red Hat Mono** for keyboard shortcuts (`Cmd+K`), proposal action codes (`CREATE_TASK`), and tabular timestamps.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Red Hat Text"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 23px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Red Hat Text"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Red Hat Text"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
```

## Layout & Spacing

The desktop workspace uses a **3-pane floating glass dashboard** inside a full-viewport (`min-h-screen`) canvas with `12px` (`gap-3`) outer padding and `12px` gaps between panes:
- **Left Rail (`240px`, collapsible):** Workspace switcher pill at top, 7 primary nav links, scrollable Channels list with unread dots, and a bottom user/theme toggle capsule.
- **Center Pane (`flex-1`):** Floating minimal header, spacious scrollable message stream with date dividers and hover action bars, and a floating bottom pill composer.
- **Right Inspector (`360px`, docked):** Thread replies header with AI action buttons and inline Proposal Status Cards.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 12px
```

## Elevation & Depth

Meridian relies on **Liquid Glass** layering rather than opaque stacked boxes:
- **Ambient Canvas:** A subtle radial charcoal-to-sage gradient background sits behind all floating panes so frosted `backdrop-blur-2xl` depth is clearly visible.
- **Translucent Panes:** Primary floating panes use `bg-dark-surface-container/65` with `backdrop-blur-2xl`, framed by a crisp `1px` specular border (`border-dark-outline-variant/40` and subtle top-edge highlight) and soft diffused ambient shadows (`shadow-2xl`).
- **Elevated Capsules:** Floating headers, bottom pill composers, and hover action bars step up to `bg-dark-surface-container-high/75` with `backdrop-blur-xl` and crisp 1px borders.

## Shapes

Generous, Apple-inspired continuous curves define the floating panes (`20px` / `lg`) and inner cards (`16px` / `md`), while switcher pills, composers, and action buttons use full capsule radii (`9999px` / `full`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are crisp and immediate. Hover action bars and button states transition opacity and color in `120ms`, while pane collapses and proposal status updates settle smoothly in `220ms` with a decelerating curve.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Calm, precise, and operational. No marketing buzzwords.
- **Capitalisation:** Sentence case for channel descriptions and messages; Title Case for navigation items and action buttons (`Draft Proposal`, `Summarize`).
- **Proposal Codes:** Uppercase monospace snake_case (`CREATE_TASK`, `UPDATE_SPEC`) paired with clear status labels (`PENDING`, `Approved`).
- **Timestamps & Counts:** Tabular numerals (`10:42 AM`, `14 members`, `Cmd+K`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
