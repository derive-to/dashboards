---
"derive-dashboards": minor
---

A tile on a dashboard that is being read is as tall as what it holds. Before, every tile was the height of the rows it was given on the grid: a table or list with more rows than fit scrolled inside its tile, where a pointer with no scrollbar showed nothing was cut, and a funnel, ranked bars or a heatmap with few rows left the rest of its tile empty.

- A table and a list draw their first 12 rows, Other and the total still under them, with a button for the rest. Nothing scrolls inside the tile.
- Ranked bars, a funnel and a heatmap are as tall as their rows ask, up to `--dd-fit-most` (560px), a new theme variable.
- A chart over time keeps the rows its tile was given. While editing, every tile is still the box it was given.

For a renderer of your own: `TileRendererProps.fit` is true while the dashboard is read; mark your root `data-fit="content"` to be sized by what you draw. `<Chart fit>` sizes a chart by its picture, and a chart of rows says the height it asks for as `Scene.natural`.

A value axis no longer throws for values a float's least normal step either side of zero.
