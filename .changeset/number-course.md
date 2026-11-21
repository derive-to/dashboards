---
"derive-dashboards": minor
---

A number over time now shows its trend beside it. With the chart kit's renderers, a number tile whose query has a time grain draws the value it shows large, period by period, in a small box at the right of the number: columns for a count, a line ending in a dot for a rate, with the period still running drawn lighter or dotted. It has no axis or words of its own; each column or point has a tooltip, is reached by the arrow keys, and opens its rows. Without a time grain the tile is the plain number. A number widget takes `display.colors`, a colour for its measure by its label, which the trend is drawn in, so a number can wear the colour its measure has in the chart beside it. The chart alone is `courseChart`, exported from `derive-dashboards/charts`.
