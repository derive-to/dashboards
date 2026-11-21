---
"derive-dashboards": patch
---

A heatmap now draws a legend under its rows: the least value, a ramp from the palest shade to the
deepest, the most value and the measure's name, so a grid whose cells are too small for their
numbers can still be read. A heatmap by two fields names the field across over its column
names, as it already named the field down over its row names, and in a narrow tile it names
every column, each name cut to its column, where it named only the first and the last (dates
over time still do: a date cut short says no date). Its summary now names the lowest
cell as well as the highest, each where one cell alone reads lowest or highest: among cells
that read alike none is named, as no chart names a highest among equals. The legend's two
numbers are written short, as an axis tick is, or in full where short they would read alike
(1,001 and 1,004 are both "1K"); it is not drawn for a range of one value, or in a tile too
narrow for its numbers. Where it does not fit beside the row names it starts at the picture's
edge, under them, so a phone's grid keeps its key. `gridChart` checks `columnTitle` as it checks `rowTitle`. The table a screen reader is given is headed as the picture is: the field down in its corner, the field across over its columns. The legend's ramp has a hairline frame, so its palest step is seen on a dark tile. Where short two cells of different values would read alike ("$1M" for $1,000,001 and $1,000,400) and every cell has the room, the cells' numbers are written in full.
