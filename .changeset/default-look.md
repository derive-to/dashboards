---
"derive-dashboards": minor
---

A new default look, so a dashboard reads well with no styling of the host's own.

A dashboard that is being read draws its tiles as one ruled sheet: the tiles share hairline rules with no room between, and `--dd-card-shadow` falls under the whole sheet. Tiles are still separate cards while editing. `docs/react.md` has the few lines of CSS that keep separate cards when reading. A grid row is now 84px (`--dd-row`), since tiles no longer gain height from the gaps between them.

The built-in chart palette is brighter: blue, orange, green, amber, pink and deep green. Every pair still stays apart in normal and simulated colour vision, as lines and as filled areas. Each colour holds 2:1 on the card and the first holds 3:1, because a series is always named in words beside it. A viewer whose system asks for more contrast (`prefers-contrast: more`) gets the earlier palette, which holds 3:1 for all six. A palette of your own replaces both.

The neutral colours take a slight cool tint and dark mode a deeper surface. Cards have no shadow by default. Titles, headline numbers and tables have new sizes and weights: a tile's title is 15px, a number's label is quiet above a larger value, the chosen tab is in ink, and a table's numbers are regular weight beside a heavier first column. A row's name keeps room for a few words in a narrow table, and a tile that scrolls shows a thin, quiet bar.

`THEMES` in `derive-dashboards/charts` carries the same colours for charts drawn outside a page.
