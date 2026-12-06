---
"derive-dashboards": minor
---

Builder and reading fixes from the UX regrade.

- The builder: a scatter asks for a second measure; a funnel of values that do not add up draws bars with a note; a measure of another source keeps the range and grain; the statistic menu takes its own width. `needOf` is exported.
- Drills: a host's own panel (`drillIn`) opens the drill whole on a phone; Records in it no longer scroll inside a box; stepping between siblings counts each mark once.
- Tiles: a span note from a chart's first day draws; Add note waits while a span is picked; a number short of a goal that is better higher reads as missed; a narrow tile hides Rows so its title stays readable; Rows and CSV hide on a chart of only zeros; a tile body that scrolls fades at its foot; a parts chart never runs a leader through another label, nor turns one across over a name next to the bar (it names its parts in rows instead); the current period's bar is less pale.
- A heatmap of named rows that do not all fit draws the rows with the most in them, in their order, and names the rest (`keepLargest` on `gridChart`).
- A length of time reads in its two largest units ("7m 51s", "1h 35m", "2d 8h"), in the viewer's language. A change, an axis tick, a picked unit or set places keep the decimal style.
- A host can draw a mark beside a tile's title (`components.TileMark`).
