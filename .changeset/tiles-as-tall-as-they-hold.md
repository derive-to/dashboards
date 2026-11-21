---
"derive-dashboards": minor
---

A tile on a dashboard that is being read is as tall as what it holds. Before, every tile was the height of the rows it was given on the grid: a table or list with more rows than fit scrolled inside its tile, where a pointer with no scrollbar showed nothing was cut, and a funnel, ranked bars or a heatmap with few rows left the rest of its tile empty.

- A table draws its first 12 rows, Other and the total still under them, with a button for the rest where those rows would be, so what is read down the table adds up; once every row is drawn the button folds them back (`messages.showFirstRows`). A list draws its first 12 the same way (it has no Other or total row). A table by more than one field, or over time, keeps the Other and the total of the groups it draws, not of every group. No row scrolls inside the tile; a table too wide for it still scrolls sideways. When the button's last press draws the rest, a keyboard's focus goes to the first row it drew.
- Ranked bars, a funnel and a heatmap drawn by the charts kit (`CHARTS_RENDERERS`) are as tall as their rows ask, up to `--dd-fit-most` (560px), a new theme variable. The Recharts kit's charts keep the rows their tile was given.
- A chart over time keeps the rows its tile was given. While editing, every tile is still the box it was given.
- Tiles side by side still share the grid's rows, so they are as tall as the tallest of them: a short chart beside a long table has bare room under it. Give it a row of its own where that room would be large.

For a renderer of your own: `TileRendererProps.fit` is true while the dashboard is read; spread `fitted(fit)` on your root to be sized by what you draw (it is `data-fit="content"`). `<Chart fit>` sizes a chart of rows by its picture: the kind says the height it asks for as `Scene.natural`, and answers that alone, laying nothing out, when it is asked with `env.sizing`, so a chart with room for its rows is laid out once (one too narrow to draw a row is asked for a height and then laid out to find it has none; a heatmap of more rows than its cells allow at its width asks again once it is measured).

A value axis no longer throws for values a float's least normal step either side of zero.
