---
"derive-dashboards": minor
---

**Shaded cells run from a faint tint to the colour itself, evenly, and their words turn white where white reads better.** A heatmap's cells, a treemap's, a calendar's days, columns shaded by value and a table's heat cells are their colour mixed evenly into the surface (in OKLab), so equal steps of value are equal steps of shade in a light theme and a dark one. Before, a cell with words on it stopped at 72% of its colour (44% in some palette places) so dark words stayed readable, and an ease that spread the low values squeezed the high ones together: every cell of a cohort grid from 70% to 100% wore nearly the same shade. Now the words on a cell are white or near-black, whichever reads better on the colour the page gives the cell (white below an OKLCH lightness of 0.72, where white's APCA contrast passes a near-black's for every colour of the palette), so no cell needs to stop short. It follows any palette, a host's own included. Include `charts-react/chart.css` for the charts' words; a browser without CSS relative colours keeps the ink. A change written in a table's heat cell takes the cell's words' colour.

**A heatmap shades by the rows it draws.** Unless a `range` is given, its shade and legend run between the least and the most value of the rows on show: rows left out for room no longer take part of the shade.

**For a renderer of its own:** `Fill` has a new member, `TintFill` (`{ tint, strength }`), which every shaded mark now is in place of a paint and an `opacity`, and a text on one carries `on`. `isTint`, `tintCss`, `tintPaint`, `wordsOn`, `WORDS_TURN` and `TINT_WORDS_RULE` are exported to draw them; a switch over `Fill` needs a branch for it.

**The busiest cell's outline** in a heatmap and a calendar is ink with a hair of the surface inside it, so it reads on a cell as deep as its colour.
