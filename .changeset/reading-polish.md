---
"derive-dashboards": minor
---

**Charts read cleanly at the edges.** A kind with no time axis (scatter, parts, funnel, chord) picked for a chart over time reads the whole period instead of asking for it. A stacked bar or area with more series than the palette draws the largest six and names the rest under it, instead of repeating colours as hollow marks. An empty heatmap cell in a grid that writes its values shows a muted dash, not an outlined box. An hourly axis over more than two days ticks by day. A tile's title is an `h2` on a board without a header and an `h3` under one. A tab strip that overflows fades at the side with more tabs and keeps the current tab in view. "Note a span" starts on the days the tile reads, with the note box focused, and keeps the words written while the days change.
