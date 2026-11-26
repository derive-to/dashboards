---
"derive-dashboards": patch
---

A chart's tooltip no longer covers the mark it is about.

**The tooltip sits beside what the pointer lit, a margin clear of it.** It was placed 20 pixels to the right of the middle of the hovered mark, so any mark wider than 40 pixels was under it: a heatmap's cell, a column, a histogram's bin, a treemap's cell, a segment of a parts bar, a large bubble and a flow's ribbon. It now goes beside what lights (the cell, the column's own bars, the bubble's ring, the ribbon), 12 pixels clear, on whichever side the chart has room and is nearest: beside a column, over or under a wide cell or a short segment, over or under a ribbon where the pointer is. Where no side has room (a cell that is most of the chart), it covers as little of it as it can. A ranked bar's tooltip still follows the pointer along its row, past every row's bar and number. When it has room neither there nor over or under its row, it now covers less of its own row: it was pushed back over it from below.

**A column, a part of a stacked column and a histogram's bin each say where their bar is** (`bounds` on the stop's items), so the tooltip may stand over a short column rather than beside the whole slot. A click inside a column's bar now selects that bar's value, as a click inside a segment of a merged column already did.

**A heatmap's tooltip says what its columns count.** A heatmap with a word over its columns (`columnTitle`) says it beside a cell's title: a cohort's cell reads "Feb 2026 · 3 Months since joining", not "Feb 2026 · 3".

**A waterfall's total says its value once.** Its tooltip said "$482,000, running total $482,000". A total's value is the running total; only a change says the running total it leaves.

The placement is one plain function (`tipPlace`, with `anchorOf`) that the React charts and the sample gallery both use.
