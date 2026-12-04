---
name: ux-audit
description: >
  Grade Derive Dashboards' UX out of 100 from real browser renders: light and dark, desktop and
  375 px, hostile data, keyboard, the screen-reader tree, touch, reduced motion, WCAG contrast
  computed, colour-blind safety, empty and error states, and every spec claim checked on screen.
  Held to Metabase, Lightdash, Superset, Evidence, Rill and drizzle-cube for the app, and
  Observable Plot, Datawrapper, visx, Recharts, nivo and uPlot for charts. Use for "ux audit",
  "grade the UX", "check it on screen", or as one reviewer of full-audit.
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] [--spec <ref>]"
---

# UX audit

For a standalone audit, use the [audit reviewer guide](../../audit-reviewers.md). If you are an assigned
reviewer or this skill is a checklist in a larger audit, run the checklist within your brief.

What a viewer actually sees, rendered in a real browser, on data chosen to break it. Grade only.

Read first: [the bar](../full-audit/references/bar.md) (comparables and the ux rubric) and
[the reviewer brief](../full-audit/references/brief.md). If `.audit/BRIEF.md` exists, follow
its target block. Your name is `ux`.

## Browser

Use T3 Code’s built-in browser or Aside. Run the same cases and collect the same evidence with
either one. Serve the harness on loopback, save screenshots in `.audit/ux/shots/` by theme,
size and case (for example, `h-dark-375-line-empty.png`), and close the tabs you opened.

- In T3 Code, start with `preview_status`. Open your harness with `preview_open` using its
  environment port and `reuseExistingTab: false`. Pass the returned tab ID to subsequent calls.
  Use `preview_resize` and `preview_set_appearance` for the matrix, `preview_act` for input,
  `preview_snapshot` for the accessibility tree and screenshots, and `preview_evaluate` for
  computed colours, focus and layout. Close the tab with `t3_preview_close`.
- In Aside, run `aside guide` and `aside guide repl`, then follow the [Aside recipes](references/aside.md).
  Keep each REPL call to one page and under 120 seconds.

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
4. **Screen-reader tree.** Inspect the accessibility tree on each surface: roles, accessible names, real tables
   with headers, nothing important `aria-hidden`, no duplicate announcements.
5. **Touch.** Emulate a 375 px touch viewport; tap, scrub and long-press. A tap must preview
   before it commits; a horizontal scrub must not scroll the page.
6. **States.** Empty, error, loading, no access, partial: each says what happened in words.
7. **Fewer words.** The UI shows words only where a person needs them. Read every visible
   string and ask "would the screen work without this?". If yes, it is a finding. Each of these
   is one: a description under a control whose name already says it; a sentence that explains a
   control instead of the control being clear; an empty-state sentence beside a button that
   already says what to add; a label longer than three words; a phrase the team made up that a
   customer would never say ("kept as written", "set in code", "the tile's own order"); the same
   thing said twice. Help that is still wanted goes in a tooltip or the docs, not on the
   screen. A screen with paragraphs of helper text scores at most 70 for UX.
8. **Overlays.** Tooltips, menus and sheets stay inside their box and the viewport, at every size.
9. **Spec claims on screen.** Take every claim from the spec (PR body in `.audit/pr.md`, the named
   Derive artifact, captions) and point to the screenshot that shows it holds or fails.
10. **Score** with the ux rubric in the bar and write `.audit/ux.md`: every finding with its
   screenshot path, file:line and fix; a list of claims that hold on screen.

## Done

Report the score, blockers, top 10 and the report path. Stop any server you started.

## Fields

Score every field of `ux` in [the bar](../full-audit/references/bar.md) (7), one row each with
an evidence line; the area score is their sum. A grade with a field missing is incomplete.
