---
"derive-dashboards": minor
---

A new default look, so a dashboard reads well with no styling of the host's own.

A dashboard that is being read draws its tiles as one ruled sheet: the tiles share hairline rules with no room between, and `--dd-card-shadow` falls under the whole sheet. A place the layout leaves without a tile is bare sheet. `<Dashboard tiles="cards">` keeps each tile a card of its own with room between, as before. Tiles are always cards while editing.

The filter bar sits in the header, at the end of the title's row beside Share and Edit, and moves under the title when there is no room. A host's own `components.FilterBar` is mounted there too, as wide as its content; `docs/filters.md` has the rule that gives it a line of its own. A chip reads as one phrase, its field quiet and its value in ink, with no rules between its parts. Filter and a filter with nothing set are buttons of the same box. The Filter button says its F key quietly beside its name. A long title keeps its words: the filters and buttons move under it before it is cut.

The built-in chart palette is brighter: blue, orange, green, violet, pink and a slate blue, which is deep on the light theme and pale on the dark one. Each colour, and Other's grey, holds 3:1 on the card in both themes, and every pair of them stays apart (a CIE76 ΔE of 10 or more) in normal and simulated colour vision. Earlier each was held to the 4.5:1 of text, though no series colour is used for text.

A stacked area draws each band as a light tint, with every band's upper edge over the tints in the series' own colour, where it drew six near-solid fills. The edge tells one band from the next, and the grid shows through the tint.

A heat grid and a table's heat cells run from a faint tint to a much deeper shade (72% of the hue in a grid with its numbers written, 58% in a table and 62% in the row under the pointer, where both stopped near a third or a half). A grid told to wear another colour of the palette (`slot`) stops at 44%. The ink of a cell's number holds 4.5:1 on the deepest cell of every colour, in both themes.

The neutral colours take a slight cool tint and dark mode a deeper surface. Cards have no shadow by default. Titles, headline numbers and tables have new sizes and weights: a tile's title is 15px, a number's label is quiet above a larger value, the chosen tab is in ink at the weight of the others, and a table's numbers, heat cells among them, are regular weight beside a heavier first column and total row. A row's name keeps room for a few words in a narrow table, and a tile that scrolls shows a thin, quiet bar.

`THEMES` in `derive-dashboards/charts` carries the same colours for charts drawn outside a page.

On a phone a tile's padding is smaller a tile that is not a number is at least four rows tall, so a chart keeps a plot worth reading, and a long dashboard name wraps. The word Loading is no longer dimmed with what it replaces, and every header button has the accent focus ring. A dashboard's title has a tooltip, its name in full. A chart's tile does not scroll, so it is never left scrolled by a hair with an axis cut.

Buttons, filter chips, small boxes and pills take their corners from `--dd-radius` (`--dd-radius-control`, `--dd-radius-small`, `--dd-radius-pill`, each a variable of its own), where they were fixed at 8px, 6px and a full pill. A host that sets `--dd-radius: 0px` gets square controls too. `docs/react.md` has a new section on making a skin from variables alone.

`--dd-font-display`, when a host sets it, is the face of the dashboard's name, a tile's title and a number tile's large value; without it they are set in `--dd-font`. A chart's gridlines are drawn at 60% of the line colour, and a table bar's track is a tint of the bar's own colour, where both were the line colour at full strength: a host's heavy border no longer darkens a plot or a track.
