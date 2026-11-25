---
"derive-dashboards": minor
---

The drill's window, redrawn after a design review of a customer's dashboards: less above the rows, one right edge, the picture on one side and the details on the other.

- **The step over time is under the tile, on the tile's side.** It was a small chart in the header and the same chart again as a tab. Now the left side carries the picture: the tile that was clicked, and under it the one part of it the drill is of, a column a period, with its grain a choice under it. A period not yet over is pale inside a dashed edge, as a dashboard's own charts draw one (it was hatched). Where the window has no room for that side (a phone, a narrow window, a `<DrillPanel>` a host places) Over time is still one of the panel's views.
- **The window is one size whatever it opened from.** It was about 1000 pixels wide from a number tile, 1300 from bars and 1390 from a heatmap. It is as wide as the window has room for, up to 1,440. A number tile's side holds the step over time alone. The view with every field keeps that size too.
- **One line of facts and one bar.** The header showed the value, its percent, its bar, what the bar was of and its dates on four lines, beside the small chart. It is "9,966 sessions" and "78% of 12,731 in this chart" on one line, over a bar from edge to edge. Share and Close are on the line that names the step's field. The step's name has the panel's whole width: three steps in, a long name wrapped to three lines beside an empty space.
- **Fields on one line, the one drawn in solid ink.** A hovered field was drawn stronger than the one picked. Fields the line has no room for are in a menu at its end ("More"), so none stands alone on a second line. The search is a button until it is wanted. Escape in it clears the search, then shuts the field; in the dashboard's modal it closed the drill.
- **Rows as a dashboard's table draws them.** The bar is in a column of its own, not a stripe under every row; rows are 44 pixels with a hair between; shares are whole percents ("<1%" for a part too small to round to one), so the column keeps one edge. The heads no longer repeat the field picked over them, and the rows no longer end in a total that the header already says.
- **A rate fills against 100%.** One row at 24.8% drew a bar from end to end, for being the largest there was.
- **The view with every field has no column for a field the path fixes.** Outcome, reason and plan read the same on every row of a drill into them.
- **Four type sizes and three weights** in the details, where there were seven and five. The open view's tab is underlined in ink, as a dashboard's open tab is.

`useDrill` gains `setGlanceGrain(grain)`. New words, both optional: `drillOverTime(name)` and `drillMoreFields`. `drillOfChart` and `drillOfWhole` now follow the percent on its own line ("58% of 3,654 in this chart"). The `.dd-drill-glance*`, `.dd-drill-of` and `.dd-drill-bars-foot` classes are gone.
