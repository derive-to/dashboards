---
"derive-dashboards": minor
---

Explore: a page to ask a new question on and keep the chart.

- `<Explore>` (React and Vue) is the widget builder as a page of its own, with Add to dashboard (a search over the viewer's dashboards and New dashboard; the chart goes into their draft and `onOpenDashboard(id, { widgetId })` opens it), Copy link and Start over. Each refusal is said beside the dashboard picked. It takes the builder's `state`, or only a `chart`; `onStateChange` gives the chart each change makes as its second argument. `builder` passes the builder's own options through (`filters`, `extras`, `startRange` and the rest).
- `encodeExplore` and `decodeExplore` keep a chart in the address. The text is versioned by its first character and read back through the same schema as a draft's `widget.add`.
- `<Dashboard onExplore>` (`@explore` in Vue) gives each tile an Explore after Rows and CSV, where every source the tile reads is in the viewer's `/meta`. It opens the tile as a free query on the same numbers: the dashboard's filter, locks, picks and dates become the chart's own (`exploreFrom` in core). Every query of the tile is carried so. What cannot come along is named: a pick or a lock on another source, and a time zone of the dashboard's own. **Save to tile** writes the chart back to the viewer's draft, leaving out what came from the dashboard.
- `<Dashboard startEditing inView>` opens a dashboard in edit mode with a tile in view, on the tab the tile is on.
- Saving a widget whose last display option was cleared now takes the old options off the tile, in edit mode and from Explore.
- `WidgetBuilder` takes `actions` (after Cancel and Save) and `note` (over the preview).
- The engine version changes (tile composition moved into shared helpers), so cached answers from the earlier version are not reused.
