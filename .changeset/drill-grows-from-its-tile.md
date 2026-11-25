---
"derive-dashboards": minor
---

A dashboard's drill grows out of the tile that was clicked, and says what it is of.

- The drill is a modal that opens from the tile: the tile lifts off the page and the modal grows from where it stood, with the tile at its left, drawn as it was, and what is behind the mark beside it. Closing sends it back into its place. A tile that leaves the details room rides in at its own width, so nothing of it changes size on the way; a wider one (a full-width table) is drawn narrower. It was a drawer that slid over the dashboard from the right, often over the tile that was clicked. On a phone the drill is still the whole screen. A reader who asks for less motion gets none.
- The mark the drill opened from is the one at full strength in the modal's tile: a chart's other bars or columns fade back and its value stays lit as a pointer over it lights it; a table's row is marked. A click on another mark there moves the drill to it. A renderer of your own asks `drill.isOpen(row, entry)`; `<Chart>` takes `held` to hold a value this way, and the charts package gives `heldNodes(scene, stop)` to a renderer of its own.
- The panel's header names the step: its field above its value, large, then the value and what it counts. Its share is drawn as the solid part of its whole, with what the whole is under it ("of 3,654 in this chart", "of Canceled"). The steps before it are listed above, each with what it held, each a way back. The tile's title is in the header only where the tile is not in view (a panel placed by a host, or a view that takes the modal's whole width).
- A Breakdown's rows give the name the row's width, with the value and its share each in a column, the share drawn under them, and the total they add up to at the foot. Rows have a share where the step's value adds up; a rate's or an average's rows do not, and are sized against the largest.
- Breakdown's fields and Over time's grains are buttons, the one drawn pressed. More than eight fields are a menu, as before.
- The rows' tab is named for what the rows are, with how many: "Sessions 2,114". It is "Records" where the source names no noun.
- In the dashboard's modal the header shows the step over time at a glance. It is one more read a step, of the view Over time shows, so opening Over time then asks for nothing. It stays on every view (beside Over time itself it is a picture, not a button) and its place is held while it is read, so the header keeps one shape. `useDrill({ trendGlance: true })` asks for it on a surface of your own; `d.glance` is the view and `d.glanceLoading` says it is on its way.
- Every line of the panel stands on one left edge, the records and the table of a change with it, and a row that opens is washed past that edge on both sides.
- New words, all optional: `drillOfChart(total)`, `drillOfWhole(whole)`, `drillShareHead` and `drillByShort`.
- The dialog's class is `dd-drill-modal` (it was `dd-drill-drawer`), and `--dd-drill-panel` no longer sets a width: the modal sizes itself to the tile and the window.
