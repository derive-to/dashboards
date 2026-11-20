---
"derive-dashboards": minor
---

A new default look, so a dashboard reads well with no styling of the host's own.

A dashboard that is being read draws its tiles as one ruled sheet: the tiles share hairline rules with no room between, and `--dd-card-shadow` falls under the whole sheet. `<Dashboard tiles="cards">` keeps each tile a card of its own with room between, as before. Tiles are always cards while editing.

The filter bar sits in the header, at the end of the title's row beside Share and Edit, and moves under the title when there is no room. A chip reads as one phrase, its field quiet and its value in ink, with no rules between its parts. Filter and a filter with nothing set are buttons of the same box. The Filter button no longer shows its F key, which still works. A long title keeps its words: the filters and buttons move under it before it is cut.

The built-in chart palette is brighter: blue, orange, green, amber, pink and deep green. Every pair still stays apart in normal and simulated colour vision. Each colour holds 2:1 on the card and the first holds 3:1, because a series is always named in words beside it. A viewer whose system asks for more contrast (`prefers-contrast: more`) gets the earlier light palette, which holds 3:1 for all six; the dark palette holds 3:1 as it is. A palette of your own replaces both.

A stacked area draws each band as a light tint under an edge in the series' own colour, where it drew six near-solid fills. The edge tells one band from the next, and the grid shows through the tint.

A heat grid and a table's heat cells run from a faint tint to a much deeper shade (72% of the hue in a grid with its numbers written, 58% in a table, where both stopped near a third or a half). The ink of a cell's number still holds 4.5:1 on the deepest cell in every built-in palette.

The neutral colours take a slight cool tint and dark mode a deeper surface. Cards have no shadow by default. Titles, headline numbers and tables have new sizes and weights: a tile's title is 15px, a number's label is quiet above a larger value, the chosen tab is in ink, and a table's numbers are regular weight beside a heavier first column. A row's name keeps room for a few words in a narrow table, and a tile that scrolls shows a thin, quiet bar.

`THEMES` in `derive-dashboards/charts` carries the same colours for charts drawn outside a page.
