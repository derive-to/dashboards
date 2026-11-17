---
name: ux-audit
description: >
  Grade Derive Dashboards' UX out of 100 from real renders in Aside: light and dark, desktop and
  375 px, hostile data, keyboard, the screen-reader tree, touch, reduced motion, WCAG contrast
  computed, colour-blind safety, empty and error states, and every spec claim checked on screen.
  Held to Metabase, Lightdash, Superset, Evidence, Rill and drizzle-cube for the app, and
  Observable Plot, Datawrapper, visx, Recharts, nivo and uPlot for charts. Use for "ux audit",
  "grade the UX", "check it on screen", or as one reviewer of full-audit.
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] [--spec <ref>]"
---

# UX audit

What a viewer actually sees, rendered in a real browser, on data chosen to break it. Grade only.

Read first: [the bar](../full-audit/references/bar.md) (comparables and the ux rubric) and
[the reviewer brief](../full-audit/references/brief.md). If `.audit/BRIEF.md` exists, follow
its target block. Your name is `ux`.

## Browser

Aside only. Run `aside guide` and `aside guide repl` once, then drive pages with
`aside repl --file .audit/ux/<step>.js`: one page per call, under 120 s each, `console.log` what
you need, close every tab. Recipes are in [aside.md](references/aside.md). Never Chrome,
Playwright, Puppeteer or Lighthouse. Screenshots go to `.audit/ux/shots/` with names that say
theme, size and case (`h-dark-375-line-empty.png`).

## What to render

- **The real surface.** For app changes, the Acme sample (`examples/acme`) or the docs pages that
  mount the components; for chart packages, the gallery build plus a harness. Build a harness
  in `.audit/ux/harness/` that mounts the built `dist` (never `src`) with esbuild and serves it
  over loopback, one case per URL hash.
- **The matrix.** Every case in light and dark, at 1280 px desktop, a 160x100 and a 400x240
  tile, and 375 px phone. Add `prefers-reduced-motion: reduce` once per animated surface.
- **Hostile data**, from [cases.md](references/cases.md): empty, all null, one point, huge and
  tiny values, negative, many series, long and short names, RTL and CJK, a running period,
  missing values, ties.

## Checks

1. **Data and labels.** Every number readable and right: precision (tiny values not "0"), signs
   (true minus), units, "so far" on a running period, names on every series, honest baselines.
2. **Colour.** Compute contrast for every token pair actually drawn, both themes, with
   [contrast.py](references/contrast.py): text 4.5:1 (1.4.3), marks and focus rings 3:1
   (1.4.11). Simulate deutan, protan and tritan (same script) and flag any two series colours
   under ΔE 10, and good/bad pairs that separate only by hue.
3. **Keyboard.** Tab order, one stop per widget, visible focus, arrows, Home, End, Escape, Enter;
   every action reachable without a pointer. Read the live region after each step.
4. **Screen-reader tree.** `snapshot(page)` on each surface: roles, accessible names, real tables
   with headers, nothing important `aria-hidden`, no duplicate announcements.
5. **Touch.** Emulate a 375 px touch viewport; tap, scrub and long-press. A tap must preview
   before it commits; a horizontal scrub must not scroll the page.
6. **States.** Empty, error, loading, no access, partial: each says what happened in words.
7. **Overlays.** Tooltips, menus and sheets stay inside their box and the viewport, at every size.
8. **Spec claims on screen.** Take every claim from the spec (PR body in `.audit/pr.md`, the named
   Derive artifact, captions) and point to the screenshot that shows it holds or fails.
9. **Score** with the ux rubric in the bar and write `.audit/ux.md`: every finding with its
   screenshot path, file:line and fix; a list of claims that hold on screen.

## Done

Report the score, blockers, top 10 and the report path. Stop any server you started.
