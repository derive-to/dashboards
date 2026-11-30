---
"derive-dashboards": minor
---

**The dashboard's drill is one column.** The modal no longer holds a copy of the tile and a second chart beside the details. It is 720 wide (or the room the window has), centred, and reads top to bottom: a row that names the tile and holds the arrows along its marks ("2 of 13"), Share and Close, and stays in place as the column scrolls; the tile's chart drawn short, only for a `line`, `area` or standing `bar` tile, for a step of a mark, in a window about 720 tall or more; then the field's label over the step's name, the value with its share under it, the step's dates, the tabs and the view.

- **Over time is a tab at every width**, its grains its By choices. The step over time is read only when its tab is opened, no longer on every open.
- **Height.** The sheet's top edge never moves. It opens at full height and, once its first answer has landed, is as tall as what it holds (never shorter than 400), its bottom edge moving only when an answer lands, never for a loading state. From there it only grows: a shorter answer leaves it as tall as it was, so stepping along a chart's marks does not move its bottom edge up and down.
- A new step (deeper, Back, the trail, the next mark) starts at the column's top. A tab change keeps the scroll.
- The share sits under the value in words; the bar under it is gone. The name takes focus as the drill opens, also when its answer is already there, with no ring.
- The top row does not say the tile's title where the name under it is that title (a number tile, a tile's Rows).
- `--dd-drill-panel` sets the column's width. A view that needs the width (every field, a comparison) widens the column as before.
- **Removed:** `messages.drillOverTime`, which was said only over the chart under the tile. `useDrill({ trendGlance })` and `d.glance` stay for a surface of your own.
